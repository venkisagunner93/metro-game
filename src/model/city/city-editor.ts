/* What the player's tools do to the map. Every action checks the treasury and reports
   a message instead of building when it can't go ahead. */

import type { CityMap } from '../map/city-map';
import { EXIT_COST, type ExitPlan, type ExitPlanner, type RampCell } from '../freeways/exit-planner';
import type { FreewayNetwork } from '../freeways/freeway-network';
import { EDGE_NEIGHBOR_OFFSETS, columnOf, indexAt, isInsideGrid, rowOf, type Axis } from '../map/grid';
import { junctionControl, type JunctionControl } from '../roads/junction-rules';
import type { FrontagePlanner } from '../roads/frontage-planner';
import type { RoadNetwork } from '../roads/road-network';
import { CURVE_RADIUS, RoadPath } from '../roads/road-path';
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
/** Blocks of a grid road's end a 45° curve takes over, by road size (room for the curve's radius). */
/** A stretch ending inside another road's band, or within this many steps of it, joins it at its centre line. */
const JOIN_REACH = 1;
/** Meetings closer than this to a stretch's start are the road it leaves, not one it joins. */
const JOIN_MINIMUM = 0.75;
/** The most blocks one fill zones, so a slip on a huge area stays small. */
const FILL_LIMIT = 4096;
const TAKEN_FOR_CURVE: Readonly<Record<DrawableRoadTier, number>> = { small: 2, medium: 3, large: 4 };

/**
 * A stroke from `from` towards `to`, snapped to the nearest of the eight directions: the direction
 * (each part −1, 0 or 1) and how many blocks it runs. Null when it doesn't go anywhere.
 */
function snappedStroke(from: readonly [number, number], to: readonly [number, number], directions: 4 | 8 = 8): { direction: [number, number]; steps: number } | null {
  const columnDelta = to[0] - from[0];
  const rowDelta = to[1] - from[1];
  if (Math.hypot(columnDelta, rowDelta) < 0.75) return null;
  // The nearest of the eight directions, or of the four along the grid.
  const turn = (2 * Math.PI) / directions;
  const nearest = Math.round(Math.atan2(rowDelta, columnDelta) / turn);
  const direction: [number, number] = [Math.round(Math.cos(nearest * turn)), Math.round(Math.sin(nearest * turn))];
  const diagonal = direction[0] !== 0 && direction[1] !== 0;
  const steps = diagonal ? Math.round((Math.abs(columnDelta) + Math.abs(rowDelta)) / 2) : Math.round(Math.max(Math.abs(columnDelta), Math.abs(rowDelta)));
  return steps > 0 ? { direction, steps } : null;
}

/** Centre lines of planned roads, for previews. */
const RoadEditorLines = {
  /**
   * A stretch's plan and where it really ends: a curve continuing a road ends where its path ends
   * (it starts from the road's end edge, not the point clicked), so the next stretch joins it.
   */
  withActualEnd(plan: RoadDrawPlan, planned: [number, number]): { plan: RoadDrawPlan; end: [number, number] } {
    const pathEnd = plan.path?.points[plan.path.points.length - 1];
    return { plan, end: pathEnd ? [pathEnd[0], pathEnd[1]] : planned };
  },
  /** A straight stroke's centre line: along its blocks from first edge to last, through the middle of its lanes. */
  gridCentreLine(cells: readonly { index: number; axes: RoadAxes }[]): [number, number][] {
    const first = cells[0];
    if (!first) return [];
    const axis: Axis = first.axes.x ? 'x' : 'z';
    const alongs = cells.map((cell) => (axis === 'x' ? columnOf(cell.index) : rowOf(cell.index)));
    const acrosses = cells.map((cell) => (axis === 'x' ? rowOf(cell.index) : columnOf(cell.index)));
    const from = Math.min(...alongs);
    const to = Math.max(...alongs) + 1;
    const across = (Math.min(...acrosses) + Math.max(...acrosses) + 1) / 2;
    return axis === 'x' ? [[from, across], [to, across]] : [[across, from], [across, to]];
  },
};

