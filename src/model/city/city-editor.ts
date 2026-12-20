/* What the player's tools do to the map. Every action checks the treasury and reports
   a message instead of building when it can't go ahead. */

import type { CityMap } from '../map/city-map';
import { EXIT_COST, type ExitPlan, type ExitPlanner, type RampCell } from '../freeways/exit-planner';
import type { FreewayNetwork } from '../freeways/freeway-network';
import { columnOf, indexAt, isInsideGrid, rowOf, type Axis } from '../map/grid';
import { junctionControl, type JunctionControl } from '../roads/junction-rules';
import { RoadPath } from '../roads/road-path';
import { junctionShapeAt, type RoadLookup } from '../roads/road-shapes';
import type { LotPlanner } from '../buildings/lot-planner';
import type { RandomSource } from '../shared/random';
import { laneOffsets, ROAD_TIERS, type RoadTier } from '../roads/road-tiers';
import { TileRecord, isZone, type RoadAxes, type ServiceKind, type TileKind, type ZoneKind } from '../map/tile';
import { NOT_ENOUGH_MONEY, type Treasury } from '../simulation/treasury';

export type PaintTool = 'zone' | 'park' | 'service' | 'bulldoze';
/** Roads the player draws; freeways go through the freeway planner instead. */
export type DrawableRoadTier = Exclude<RoadTier, 'highway'>;

export const SERVICE_COSTS: Readonly<Record<Exclude<ServiceKind, 'Coal'>, number>> = { School: 6, Clinic: 8, Police: 5, Transit: 10 };
export const PARK_COST = 0.5;
export const BULLDOZE_COST = 0.2;
/** A drag never touches more blocks than this. */
export const MAXIMUM_DRAWN_BLOCKS = 320;

/** What drawing a road would do to a block. */
export type RoadCellStatus = 'new' | 'change' | 'same' | 'blocked';

export interface RoadCell {
  index: number;
  axes: RoadAxes;
  status: RoadCellStatus;
}

export interface RoadDrawPlan {
  tier: DrawableRoadTier;
  cells: RoadCell[];
  cost: number;
  /** Blocks that would be built or upgraded. */
  buildCount: number;
  blockedCount: number;
  /** Junctions the road makes or passes through, by control. */
  junctions: Record<JunctionControl, number>;
  /** For a road off the grid (a diagonal): its centre line. */
  path?: { points: [number, number][] };
}

export interface PaintOptions {
  zone: ZoneKind;
  service: Exclude<ServiceKind, 'Coal'>;
}

/** The outcome of an action: a message for the player, or null when it simply happened (or did nothing). */
export type EditResult = string | null;

export class CityEditor {
  constructor(
    private readonly map: CityMap,
    private readonly treasury: Treasury,
    private readonly lotPlanner: LotPlanner,
    private readonly exitPlanner: ExitPlanner,
    private readonly freeways: FreewayNetwork,
    private readonly random: RandomSource,
    /** Told about every block the player changes, so the simulation keeps that part of the region active. */
    private readonly noteEdit: (index: number) => void = () => undefined,
  ) {}

  /** Apply a painting tool to one block (clicks and drags call this per block). */
  paint(index: number, tool: PaintTool, options: PaintOptions): EditResult {
    const tile = this.map.tile(index);
    switch (tool) {
      case 'zone':
        if (tile.kind === 'grass' || (isZone(tile.kind) && tile.kind !== options.zone)) return this.replace(index, options.zone, 0);
        return null;
      case 'park':
        return tile.kind === 'grass' ? this.replace(index, 'park', PARK_COST) : null;
      case 'service':
        return tile.kind === 'grass' ? this.replace(index, options.service, SERVICE_COSTS[options.service]) : null;
      case 'bulldoze':
        return this.bulldoze(index);
    }
  }

