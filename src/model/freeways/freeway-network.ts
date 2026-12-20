/* Freeways the player plans in the freeway planner. Each route is a curve through the region,
   sampled every half block. The city builds it a little each day, claiming the ground under it,
   and adds exits wherever it crosses a large road straight on. */

import { HALF_GRID } from '../../config';
import type { CityMap, FreewayFoot } from '../map/city-map';
import { columnOf, indexAtPoint, rowOf, type Axis } from '../map/grid';
import type { LotPlanner } from '../buildings/lot-planner';
import { RAMP_BLOCKS, rampCentreFromDeckEdge, rampHeight, rampWidth, type RampKind } from './ramp-geometry';

export type { RampKind } from './ramp-geometry';
import { TileRecord } from '../map/tile';
import type { Treasury } from '../simulation/treasury';

/** Half the deck's width, in blocks. */
export const FREEWAY_HALF_WIDTH = 1.5;
/** Half the deck's width where an exit's ramp has taken the outer half of the outer lane. */
export const NARROWED_DECK_HALF_WIDTH = 1.0;
/** Construction pauses while the treasury is below this ($M). */
export const CONSTRUCTION_RESERVE = 30;
/** $M per two samples (one block) built. */
export const COST_PER_BLOCK = 0.9;
/** Distance between samples, in blocks. */
export const SAMPLE_SPACING = 0.5;
/** An exit ramp runs this many samples. */
const EXIT_LENGTH_IN_SAMPLES = RAMP_BLOCKS * 2;

/** A route the player drew: points in region block coordinates. */
export interface FreewayPlan {
  id: number;
  points: readonly (readonly [number, number])[];
  /** The player pressed Build. */
  build: boolean;
}

/** Position and direction at one sample: a moving frame along the curve. */
export interface RouteFrame {
  column: number;
  row: number;
  /** Unit direction of travel. */
  tangentColumn: number;
  tangentRow: number;
  /** Unit direction to the left of travel. */
  normalColumn: number;
  normalRow: number;
}

/** A stretch of built deck, between fractional sample positions. */
export interface DeckPiece {
  from: number;
  to: number;
  /** Open underneath (spanning a street) rather than standing on a solid wall. */
  overStreet: boolean;
}

/** Halving steps when locating a street's edge inside a half-block segment: 2⁻¹⁰ of a segment. */
const BOUNDARY_SEARCH_STEPS = 10;


export interface FreewayExit {
  /** Which side of the freeway: +1 along the normal, -1 against it. */
  side: number;
  kind: RampKind;
  /** Sample where the ramp leaves the deck. */
  farSample: number;
  /** Sample where it lands on the street. */
  endSample: number;
  /** The deck's outer lane is dropped between these samples on this side. */
  dropFrom: number;
  dropTo: number;
  /** World points along the ramp from deck to street, for cars. */
  path: { x: number; y: number; z: number }[];
  /**
   * Where exactly the ramp meets the street's edge, as a fractional sample position between
   * endSample (on the street) and its neighbour towards farSample. The ramp's last, flat
   * stretch stops here, so it lands on the curb line wherever the samples fall.
   */
  footPosition: number;
  /** The street block at the foot, or -1. */
  footIndex: number;
  /** Which signal phase lets ramp traffic go: the cross street's axis. */
  signalAxis: Axis;
}

/** Resample a polyline at equal spacing. */
export function resamplePolyline(points: readonly (readonly [number, number])[], spacing: number): [number, number][] {
  const first = points[0];
  if (!first) return [];
  const samples: [number, number][] = [[first[0], first[1]]];
  let carried = 0;
  for (let pointNumber = 1; pointNumber < points.length; pointNumber++) {
    const from = points[pointNumber - 1] as readonly [number, number];
    const to = points[pointNumber] as readonly [number, number];
    const segmentLength = Math.hypot(to[0] - from[0], to[1] - from[1]);
    let position = 0;
    while (segmentLength > 0 && carried + (segmentLength - position) >= spacing) {
      position += spacing - carried;
      samples.push([from[0] + (to[0] - from[0]) * position / segmentLength, from[1] + (to[1] - from[1]) * position / segmentLength]);
      carried = 0;
    }
    carried += segmentLength - position;
  }
  return samples;
}

