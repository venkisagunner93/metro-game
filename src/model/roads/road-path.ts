/* A road that doesn't follow the grid: a diagonal, or the curve joining a diagonal to another road.

   A path is a centre line (in blocks: block (c, r) spans c…c+1, r…r+1) and a size. Its band is as
   wide as the same road on the grid (1, 2 or 3 blocks). Every block the band touches becomes a road
   block with no grid direction; the leftover corners of those blocks are verges. Cars drive along
   the blocks under the centre line. */

import { smoothCorners } from '../freeways/freeway-draft';
import { resamplePolyline } from '../shared/polyline';
import { ROAD_TIERS, type RoadTier } from './road-tiers';

/** Distance between samples along a path, in blocks. */
export const PATH_SAMPLE_SPACING = 0.25;
/** How tightly each size of road turns a corner: the radius of its centre line, in blocks. */
export const CURVE_RADIUS: Readonly<Record<Exclude<RoadTier, 'highway'>, number>> = { small: 2, medium: 3, large: 4.5 };

/**
 * The band counts as this little bit narrower when deciding which blocks it covers, so a band whose
 * edge runs exactly along a block boundary doesn't claim the blocks beside it.
 */
const FOOTPRINT_INSET = 0.02;
/** A block becomes road when the band reaches this close to its middle (allowing for sampling). */
const ROAD_BLOCK_TOLERANCE = 0.04;

export interface PathFrame {
  column: number;
  row: number;
  /** Unit vector along the path. */
  tangentColumn: number;
  tangentRow: number;
  /** Unit vector to the path's left (the tangent turned a quarter, towards smaller row for a path going east). */
  normalColumn: number;
  normalRow: number;
}

/**
 * A place for a zoning cell beside a road: which side (+1 is the frame's normal), how far along
 * (in cells) and how deep (0 touches the road), its middle in blocks, and the road's direction there.
 */
export interface FrontagePlace {
  number: number;
  side: 1 | -1;
  along: number;
  depth: number;
  column: number;
  row: number;
  tangentColumn: number;
  tangentRow: number;
}

export class RoadPath {
  readonly samples: [number, number][];
  readonly width: number;
  /** Blocks the band covers, as indices into a grid of `gridSize` columns. */
  readonly footprint: number[];
  /** Blocks under the centre line, in order along the path, without repeats: where cars drive. */
  readonly centreBlocks: number[];
  /**
   * Blocks that become road: those whose middle the band covers, and those under the centre line.
   * The rest of the footprint (blocks the band only clips) stays land, which can be zoned.
   */
  readonly roadBlocks: number[];
  private cachedBounds: readonly [number, number, number, number] | null = null;

  constructor(
    readonly id: number,
    readonly tier: Exclude<RoadTier, 'highway'>,
    readonly points: readonly (readonly [number, number])[],
    private readonly gridSize: number,
  ) {
    // Corners between the points are rounded into curves.
    const samples = resamplePolyline(smoothCorners(points, CURVE_RADIUS[tier]), PATH_SAMPLE_SPACING);
    const last = points[points.length - 1];
    const lastSample = samples[samples.length - 1];
    if (last && lastSample && Math.hypot(last[0] - lastSample[0], last[1] - lastSample[1]) > 1e-6) samples.push([last[0], last[1]]);
    this.samples = samples;
    this.width = ROAD_TIERS[tier].widthInBlocks;
    this.footprint = this.findFootprint();
    this.centreBlocks = this.findCentreBlocks();
    const centres = new Set(this.centreBlocks);
    this.roadBlocks = this.footprint.filter((index) => centres.has(index) || this.nearestSample((index % gridSize) + 0.5, Math.floor(index / gridSize) + 0.5).distance <= this.width / 2 + ROAD_BLOCK_TOLERANCE);
  }

  /** The frame at a distance along the centre line, in blocks from its start. */
  frameAt(distance: number): PathFrame {
    return this.frame(Math.round(distance / PATH_SAMPLE_SPACING));
  }