  private bulldoze(index: number): EditResult {
    const tile = this.map.tile(index);
    const paths = this.map.paths.at(index);
    if (paths.length && !tile.roadAxes.x && !tile.roadAxes.z) {
      if (!this.treasury.spend(BULLDOZE_COST)) return NOT_ENOUGH_MONEY;
      this.noteEdit(index);
      for (const path of paths) this.removePath(path);
      return null;
    }
    if (tile.kind === 'elevated' && tile.freewayRouteId !== null) return 'Remove freeways in the freeway planner.';
    if (tile.isRoad && tile.freewayRouteId !== null && !tile.elevated) {
      // A street under a planned freeway: the ground stays claimed, and the route redoes its exits.
      const result = this.replace(index, 'elevated', BULLDOZE_COST, { keepStructures: true });
      this.freeways.refreshRoutesTouching([index]);
      return result;
    }
    if (tile.isRoad && tile.elevated) return this.replace(index, 'elevated', BULLDOZE_COST, { keepStructures: true });
    const ramp = tile.ramp;
    if (ramp) {
      if (!this.treasury.spend(BULLDOZE_COST)) return NOT_ENOUGH_MONEY;
      this.noteEdit(index);
      this.exitPlanner.removeExit(ramp.exitId);
      return null;
    }
    if (tile.kind !== 'grass') return this.replace(index, 'grass', BULLDOZE_COST);
    return null;
  }

  /** Swap a block for a fresh one of another kind, paying for it. */
  private replace(index: number, kind: TileKind, cost: number, options: { keepStructures?: boolean } = {}): EditResult {
    if (!this.treasury.spend(cost)) return NOT_ENOUGH_MONEY;
    const previous = this.map.tile(index);
    if (previous.lot) this.lotPlanner.removeLot(previous.lot);
    this.noteEdit(index);
    const replacement = new TileRecord(kind, this.random.next());
    if (options.keepStructures) {
      replacement.elevated = previous.elevated;
      replacement.freewayRouteId = previous.freewayRouteId;
    }
    this.map.setTile(index, replacement);
    // Neighbouring roads and decks redraw their curbs and joins.
    if (kind === 'road' || previous.isRoad || previous.elevated) this.map.markChangedAround(index);
    return null;
  }

  /* ---------- road drawing ---------- */

  /**
   * The blocks a drag from `startIndex` towards `endIndex` covers: one straight road, along
   * whichever direction the drag went further. (A corner is two strokes.) Wide roads centre on the
   * line drawn: a boulevard on its middle block, an avenue on the edge between its two blocks, on
   * the side of the start block's centre given by `avenueSide` (-1: the side with smaller
   * coordinates, +1: the other).
   *
   * Two snaps make joins come out right:
   * - A stroke that starts or ends on the last blocks of a road of the same size running the other
   *   way lines up with that road's lanes, so the two meet in a corner square drawn as a bend.
   * - A stroke that ends (or starts) on an avenue or boulevard it crosses carries on across its full
   *   width, so the junction joins every lane.
   */
  roadCells(startIndex: number, endIndex: number, tier: DrawableRoadTier, avenueSide: -1 | 1 = 1): Omit<RoadCell, 'status'>[] {
    const columnSteps = columnOf(endIndex) - columnOf(startIndex);
    const rowSteps = rowOf(endIndex) - rowOf(startIndex);
    const axis: Axis = Math.abs(columnSteps) >= Math.abs(rowSteps) ? 'x' : 'z';
    const across: Axis = axis === 'x' ? 'z' : 'x';
    const alongOf = (index: number) => (axis === 'x' ? columnOf(index) : rowOf(index));
    const acrossOf = (index: number) => (axis === 'x' ? rowOf(index) : columnOf(index));
    const blockAt = (along: number, acrossPosition: number) => (axis === 'x' ? this.map.tileAt(along, acrossPosition) : this.map.tileAt(acrossPosition, along));
    const width = ROAD_TIERS[tier].widthInBlocks;
    const offsets = width === 2 && avenueSide < 0 ? [-1, 0] : laneOffsets(tier);

    let direction = Math.sign(axis === 'x' ? columnSteps : rowSteps) || 1;
    let acrossPositions = offsets.map((offset) => acrossOf(startIndex) + offset);
    let alongFrom = alongOf(startIndex);
    let alongTo = alongOf(endIndex);

    const startSnap = this.cornerSquareAt(startIndex, axis, tier);
    const endSnap = startSnap ? null : this.cornerSquareAt(endIndex, axis, tier);
    if (startSnap) {
      acrossPositions = startSnap.acrossPositions;
      // Begin at the square's far side, so the stroke covers the whole square on its way out.
      if (alongTo === alongFrom) direction = startSnap.outward;
      alongFrom = direction > 0 ? startSnap.alongFirst : startSnap.alongLast;
      alongTo = direction > 0 ? Math.max(alongTo, startSnap.alongLast) : Math.min(alongTo, startSnap.alongFirst);
    } else if (endSnap) {
      acrossPositions = endSnap.acrossPositions;
      alongTo = direction > 0 ? endSnap.alongLast : endSnap.alongFirst;
    }

    // Carry on across avenues and boulevards the stroke ends (or starts) on.
    const centreAcross = acrossPositions[Math.floor(acrossPositions.length / 2)] ?? acrossOf(startIndex);
    const crossingRoadAt = (along: number) => {
      const tile = blockAt(along, centreAcross);
      const crossing = tile?.isRoad ? tile.roadAxes[across] : undefined;
      return crossing && crossing.width > 1 ? crossing : undefined;
    };
    for (const end of ['to', 'from'] as const) {
      const outward = end === 'to' ? direction : -direction;
      for (let extra = 0; extra < 2; extra++) {
        const here = end === 'to' ? alongTo : alongFrom;
        const crossing = crossingRoadAt(here);
        const beyond = crossingRoadAt(here + outward);
        if (!crossing || !beyond || beyond.tier !== crossing.tier) break;
        if (end === 'to') alongTo += outward;
        else alongFrom += outward;
      }
    }

    const cells: Omit<RoadCell, 'status'>[] = [];
    for (let along = alongFrom; direction > 0 ? along <= alongTo : along >= alongTo; along += direction) {
      acrossPositions.forEach((acrossPosition, lane) => {
        const column = axis === 'x' ? along : acrossPosition;
        const row = axis === 'x' ? acrossPosition : along;
        if (!isInsideGrid(column, row)) return;
        cells.push({ index: indexAt(column, row), axes: { [axis]: { tier, lane, width } } });
      });
    }
    return cells.slice(0, MAXIMUM_DRAWN_BLOCKS);
  }

