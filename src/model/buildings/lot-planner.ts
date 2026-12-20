/* Forms, grows, shrinks and clears lots. A lot needs a street along at least one edge. */

import type { BuildingNamer } from './building-namer';
import type { CityMap } from '../map/city-map';
import { columnOf, indexAt, isInsideGrid, rowOf } from '../map/grid';
import { Lot, type Frontage } from './lot';
import type { RandomSource } from '../shared/random';
import { isZone, type ZoneKind } from '../map/tile';
import type { FrontageCell } from '../map/storage/frontage-store';

/** Lot shapes per zone as [width, height, weight]; heavier shapes are tried first more often. */
const LOT_SHAPES: Readonly<Record<ZoneKind, readonly (readonly [number, number, number])[]>> = {
  R: [[1, 1, 5], [1, 2, 4], [1, 3, 1.5], [2, 2, 2.5], [2, 3, 1.5], [3, 3, 1]],
  C: [[1, 1, 2], [1, 2, 3], [1, 3, 2], [2, 2, 3], [2, 3, 2], [3, 3, 1.5]],
  I: [[1, 1, 1], [1, 2, 2], [1, 3, 1], [2, 2, 3], [2, 3, 2.5], [3, 3, 2]],
};

/** Across a lot on zoning cells, the road's direction may turn by no more than this (as a cosine: about 8°). */
const STRAIGHT_ENOUGH = 0.99;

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
    // A lot on zoning cells keeps its street as long as its cells last.
    if (lot.site) return lot.tiles.every((index) => this.map.frontage.cellOfTile(index) !== undefined);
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
    // A block backing a zoning cell beside a road off the grid: the lot is made of cells.
    const cell = this.map.frontage.cellOfTile(index);
    if (cell) return this.formCellLot(cell, level);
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

  /**
   * A lot on a road off the grid's zoning cells, including `cell`: so many cells along the road by
   * so many back from it, starting at the road. Every cell must be free land of the same zone, and
   * the road nearly straight across the lot (round a bend cells don't line up). Null if none fits.
   */
  private formCellLot(cell: FrontageCell, level: number): Lot | null {
    const zone = this.map.tile(cell.tile).kind;
    if (!isZone(zone)) return null;
    const cells = new Map<string, FrontageCell>();
    for (const other of this.map.frontage.cellsOf(cell.path.id)) if (other.side === cell.side) cells.set(`${String(other.along)}:${String(other.depth)}`, other);
    for (const [width, depth] of this.shapesInTryOrder(zone)) {
      if (depth <= cell.depth) continue;
      // Each place along the road where a lot this wide would include the cell.
      const starts = Array.from({ length: width }, (_unused, step) => cell.along - step);
      for (const start of this.shuffled(starts)) {
        const lotCells: FrontageCell[] = [];
        for (let along = start; along < start + width; along++) {
          for (let back = 0; back < depth; back++) {
            const member = cells.get(`${String(along)}:${String(back)}`);
            const tile = member ? this.map.tile(member.tile) : null;
            if (member && tile && tile.kind === zone && !tile.lot) lotCells.push(member);
          }
        }
        if (lotCells.length !== width * depth) continue;
        const first = lotCells[0] as FrontageCell;
        const last = lotCells[lotCells.length - 1] as FrontageCell;
        if (first.tangentColumn * last.tangentColumn + first.tangentRow * last.tangentRow < STRAIGHT_ENOUGH) continue;

        const centreColumn = lotCells.reduce((sum, member) => sum + member.column, 0) / lotCells.length;
        const centreRow = lotCells.reduce((sum, member) => sum + member.row, 0) / lotCells.length;
        // The building's front faces the road: from the cells, back across to the centre line.
        const middle = lotCells[Math.floor(lotCells.length / 2)] as FrontageCell;
        const towardsRoadColumn = -middle.tangentRow * cell.side;
        const towardsRoadRow = middle.tangentColumn * cell.side;
        const lot = Lot.onCells(
          { tiles: lotCells.map((member) => member.tile), centreColumn, centreRow, angle: Math.atan2(towardsRoadColumn, towardsRoadRow) },
          width, depth, zone, level, this.random.next(),
        );
        for (const member of lotCells) {
          const tile = this.map.tile(member.tile);
          tile.lot = lot;
          tile.level = level;
        }
        lot.frontage = 'S';
        this.namer.assign(lot);
        this.map.markLotChanged(lot);
        return lot;
      }
    }
    return null;
  }

  private shuffled<Item>(items: Item[]): Item[] {
    for (let position = items.length - 1; position > 0; position--) {
      const swapWith = Math.floor(this.random.next() * (position + 1));
      const held = items[position] as Item;
      items[position] = items[swapWith] as Item;
      items[swapWith] = held;
    }
    return items;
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