export class FreewayRoute {
  readonly samples: [number, number][];
  /** Samples built so far, from the start. */
  builtSamples = 0;
  wantsBuilding = false;
  /** Blocks this route claimed (raised over or crossing roads). */
  readonly claimedTiles = new Set<number>();
  exits: FreewayExit[] = [];

  constructor(readonly id: number, readonly points: readonly (readonly [number, number])[]) {
    this.samples = resamplePolyline(points, SAMPLE_SPACING);
  }

  get lastSample(): number {
    return this.samples.length - 1;
  }

  get isFinished(): boolean {
    return this.builtSamples >= this.lastSample;
  }

  frame(sampleNumber: number): RouteFrame {
    const at = (position: number) => this.samples[Math.max(0, Math.min(this.lastSample, position))] ?? [0, 0];
    const here = at(sampleNumber);
    const before = at(sampleNumber - 1);
    const after = at(sampleNumber + 1);
    const tangentColumn = after[0] - before[0];
    const tangentRow = after[1] - before[1];
    const length = Math.hypot(tangentColumn, tangentRow) || 1;
    return {
      column: here[0],
      row: here[1],
      tangentColumn: tangentColumn / length,
      tangentRow: tangentRow / length,
      normalColumn: -tangentRow / length,
      normalRow: tangentColumn / length,
    };
  }

  /** The frame at a fractional position along the route, blended from the samples either side. */
  frameAt(position: number): RouteFrame {
    const clamped = Math.max(0, Math.min(this.lastSample, position));
    const before = Math.min(Math.floor(clamped), Math.max(0, this.lastSample - 1));
    const amount = clamped - before;
    const from = this.frame(before);
    const to = this.frame(before + 1);
    const blend = (first: number, second: number) => first + (second - first) * amount;
    return {
      column: blend(from.column, to.column),
      row: blend(from.row, to.row),
      tangentColumn: blend(from.tangentColumn, to.tangentColumn),
      tangentRow: blend(from.tangentRow, to.tangentRow),
      normalColumn: blend(from.normalColumn, to.normalColumn),
      normalRow: blend(from.normalRow, to.normalRow),
    };
  }

  /**
   * The built deck split into stretches over open ground (solid wall below) and over streets
   * (open underneath). Boundaries are found to within a few thousandths of a block inside each
   * half-block segment, so the walls line up with the street's edge wherever the samples fall.
   * @param isOverStreet whether the deck at a frame spans a street
   */
  deckPieces(isOverStreet: (frame: RouteFrame) => boolean): DeckPiece[] {
    const pieces: DeckPiece[] = [];
    for (let sampleNumber = 0; sampleNumber < this.builtSamples; sampleNumber++) {
      const nearOverStreet = isOverStreet(this.frame(sampleNumber));
      const farOverStreet = isOverStreet(this.frame(sampleNumber + 1));
      if (nearOverStreet === farOverStreet) {
        pieces.push({ from: sampleNumber, to: sampleNumber + 1, overStreet: nearOverStreet });
        continue;
      }
      // Halve the interval until the boundary is pinned down.
      let low = 0;
      let high = 1;
      for (let step = 0; step < BOUNDARY_SEARCH_STEPS; step++) {
        const middle = (low + high) / 2;
        if (isOverStreet(this.frameAt(sampleNumber + middle)) === nearOverStreet) low = middle;
        else high = middle;
      }
      const boundary = sampleNumber + high;
      pieces.push({ from: sampleNumber, to: boundary, overStreet: nearOverStreet });
      pieces.push({ from: boundary, to: sampleNumber + 1, overStreet: farOverStreet });
    }
    return pieces;
  }

  /** The block `offset` blocks to the left of the curve at a sample, or -1. */
  blockBeside(sampleNumber: number, offset: number): number {
    const frame = this.frameAt(sampleNumber);
    return indexAtPoint(frame.column + frame.normalColumn * offset, frame.row + frame.normalRow * offset);
  }