  /**
   * If `index` lies on the last blocks of a road of `tier` running across a stroke along `axis`,
   * the corner square a stroke should fill to turn that road's end into a bend: the positions across
   * the stroke it should cover, and the square's extent along it. Null when it isn't such a block.
   */
  private cornerSquareAt(index: number, axis: Axis, tier: DrawableRoadTier): { acrossPositions: number[]; alongFirst: number; alongLast: number; outward: number } | null {
    const tile = this.map.tile(index);
    const roadAxis: Axis = axis === 'x' ? 'z' : 'x';
    const road = tile.isRoad ? tile.roadAxes[roadAxis] : undefined;
    if (!road || road.tier !== tier || tile.roadAxes[axis]) return null;
    const width = road.width;
    // Along the existing road (its axis), find how far it runs each way from here.
    const column = columnOf(index);
    const row = rowOf(index);
    const sameRoadAt = (step: number) => {
      const next = roadAxis === 'x' ? this.map.tileAt(column + step, row) : this.map.tileAt(column, row + step);
      const nextRoad = next?.isRoad ? next.roadAxes[roadAxis] : undefined;
      return nextRoad?.tier === tier && nextRoad.lane === road.lane && !next?.roadAxes[axis];
    };
    let towardsPlus = 0;
    while (towardsPlus < width && sameRoadAt(towardsPlus + 1)) towardsPlus++;
    let towardsMinus = 0;
    while (towardsMinus < width && sameRoadAt(-(towardsMinus + 1))) towardsMinus++;
    // A dead end within the road's width of here (the nearer one, if both ends are that close).
    const plusEnds = towardsPlus < width;
    const minusEnds = towardsMinus < width;
    const endSide = plusEnds && (!minusEnds || towardsPlus <= towardsMinus) ? 1 : minusEnds ? -1 : 0;
    if (endSide === 0) return null;
    const distanceToEnd = endSide > 0 ? towardsPlus : towardsMinus;
    const ownPosition = roadAxis === 'x' ? column : row;
    const endPosition = ownPosition + endSide * distanceToEnd;
    const beyondColumn = roadAxis === 'x' ? endPosition + endSide : column;
    const beyondRow = roadAxis === 'x' ? row : endPosition + endSide;
    if (this.map.tileAt(beyondColumn, beyondRow)?.isRoad) return null;

    // The square: the existing road's last `width` positions along it, by its lanes across it.
    const acrossPositions = Array.from({ length: width }, (_unused, step) => endPosition - endSide * (width - 1 - step)).sort((first, second) => first - second);
    const laneOrigin = (roadAxis === 'x' ? row : column) - road.lane;
    // The stroke leaves the square away from the existing road; with no drag yet, either way is fine.
    return { acrossPositions, alongFirst: laneOrigin, alongLast: laneOrigin + width - 1, outward: 1 };
  }

