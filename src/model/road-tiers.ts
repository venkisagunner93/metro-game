/* The four road sizes. A road of width 2 or 3 occupies that many parallel blocks,
   one "lane" each; lane numbers count across the road from 0. */

export type RoadTier = 'small' | 'medium' | 'large' | 'highway';

export interface RoadTierSpec {
  /** Blocks across. */
  widthInBlocks: 1 | 2 | 3;
  /** Bigger roads outrank smaller ones where they cross. */
  rank: number;
  /** Asphalt colour. */
  colorHex: number;
  /** $M per block built. */
  costPerBlock: number;
  /** How much faster cars drive on it. */
  speedFactor: number;
}

export const ROAD_TIERS: Readonly<Record<RoadTier, RoadTierSpec>> = {
  small: { widthInBlocks: 1, rank: 0, colorHex: 0x5d626b, costPerBlock: 0.1, speedFactor: 1 },
  medium: { widthInBlocks: 2, rank: 1, colorHex: 0x52575f, costPerBlock: 0.15, speedFactor: 1.3 },
  large: { widthInBlocks: 3, rank: 2, colorHex: 0x4a4f57, costPerBlock: 0.2, speedFactor: 1.5 },
  highway: { widthInBlocks: 3, rank: 3, colorHex: 0x3c4046, costPerBlock: 0.3, speedFactor: 2 },
};

/**
 * Where each lane sits relative to the line the player drew, in blocks across.
 * Lane numbers are positions in this list: a large road's lanes 0, 1, 2 sit at -1, 0, +1.
 */
export function laneOffsets(tier: RoadTier): readonly number[] {
  switch (ROAD_TIERS[tier].widthInBlocks) {
    case 1: return [0];
    case 2: return [0, 1];
    case 3: return [-1, 0, 1];
  }
}