  /**
   * Whether the built deck is overhead at a point (in blocks), at least `margin` in from its edge.
   * Where an exit has taken the outer lane, the deck is narrower, and so is what it covers.
   */
  coversPoint(column: number, row: number, margin = 0): boolean {
    if (this.builtSamples < 1) return false;
    let nearest = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (let sampleNumber = 0; sampleNumber <= this.builtSamples; sampleNumber++) {
      const [sampleColumn, sampleRow] = this.samples[sampleNumber] ?? [0, 0];
      const distance = (sampleColumn - column) ** 2 + (sampleRow - row) ** 2;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = sampleNumber;
      }
    }
    const frame = this.frame(nearest);
    const along = (column - frame.column) * frame.tangentColumn + (row - frame.row) * frame.tangentRow;
    const position = nearest + along / SAMPLE_SPACING;
    if (position < 0 || position > this.builtSamples) return false;
    const across = (column - frame.column) * frame.normalColumn + (row - frame.row) * frame.normalRow;
    const side = across >= 0 ? 1 : -1;
    const halfWidth = this.isLaneDropped(Math.min(this.builtSamples - 1, Math.floor(position)), side) ? NARROWED_DECK_HALF_WIDTH : FREEWAY_HALF_WIDTH;
    return Math.abs(across) <= halfWidth - margin;
  }

  /** Whether this side's outer lane is dropped (an exit ramp has taken it) at a sample. */
  isLaneDropped(sampleNumber: number, side: number): boolean {
    return this.exits.some((exit) => exit.side === side && sampleNumber >= exit.dropFrom && sampleNumber < exit.dropTo);
  }

  /** Whether a sample is near either end of a dropped stretch, where the deck edge is left open. */
  isDropEdgeOpen(sampleNumber: number, side: number): boolean {
    return this.exits.some((exit) => exit.side === side && (Math.abs(sampleNumber - exit.dropFrom) < 2 || Math.abs(sampleNumber + 1 - exit.dropTo) < 2));
  }
}


/** Offset of an exit ramp's centre line from the freeway's centre, at a distance along it. */
export function exitRampOffset(exit: Pick<FreewayExit, 'side' | 'kind'>, distance: number): number {
  return exit.side * (NARROWED_DECK_HALF_WIDTH + rampCentreFromDeckEdge(distance, exit.kind));
}

/** Distance along an exit ramp (in blocks) at a sample. */
export function exitRampDistance(exit: Pick<FreewayExit, 'farSample'>, sampleNumber: number): number {
  return Math.abs(sampleNumber - exit.farSample) / 2;
}

export class FreewayNetwork {
  private readonly routes = new Map<number, FreewayRoute>();
  private changedRoutes = new Set<FreewayRoute>();
  private removedRoutes = new Set<FreewayRoute>();

  constructor(
    private readonly map: CityMap,
    private readonly lotPlanner: LotPlanner,
    private readonly treasury: Treasury,
  ) {}

  get allRoutes(): readonly FreewayRoute[] {
    return [...this.routes.values()];
  }

  route(id: number): FreewayRoute | undefined {
    return this.routes.get(id);
  }

  /**
   * Put a saved route back as it was: its plan, how far it's built, the ground it holds and its exits.
   * The map (decks, ramps, claimed blocks) is restored separately.
   */
  restoreRoute(saved: { id: number; points: readonly (readonly [number, number])[]; build: boolean; builtSamples: number; claimedTiles: readonly number[]; exits: FreewayExit[] }): void {
    const route = new FreewayRoute(saved.id, saved.points);
    route.wantsBuilding = saved.build;
    route.builtSamples = saved.builtSamples;
    for (const index of saved.claimedTiles) route.claimedTiles.add(index);
    route.exits = saved.exits;
    this.routes.set(route.id, route);
    this.changedRoutes.add(route);
  }

  /** Forget every route without touching the map (before restoring a saved city). */
  clearRoutes(): void {
    for (const route of this.routes.values()) this.removedRoutes.add(route);
    this.routes.clear();
  }

  /** Match the routes to the planner's plans: add new ones, drop deleted ones, pick up Build presses. */
  syncPlans(plans: readonly FreewayPlan[]): void {
    const planIds = new Set(plans.map((plan) => plan.id));
    for (const [id, route] of this.routes) {
      if (planIds.has(id)) continue;
      this.release(route);
      this.routes.delete(id);
      this.removedRoutes.add(route);
    }
    for (const plan of plans) {
      let route = this.routes.get(plan.id);
      if (!route) {
        route = new FreewayRoute(plan.id, plan.points);
        this.routes.set(plan.id, route);
      }
      route.wantsBuilding = plan.build;
    }
  }