  /**
   * Where zoning cells sit along both sides of the road: one-block squares in rows `depth` deep,
   * lined up with the road (so they turn with it), the first row starting at the band's edge.
   * `number` identifies a place on this path; it stays the same while the path's start does.
   */
  frontagePlaces(depth: number): FrontagePlace[] {
    const count = Math.floor(this.length + 1e-6);
    const lead = (this.length - count) / 2;
    const places: FrontagePlace[] = [];
    for (const side of [1, -1] as const) {
      for (let along = 0; along < count; along++) {
        const frame = this.frameAt(lead + along + 0.5);
        for (let row = 0; row < depth; row++) {
          const offset = side * (this.width / 2 + row + 0.5);
          places.push({
            number: ((side > 0 ? 0 : count) + along) * depth + row,
            side, along, depth: row,
            column: frame.column + frame.normalColumn * offset,
            row: frame.row + frame.normalRow * offset,
            tangentColumn: frame.tangentColumn,
            tangentRow: frame.tangentRow,
          });
        }
      }
    }
    return places;
  }

  /** The box around the centre line, in blocks: [min column, min row, max column, max row]. */
  get bounds(): readonly [number, number, number, number] {
    if (!this.cachedBounds) {
      let minColumn = Number.POSITIVE_INFINITY;
      let minRow = Number.POSITIVE_INFINITY;
      let maxColumn = Number.NEGATIVE_INFINITY;
      let maxRow = Number.NEGATIVE_INFINITY;
      for (const [column, row] of this.samples) {
        minColumn = Math.min(minColumn, column);
        minRow = Math.min(minRow, row);
        maxColumn = Math.max(maxColumn, column);
        maxRow = Math.max(maxRow, row);
      }
      this.cachedBounds = [minColumn, minRow, maxColumn, maxRow];
    }
    return this.cachedBounds;
  }

  /** Whether a point (in blocks) could be within `reach` of the centre line: a quick test before measuring. */
  isWithinBounds(column: number, row: number, reach: number): boolean {
    const [minColumn, minRow, maxColumn, maxRow] = this.bounds;
    return column >= minColumn - reach && column <= maxColumn + reach && row >= minRow - reach && row <= maxRow + reach;
  }

  /**
   * Where the road runs past a point (in blocks): its distance from the centre line, the unit
   * direction across the road from the centre line towards the point, and how far past the road's
   * end the point is (0 beside the road).
   */
  awayFrom(column: number, row: number): { distance: number; awayColumn: number; awayRow: number; pastEnd: number } {
    const { sample } = this.nearestSample(column, row);
    const frame = this.frame(sample);
    const offsetColumn = column - frame.column;
    const offsetRow = row - frame.row;
    // Measured across the road, so a point past the road's end still gets a sideways direction;
    // `pastEnd` says how far past the end it is, along the road.
    const across = offsetColumn * frame.normalColumn + offsetRow * frame.normalRow;
    const sign = across >= 0 ? 1 : -1;
    const atEnd = sample === 0 || sample === this.lastSample;
    const pastEnd = atEnd ? Math.abs(offsetColumn * frame.tangentColumn + offsetRow * frame.tangentRow) : 0;
    return { distance: Math.abs(across), awayColumn: frame.normalColumn * sign, awayRow: frame.normalRow * sign, pastEnd };
  }

  get lastSample(): number {
    return this.samples.length - 1;
  }

  /** Length along the centre line, in blocks. */
  get length(): number {
    let total = 0;
    for (let sample = 1; sample < this.samples.length; sample++) {
      const [fromColumn, fromRow] = this.samples[sample - 1] ?? [0, 0];
      const [toColumn, toRow] = this.samples[sample] ?? [0, 0];
      total += Math.hypot(toColumn - fromColumn, toRow - fromRow);
    }
    return total;
  }

