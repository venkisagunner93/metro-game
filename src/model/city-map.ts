/* The map: every block, plus a record of what changed since the renderer last looked. */

import { GRID_SIZE } from '../config';
import { TILE_COUNT, columnOf, indexIfInside, isInsideGrid, rowOf } from './grid';
import type { Lot } from './lot';
import { Tile } from './tile';

/** Where a planned freeway's ramp meets the street, in world units. */
export interface FreewayFoot {
  x: number;
  z: number;
  /** Ramp width at the foot. */
  width: number;
  routeId: number;
  /** The street block under the foot, or -1. */
  tileIndex: number;
  /** Off-ramps get traffic lights at the foot; on-ramps don't. */
  isOffRamp: boolean;
}

/** Everything that changed since the last call to takeChanges(). */
export interface MapChanges {
  /** The whole map was replaced: redraw everything. */
  fullRebuild: boolean;
  tiles: ReadonlySet<number>;
  /** Lots whose building must be redrawn (new, re-levelled). */
  lots: ReadonlySet<Lot>;
  /** Lots that no longer exist. */
  removedLots: ReadonlySet<Lot>;
}

export class CityMap {
  readonly size = GRID_SIZE;
  private tiles: Tile[];
  private changedTiles = new Set<number>();
  private changedLots = new Set<Lot>();
  private removedLots = new Set<Lot>();
  private fullRebuild = true;
  /** Ramp feet of planned freeways; the road network shapes curbs and signals around them. */
  freewayFeet: FreewayFoot[] = [];

  constructor(tiles: Tile[]) {
    CityMap.assertFullGrid(tiles);
    this.tiles = tiles;
  }

  /** A map of open grass. */
  static empty(): CityMap {
    return new CityMap(Array.from({ length: TILE_COUNT }, () => new Tile('grass', 0.5)));
  }

  private static assertFullGrid(tiles: readonly Tile[]): void {
    if (tiles.length !== TILE_COUNT) throw new Error(`A map needs ${String(TILE_COUNT)} blocks, got ${String(tiles.length)}`);
  }

  /** Replace every block, e.g. for a new city. */
  replaceAll(tiles: Tile[]): void {
    CityMap.assertFullGrid(tiles);
    this.tiles = tiles;
    this.freewayFeet = [];
    this.fullRebuild = true;
    this.changedTiles.clear();
    this.changedLots.clear();
    this.removedLots.clear();
  }

  tile(index: number): Tile {
    const tile = this.tiles[index];
    if (!tile) throw new RangeError(`No block at index ${String(index)}`);
    return tile;
  }

  /** The block at (column, row), or null off the map. */
  tileAt(column: number, row: number): Tile | null {
    const index = indexIfInside(column, row);
    return index < 0 ? null : this.tile(index);
  }

  setTile(index: number, tile: Tile): void {
    this.tile(index); // range check
    this.tiles[index] = tile;
    this.changedTiles.add(index);
  }

  forEachTile(visit: (tile: Tile, index: number) => void): void {
    this.tiles.forEach(visit);
  }

  /** Indices of every block matching a test. */
  findIndices(test: (tile: Tile, index: number) => boolean): number[] {
    const found: number[] = [];
    this.tiles.forEach((tile, index) => { if (test(tile, index)) found.push(index); });
    return found;
  }

  isRoadAt(column: number, row: number): boolean {
    return this.tileAt(column, row)?.isRoad ?? false;
  }

  isJunctionAt(column: number, row: number): boolean {
    return this.tileAt(column, row)?.isJunction ?? false;
  }

  /** Streets that buildings can front onto: any road but a freeway. */
  isStreetAt(column: number, row: number): boolean {
    const tile = this.tileAt(column, row);
    return !!tile && tile.isRoad && tile.mainRoadTier !== 'highway';
  }

  markChanged(index: number): void {
    this.changedTiles.add(index);
  }

  /** Mark a block and its neighbours within `radius` (roads redraw when neighbours change). */
  markChangedAround(index: number, radius = 1): void {
    const column = columnOf(index);
    const row = rowOf(index);
    for (let rowOffset = -radius; rowOffset <= radius; rowOffset++) {
      for (let columnOffset = -radius; columnOffset <= radius; columnOffset++) {
        if (isInsideGrid(column + columnOffset, row + rowOffset)) this.changedTiles.add(index + rowOffset * GRID_SIZE + columnOffset);
      }
    }
  }

  markLotChanged(lot: Lot): void {
    this.changedLots.add(lot);
  }

  markLotRemoved(lot: Lot): void {
    this.changedLots.delete(lot);
    this.removedLots.add(lot);
  }

  /** Hand over everything that changed and start a fresh record. */
  takeChanges(): MapChanges {
    const changes: MapChanges = { fullRebuild: this.fullRebuild, tiles: this.changedTiles, lots: this.changedLots, removedLots: this.removedLots };
    this.fullRebuild = false;
    this.changedTiles = new Set();
    this.changedLots = new Set();
    this.removedLots = new Set();
    return changes;
  }
}