  /**
   * One day of construction: the first route waiting to be built grows up to two blocks,
   * while the treasury stays above its reserve. Returns true if anything was built.
   */
  buildForOneDay(): boolean {
    for (const route of this.routes.values()) {
      if (!route.wantsBuilding || route.isFinished) continue;
      let blocksBuilt = 0;
      while (blocksBuilt < 2 && this.treasury.balance >= CONSTRUCTION_RESERVE + COST_PER_BLOCK && route.builtSamples < route.lastSample) {
        const from = route.builtSamples;
        route.builtSamples = Math.min(route.lastSample, route.builtSamples + 2);
        this.treasury.spend(COST_PER_BLOCK);
        this.claimGround(route, from, route.builtSamples);
        blocksBuilt++;
      }
      if (blocksBuilt) this.rebuildExits(route);
      return blocksBuilt > 0;
    }
    return false;
  }

  /** Finish a route at once, free of charge: for benchmarks and tools (the game builds a little each day). */
  completeRoute(id: number): void {
    const route = this.routes.get(id);
    if (!route || route.isFinished) return;
    const from = route.builtSamples;
    route.builtSamples = route.lastSample;
    this.claimGround(route, from, route.builtSamples);
    this.rebuildExits(route);
  }

  /** Whether any built route's deck is overhead at a point (in blocks); see FreewayRoute.coversPoint. */
  isUnderRouteDeck(column: number, row: number, margin = 0): boolean {
    for (const route of this.routes.values()) if (route.coversPoint(column, row, margin)) return true;
    return false;
  }

  /** Recompute exits for routes crossing these blocks (e.g. a large road was drawn under one). */
  refreshRoutesTouching(indices: Iterable<number>): void {
    const routeIds = new Set<number>();
    for (const index of indices) {
      const routeId = this.map.tile(index).freewayRouteId;
      if (routeId !== null) routeIds.add(routeId);
    }
    for (const routeId of routeIds) {
      const route = this.routes.get(routeId);
      if (route) this.rebuildExits(route);
    }
  }

  hasExitNear(routeId: number, index: number, withinBlocks: number): boolean {
    const route = this.routes.get(routeId);
    if (!route) return false;
    return route.exits.some((exit) => exit.footIndex >= 0
      && Math.hypot(columnOf(exit.footIndex) - columnOf(index), rowOf(exit.footIndex) - rowOf(index)) <= withinBlocks);
  }

  /** Routes whose geometry changed, and routes deleted, since the last call. */
  takeChanges(): { changed: ReadonlySet<FreewayRoute>; removed: ReadonlySet<FreewayRoute> } {
    const changes = { changed: this.changedRoutes, removed: this.removedRoutes };
    this.changedRoutes = new Set();
    this.removedRoutes = new Set();
    return changes;
  }

  /** Forget construction progress, e.g. when a new city replaces the map. Plans are kept. */
  resetConstruction(): void {
    for (const route of this.routes.values()) {
      route.claimedTiles.clear();
      route.builtSamples = 0;
      route.exits = [];
      this.changedRoutes.add(route);
    }
  }

  /** Raise the ground under samples from…to: streets stay and pass under, anything else is cleared. */
  private claimGround(route: FreewayRoute, fromSample: number, toSample: number): void {
    for (let sampleNumber = fromSample; sampleNumber <= toSample; sampleNumber++) {
      for (const offset of [-1.4, -0.7, 0, 0.7, 1.4]) this.claimBlock(route, route.blockBeside(sampleNumber, offset));
    }
  }

  private claimBlock(route: FreewayRoute, index: number): void {
    if (index < 0) return;
    const tile = this.map.tile(index);
    if (tile.elevated || tile.freewayRouteId === route.id) return;
    if (tile.isRoad) {
      tile.freewayRouteId = route.id;
      route.claimedTiles.add(index);
      this.map.markChanged(index);
      return;
    }
    if (tile.lot) this.lotPlanner.removeLot(tile.lot);
    const raised = new TileRecord('elevated', tile.seed);
    raised.freewayRouteId = route.id;
    this.map.setTile(index, raised);
    route.claimedTiles.add(index);
  }

  /** Give the ground back when a route is deleted. */
  private release(route: FreewayRoute): void {
    this.setFeet(route, []);
    route.exits = [];
    for (const index of route.claimedTiles) {
      const tile = this.map.tile(index);
      if (tile.freewayRouteId !== route.id) continue;
      if (tile.kind === 'elevated' && !tile.elevated) {
        this.map.setTile(index, new TileRecord('grass', tile.seed));
      } else {
        tile.freewayRouteId = null;
        this.map.markChanged(index);
      }
    }
    route.claimedTiles.clear();
  }

