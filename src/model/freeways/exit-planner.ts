/* Exits from the straight freeway: where a large road passes under it, four ramps
   (on and off, both sides) connect the two. */

import { GRID_SIZE } from '../../config';
import type { CityMap } from '../map/city-map';
import { columnOf, indexAt, rowOf, type Axis } from '../map/grid';
import { RAMP_BLOCKS } from './ramp-geometry';
import { TileRecord, isZone, type FreewayDeck, type Tile } from '../map/tile';

/** What placing a ramp does to each block it covers. */
export type RampCellStatus = 'new' | 'same' | 'blocked';

export interface RampCell {
  index: number;
  /** Block number along the ramp; RAMP_BLOCKS is the foot on the street. */
  step: number;
  status: RampCellStatus;
}

export interface RampPlan {
  cells: RampCell[];
  axis: Axis;
  direction: number;
  side: number;
  startAlong: number;
  line: number;
  /** Empty when the ramp fits. */
  error: string;
}

export interface ExitPlan {
  ramps: RampPlan[];
  /** All four ramps' blocks, for previews. */
  cells: RampCell[];
  axis: Axis;
  /** The span of the street under the freeway, along the freeway's axis. */
  streetStart: number;
  streetEnd: number;
  /** Across-axis coordinate of the freeway's centre lane. */
  centreLine: number;
  /** Empty when the exit fits. */
  error: string;
}

/** Planned freeways build their own exits; this lets the planner explain that. */
export interface PlannedExitLookup {
  hasExitNear(routeId: number, index: number, withinBlocks: number): boolean;
}

export const EXIT_COST = 1.2;

export class ExitPlanner {
  private nextRampId = 1;
  private nextExitId = 1;

  constructor(private readonly map: CityMap) {}

  /** Start numbering again for a new city. */
  reset(): void {
    this.nextRampId = 1;
    this.nextExitId = 1;
  }

  private deckAt(column: number, row: number): FreewayDeck | null {
    return this.map.tileAt(column, row)?.deck ?? null;
  }

  /** A ramp starting beside the outer-lane deck at `startIndex`, running in `direction`. */
  planRamp(startIndex: number, direction: number): RampPlan | { error: string; cells: RampCell[] } {
    const deck = this.map.tile(startIndex).deck;
    if (!deck || deck.lane === 1) return { error: 'Start an exit on an outer lane of a freeway.', cells: [] };

    const column = columnOf(startIndex);
    const row = rowOf(startIndex);
    const side = deck.lane === 0 ? -1 : 1;
    const cells: RampCell[] = [];
    for (let step = 0; step <= RAMP_BLOCKS; step++) {
      const sideOffset = step < RAMP_BLOCKS ? side : 0;
      const cellColumn = deck.axis === 'x' ? column + (step + 1) * direction : column + sideOffset;
      const cellRow = deck.axis === 'x' ? row + sideOffset : row + (step + 1) * direction;
      if (cellColumn < 0 || cellRow < 0 || cellColumn >= GRID_SIZE || cellRow >= GRID_SIZE) return { error: 'The ramp runs off the map.', cells };
      cells.push({ index: indexAt(cellColumn, cellRow), step, status: 'new' });
    }

    let blockedCount = 0;
    for (const cell of cells) {
      const tile = this.map.tile(cell.index);
      if (cell.step < RAMP_BLOCKS) {
        const isOpenGround = !tile.elevated && (tile.kind === 'grass' || (isZone(tile.kind) && !tile.lot));
        cell.status = isOpenGround ? 'new' : tile.ramp ? 'same' : 'blocked';
      } else {
        cell.status = tile.isRoad ? 'same' : 'blocked';
      }
      if (cell.status === 'blocked') blockedCount++;
    }

    // The freeway lane must carry on alongside while the ramp peels away.
    for (let step = 1; step <= 3; step++) {
      const alongColumn = deck.axis === 'x' ? column + step * direction : column;
      const alongRow = deck.axis === 'x' ? row : row + step * direction;
      const continuing = this.deckAt(alongColumn, alongRow);
      if (continuing?.axis !== deck.axis || continuing.lane !== deck.lane) { blockedCount++; break; }
    }

    return {
      cells,
      axis: deck.axis,
      direction,
      side,
      startAlong: (deck.axis === 'x' ? column : row) + direction,
      line: (deck.axis === 'x' ? row : column) + side,
      error: blockedCount ? 'The ramp needs open ground beside a straight stretch of freeway.' : '',
    };
  }

