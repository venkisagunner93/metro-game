/* How a block's fields are packed into small numbers for the chunk arrays. */

import { ROAD_TIERS, type RoadTier } from '../../roads/road-tiers';
import type { RoadLane, ServiceRole, TileKind } from '../tile';

/** Kind codes: the position in this list. Grass is 0, so empty memory reads as grass. */
export const TILE_KIND_CODES: readonly TileKind[] = ['grass', 'road', 'park', 'elevated', 'R', 'C', 'I', 'School', 'Clinic', 'Police', 'Transit', 'Coal'];
const KIND_CODE = new Map<TileKind, number>(TILE_KIND_CODES.map((kind, code) => [kind, code]));

export function encodeKind(kind: TileKind): number {
  const code = KIND_CODE.get(kind);
  if (code === undefined) throw new Error(`Unknown tile kind ${kind}`);
  return code;
}

export function decodeKind(code: number): TileKind {
  return TILE_KIND_CODES[code] ?? 'grass';
}

const TIER_ORDER = Object.keys(ROAD_TIERS) as RoadTier[];

/**
 * A road through a block in one byte: 0 for none, otherwise 1 + tier + 4 × lane + 16 × (width − 1).
 * Tiers 0–3, lanes 0–2 and widths 1–3 all fit with room to spare.
 */
export function encodeRoadLane(road: RoadLane | undefined): number {
  if (!road) return 0;
  const tier = TIER_ORDER.indexOf(road.tier);
  if (tier < 0 || road.lane < 0 || road.lane > 3 || road.width < 1 || road.width > 3) throw new Error(`Road lane out of range: ${JSON.stringify(road)}`);
  return 1 + tier + 4 * road.lane + 16 * (road.width - 1);
}

export function decodeRoadLane(code: number): RoadLane | undefined {
  if (code === 0) return undefined;
  const packed = code - 1;
  const tier = TIER_ORDER[packed % 4];
  if (!tier) return undefined;
  return { tier, lane: Math.floor(packed / 4) % 4, width: Math.floor(packed / 16) + 1 };
}

/* Flag bits. */
export const SIGNALS_BIT = 1;
export const MEDIAN_GAP_BIT = 2;
const SERVICE_ROLE_SHIFT = 2;
const SERVICE_ROLE_MASK = 0b1100;
export const SERVICE_ROLE_CODES: readonly ServiceRole[] = ['single', 'anchor', 'part'];

export function readServiceRole(flags: number): ServiceRole {
  return SERVICE_ROLE_CODES[(flags & SERVICE_ROLE_MASK) >> SERVICE_ROLE_SHIFT] ?? 'single';
}

export function writeServiceRole(flags: number, role: ServiceRole): number {
  return (flags & ~SERVICE_ROLE_MASK) | (SERVICE_ROLE_CODES.indexOf(role) << SERVICE_ROLE_SHIFT);
}

/** Seeds are stored in 16 bits: plenty for picking colours and shapes. */
export const SEED_SCALE = 65535;

/**
 * The look seed of a block nobody has touched: the same value the starting city's generator has
 * always given it, so a block reads the same whether or not its chunk exists.
 */
export function defaultSeed(column: number, row: number): number {
  const hash = (column * 73 + row * 151 + column * row * 7) % 100;
  return ((hash * 9301 + 49297) % 233280) / 233280;
}
