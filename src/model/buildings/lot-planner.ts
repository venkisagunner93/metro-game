/* Forms, grows, shrinks and clears lots. A lot needs a street along at least one edge. */

import type { BuildingNamer } from './building-namer';
import type { CityMap } from '../map/city-map';
import { columnOf, indexAt, isInsideGrid, rowOf } from '../map/grid';
import { Lot, type Frontage } from './lot';
import type { RandomSource } from '../shared/random';
import { isZone, type ZoneKind } from '../map/tile';

/** Lot shapes per zone as [width, height, weight]; heavier shapes are tried first more often. */
const LOT_SHAPES: Readonly<Record<ZoneKind, readonly (readonly [number, number, number])[]>> = {
  R: [[1, 1, 5], [1, 2, 4], [1, 3, 1.5], [2, 2, 2.5], [2, 3, 1.5], [3, 3, 1]],
  C: [[1, 1, 2], [1, 2, 3], [1, 3, 2], [2, 2, 3], [2, 3, 2], [3, 3, 1.5]],
  I: [[1, 1, 1], [1, 2, 2], [1, 3, 1], [2, 2, 3], [2, 3, 2.5], [3, 3, 2]],
};

export class LotPlanner {
  constructor(
    private readonly map: CityMap,
    private readonly namer: BuildingNamer,
    private readonly random: RandomSource,
  ) {}

  /** Whether any edge of the rectangle runs along a street. */
  touchesStreet(column: number, row: number, width: number, height: number): boolean {
    for (let alongColumn = column; alongColumn < column + width; alongColumn++) {
      if (this.map.isStreetAt(alongColumn, row - 1) || this.map.isStreetAt(alongColumn, row + height)) return true;
    }
    for (let alongRow = row; alongRow < row + height; alongRow++) {
      if (this.map.isStreetAt(column - 1, alongRow) || this.map.isStreetAt(column + width, alongRow)) return true;
    }
    return false;
  }

  lotTouchesStreet(lot: Lot): boolean {
    return this.touchesStreet(lot.column, lot.row, lot.width, lot.height);
  }

  /** The side with the most street along it; the building faces that way. */
  frontageOf(lot: Lot): Frontage {
    const streetBlocks: Record<Frontage, number> = { N: 0, S: 0, W: 0, E: 0 };
    for (let column = lot.column; column < lot.column + lot.width; column++) {
      if (this.map.isStreetAt(column, lot.row - 1)) streetBlocks.N++;
      if (this.map.isStreetAt(column, lot.row + lot.height)) streetBlocks.S++;
    }
    for (let row = lot.row; row < lot.row + lot.height; row++) {
      if (this.map.isStreetAt(lot.column - 1, row)) streetBlocks.W++;
      if (this.map.isStreetAt(lot.column + lot.width, row)) streetBlocks.E++;
    }
    const sides: Frontage[] = ['N', 'S', 'W', 'E'];
    return sides.reduce((best, side) => (streetBlocks[side] > streetBlocks[best] ? side : best), 'N');
  }

  /**
   * Try to form a lot that includes block `index`, at `level`. Shapes are tried in a weighted
   * random order, and for each shape every placement that covers the block. Returns null when
   * no shape fits on free, same-zone land touching a street.
   */
  formLot(index: number, level: number): Lot | null {
    const zone = this.map.tile(index).kind;
    if (!isZone(zone)) return null;
    const startColumn = columnOf(index);
    const startRow = rowOf(index);

    for (const [width, height] of this.shapesInTryOrder(zone)) {
      for (const [columnOffset, rowOffset] of this.placementsInRandomOrder(width, height)) {
        const column = startColumn - columnOffset;
        const row = startRow - rowOffset;
        if (!isInsideGrid(column, row) || !isInsideGrid(column + width - 1, row + height - 1)) continue;
        if (!this.isFreeZoneLand(column, row, width, height, zone)) continue;
        if (!this.touchesStreet(column, row, width, height)) continue;

        const lot = new Lot(column, row, width, height, zone, level, this.random.next());
        for (const tileIndex of lot.tiles) {
          const tile = this.map.tile(tileIndex);
          tile.lot = lot;
          tile.level = level;
        }
        lot.frontage = this.frontageOf(lot);
        this.namer.assign(lot);
        this.map.markLotChanged(lot);
        return lot;
      }
    }
    return null;
  }

  setLevel(lot: Lot, level: number): void {
    lot.level = level;
    lot.seed = this.random.next();
    for (const tileIndex of lot.tiles) {
      const tile = this.map.tile(tileIndex);
      if (tile.lot === lot) tile.level = level;
    }
    this.map.markLotChanged(lot);
  }

  /** Demolish the building; its blocks become empty zoned land. */
  removeLot(lot: Lot): void {
    for (const tileIndex of lot.tiles) {
      const tile = this.map.tile(tileIndex);
      if (tile.lot === lot) {
        tile.lot = null;
        tile.level = 0;
      }
    }
    lot.level = 0;
    this.map.markLotRemoved(lot);
  }

  /** One level down, or gone if it was level 1. */
  shrink(lot: Lot): void {
    if (lot.level > 1) this.setLevel(lot, lot.level - 1);
    else this.removeLot(lot);
  }

  private isFreeZoneLand(column: number, row: number, width: number, height: number, zone: ZoneKind): boolean {
    for (let alongRow = row; alongRow < row + height; alongRow++) {
      for (let alongColumn = column; alongColumn < column + width; alongColumn++) {
        const tile = this.map.tile(indexAt(alongColumn, alongRow));
        if (tile.kind !== zone || tile.lot) return false;
      }
    }
    return true;
  }

  /** Both orientations of every shape, ordered by weighted random draw (heavier first, usually). */
  private shapesInTryOrder(zone: ZoneKind): (readonly [number, number])[] {
    const candidates: { shape: readonly [number, number]; weight: number }[] = [];
    for (const [width, height, weight] of LOT_SHAPES[zone]) {
      candidates.push({ shape: [width, height], weight });
      if (width !== height) candidates.push({ shape: [height, width], weight });
    }
    return candidates
      .map((candidate) => ({ shape: candidate.shape, key: Math.pow(this.random.next(), 1 / candidate.weight) }))
      .sort((first, second) => second.key - first.key)
      .map((candidate) => candidate.shape);
  }

  private placementsInRandomOrder(width: number, height: number): [number, number][] {
    const placements: [number, number][] = [];
    for (let rowOffset = 0; rowOffset < height; rowOffset++) {
      for (let columnOffset = 0; columnOffset < width; columnOffset++) placements.push([columnOffset, rowOffset]);
    }
    for (let position = placements.length - 1; position > 0; position--) {
      const swapWith = Math.floor(this.random.next() * (position + 1));
      const held = placements[position] as [number, number];
      placements[position] = placements[swapWith] as [number, number];
      placements[swapWith] = held;
    }
    return placements;
  }
}