  roadCellStatus(cell: Omit<RoadCell, 'status'>): RoadCellStatus {
    const tile = this.map.tile(cell.index);
    if (tile.ramp) return 'blocked';
    if (tile.isRoad) {
      const unchanged = (Object.keys(cell.axes) as Axis[]).every((axis) => {
        const existing = tile.roadAxes[axis];
        const wanted = cell.axes[axis];
        return existing?.tier === wanted?.tier && existing?.lane === wanted?.lane;
      });
      return unchanged ? 'same' : 'change';
    }
    if (tile.kind === 'grass' || tile.kind === 'elevated' || (isZone(tile.kind) && !tile.lot)) return 'new';
    return 'blocked';
  }

  planRoad(startIndex: number, endIndex: number, tier: DrawableRoadTier, avenueSide: -1 | 1 = 1): RoadDrawPlan {
    const diagonal = this.diagonalPoints(startIndex, endIndex);
    if (diagonal) return this.planPath(diagonal, tier);
    const cells = this.roadCells(startIndex, endIndex, tier, avenueSide).map((cell) => ({ ...cell, status: this.roadCellStatus(cell) }));
    let buildCount = 0;
    let blockedCount = 0;
    for (const cell of cells) {
      if (cell.status === 'blocked') blockedCount++;
      else if (cell.status !== 'same') buildCount++;
    }
    return { tier, cells, cost: buildCount * ROAD_TIERS[tier].costPerBlock, buildCount, blockedCount, junctions: this.junctionsOf(cells) };
  }

  /**
   * A drag close to 45° (each way at least half the other) draws a diagonal: from the start block's
   * centre, as many blocks diagonally as the drag covered on average. Null for any other drag.
   */
  private diagonalPoints(startIndex: number, endIndex: number): [number, number][] | null {
    const columnSteps = columnOf(endIndex) - columnOf(startIndex);
    const rowSteps = rowOf(endIndex) - rowOf(startIndex);
    const shorter = Math.min(Math.abs(columnSteps), Math.abs(rowSteps));
    const longer = Math.max(Math.abs(columnSteps), Math.abs(rowSteps));
    if (shorter === 0 || shorter * 2 < longer) return null;
    const steps = Math.round((Math.abs(columnSteps) + Math.abs(rowSteps)) / 2);
    const startColumn = columnOf(startIndex) + 0.5;
    const startRow = rowOf(startIndex) + 0.5;
    return [[startColumn, startRow], [startColumn + Math.sign(columnSteps) * steps, startRow + Math.sign(rowSteps) * steps]];
  }

  /** A road off the grid along these points: the blocks its band covers, priced per new block. */
  private planPath(points: [number, number][], tier: DrawableRoadTier): RoadDrawPlan {
    const path = new RoadPath(0, tier, points, this.map.size);
    const cells = path.footprint.slice(0, MAXIMUM_DRAWN_BLOCKS).map((index) => {
      const cell = { index, axes: {} };
      return { ...cell, status: this.roadCellStatus(cell) };
    });
    let buildCount = 0;
    let blockedCount = 0;
    for (const cell of cells) {
      if (cell.status === 'blocked') blockedCount++;
      else if (cell.status !== 'same') buildCount++;
    }
    return {
      tier, cells, cost: buildCount * ROAD_TIERS[tier].costPerBlock, buildCount, blockedCount,
      junctions: { open: 0, stop: 0, signals: 0 }, path: { points },
    };
  }