  frame(sampleNumber: number): PathFrame {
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
      normalColumn: tangentRow / length,
      normalRow: -tangentColumn / length,
    };
  }

  private indexAt(column: number, row: number): number {
    if (column < 0 || row < 0 || column >= this.gridSize || row >= this.gridSize) return -1;
    return row * this.gridSize + column;
  }

  /** Every block the band (plus a hair) overlaps, found by sampling across the band at each sample. */
  private findFootprint(): number[] {
    const blocks = new Set<number>();
    const halfWidth = this.width / 2 - FOOTPRINT_INSET;
    const acrossSteps = Math.ceil(halfWidth / 0.1);
    for (let sample = 0; sample <= this.lastSample; sample++) {
      const frame = this.frame(sample);
      for (let step = -acrossSteps; step <= acrossSteps; step++) {
        const offset = (step / acrossSteps) * halfWidth;
        const index = this.indexAt(Math.floor(frame.column + frame.normalColumn * offset), Math.floor(frame.row + frame.normalRow * offset));
        if (index >= 0) blocks.add(index);
      }
    }
    return [...blocks].sort((first, second) => first - second);
  }

  private findCentreBlocks(): number[] {
    const blocks: number[] = [];
    for (const [column, row] of this.samples) {
      const index = this.indexAt(Math.floor(column), Math.floor(row));
      if (index >= 0 && blocks[blocks.length - 1] !== index) blocks.push(index);
    }
    return blocks;
  }

  /**
   * At each end of the path, its last centre block and the block just beyond it, straight on along
   * the path: where the path joins whatever road continues there.
   */
  get endJoins(): { endBlock: number; beyond: number }[] {
    const joins: { endBlock: number; beyond: number }[] = [];
    for (const atStart of [true, false]) {
      const endBlock = atStart ? this.centreBlocks[0] : this.centreBlocks[this.centreBlocks.length - 1];
      const point = atStart ? this.samples[0] : this.samples[this.lastSample];
      if (endBlock === undefined || !point) continue;
      const frame = this.frame(atStart ? 0 : this.lastSample);
      const outward = atStart ? -1 : 1;
      const beyond = this.indexAt(Math.floor(point[0] + frame.tangentColumn * outward * 0.6), Math.floor(point[1] + frame.tangentRow * outward * 0.6));
      if (beyond >= 0 && beyond !== endBlock) joins.push({ endBlock, beyond });
    }
    return joins;
  }

  /** The sample nearest a point (in blocks), and how far the centre line is from it there. */
  nearestSample(column: number, row: number): { sample: number; distance: number } {
    let sample = 0;
    let distance = Number.POSITIVE_INFINITY;
    this.samples.forEach(([sampleColumn, sampleRow], sampleNumber) => {
      const here = Math.hypot(sampleColumn - column, sampleRow - row);
      if (here < distance) {
        distance = here;
        sample = sampleNumber;
      }
    });
    return { sample, distance };
  }

  /**
   * Whether this road's band covers a point (in blocks), allowing `margin` beyond its edges. With
   * `awayFrom`, only by the band well along the road from that sample: where it crosses itself.
   */
  covers(column: number, row: number, margin = 0, awayFrom?: number): boolean {
    if (awayFrom === undefined) return this.nearestSample(column, row).distance <= this.width / 2 + margin;
    const gap = Math.ceil((this.width + 0.5) / PATH_SAMPLE_SPACING);
    const reach = this.width / 2 + margin;
    return this.samples.some(([sampleColumn, sampleRow], sample) => Math.abs(sample - awayFrom) > gap && Math.hypot(sampleColumn - column, sampleRow - row) <= reach);
  }

  /**
   * Where the centre line crosses a line along `axis` (a grid road lane's centre line, at `across`
   * on the other axis): the positions along `axis`, in blocks.
   */
  crossingsOfLine(axis: 'x' | 'z', across: number): number[] {
    const found: number[] = [];
    for (let sample = 0; sample < this.lastSample; sample++) {
      const [fromColumn, fromRow] = this.samples[sample] ?? [0, 0];
      const [toColumn, toRow] = this.samples[sample + 1] ?? [0, 0];
      const [fromAcross, toAcross, fromAlong, toAlong] = axis === 'x'
        ? [fromRow, toRow, fromColumn, toColumn]
        : [fromColumn, toColumn, fromRow, toRow];
      if (fromAcross === toAcross || (fromAcross - across) * (toAcross - across) > 0) continue;
      const along = fromAlong + (toAlong - fromAlong) * (across - fromAcross) / (toAcross - fromAcross);
      if (found.every((other) => Math.abs(other - along) > 1e-6)) found.push(along);
    }
    return found;
  }

  /**
   * Whether the path runs across a grid road along `axis` at block `index`, rather than along it:
   * only then is it a crossing (a path carrying on in a grid road's direction just continues it).
   */
  crossesGridRoadAt(index: number, axis: 'x' | 'z'): boolean {
    const column = (index % this.gridSize) + 0.5;
    const row = Math.floor(index / this.gridSize) + 0.5;
    const frame = this.frame(this.nearestSample(column, row).sample);
    const along = axis === 'x' ? Math.abs(frame.tangentColumn) : Math.abs(frame.tangentRow);
    return along < 0.9;
  }

  /** The centre blocks before and after `index` along this path (cars can drive both ways). */
  centreNeighbours(index: number): number[] {
    const position = this.centreBlocks.indexOf(index);
    if (position < 0) return [];
    const found: number[] = [];
    const before = this.centreBlocks[position - 1];
    const after = this.centreBlocks[position + 1];
    if (before !== undefined) found.push(before);
    if (after !== undefined) found.push(after);
    return found;
  }
}
