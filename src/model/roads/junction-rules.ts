/* What happens where two roads meet. The player draws roads; junctions sort themselves out.

   Road names as the player sees them: a road is one block wide, an avenue two (one direction per
   block, a double yellow line between them), a boulevard three (a planted median in the middle).

   - road meets road: nothing; drivers give way. No crosswalks, no lights.
   - road meets avenue or boulevard: the road has a stop sign; the bigger road doesn't stop.
     Crosswalks across the road only: with no lights, nobody crosses the avenue or boulevard here.
   - avenue or boulevard meets avenue or boulevard: traffic lights and crosswalks.

   Through every junction the avenue's centre line has a gap and the boulevard's median opens, with
   a turn pocket in the median just before the junction. */

import type { Tile } from '../map/tile';
import type { RoadTier } from './road-tiers';

export type JunctionControl = 'open' | 'stop' | 'signals';

/** The player's names for the drawable road sizes. */
export const ROAD_NAMES: Readonly<Record<Exclude<RoadTier, 'highway'>, string>> = {
  small: 'Road',
  medium: 'Avenue',
  large: 'Boulevard',
};

/** How a junction of these two roads is controlled. */
export function junctionControl(first: RoadTier, second: RoadTier): JunctionControl {
  const firstIsRoad = first === 'small';
  const secondIsRoad = second === 'small';
  if (firstIsRoad && secondIsRoad) return 'open';
  if (firstIsRoad || secondIsRoad) return 'stop';
  return 'signals';
}

/** The control of a junction block (a block where roads along x and z cross), or null elsewhere. */
export function junctionControlOf(tile: Tile): JunctionControl | null {
  const { x: alongX, z: alongZ } = tile.roadAxes;
  if (!tile.isRoad || !alongX || !alongZ) return null;
  return junctionControl(alongX.tier, alongZ.tier);
}

/**
 * Whether a junction has a crosswalk across an arm of a road of this size. Where two roads meet,
 * none. At a stop sign, people cross the road but not the avenue or boulevard (no lights stop its
 * traffic). At traffic lights, every arm.
 */
export function hasCrosswalkAcross(control: JunctionControl, armTier: RoadTier): boolean {
  if (control === 'open') return false;
  if (control === 'stop') return armTier === 'small';
  return true;
}