  /**
   * The junctions the road would make or pass through, by how they'd be controlled. Junction
   * blocks that touch count as one junction (an avenue crossing a boulevard covers 2 × 3 blocks).
   */
  private junctionsOf(cells: readonly RoadCell[]): Record<JunctionControl, number> {
    const counts: Record<JunctionControl, number> = { open: 0, stop: 0, signals: 0 };
    // The roads as they would be with this one built.
    const planned = new Map<number, RoadAxes>();
    for (const cell of cells) {
      if (cell.status === 'blocked') continue;
      const existing = this.map.tile(cell.index).isRoad ? this.map.tile(cell.index).roadAxes : {};
      planned.set(cell.index, { ...existing, ...cell.axes });
    }
    const lookup: RoadLookup = (column, row) => {
      if (!isInsideGrid(column, row)) return undefined;
      const index = indexAt(column, row);
      const tile = this.map.tile(index);
      return planned.get(index) ?? (tile.isRoad ? tile.roadAxes : undefined);
    };
    const counted = new Set<number>();
    for (const [index, roads] of planned) {
      if (counted.has(index) || !roads.x || !roads.z) continue;
      const shape = junctionShapeAt(lookup, columnOf(index), rowOf(index));
      if (!shape) continue;
      for (const [column, row] of shape.blocks) counted.add(indexAt(column, row));
      if (!shape.bend) counts[junctionControl(roads.x.tier, roads.z.tier)]++;
    }
    return counts;
  }

  buildRoad(plan: RoadDrawPlan): EditResult {
    if (plan.blockedCount) {
      const underRamp = plan.cells.some((cell) => cell.status === 'blocked' && this.map.tile(cell.index).elevated);
      return underRamp ? 'Ramps are too low to drive under.' : 'Buildings are in the way. Bulldoze them first.';
    }
    if (!plan.buildCount) return null;
    if (!this.treasury.spend(plan.cost)) return NOT_ENOUGH_MONEY;
    if (plan.path) return this.buildPath(plan, plan.path.points);

    const touched: number[] = [];
    for (const cell of plan.cells) {
      if (cell.status === 'same') continue;
      let tile = this.map.tile(cell.index);
      if (!tile.isRoad) {
        // Keep the live block setTile returns: changes to a detached record wouldn't reach the map.
        tile = this.map.setTile(cell.index, tile.convertTo('road', this.random.next()));
      }
      tile.roadAxes = { ...tile.roadAxes, ...cell.axes };
      this.map.markChangedAround(cell.index);
      this.noteEdit(cell.index);
      touched.push(cell.index);
    }
    this.freeways.refreshRoutesTouching(touched);
    return null;
  }

  /** Lay a road off the grid: its blocks become road (keeping any grid road already there). */
  private buildPath(plan: RoadDrawPlan, points: readonly (readonly [number, number])[]): EditResult {
    const path = new RoadPath(this.map.paths.takeId(), plan.tier, points, this.map.size);
    for (const cell of plan.cells) {
      if (cell.status === 'new') this.map.setTile(cell.index, this.map.tile(cell.index).convertTo('road', this.random.next()));
      this.map.markChangedAround(cell.index);
      this.noteEdit(cell.index);
    }
    this.map.paths.add(path);
    return null;
  }

  /** Take away a road off the grid; blocks only it covered go back to grass. */
  private removePath(path: RoadPath): void {
    this.map.paths.remove(path);
    for (const index of path.footprint) {
      const tile = this.map.tile(index);
      const onlyThisPath = tile.isRoad && !tile.roadAxes.x && !tile.roadAxes.z && this.map.paths.at(index).length === 0;
      if (onlyThisPath) this.map.setTile(index, new TileRecord('grass', tile.seed));
      this.map.markChangedAround(index);
    }
  }

  /* ---------- exits ---------- */

  planExit(index: number): ExitPlan | { error: string; cells: RampCell[] } {
    return this.exitPlanner.planExitAt(index, this.freeways);
  }

  buildExit(plan: ExitPlan | { error: string; cells: RampCell[] }): EditResult {
    if (plan.error || !('ramps' in plan)) return plan.error || null;
    if (!this.treasury.spend(EXIT_COST)) return NOT_ENOUGH_MONEY;
    for (const cell of plan.cells) this.noteEdit(cell.index);
    this.exitPlanner.buildExit(plan);
    return null;
  }
}
