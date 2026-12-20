/* The shape of an exit ramp, shared by the model (traffic, curbs) and the renderer. */

import { HALF_GRID } from '../../config';
import type { RampPlacement } from '../map/tile';

/** Height of a freeway deck above the street. */
export const DECK_HEIGHT = 1.3;
/** A ramp runs this many blocks; its foot lands on the block after the last one. */
export const RAMP_BLOCKS = 7;
/** For the first PEEL_DISTANCE blocks the ramp stays at deck height, moving away from the freeway. */
export const PEEL_DISTANCE = 0.5;
/** Width of one ramp lane, in blocks. */
export const RAMP_LANE_WIDTH = 0.5;

/** Hermite ease from 0 to 1 over 0 … 1, clamped outside. */
export function smoothStep(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

/** Ramp height at distance `distance` from where it leaves the freeway: mostly a constant grade, eased at both ends. */
export function rampHeight(distance: number): number {
  if (distance <= PEEL_DISTANCE) return DECK_HEIGHT;
  const progress = Math.min(1, (distance - PEEL_DISTANCE) / (RAMP_BLOCKS - PEEL_DISTANCE));
  return DECK_HEIGHT * (1 - (0.5 * progress + 0.5 * smoothStep(progress)));
}

/** Off-ramps leave on the traffic's own side; the others are on-ramps joining it. */
export function isOffRamp(ramp: RampPlacement): boolean {
  return ramp.axis === 'x' ? ramp.direction === ramp.side : ramp.direction === -ramp.side;
}

export type RampKind = 'off' | 'on';

export function rampKindOf(ramp: RampPlacement): RampKind {
  return isOffRamp(ramp) ? 'off' : 'on';
}

/**
 * How far a ramp's outer edge reaches out from the narrowed freeway deck's edge, at a distance
 * along the ramp: one lane where it leaves the freeway, opening to two lanes' reach by the street.
 */
export function rampReach(distance: number): number {
  return RAMP_LANE_WIDTH * (1 + smoothStep((distance - 0.8) / 1.5));
}

/**
 * Width of a ramp at a distance along it. An exit fills its whole reach, opening to two lanes
 * (left and right turns) at the street. An entry is a single lane, the right turn from the street,
 * running right against the freeway deck all the way up to where it joins.
 */
export function rampWidth(distance: number, kind: RampKind): number {
  return kind === 'off' ? rampReach(distance) : RAMP_LANE_WIDTH;
}

/** How far out from the narrowed deck's edge a ramp's centre line runs: every ramp hugs the deck. */
export function rampCentreFromDeckEdge(distance: number, kind: RampKind): number {
  return rampWidth(distance, kind) / 2;
}

/**
 * Across-axis block coordinate of a ramp's centre line at a distance. The deck beside the ramp keeps
 * only the inner half of its outer lane, so its edge is the outer lane's centre line, `line − side`.
 */
export function rampCentreAcross(ramp: RampPlacement, distance: number): number {
  return ramp.line - ramp.side + ramp.side * rampCentreFromDeckEdge(distance, rampKindOf(ramp));
}

/** World point on the ramp's centre line at a distance from where it leaves the freeway. */
export function rampPoint(ramp: RampPlacement, distance: number): { x: number; y: number; z: number } {
  const along = ramp.startAlong - 0.5 * ramp.direction + distance * ramp.direction;
  const across = rampCentreAcross(ramp, distance);
  const column = ramp.axis === 'x' ? along : across;
  const row = ramp.axis === 'x' ? across : along;
  return { x: column - HALF_GRID + 0.5, y: rampHeight(distance), z: row - HALF_GRID + 0.5 };
}

/**
 * The dashed line between an exit's two lanes, shared by every renderer so all ramps match:
 * dashes an eighth of a block long with equal gaps, drawn wherever the ramp is wide enough for two
 * lanes, set slightly in towards the freeway.
 */
export const RAMP_DIVIDER = {
  dashLength: 0.125,
  period: 0.25,
  halfWidth: 0.018,
  /** How far the line sits in from the ramp's centre, towards the freeway. */
  insetTowardsFreeway: 0.03,
  /** Only ramps at least this wide get a divider. */
  minimumRampWidth: 0.75,
} as const;

/** The stretches of divider dash between two distances along a ramp, as [from, to] distances. */
export function rampDividerDashes(fromDistance: number, toDistance: number, kind: RampKind): [number, number][] {
  const start = Math.min(fromDistance, toDistance);
  const end = Math.max(fromDistance, toDistance);
  const dashes: [number, number][] = [];
  for (let dashStart = Math.floor(start / RAMP_DIVIDER.period) * RAMP_DIVIDER.period; dashStart < end; dashStart += RAMP_DIVIDER.period) {
    const clippedStart = Math.max(start, dashStart);
    const clippedEnd = Math.min(end, dashStart + RAMP_DIVIDER.dashLength);
    if (clippedEnd - clippedStart < 1e-6) continue;
    if (rampWidth((clippedStart + clippedEnd) / 2, kind) <= RAMP_DIVIDER.minimumRampWidth) continue;
    dashes.push([clippedStart, clippedEnd]);
  }
  return dashes;
}