/** Whether going `outgoing` after `incoming` turns by 90° or less (straight on counts). */
function turnsAtMostRightAngle(incoming: readonly [number, number], outgoing: readonly [number, number]): boolean {
  return incoming[0] * outgoing[0] + incoming[1] * outgoing[1] >= -1e-6 * Math.hypot(incoming[0], incoming[1]);
}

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
  /** The road's centre line in blocks (curves already rounded), for drawing previews. */
  centreLine: [number, number][];
  /**
   * For a road off the grid (a diagonal, or a curve from a road's end): its centre line, the path it
   * extends (if any), and grid blocks it takes over.
   */
  path?: { points: [number, number][]; replaces?: number; clearsGridBlocks?: number[] };
}

export interface PaintOptions {
  zone: ZoneKind;
  service: Exclude<ServiceKind, 'Coal'>;
}

/** The outcome of an action: a message for the player, or null when it simply happened (or did nothing). */
export type EditResult = string | null;

export class CityEditor {
  /**
   * Whether roads may run diagonally and turn with curves. Off: roads are straight along the grid
   * and meet at right angles (curves and diagonals are for freeways only). The code for angled
   * roads stays, for roads already built that way and for turning this back on.
   */
  allowAngledRoads = false;

  constructor(
    private readonly map: CityMap,
    private readonly treasury: Treasury,
    private readonly lotPlanner: LotPlanner,
    private readonly exitPlanner: ExitPlanner,
    private readonly freeways: FreewayNetwork,
    private readonly roads: RoadNetwork,
    private readonly frontage: FrontagePlanner,
    private readonly random: RandomSource,
    /** Told about every block the player changes, so the simulation keeps that part of the region active. */
    private readonly noteEdit: (index: number) => void = () => undefined,
  ) {}

  /** Apply a painting tool to one block (clicks and drags call this per block). */
  /**
   * Use a tool at a point on the ground (in blocks). Beside a road off the grid that's the zoning
   * cell there (zones and bulldozing act on it; parks and services need a plain block); anywhere
   * else, the block under the point.
   */
  paintAt(column: number, row: number, tool: PaintTool, options: PaintOptions): EditResult {
    const cell = this.map.frontage.cellAt(column, row);
    if (!cell) {
      if (!isInsideGrid(Math.floor(column), Math.floor(row))) return null;
      const index = indexAt(Math.floor(column), Math.floor(row));
      // Bulldozing anywhere on a road off the grid's band takes the road, even over a block it only clips.
      const road = tool === 'bulldoze' && !this.map.tile(index).isRoad ? this.map.paths.at(index).find((path) => path.covers(column, row)) : undefined;
      if (road) {
        if (!this.treasury.spend(BULLDOZE_COST)) return NOT_ENOUGH_MONEY;
        this.noteEdit(index);
        this.removePath(road);
        return null;
      }
      return this.paint(index, tool, options);
    }
    const tile = this.map.tile(cell.tile);
    if (tool === 'zone') return tile.kind === 'grass' || (isZone(tile.kind) && tile.kind !== options.zone) ? this.replace(cell.tile, options.zone, 0) : null;
    if (tool === 'bulldoze') return isZone(tile.kind) ? this.bulldoze(cell.tile) : null;
    return null;
  }

  /**
   * Zone the whole area around a block at once, like a flood fill: every block joined to it edge
   * to edge that is the same kind of land (open grass, or empty land of one zone) and can be zoned.
   * Roads, buildings and other kinds of land stop it. Returns how many blocks it zoned.
   */
  fillZone(index: number, zone: ZoneKind): number {
    const kind = this.map.tile(index).kind;
    if ((kind !== 'grass' && !isZone(kind)) || kind === zone || this.map.tile(index).lot || !this.canZone(index)) return 0;
    const filled = new Set<number>([index]);
    const waiting = [index];
    while (waiting.length > 0 && filled.size < FILL_LIMIT) {
      const here = waiting.pop() as number;
      for (const [columnStep, rowStep] of EDGE_NEIGHBOR_OFFSETS) {
        const column = columnOf(here) + columnStep;
        const row = rowOf(here) + rowStep;
        if (!isInsideGrid(column, row)) continue;
        const next = indexAt(column, row);
        if (filled.has(next)) continue;
        const tile = this.map.tile(next);
        if (tile.kind !== kind || tile.lot || !this.canZone(next)) continue;
        filled.add(next);
        waiting.push(next);
      }
    }
    for (const block of filled) this.replace(block, zone, 0);
    return filled.size;
  }

