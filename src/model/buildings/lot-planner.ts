/* Forms, grows, shrinks and clears lots. A lot needs a street along at least one edge. */

import type { BuildingNamer } from './building-namer';
import type { CityMap } from '../map/city-map';
import { columnOf, indexAt, isInsideGrid, rowOf } from '../map/grid';
import { Lot, type Frontage, type LotFacing } from './lot';
import type { RandomSource } from '../shared/random';
import { isZone, type ZoneKind } from '../map/tile';
import type { RoadPath } from '../roads/road-path';

/** Lot shapes per zone as [width, height, weight]; heavier shapes are tried first more often. */
const LOT_SHAPES: Readonly<Record<ZoneKind, readonly (readonly [number, number, number])[]>> = {
  R: [[1, 1, 5], [1, 2, 4], [1, 3, 1.5], [2, 2, 2.5], [2, 3, 1.5], [3, 3, 1]],
  C: [[1, 1, 2], [1, 2, 3], [1, 3, 2], [2, 2, 3], [2, 3, 2], [3, 3, 1.5]],
  I: [[1, 1, 1], [1, 2, 2], [1, 3, 1], [2, 2, 3], [2, 3, 2.5], [3, 3, 2]],
};

/**
 * Half the width of a standard building on a square lot 1 and 2 blocks across, for fitting one
 * beside a road off the grid; bigger lots aren't formed there.
 */
const FACING_HALF_SIZE: readonly number[] = [0.35, 0.8];
/** How far a building facing a road off the grid stands back from the road's edge, in blocks. */
const FACING_SETBACK = 0.12;
/** No corner of it may come closer than this to any road's edge. */
const FACING_CLEARANCE = 0.06;
/** How far its corners may reach past the lot's edge (a turned building's corners stick out). */
const FACING_OVERHANG = 0.2;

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
        // Beside a road off the grid, the building turns to face it: square lots only, and only
        // where a standard building fits clear of the road.
        const facing = this.facingFor(column, row, width, height);
        if (facing === null) continue;

        const lot = new Lot(column, row, width, height, zone, level, this.random.next());
        for (const tileIndex of lot.tiles) {
          const tile = this.map.tile(tileIndex);
          tile.lot = lot;
          tile.level = level;
        }
        lot.frontage = facing === 'square-on' ? this.frontageOf(lot) : 'S';
        lot.facing = facing === 'square-on' ? null : facing;
        this.namer.assign(lot);
        this.map.markLotChanged(lot);
        return lot;
      }
    }
    return null;
  }

  /**
   * How a building on this rectangle would sit: 'square-on' (facing a side, as usual) when no road
   * off the grid runs over it; turned to face that road and moved clear of it when one does; null
   * when it can't fit there.
   */
  facingFor(column: number, row: number, width: number, height: number): LotFacing | 'square-on' | null {
    const paths = new Set<RoadPath>();
    for (let alongRow = row; alongRow < row + height; alongRow++) {
      for (let alongColumn = column; alongColumn < column + width; alongColumn++) {
        for (const path of this.map.paths.at(indexAt(alongColumn, alongRow))) paths.add(path);
      }
    }
    if (paths.size === 0) return 'square-on';
    if (width !== height || width > FACING_HALF_SIZE.length) return null;
    const halfSize = FACING_HALF_SIZE[width - 1] ?? 0;
    const middleColumn = column + width / 2;
    const middleRow = row + height / 2;
    // The nearest road: the building faces it, and backs off until it's clear of its band.
    let nearest: { path: RoadPath; distance: number; awayColumn: number; awayRow: number } | null = null;
    for (const path of paths) {
      const away = path.awayFrom(middleColumn, middleRow);
      if (!nearest || away.distance < nearest.distance) nearest = { path, ...away };
    }
    if (!nearest) return null;
    const shift = Math.max(0, nearest.path.width / 2 + FACING_SETBACK + halfSize - nearest.distance);
    const centreColumn = middleColumn + nearest.awayColumn * shift;
    const centreRow = middleRow + nearest.awayRow * shift;
    // Every corner on the lot (or just over its edge) and off every road.
    const acrossColumn = -nearest.awayRow;
    const acrossRow = nearest.awayColumn;
    for (const [awaySign, acrossSign] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const cornerColumn = centreColumn + (nearest.awayColumn * awaySign + acrossColumn * acrossSign) * halfSize;
      const cornerRow = centreRow + (nearest.awayRow * awaySign + acrossRow * acrossSign) * halfSize;
      if (cornerColumn < column - FACING_OVERHANG || cornerColumn > column + width + FACING_OVERHANG) return null;
      if (cornerRow < row - FACING_OVERHANG || cornerRow > row + height + FACING_OVERHANG) return null;
      for (const path of paths) if (path.awayFrom(cornerColumn, cornerRow).distance < path.width / 2 + FACING_CLEARANCE) return null;
    }
    return {
      angle: Math.atan2(-nearest.awayColumn, -nearest.awayRow),
      shiftColumn: centreColumn - middleColumn,
      shiftRow: centreRow - middleRow,
    };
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
