/* What the player's tools do to the map. Every action checks the treasury and reports
   a message instead of building when it can't go ahead. */

import type { CityMap } from '../map/city-map';
import { EXIT_COST, type ExitPlan, type ExitPlanner, type RampCell } from '../freeways/exit-planner';
import type { FreewayNetwork } from '../freeways/freeway-network';
import { columnOf, indexAt, isInsideGrid, rowOf, type Axis } from '../map/grid';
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
   * The blocks a drag from `startIndex` to `endIndex` covers: an L, first along the longer
   * direction, then the shorter. Wide roads cover parallel lanes on both sides of the line.
   */
  roadCells(startIndex: number, endIndex: number, tier: DrawableRoadTier): Omit<RoadCell, 'status'>[] {
    const startColumn = columnOf(startIndex);
    const startRow = rowOf(startIndex);
    const endColumn = columnOf(endIndex);
    const endRow = rowOf(endIndex);
    const width = ROAD_TIERS[tier].widthInBlocks;
    const offsets = laneOffsets(tier);
    const cells = new Map<number, { index: number; axes: RoadAxes }>();

    const goesAlongColumnsFirst = Math.abs(endColumn - startColumn) >= Math.abs(endRow - startRow);
    const cornerColumn = goesAlongColumnsFirst ? endColumn : startColumn;
    const cornerRow = goesAlongColumnsFirst ? startRow : endRow;

    const layStraight = (fromColumn: number, fromRow: number, toColumn: number, toRow: number, axis: Axis) => {
      const steps = Math.max(Math.abs(toColumn - fromColumn), Math.abs(toRow - fromRow));
      for (let step = 0; step <= steps; step++) {
        const column = fromColumn + Math.sign(toColumn - fromColumn) * step;
        const row = fromRow + Math.sign(toRow - fromRow) * step;
        offsets.forEach((offset, lane) => {
          const laneColumn = axis === 'x' ? column : column + offset;
          const laneRow = axis === 'x' ? row + offset : row;
          if (!isInsideGrid(laneColumn, laneRow)) return;
          const index = indexAt(laneColumn, laneRow);
          const cell = cells.get(index) ?? { index, axes: {} };
          cell.axes[axis] = { tier, lane, width };
          cells.set(index, cell);
        });
      }
    };

    const firstAxis: Axis = cornerColumn !== startColumn ? 'x' : cornerRow !== startRow ? 'z' : 'x';
    const secondAxis: Axis = endColumn !== cornerColumn ? 'x' : 'z';
    layStraight(startColumn, startRow, cornerColumn, cornerRow, firstAxis);
    if (cornerColumn !== endColumn || cornerRow !== endRow) layStraight(cornerColumn, cornerRow, endColumn, endRow, secondAxis);
    return [...cells.values()].slice(0, MAXIMUM_DRAWN_BLOCKS);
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

  planRoad(startIndex: number, endIndex: number, tier: DrawableRoadTier): RoadDrawPlan {
    const cells = this.roadCells(startIndex, endIndex, tier).map((cell) => ({ ...cell, status: this.roadCellStatus(cell) }));
    let buildCount = 0;
    let blockedCount = 0;
    for (const cell of cells) {
      if (cell.status === 'blocked') blockedCount++;
      else if (cell.status !== 'same') buildCount++;
    }
    return { tier, cells, cost: buildCount * ROAD_TIERS[tier].costPerBlock, buildCount, blockedCount };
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