  paint(index: number, tool: PaintTool, options: PaintOptions): EditResult {
    const tile = this.map.tile(index);
    switch (tool) {
      case 'zone':
        // Zones keep to the roads: only land close enough to one for a building to reach it.
        if (!this.canZone(index)) return null;
        if (tile.kind === 'grass' || (isZone(tile.kind) && tile.kind !== options.zone)) return this.replace(index, options.zone, 0);
        return null;
      case 'park':
        return tile.kind === 'grass' && !this.usedByCells(index) ? this.replace(index, 'park', PARK_COST) : null;
      case 'service':
        return tile.kind === 'grass' && !this.usedByCells(index) ? this.replace(index, options.service, SERVICE_COSTS[options.service]) : null;
      case 'bulldoze':
        return this.bulldoze(index);
    }
  }

  /**
   * Whether a block can be zoned as a block: within a grid road's reach, and not land that zoning
   * cells beside a road off the grid use (those are zoned through paintAt).
   */
  canZone(index: number): boolean {
    return this.roads.zoneReachAt(index) !== null && !this.usedByCells(index);
  }

  /** Whether a point on the ground (in blocks) can be zoned: a zoning cell, or a block that can be. */
  canZoneAt(column: number, row: number): boolean {
    if (this.map.frontage.cellAt(column, row)) return true;
    return isInsideGrid(Math.floor(column), Math.floor(row)) && this.canZone(indexAt(Math.floor(column), Math.floor(row)));
  }

  /** Land that zoning cells beside a road off the grid use: a cell's backing block, or under a cell's middle. */
  private usedByCells(index: number): boolean {
    return this.map.frontage.cellOfTile(index) !== undefined || this.map.frontage.cellsOverBlock(index).length > 0;
  }