  /**
   * Find where the built stretch crosses large roads straight on, and plan exits there:
   * each side gets an off-ramp before the road and an on-ramp after it.
   */
  private rebuildExits(route: FreewayRoute): void {
    route.exits = this.findExits(route);
    for (const exit of route.exits) this.claimRampGround(route, exit);
    for (const exit of route.exits) this.finishExit(route, exit);
    this.setFeet(route, route.exits.map((exit) => this.footOf(route, exit)));
    this.changedRoutes.add(route);
  }

  private findExits(route: FreewayRoute): FreewayExit[] {
    const lastBuilt = route.builtSamples;
    const crossesLargeRoadStraightOn = (sampleNumber: number) => {
      const frame = route.frame(sampleNumber);
      const blockIndex = indexAtPoint(frame.column, frame.row);
      if (blockIndex < 0) return false;
      const tile = this.map.tile(blockIndex);
      if (!tile.isRoad) return false;
      return (['x', 'z'] as const).some((axis) => tile.hasLargeRoadAlong(axis) && Math.abs(axis === 'x' ? frame.tangentColumn : frame.tangentRow) < 0.7);
    };
    const streetAt = (sampleNumber: number, offset: number) => {
      const blockIndex = route.blockBeside(sampleNumber, offset);
      return blockIndex >= 0 && this.map.tile(blockIndex).isRoad;
    };

    const exits: FreewayExit[] = [];
    let previousCrossingEnd = -1e9;
    for (let sampleNumber = 0; sampleNumber <= lastBuilt; sampleNumber++) {
      if (!crossesLargeRoadStraightOn(sampleNumber)) continue;
      const crossingStart = sampleNumber;
      while (sampleNumber + 1 <= lastBuilt && crossesLargeRoadStraightOn(sampleNumber + 1)) sampleNumber++;
      const crossingEnd = sampleNumber;
      const roomBefore = crossingStart - EXIT_LENGTH_IN_SAMPLES - 8 >= 0;
      const roomAfter = crossingEnd + EXIT_LENGTH_IN_SAMPLES + 8 <= lastBuilt;
      const farFromLastExit = crossingStart - previousCrossingEnd >= 2 * EXIT_LENGTH_IN_SAMPLES + 6;
      if (!roomBefore || !roomAfter || !farFromLastExit) continue;
      previousCrossingEnd = crossingEnd;

      for (const side of [1, -1]) {
        // Traffic drives on the right: on this side, the ramp before the road leaves (off), the one after joins (on).
        const kindBefore: RampKind = side === 1 ? 'off' : 'on';
        const kindAfter: RampKind = side === 1 ? 'on' : 'off';
        // Where each ramp's lane meets the street: exits are two lanes wide there, entries one.
        const footOffsetFor = (kind: RampKind) => side * (NARROWED_DECK_HALF_WIDTH + rampCentreFromDeckEdge(RAMP_BLOCKS, kind));
        // Each ramp ends where its own lane first reaches the street, so it lands right at the curb.
        let endBefore = crossingStart;
        for (let probe = crossingStart - 6; probe <= crossingEnd; probe++) if (streetAt(probe, footOffsetFor(kindBefore))) { endBefore = probe; break; }
        let endAfter = crossingEnd;
        for (let probe = crossingEnd + 6; probe >= crossingStart; probe--) if (streetAt(probe, footOffsetFor(kindAfter))) { endAfter = probe; break; }
        // The street's edge lies somewhere between the first on-street sample and the one before it.
        const edgeBetween = (onStreet: number, offStreet: number, kind: RampKind) => {
          const footOffset = footOffsetFor(kind);
          if (streetAt(offStreet, footOffset)) return onStreet;
          let inside = onStreet;
          let outside = offStreet;
          for (let step = 0; step < BOUNDARY_SEARCH_STEPS; step++) {
            const middle = (inside + outside) / 2;
            if (streetAt(middle, footOffset)) inside = middle;
            else outside = middle;
          }
          return inside;
        };
        const dropFrom = endBefore - 1 - EXIT_LENGTH_IN_SAMPLES;
        const dropTo = endAfter + 1 + EXIT_LENGTH_IN_SAMPLES;
        const blank = { path: [], footIndex: -1, signalAxis: 'x' as Axis, dropFrom, dropTo, side };
        exits.push({ ...blank, kind: kindBefore, farSample: dropFrom, endSample: endBefore, footPosition: edgeBetween(endBefore, endBefore - 1, kindBefore) });
        exits.push({ ...blank, kind: kindAfter, farSample: dropTo, endSample: endAfter, footPosition: edgeBetween(endAfter, endAfter + 1, kindAfter) });
      }
    }
    return exits;
  }