  /** The full exit for a click on a street block under the freeway. */
  planExitAt(index: number, plannedExits?: PlannedExitLookup): ExitPlan | { error: string; cells: RampCell[] } {
    const tile = this.map.tile(index);
    if (tile.freewayRouteId !== null && !tile.elevated) return { error: this.plannedFreewayMessage(tile, index, plannedExits), cells: [] };

    const deck = tile.deck;
    if (!deck || !tile.isRoad) return { error: 'Click a boulevard that passes under a freeway.', cells: [] };

    const { axis } = deck;
    const crossAxis: Axis = axis === 'x' ? 'z' : 'x';
    if (!tile.hasLargeRoadAlong(crossAxis)) return { error: 'Exits connect only to boulevards. Roads and avenues pass under.', cells: [] };

    const along = axis === 'x' ? columnOf(index) : rowOf(index);
    const centreLine = (axis === 'x' ? rowOf(index) : columnOf(index)) - (deck.lane - 1);
    const blockAt = (alongPosition: number, acrossPosition: number) => axis === 'x' ? indexAt(alongPosition, acrossPosition) : indexAt(acrossPosition, alongPosition);
    const clickedLaneLine = centreLine + deck.lane - 1;
    const isStreet = (alongPosition: number) => alongPosition >= 0 && alongPosition < GRID_SIZE && this.map.tile(blockAt(alongPosition, clickedLaneLine)).isRoad;

    let streetStart = along;
    let streetEnd = along;
    while (isStreet(streetStart - 1)) streetStart--;
    while (isStreet(streetEnd + 1)) streetEnd++;

    const ramps: RampPlan[] = [];
    for (const lane of [0, 2]) {
      for (const [direction, streetEdge] of [[1, streetStart], [-1, streetEnd]] as const) {
        const startAlong = streetEdge - (RAMP_BLOCKS + 1) * direction;
        if (startAlong < 0 || startAlong >= GRID_SIZE) return { error: 'The ramps run off the map.', cells: [] };
        const plan = this.planRamp(blockAt(startAlong, centreLine + lane - 1), direction);
        if (!('axis' in plan)) return { error: 'Each side needs open ground beside the freeway.', cells: plan.cells };
        ramps.push(plan);
      }
    }
    const failed = ramps.some((ramp) => ramp.error);
    return {
      ramps,
      cells: ramps.flatMap((ramp) => ramp.cells),
      axis,
      streetStart,
      streetEnd,
      centreLine,
      error: failed ? `Each side needs ${String(RAMP_BLOCKS)} blocks of open ground beside the freeway, before and after the street.` : '',
    };
  }

  private plannedFreewayMessage(tile: Tile, index: number, plannedExits?: PlannedExitLookup): string {
    const routeId = tile.freewayRouteId;
    if (routeId !== null && plannedExits?.hasExitNear(routeId, index, 3)) return 'This crossing already has its exits. Freeway exits build themselves.';
    const crossesLargeRoad = tile.hasLargeRoadAlong('x') || tile.hasLargeRoadAlong('z');
    if (!crossesLargeRoad) return 'Exits connect only to boulevards. Draw a boulevard under the freeway and its exits build themselves.';
    return 'No room for an exit here. The freeway needs 8 straight blocks on each side, crossing at 90°.';
  }

  /** Build a planned exit: its ramps, and narrowed decks where the ramps peel away. */
  buildExit(plan: ExitPlan): void {
    const exitId = this.nextExitId++;
    for (const ramp of plan.ramps) this.placeRamp(ramp, exitId);

    const blockAt = (axis: Axis, alongPosition: number, acrossPosition: number) => axis === 'x' ? indexAt(alongPosition, acrossPosition) : indexAt(acrossPosition, alongPosition);
    // The outer lane narrows while its ramp runs alongside …
    for (const ramp of plan.ramps) {
      for (let step = 0; step < RAMP_BLOCKS; step++) {
        this.narrowDeck(blockAt(ramp.axis, ramp.startAlong + step * ramp.direction, ramp.line - ramp.side), exitId, step < 1);
      }
    }
    // … and stays narrow over the street between the ramps.
    for (let along = plan.streetStart; along <= plan.streetEnd; along++) {
      for (const lane of [0, 2]) this.narrowDeck(blockAt(plan.axis, along, plan.centreLine + lane - 1), exitId, false);
    }
    for (const cell of plan.cells) this.map.markChangedAround(cell.index);
  }

  private narrowDeck(index: number, exitId: number, dropOpen: boolean): void {
    const deck = this.map.tile(index).deck;
    if (!deck) return;
    deck.droppedForExit = exitId;
    deck.dropOpen = dropOpen;
    this.map.markChanged(index);
  }

  private placeRamp(plan: RampPlan, exitId: number): void {
    const rampId = this.nextRampId++;
    const foot = plan.cells[RAMP_BLOCKS];
    if (!foot) throw new Error('A ramp plan always has a foot');
    for (const cell of plan.cells) {
      if (cell.step >= RAMP_BLOCKS || cell.status === 'same') continue;
      const previous = this.map.tile(cell.index);
      const rampTile = new TileRecord('elevated', previous.seed);
      rampTile.elevated = {
        type: 'ramp',
        axis: plan.axis,
        ramp: { id: rampId, exitId, step: cell.step, axis: plan.axis, direction: plan.direction, side: plan.side, startAlong: plan.startAlong, line: plan.line, footIndex: foot.index },
      };
      this.map.setTile(cell.index, rampTile);
    }
  }

  /** Remove every ramp of an exit and widen its decks again. */
  removeExit(exitId: number): void {
    const rampBlocks: number[] = [];
    for (const [index, structure] of this.map.structures.entries()) {
      if (structure.type === 'deck' && structure.droppedForExit === exitId) {
        structure.droppedForExit = null;
        structure.dropOpen = false;
        this.map.markChanged(index);
      } else if (structure.type === 'ramp' && structure.ramp.exitId === exitId) {
        rampBlocks.push(index);
      }
    }
    for (const index of rampBlocks) {
      this.map.setTile(index, new TileRecord('grass', this.map.tile(index).seed));
      this.map.markChangedAround(index);
    }
  }
}