  private bulldoze(index: number): EditResult {
    const tile = this.map.tile(index);
    const paths = this.map.paths.at(index);
    if (paths.length && tile.isRoad && !tile.roadAxes.x && !tile.roadAxes.z) {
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
    // A road off the grid already runs this way here: it stays as it is, rather than vanish under a
    // grid road (which would lose its curbs).
    if (tile.isRoad && !tile.roadAxes.x && !tile.roadAxes.z) {
      const axis = (Object.keys(cell.axes) as Axis[])[0];
      const paths = this.map.paths.at(cell.index);
      if (axis && paths.length > 0 && paths.every((path) => !path.crossesGridRoadAt(cell.index, axis))) return 'same';
    }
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

  /**
   * The nearest point to `point` (in blocks) where a road of `tier` can have its centre line: a
   * block's centre for roads and boulevards (an odd number of blocks wide), a block's corner for
   * avenues (two blocks wide, the centre line between them).
   */
  static snapToCentreLine(point: readonly [number, number], tier: DrawableRoadTier): [number, number] {
    if (ROAD_TIERS[tier].widthInBlocks % 2 === 0) return [Math.round(point[0]), Math.round(point[1])];
    return [Math.floor(point[0]) + 0.5, Math.floor(point[1]) + 0.5];
  }

  /**
   * One stretch of road whose centre line starts at `from` (already on the centre-line grid) and
   * heads towards `toward`, along the nearest of the eight directions, for as many whole blocks as
   * the pointer went: the plan, and where the stretch ends (the next stretch starts there). Null
   * when `toward` is too close to `from` to go anywhere.
   */
  planStretch(from: readonly [number, number], toward: readonly [number, number], tier: DrawableRoadTier): { plan: RoadDrawPlan; end: [number, number] } | null {
    const continued = this.allowAngledRoads ? this.stretchFromRoadEnd(from, toward, tier) : undefined;
    if (continued !== undefined) return continued;
    const pointed = snappedStroke(from, toward, this.allowAngledRoads ? 8 : 4);
    if (!pointed) return null;
    // Ending close to another road, the stretch joins it: its end moves onto that road's centre line.
    const joinAt = this.joinOntoRoad(from, pointed.direction, pointed.steps);
    const [columnStep, rowStep] = pointed.direction;
    const diagonalStroke = columnStep !== 0 && rowStep !== 0;
    const stroke = { direction: pointed.direction, steps: joinAt === null ? pointed.steps : diagonalStroke ? joinAt : this.stepsReaching(from, pointed.direction, joinAt, tier) };
    const end: [number, number] = [from[0] + columnStep * stroke.steps, from[1] + rowStep * stroke.steps];
    const blockAt = (column: number, row: number) => indexAt(Math.max(0, Math.min(this.map.size - 1, Math.floor(column))), Math.max(0, Math.min(this.map.size - 1, Math.floor(row))));
    if (columnStep !== 0 && rowStep !== 0) {
      // A diagonal: its blocks are the ones just inside each end, and its centre line is exact.
      const startIndex = blockAt(from[0] + columnStep * 0.01, from[1] + rowStep * 0.01);
      const endIndex = blockAt(end[0] - columnStep * 0.01, end[1] - rowStep * 0.01);
      return RoadEditorLines.withActualEnd(this.planRoad(startIndex, endIndex, tier, 1, [[from[0], from[1]], end], false), end);
    }
    const alongX = columnStep !== 0;
    const direction = alongX ? columnStep : rowStep;
    const along = alongX ? from[0] : from[1];
    const across = alongX ? from[1] : from[0];
    let firstAlong: number;
    let lastAlong: number;
    let acrossBlock: number;
    if (ROAD_TIERS[tier].widthInBlocks % 2 === 0) {
      // An avenue runs from a corner: the blocks between the ends, with lanes either side of `across`.
      firstAlong = direction > 0 ? along : along - 1;
      lastAlong = direction > 0 ? along + stroke.steps - 1 : along - stroke.steps;
      acrossBlock = across;
    } else {
      firstAlong = Math.floor(along);
      lastAlong = Math.floor(along) + direction * stroke.steps;
      acrossBlock = Math.floor(across);
    }
    const blockOf = (along: number, acrossPosition: number) => (alongX ? blockAt(along, acrossPosition) : blockAt(acrossPosition, along));
    let startIndex = blockOf(firstAlong, acrossBlock);
    // An avenue turning a corner from another's end starts on a block corner at that end's edge, with
    // only the block on one side of it part of the old road: start there, so the two line up in a
    // square corner (see roadCells).
    const strokeAxis: Axis = alongX ? 'x' : 'z';
    if (ROAD_TIERS[tier].widthInBlocks % 2 === 0 && !this.cornerSquareAt(startIndex, strokeAxis, tier)) {
      const beside = blockOf(firstAlong, acrossBlock - 1);
      if (this.cornerSquareAt(beside, strokeAxis, tier)) startIndex = beside;
    }
    const endIndex = alongX ? blockAt(lastAlong, acrossBlock) : blockAt(acrossBlock, lastAlong);
    return RoadEditorLines.withActualEnd(this.planRoad(startIndex, endIndex, tier, ROAD_TIERS[tier].widthInBlocks === 2 ? -1 : 1, undefined, false), end);
  }

  /**
   * Where a stroke from `from` along `direction`, meant to run `steps`, would meet another road's
   * centre line, when it ends inside that road's band or within JOIN_REACH steps of it, measured in steps along the stroke (the nearest
   * such meeting to the end), or null when it doesn't end near another road. Roads it runs along
   * don't count, nor anything right at its start (where it leaves the road it came from).
   */
  private joinOntoRoad(from: readonly [number, number], direction: readonly [number, number], steps: number): number | null {
    let best: number | null = null;
    // `halfBand`: how far the other road's band reaches either side of its centre line, in steps along the stroke.
    const consider = (meet: number, halfBand: number) => {
      if (meet < JOIN_MINIMUM || Math.abs(meet - steps) > JOIN_REACH + halfBand) return;
      if (best === null || Math.abs(meet - steps) < Math.abs(best - steps)) best = meet;
    };
    const seenPaths = new Set<number>();
    for (let along = JOIN_MINIMUM; along <= steps + JOIN_REACH + 2; along += 0.1) {
      const column = Math.floor(from[0] + direction[0] * along);
      const row = Math.floor(from[1] + direction[1] * along);
      const tile = this.map.tileAt(column, row);
      if (!tile?.isRoad) continue;
      // Grid roads: their centre line across the stroke.
      for (const axis of ['x', 'z'] as const) {
        const road = tile.roadAxes[axis];
        const acrossStep = axis === 'x' ? direction[1] : direction[0];
        if (!road || road.tier === 'highway' || acrossStep === 0) continue;
        const laneOrigin = (axis === 'x' ? row : column) - road.lane;
        const centre = laneOrigin + road.width / 2;
        consider((centre - (axis === 'x' ? from[1] : from[0])) / acrossStep, road.width / 2);
      }
      // Roads off the grid: where the stroke's line crosses their centre line.
      for (const path of this.map.paths.at(indexAt(column, row))) {
        if (seenPaths.has(path.id)) continue;
        seenPaths.add(path.id);
        for (let sample = 0; sample < path.lastSample; sample++) {
          const [startColumn, startRow] = path.samples[sample] ?? [0, 0];
          const [endColumn, endRow] = path.samples[sample + 1] ?? [0, 0];
          const segmentColumn = endColumn - startColumn;
          const segmentRow = endRow - startRow;
          const denominator = direction[0] * segmentRow - direction[1] * segmentColumn;
          if (Math.abs(denominator) < 1e-9) continue;
          const offsetColumn = startColumn - from[0];
          const offsetRow = startRow - from[1];
          const meet = (offsetColumn * segmentRow - offsetRow * segmentColumn) / denominator;
          const onSegment = (offsetColumn * direction[1] - offsetRow * direction[0]) / denominator;
          if (onSegment >= 0 && onSegment <= 1) consider(meet, (path.width / 2) * Math.SQRT2);
        }
      }
    }
    return best;
  }

  /**
   * Whole blocks for a straight grid stroke to reach a point `meet` steps along it: so its last
   * block holds that point (for a road or boulevard, centred in blocks), or runs up to it (an avenue,
   * between block corners).
   */
  private stepsReaching(from: readonly [number, number], direction: readonly [number, number], meet: number, tier: DrawableRoadTier): number {
    if (ROAD_TIERS[tier].widthInBlocks % 2 === 0) return Math.max(1, Math.ceil(meet - 1e-6));
    const alongX = direction[0] !== 0;
    const start = alongX ? from[0] : from[1];
    const step = alongX ? direction[0] : direction[1];
    return Math.max(1, Math.abs(Math.floor(start + step * meet) - Math.floor(start)));
  }

  /**
   * A stretch starting where a road of the same size ends (found by position, so avenues, whose
   * centre line runs along block corners, are found too), turning 45° or 90° from it: the road is
   * continued with a curve. From a path's end the path is extended (also straight on); from a grid
   * road's end the curve takes over the road's last few blocks. Undefined when `from` isn't at such
   * an end (or a grid road carries straight on, which an ordinary stretch does); null when the
   * pointer is too close to go anywhere.
   */
  private stretchFromRoadEnd(from: readonly [number, number], toward: readonly [number, number], tier: DrawableRoadTier): { plan: RoadDrawPlan; end: [number, number] } | null | undefined {
    const near = (point: readonly [number, number], reach: number) => Math.hypot(point[0] - from[0], point[1] - from[1]) <= reach;
    const nearbyBlocks: number[] = [];
    for (let rowOffset = -1; rowOffset <= 1; rowOffset++) {
      for (let columnOffset = -1; columnOffset <= 1; columnOffset++) {
        const column = Math.floor(from[0]) + columnOffset;
        const row = Math.floor(from[1]) + rowOffset;
        if (isInsideGrid(column, row)) nearbyBlocks.push(indexAt(column, row));
      }
    }

    // A path of this size ending here.
    const paths = new Map<number, RoadPath>();
    for (const index of nearbyBlocks) for (const path of this.map.paths.at(index)) if (path.tier === tier) paths.set(path.id, path);
    for (const path of paths.values()) {
      const first = path.points[0];
      const last = path.points[path.points.length - 1];
      if (!first || !last) continue;
      const atLast = near(last, 0.6);
      if (!atLast && !near(first, 0.6)) continue;
      const oriented = (atLast ? [...path.points] : [...path.points].reverse()).map(([column, row]) => [column, row] as [number, number]);
      const end = oriented[oriented.length - 1] as [number, number];
      const before = oriented[oriented.length - 2] as [number, number];
      const stroke = snappedStroke(end, toward);
      if (!stroke) return null;
      if (!turnsAtMostRightAngle([end[0] - before[0], end[1] - before[1]], stroke.direction)) continue;
      const newEnd: [number, number] = [end[0] + stroke.direction[0] * stroke.steps, end[1] + stroke.direction[1] * stroke.steps];
      return { plan: this.planPath([...oriented, newEnd], tier, { replaces: path.id }), end: newEnd };
    }

    // A grid road of this size ending here, which the stretch turns away from.
    for (const index of nearbyBlocks) {
      const end = this.gridRoadEnd(index, tier, 1);
      if (!end || !near(end.corner, 0.75)) continue;
      const stroke = snappedStroke(end.corner, toward);
      if (!stroke) return null;
      const roadDirection: [number, number] = end.axis === 'x' ? [end.side, 0] : [0, end.side];
      if (stroke.direction[0] === roadDirection[0] && stroke.direction[1] === roadDirection[1]) return undefined;
      if (!turnsAtMostRightAngle(roadDirection, stroke.direction)) continue;
      // Take over enough of the road for a full curve: twice the curve's tangent length.
      const turn = Math.acos(Math.max(-1, Math.min(1, (roadDirection[0] * stroke.direction[0] + roadDirection[1] * stroke.direction[1]) / Math.hypot(stroke.direction[0], stroke.direction[1]))));
      const wanted = Math.max(1, Math.ceil(2 * CURVE_RADIUS[tier] * Math.tan(turn / 2)));
      const curve = this.gridRoadEnd(index, tier, wanted);
      if (!curve) continue;
      const newEnd: [number, number] = [curve.corner[0] + stroke.direction[0] * stroke.steps, curve.corner[1] + stroke.direction[1] * stroke.steps];
      return { plan: this.planPath([curve.back, curve.corner, newEnd], tier, { clearsGridBlocks: curve.takenBlocks }), end: newEnd };
    }
    return undefined;
  }

  /**
   * @param diagonalLine for a diagonal, its exact centre line (from where the press snapped to, in
   *   blocks); by default it runs from the start block's centre.
   */
  planRoad(startIndex: number, endIndex: number, tier: DrawableRoadTier, avenueSide: -1 | 1 = 1, diagonalLine?: [[number, number], [number, number]], findContinuation = true): RoadDrawPlan {
    // A stroke that continues from a road's end turns with a curve; a stroke ending on a road's end
    // counts as starting there.
    const continued = this.allowAngledRoads && findContinuation ? this.continuation(startIndex, endIndex, tier) ?? this.continuation(endIndex, startIndex, tier) : null;
    if (continued) return this.planPath(continued.points, tier, continued);
    const diagonal = this.allowAngledRoads ? this.diagonalPoints(startIndex, endIndex) : null;
    if (diagonal) return this.planPath(diagonalLine ?? diagonal, tier);
    const cells = this.roadCells(startIndex, endIndex, tier, avenueSide).map((cell) => ({ ...cell, status: this.roadCellStatus(cell) }));
    let buildCount = 0;
    let blockedCount = 0;
    for (const cell of cells) {
      if (cell.status === 'blocked') blockedCount++;
      else if (cell.status !== 'same') buildCount++;
    }
    return { tier, cells, cost: buildCount * ROAD_TIERS[tier].costPerBlock, buildCount, blockedCount, junctions: this.junctionsOf(cells), centreLine: RoadEditorLines.gridCentreLine(cells) };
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

  /**
   * A stroke from block `from` towards `to` that continues from the end of a road of the same size
   * already there, turning by 45° or 90° (or carrying straight on), as the points of a road off the
   * grid. The corner becomes a curve. Continuing a path extends it (`replaces`); continuing a grid
   * road diagonally takes its last few blocks into the new path (`clearsGridBlocks`). Null when
   * `from` isn't at such an end.
   */
  private continuation(from: number, to: number, tier: DrawableRoadTier): { points: [number, number][]; replaces?: number; clearsGridBlocks?: number[] } | null {
    const toCentre: [number, number] = [columnOf(to) + 0.5, rowOf(to) + 0.5];

    // The end of a path of this size.
    for (const path of this.map.paths.at(from)) {
      if (path.tier !== tier) continue;
      const atFirst = path.centreBlocks[0] === from;
      const atLast = path.centreBlocks[path.centreBlocks.length - 1] === from;
      if (!atFirst && !atLast) continue;
      const oriented = atLast ? [...path.points] : [...path.points].reverse();
      const end = oriented[oriented.length - 1];
      const before = oriented[oriented.length - 2];
      if (!end || !before) continue;
      const stroke = snappedStroke(end, toCentre);
      if (!stroke || !turnsAtMostRightAngle([end[0] - before[0], end[1] - before[1]], stroke.direction)) continue;
      const newEnd: [number, number] = [end[0] + stroke.direction[0] * stroke.steps, end[1] + stroke.direction[1] * stroke.steps];
      return { points: [...oriented.map(([column, row]) => [column, row] as [number, number]), newEnd], replaces: path.id };
    }

    // The end of a grid road of this size, leaving it diagonally (a 45° turn).
    const end = this.gridRoadEnd(from, tier);
    if (!end) return null;
    const stroke = snappedStroke(end.corner, toCentre);
    if (!stroke || stroke.direction[0] === 0 || stroke.direction[1] === 0) return null;
    const forward = end.axis === 'x' ? stroke.direction[0] : stroke.direction[1];
    if (forward !== end.side) return null;
    const newEnd: [number, number] = [end.corner[0] + stroke.direction[0] * stroke.steps, end.corner[1] + stroke.direction[1] * stroke.steps];
    return { points: [end.back, end.corner, newEnd], clearsGridBlocks: end.takenBlocks };
  }

  /**
   * If `index` is near the dead end of a grid road of `tier`: where its centre line meets its end
   * edge (`corner`), a point that many blocks back along it (`back`, far enough for a full curve),
   * and the blocks in between, which a curve leaving the end takes over. Null otherwise.
   */
  private gridRoadEnd(index: number, tier: DrawableRoadTier, wantedBlocks: number = TAKEN_FOR_CURVE[tier]): { axis: Axis; side: number; corner: [number, number]; back: [number, number]; takenBlocks: number[] } | null {
    const tile = this.map.tile(index);
    if (!tile.isRoad) return null;
    const axis: Axis | null = tile.roadAxes.x && !tile.roadAxes.z ? 'x' : tile.roadAxes.z && !tile.roadAxes.x ? 'z' : null;
    const road = axis ? tile.roadAxes[axis] : undefined;
    if (!axis || !road || road.tier !== tier) return null;
    const width = road.width;
    const column = columnOf(index);
    const row = rowOf(index);
    const alongOf = (step: number): [number, number] => (axis === 'x' ? [column + step, row] : [column, row + step]);
    const plainSameRoad = (step: number) => {
      const [atColumn, atRow] = alongOf(step);
      const next = this.map.tileAt(atColumn, atRow);
      const nextRoad = next?.isRoad ? next.roadAxes[axis] : undefined;
      return nextRoad?.tier === tier && nextRoad.lane === road.lane && !next?.isJunction;
    };
    // The dead end must be within a road's width of here, with nothing beyond it.
    let side = 0;
    let distanceToEnd = 0;
    for (const direction of [1, -1]) {
      let steps = 0;
      while (steps <= width && plainSameRoad(direction * (steps + 1))) steps++;
      const [beyondColumn, beyondRow] = alongOf(direction * (steps + 1));
      if (steps <= width && !this.map.tileAt(beyondColumn, beyondRow)?.isRoad) {
        side = direction;
        distanceToEnd = steps;
        break;
      }
    }
    if (side === 0) return null;
    const ownAlong = axis === 'x' ? column : row;
    const endAlong = ownAlong + side * distanceToEnd;
    // The curve takes over the road's last blocks: as many as it wants, up to the plain road there.
    let available = 1;
    while (available < wantedBlocks && plainSameRoad(side * distanceToEnd - side * available)) available++;
    const taken = available;
    const edge = side > 0 ? endAlong + 1 : endAlong;
    const laneOrigin = (axis === 'x' ? row : column) - road.lane;
    const centreAcross = laneOrigin + width / 2;
    const point = (along: number): [number, number] => (axis === 'x' ? [along, centreAcross] : [centreAcross, along]);
    const takenBlocks: number[] = [];
    for (let step = 0; step < taken; step++) {
      for (let lane = 0; lane < width; lane++) {
        const along = endAlong - side * step;
        const acrossPosition = laneOrigin + lane;
        takenBlocks.push(axis === 'x' ? indexAt(along, acrossPosition) : indexAt(acrossPosition, along));
      }
    }
    return { axis, side, corner: point(edge), back: point(edge - side * taken), takenBlocks };
  }

  /** A road off the grid along these points: the blocks it makes road, priced per new block. */
  private planPath(points: [number, number][], tier: DrawableRoadTier, joins: { replaces?: number; clearsGridBlocks?: number[] } = {}): RoadDrawPlan {
    const path = new RoadPath(0, tier, points, this.map.size);
    const cells = path.roadBlocks.slice(0, MAXIMUM_DRAWN_BLOCKS).map((index) => {
      const cell = { index, axes: {} };
      const taken = joins.clearsGridBlocks?.includes(index) ?? false;
      return { ...cell, status: taken ? 'change' as const : this.roadCellStatus(cell) };
    });
    let buildCount = 0;
    let blockedCount = 0;
    for (const cell of cells) {
      if (cell.status === 'blocked') blockedCount++;
      else if (cell.status !== 'same') buildCount++;
    }
    return {
      tier, cells, cost: buildCount * ROAD_TIERS[tier].costPerBlock, buildCount, blockedCount,
      junctions: this.pathJunctions(path, joins.clearsGridBlocks ?? []), path: { points, ...joins },
      centreLine: path.samples.map(([column, row]) => [column, row] as [number, number]),
    };
  }

  /** Junctions a road off the grid would make: each run of grid road its centre line crosses. */
  private pathJunctions(path: RoadPath, takenBlocks: readonly number[]): Record<JunctionControl, number> {
    const counts: Record<JunctionControl, number> = { open: 0, stop: 0, signals: 0 };
    let inJunction = false;
    for (const index of path.centreBlocks) {
      const tile = this.map.tile(index);
      const gridTier = tile.isRoad && !takenBlocks.includes(index) ? tile.mainRoadTier : undefined;
      if (gridTier && gridTier !== 'highway') {
        if (!inJunction) counts[junctionControl(gridTier, path.tier)]++;
        inJunction = true;
      } else {
        inJunction = false;
      }
    }
    return counts;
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
    if (plan.path) return this.buildPath(plan, plan.path);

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
    // Zoning cells of roads off the grid that this road now runs over go.
    this.frontage.revalidate();
    return null;
  }

  /** Lay a road off the grid: its blocks become road (keeping any grid road already there). */
  private buildPath(plan: RoadDrawPlan, planned: NonNullable<RoadDrawPlan['path']>): EditResult {
    // Extending a path replaces it with the longer one.
    const replaced = planned.replaces !== undefined ? this.map.paths.get(planned.replaces) : undefined;
    if (replaced) this.removePath(replaced, true);
    const path = new RoadPath(this.map.paths.takeId(), plan.tier, planned.points, this.map.size);
    // Grid blocks the curve takes over lose their grid direction.
    for (const index of planned.clearsGridBlocks ?? []) this.map.tile(index).roadAxes = {};
    for (const index of path.roadBlocks) {
      const tile = this.map.tile(index);
      if (!tile.isRoad && (tile.kind === 'grass' || tile.kind === 'elevated' || (isZone(tile.kind) && !tile.lot))) {
        this.map.setTile(index, tile.convertTo('road', this.random.next()));
      }
    }
    for (const index of path.footprint) {
      this.map.markChangedAround(index);
      this.noteEdit(index);
    }
    this.map.paths.add(path);
    // Other roads' zoning cells under the new road go; then the new road gets its own (an extended
    // road keeps the cells it had, with their zones and buildings).
    this.frontage.revalidate();
    this.frontage.pathAdded(path, replaced);
    return null;
  }

  /** Take away a road off the grid; blocks only it covered go back to grass. */
  private removePath(path: RoadPath, keepCells = false): void {
    this.map.paths.remove(path);
    if (!keepCells) this.frontage.pathRemoved(path);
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