  /** Clear the ground under a ramp (streets stay). */
  private claimRampGround(route: FreewayRoute, exit: FreewayExit): void {
    const from = Math.min(exit.farSample, exit.endSample);
    const to = Math.max(exit.farSample, exit.endSample);
    for (let sampleNumber = from; sampleNumber <= to; sampleNumber++) {
      const distance = exitRampDistance(exit, sampleNumber);
      const centre = exitRampOffset(exit, distance);
      const halfWidth = rampWidth(distance, exit.kind) / 2;
      for (const offset of [centre - halfWidth + 0.1, centre, centre + halfWidth - 0.1]) {
        const index = route.blockBeside(sampleNumber, offset);
        if (index < 0) continue;
        const tile = this.map.tile(index);
        if (tile.elevated || tile.freewayRouteId === route.id || tile.isRoad) continue;
        if (tile.lot) this.lotPlanner.removeLot(tile.lot);
        const raised = new TileRecord('elevated', tile.seed);
        raised.freewayRouteId = route.id;
        this.map.setTile(index, raised);
        route.claimedTiles.add(index);
      }
    }
  }

  /** The ramp's driving path for cars, and the street and signal phase at its foot. */
  private finishExit(route: FreewayRoute, exit: FreewayExit): void {
    const step = exit.endSample > exit.farSample ? 1 : -1;
    exit.path = [];
    for (let sampleNumber = exit.farSample; sampleNumber !== exit.endSample + step; sampleNumber += step) {
      // The last point is the foot itself, at the street's edge.
      const frame = route.frameAt(sampleNumber === exit.endSample ? exit.footPosition : sampleNumber);
      const distance = exitRampDistance(exit, sampleNumber);
      const offset = exitRampOffset(exit, distance);
      exit.path.push({
        x: frame.column + frame.normalColumn * offset - HALF_GRID,
        y: Math.max(rampHeight(distance), 0.014) + 0.06,
        z: frame.row + frame.normalRow * offset - HALF_GRID,
      });
    }
    const endFrame = route.frame(exit.endSample);
    const endOffset = exitRampOffset(exit, exitRampDistance(exit, exit.endSample));
    exit.footIndex = indexAtPoint(endFrame.column + endFrame.normalColumn * endOffset, endFrame.row + endFrame.normalRow * endOffset);
    const footTile = exit.footIndex >= 0 ? this.map.tile(exit.footIndex) : null;
    const streetAxis: Axis = footTile?.hasLargeRoadAlong('x') ? 'x' : 'z';
    exit.signalAxis = streetAxis === 'x' ? 'z' : 'x';
  }

  private footOf(route: FreewayRoute, exit: FreewayExit): FreewayFoot {
    const frame = route.frameAt(exit.footPosition);
    const distance = exitRampDistance(exit, exit.endSample);
    const offset = exitRampOffset(exit, distance);
    return {
      x: frame.column + frame.normalColumn * offset - HALF_GRID,
      z: frame.row + frame.normalRow * offset - HALF_GRID,
      width: rampWidth(distance, exit.kind),
      routeId: route.id,
      tileIndex: exit.footIndex,
      isOffRamp: exit.kind === 'off',
    };
  }

  /** Replace a route's feet; curbs and signals around old and new feet are redrawn. */
  private setFeet(route: FreewayRoute, feet: FreewayFoot[]): void {
    const oldFeet = this.map.freewayFeet.filter((foot) => foot.routeId === route.id);
    this.map.freewayFeet = this.map.freewayFeet.filter((foot) => foot.routeId !== route.id).concat(feet);
    for (const foot of [...oldFeet, ...feet]) {
      for (let rowOffset = -2; rowOffset <= 2; rowOffset++) {
        for (let columnOffset = -2; columnOffset <= 2; columnOffset++) {
          const index = indexAtPoint(foot.x + HALF_GRID + columnOffset, foot.z + HALF_GRID + rowOffset);
          if (index >= 0 && this.map.tile(index).isRoad) this.map.markChanged(index);
        }
      }
    }
  }
}
