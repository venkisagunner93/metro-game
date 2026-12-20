/* What the player's tools do to the map. Every action checks the treasury and reports
   a message instead of building when it can't go ahead. */

import type { CityMap } from '../map/city-map';
import { EXIT_COST, type ExitPlan, type ExitPlanner, type RampCell } from '../freeways/exit-planner';
import type { FreewayNetwork } from '../freeways/freeway-network';
import { EDGE_NEIGHBOR_OFFSETS, columnOf, indexAt, isInsideGrid, rowOf, type Axis } from '../map/grid';
import { junctionControl, type JunctionControl } from '../roads/junction-rules';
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
   * coordinates, +1: the other). A stroke that ends (or starts) on an avenue or boulevard it crosses
   * carries on across its full width, so the junction joins every lane.
   */
  roadCells(startIndex: number, endIndex: number, tier: DrawableRoadTier, avenueSide: -1 | 1 = 1): Omit<RoadCell, 'status'>[] {
    const startColumn = columnOf(startIndex);
    const startRow = rowOf(startIndex);
    const columnSteps = columnOf(endIndex) - startColumn;
    const rowSteps = rowOf(endIndex) - startRow;
    const axis: Axis = Math.abs(columnSteps) >= Math.abs(rowSteps) ? 'x' : 'z';
    const steps = axis === 'x' ? columnSteps : rowSteps;
    const width = ROAD_TIERS[tier].widthInBlocks;
    const offsets = width === 2 && avenueSide < 0 ? [-1, 0] : laneOffsets(tier);

    // Run from `first` to `last` along the axis, measured from the start block.
    const direction = steps < 0 ? -1 : 1;
    let first = 0;
    let last = steps;
    const across: Axis = axis === 'x' ? 'z' : 'x';
    const crossingRoadAt = (along: number) => {
      const tile = this.map.tileAt(axis === 'x' ? startColumn + along : startColumn, axis === 'x' ? startRow : startRow + along);
      const crossing = tile?.isRoad ? tile.roadAxes[across] : undefined;
      return crossing && crossing.width > 1 ? crossing : undefined;
    };
    for (const [end, outward] of [['last', direction], ['first', -direction]] as const) {
      for (let extra = 0; extra < 2; extra++) {
        const here = end === 'last' ? last : first;
        const crossing = crossingRoadAt(here);
        const beyond = crossingRoadAt(here + outward);
        if (!crossing || !beyond || beyond.tier !== crossing.tier) break;
        if (end === 'last') last += outward;
        else first += outward;
      }
    }

    const cells: Omit<RoadCell, 'status'>[] = [];
    for (let along = first; direction > 0 ? along <= last : along >= last; along += direction) {
      offsets.forEach((offset, lane) => {
        const column = axis === 'x' ? startColumn + along : startColumn + offset;
        const row = axis === 'x' ? startRow + offset : startRow + along;
        if (!isInsideGrid(column, row)) return;
        cells.push({ index: indexAt(column, row), axes: { [axis]: { tier, lane, width } } });
      });
    }
    return cells.slice(0, MAXIMUM_DRAWN_BLOCKS);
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
   * The junctions the road would make or pass through, by how they'd be controlled. Junction
   * blocks that touch count as one junction (an avenue crossing a boulevard covers 2 × 3 blocks).
   */
  private junctionsOf(cells: readonly RoadCell[]): Record<JunctionControl, number> {
    const counts: Record<JunctionControl, number> = { open: 0, stop: 0, signals: 0 };
    const controlAt = new Map<number, JunctionControl>();
    for (const cell of cells) {
      if (cell.status === 'blocked') continue;
      const existing = this.map.tile(cell.index).isRoad ? this.map.tile(cell.index).roadAxes : {};
      const alongX = cell.axes.x ?? existing.x;
      const alongZ = cell.axes.z ?? existing.z;
      if (alongX && alongZ) controlAt.set(cell.index, junctionControl(alongX.tier, alongZ.tier));
    }
    const counted = new Set<number>();
    for (const [index, control] of controlAt) {
      if (counted.has(index)) continue;
      counts[control]++;
      // Mark every junction block joined to this one.
      const waiting = [index];
      while (waiting.length) {
        const current = waiting.pop() ?? -1;
        if (counted.has(current)) continue;
        counted.add(current);
        for (const [columnOffset, rowOffset] of EDGE_NEIGHBOR_OFFSETS) {
          const column = columnOf(current) + columnOffset;
          const row = rowOf(current) + rowOffset;
          if (!isInsideGrid(column, row)) continue;
          const neighbour = indexAt(column, row);
          if (controlAt.has(neighbour) && !counted.has(neighbour)) waiting.push(neighbour);
        }
      }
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
