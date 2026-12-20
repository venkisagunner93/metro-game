/* The shape of an exit ramp, shared by the model (traffic, curbs) and the renderer. */

import { HALF_GRID } from '../config';
import type { RampPlacement } from './tile';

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

/**
 * Width of a ramp at a distance along it. Every ramp, off or on, is one lane where it meets the
 * freeway and opens to two lanes soon after, widening outward: that's what carries it clear of the
 * deck so it reads as its own ramp. (In the original design on-ramps stayed one lane, tucked inside
 * the freeway's outline, and looked missing from above.)
 */
export function rampWidth(distance: number): number {
  return RAMP_LANE_WIDTH * (1 + smoothStep((distance - 0.8) / 1.5));
}

/**
 * Across-axis offset of the ramp's centre line from `ramp.line` at a distance: the inner edge stays
 * in line with the freeway lane, so the ramp widens outward.
 */
export function rampCentreAcross(ramp: RampPlacement, distance: number): number {
  return ramp.line - ramp.side * 0.75 + ramp.side * (rampWidth(distance) - RAMP_LANE_WIDTH) / 2;
}

/** World point on the ramp's centre line at a distance from where it leaves the freeway. */
export function rampPoint(ramp: RampPlacement, distance: number): { x: number; y: number; z: number } {
  const along = ramp.startAlong - 0.5 * ramp.direction + distance * ramp.direction;
  const across = rampCentreAcross(ramp, distance);
  const column = ramp.axis === 'x' ? along : across;
  const row = ramp.axis === 'x' ? across : along;
  return { x: column - HALF_GRID + 0.5, y: rampHeight(distance), z: row - HALF_GRID + 0.5 };
}
