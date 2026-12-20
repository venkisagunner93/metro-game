/* One block of the map, and the raised freeway structures that can sit above it. */

import type { Axis } from './grid';
import type { Lot } from '../buildings/lot';
import { ROAD_TIERS, type RoadTier } from '../roads/road-tiers';

export type ZoneKind = 'R' | 'C' | 'I';
export type ServiceKind = 'School' | 'Clinic' | 'Police' | 'Transit' | 'Coal';
/** "elevated" is open ground kept clear under a freeway or ramp. */
export type TileKind = 'grass' | 'road' | 'park' | 'elevated' | ZoneKind | ServiceKind;

export const ZONE_KINDS: ReadonlySet<TileKind> = new Set<TileKind>(['R', 'C', 'I']);
export const SERVICE_KINDS: ReadonlySet<TileKind> = new Set<TileKind>(['School', 'Clinic', 'Police', 'Transit', 'Coal']);

export function isZone(kind: TileKind): kind is ZoneKind {
  return ZONE_KINDS.has(kind);
}

export function isService(kind: TileKind): kind is ServiceKind {
  return SERVICE_KINDS.has(kind);
}

/** One road running through a block along one axis. */
export interface RoadLane {
  tier: RoadTier;
  /** Position across the road, 0 … width − 1. */
  lane: number;
  /** The road's width in blocks. */
  width: number;
}

/** A block can carry a road along x, along z, or both (a junction). */
export type RoadAxes = Partial<Record<Axis, RoadLane>>;

/** One block of a straight freeway deck. */
export interface FreewayDeck {
  type: 'deck';
  axis: Axis;
  /** 0 and 2 are the outer lanes, 1 carries the centre barrier. */
  lane: number;
  /** Set where an exit's ramp has peeled this outer lane away: the deck narrows. */
  droppedForExit: number | null;
  /** The narrowed edge is open (painted line, no rail) where the ramp is still alongside. */
  dropOpen: boolean;
}

/**
 * One block of an exit ramp. A ramp starts beside a freeway's outer lane and runs
 * RAMP_BLOCKS blocks along it, descending, to land on a street at its foot.
 */
export interface RampPlacement {
  /** Unique per ramp. */
  id: number;
  /** The exit (four ramps) this ramp belongs to. */
  exitId: number;
  /** Which block of the ramp this is, 0 at the freeway. */
  step: number;
  axis: Axis;
  /** Travel direction along the axis, +1 or -1. */
  direction: number;
  /** Which side of the freeway, -1 or +1. */
  side: number;
  /** Along-axis block coordinate of the ramp's first block. */
  startAlong: number;
  /** Across-axis block coordinate of the ramp's centre line. */
  line: number;
  /** The street block the ramp lands on. */
  footIndex: number;
}

export interface RampSegment {
  type: 'ramp';
  axis: Axis;
  ramp: RampPlacement;
}

export type ElevatedStructure = FreewayDeck | RampSegment;

/** Services drawn across several blocks: the anchor draws the building, the parts stay bare. */
export type ServiceRole = 'single' | 'anchor' | 'part';

/**
 * One block of the map, as everything outside the map's storage sees it.
 *
 * Two kinds of object implement it:
 * - a live view returned by CityMap.tile(), whose fields read and write the map's chunk arrays;
 * - a TileRecord, a plain value used to build a block before CityMap.setTile() writes it.
 */
export abstract class Tile {
  abstract readonly kind: TileKind;
  /** Stable 0–1 value for this block's visual variety. */
  abstract readonly seed: number;
  /** Development level 0 … 3 for zones; 1 for anything built. */
  abstract level: number;
  abstract serviceRole: ServiceRole;
  /** The roads through this block. Assign a whole new object to change them (or use setRoadAxis). */
  abstract roadAxes: RoadAxes;
  abstract lot: Lot | null;
  abstract elevated: ElevatedStructure | null;
  /** The planned freeway that claimed this block, if any. */
  abstract freewayRouteId: number | null;
  /** Derived by the road network: traffic lights stand here. */
  abstract hasSignals: boolean;
  /** Derived by the road network: a boulevard's median opens here for turning traffic. */
  abstract medianGap: boolean;

  /** Set or clear the road along one axis. */
  setRoadAxis(axis: Axis, road: RoadLane | undefined): void {
    const { x, z } = this.roadAxes;
    const updated = { x: axis === 'x' ? road : x, z: axis === 'z' ? road : z };
    const roads: RoadAxes = {};
    if (updated.x) roads.x = updated.x;
    if (updated.z) roads.z = updated.z;
    this.roadAxes = roads;
  }

  get isRoad(): boolean {
    return this.kind === 'road';
  }

  get isJunction(): boolean {
    const { x, z } = this.roadAxes;
    return this.isRoad && x !== undefined && z !== undefined;
  }

  /** The biggest road through this block. */
  get mainRoad(): RoadLane | undefined {
    const { x, z } = this.roadAxes;
    if (!x) return z;
    if (!z) return x;
    return ROAD_TIERS[z.tier].rank > ROAD_TIERS[x.tier].rank ? z : x;
  }

  get mainRoadTier(): RoadTier | undefined {
    return this.mainRoad?.tier;
  }

  get deck(): FreewayDeck | null {
    const elevated = this.elevated;
    return elevated?.type === 'deck' ? elevated : null;
  }

  get ramp(): RampPlacement | null {
    const elevated = this.elevated;
    return elevated?.type === 'ramp' ? elevated.ramp : null;
  }

  /** Whether a large road runs through along this axis. */
  hasLargeRoadAlong(axis: Axis): boolean {
    return this.roadAxes[axis]?.tier === 'large';
  }

  /** A new block of another kind that keeps this one's freeway structure and claim (and its roads, if a road). */
  convertTo(kind: TileKind, seed: number = this.seed): TileRecord {
    const tile = new TileRecord(kind, seed);
    tile.elevated = this.elevated;
    tile.freewayRouteId = this.freewayRouteId;
    if (kind === 'road') tile.roadAxes = { ...this.roadAxes };
    return tile;
  }
}

/** A block as a plain value: build one, then write it with CityMap.setTile(). */
export class TileRecord extends Tile {
  level: number;
  serviceRole: ServiceRole = 'single';
  roadAxes: RoadAxes = {};
  lot: Lot | null = null;
  elevated: ElevatedStructure | null = null;
  freewayRouteId: number | null = null;
  hasSignals = false;
  medianGap = false;

  constructor(
    readonly kind: TileKind,
    readonly seed: number,
    level?: number,
  ) {
    super();
    this.level = level ?? (isZone(kind) || kind === 'grass' ? 0 : 1);
  }
}
