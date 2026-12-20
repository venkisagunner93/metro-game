/* The map: every block, plus a record of what changed since the renderer last looked.

   Blocks are stored in chunks of typed arrays (see storage/chunked-tile-store.ts); only land that
   differs from untouched grass takes memory. Lots and freeway structures live in their own stores,
   because they span blocks and chunks. Callers see blocks as Tile objects: map.tile(index) returns
   a live view whose fields read and write the stores. */

import type { RoadPath } from '../roads/road-path';
import { RoadPathStore } from './storage/road-path-store';
import { FrontageStore } from './storage/frontage-store';
import { GRID_SIZE } from '../../config';
import { TILE_COUNT, columnOf, indexIfInside, isInsideGrid, rowOf } from './grid';
import type { Lot } from '../buildings/lot';
import { Tile, type ElevatedStructure, type RoadAxes, type ServiceRole, type TileKind } from './tile';
import { ChunkedTileStore, type TileChunk } from './storage/chunked-tile-store';
import { CityTotals, type DevelopmentTotals } from './storage/city-totals';
import { LotStore } from './storage/lot-store';
import { StructureStore } from './storage/structure-store';
import {
  MEDIAN_GAP_BIT,
  SEED_SCALE,
  SIGNALS_BIT,
  decodeKind,
  decodeRoadLane,
  encodeKind,
  encodeRoadLane,
  readServiceRole,
  writeServiceRole,
} from './storage/tile-encoding';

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

/** The map's storage, as a TileView needs it. */
interface MapStorage {
  blocks: ChunkedTileStore;
  lots: LotStore;
  structures: StructureStore;
  paths: RoadPathStore;
  totals: CityTotals;
  /** Per chunk, changes saved with it that its block arrays don't show (see CityMap.touchChunk). */
  chunkTouches: Map<number, number>;
  touchChunk(chunkKey: number): void;
}

/** A block of the map, read and written in place. */
class TileView extends Tile {
  constructor(
    private readonly storage: MapStorage,
    readonly index: number,
  ) {
    super();
  }

  private read(field: Parameters<ChunkedTileStore['read']>[0]): number {
    return this.storage.blocks.read(field, this.index);
  }

  private write(field: Parameters<ChunkedTileStore['write']>[0], value: number): void {
    this.storage.blocks.write(field, this.index, value);
  }

  get kind(): TileKind {
    return decodeKind(this.read('kind'));
  }

  get seed(): number {
    return this.read('seed') / SEED_SCALE;
  }

  get level(): number {
    return this.read('level');
  }

  set level(level: number) {
    const previous = this.read('level');
    if (previous === level) return;
    const { totals, blocks } = this.storage;
    const chunkKey = blocks.chunkKeyOf(this.index);
    totals.apply(this.kind, previous, chunkKey, -1);
    this.write('level', level);
    totals.apply(this.kind, level, chunkKey, 1);
  }

  get serviceRole(): ServiceRole {
    return readServiceRole(this.read('flags'));
  }

  set serviceRole(role: ServiceRole) {
    this.write('flags', writeServiceRole(this.read('flags'), role));
  }

  get roadAxes(): RoadAxes {
    const roads: RoadAxes = {};
    const alongX = decodeRoadLane(this.read('roadX'));
    const alongZ = decodeRoadLane(this.read('roadZ'));
    if (alongX) roads.x = alongX;
    if (alongZ) roads.z = alongZ;
    return roads;
  }

  set roadAxes(roads: RoadAxes) {
    this.write('roadX', encodeRoadLane(roads.x));
    this.write('roadZ', encodeRoadLane(roads.z));
  }

  get lot(): Lot | null {
    return this.storage.lots.get(this.read('lotId'));
  }

  set lot(lot: Lot | null) {
    this.write('lotId', lot ? this.storage.lots.add(lot) : 0);
  }

  get elevated(): ElevatedStructure | null {
    return this.storage.structures.get(this.index);
  }

  set elevated(structure: ElevatedStructure | null) {
    this.storage.structures.set(this.index, structure);
    this.storage.touchChunk(this.storage.blocks.chunkKeyOf(this.index));
  }

  get freewayRouteId(): number | null {
    const routeId = this.read('routeId');
    return routeId === 0 ? null : routeId;
  }

  set freewayRouteId(routeId: number | null) {
    this.write('routeId', routeId ?? 0);
  }

  get hasSignals(): boolean {
    return (this.read('flags') & SIGNALS_BIT) !== 0;
  }

  set hasSignals(on: boolean) {
    const flags = this.read('flags');
    this.write('flags', on ? flags | SIGNALS_BIT : flags & ~SIGNALS_BIT);
  }

  get medianGap(): boolean {
    return (this.read('flags') & MEDIAN_GAP_BIT) !== 0;
  }

  set medianGap(on: boolean) {
    const flags = this.read('flags');
    this.write('flags', on ? flags | MEDIAN_GAP_BIT : flags & ~MEDIAN_GAP_BIT);
  }
}

export class CityMap {
  readonly size = GRID_SIZE;
  private readonly storage: MapStorage;
  private changedTiles = new Set<number>();
  private changedLots = new Set<Lot>();
  private removedLots = new Set<Lot>();
  private fullRebuild = true;
  /** Ramp feet of planned freeways; the road network shapes curbs and signals around them. */
  freewayFeet: FreewayFoot[] = [];
  /** Zoning cells along roads off the grid (see FrontageStore). */
  readonly frontage = new FrontageStore(GRID_SIZE);

  constructor() {
    const blocks = new ChunkedTileStore(GRID_SIZE);
    const chunkKeyOf = (index: number) => blocks.chunkKeyOf(index);
    const chunkTouches = new Map<number, number>();
    this.storage = {
      blocks, lots: new LotStore(chunkKeyOf), structures: new StructureStore(chunkKeyOf), paths: new RoadPathStore(chunkKeyOf), totals: new CityTotals(),
      chunkTouches,
      touchChunk: (chunkKey) => { chunkTouches.set(chunkKey, (chunkTouches.get(chunkKey) ?? 0) + 1); },
    };
  }

  /** A map of open grass. */
  static empty(): CityMap {
    return new CityMap();
  }

  /** Every lot on the map. */
  get lots(): LotStore {
    return this.storage.lots;
  }

  /** Freeway decks and exit ramps, by block and by chunk. */
  /** Roads that don't follow the grid (diagonals and their curves), by block and by chunk. */
  get paths(): RoadPathStore {
    return this.storage.paths;
  }

  get structures(): StructureStore {
    return this.storage.structures;
  }

  /** Running totals of development across the map. */
  get totals(): DevelopmentTotals {
    return this.storage.totals.map;
  }

  /** Running totals for one chunk. */
  chunkTotals(chunkKey: number): DevelopmentTotals {
    return this.storage.totals.chunk(chunkKey);
  }

  /** Chunks per side of the map. */
  get chunksPerSide(): number {
    return this.storage.blocks.chunksPerSide;
  }

  chunkKeyOf(index: number): number {
    return this.storage.blocks.chunkKeyOf(index);
  }

  /** The chunk's storage, if anything has been built in it. */
  chunkAt(chunkColumn: number, chunkRow: number): TileChunk | undefined {
    return this.storage.blocks.chunkAt(chunkColumn, chunkRow);
  }

  /** Every chunk with anything built in it. */
  builtChunks(): IterableIterator<TileChunk> {
    return this.storage.blocks.existingChunks();
  }

  /** Block indices of a chunk, in index order. */
  indicesInChunk(chunkColumn: number, chunkRow: number): number[] {
    return this.storage.blocks.indicesInChunk(chunkColumn, chunkRow);
  }

  /** Chunks holding anything but grass; the rest of the map takes no memory. */
  get chunkCount(): number {
    return this.storage.blocks.chunkCount;
  }

  /** Bytes held by block storage (lots and freeway structures not included). */
  get blockBytes(): number {
    return this.storage.blocks.bytes;
  }

  /**
   * Something saved with a chunk changed that its block arrays don't show: a lot's name or
   * occupancy, say. Saving compares save versions to find chunks to write again.
   */
  touchChunk(chunkKey: number): void {
    this.storage.touchChunk(chunkKey);
  }

  /** The player edited a building's details. */
  noteLotEdited(lot: Lot): void {
    this.touchChunk(this.chunkKeyOf(lot.anchorIndex));
  }

  /** Grows whenever anything saved with the chunk changes. */
  saveVersionOf(chunk: TileChunk): number {
    const chunkKey = chunk.chunkRow * this.chunksPerSide + chunk.chunkColumn;
    return chunk.version + (this.storage.chunkTouches.get(chunkKey) ?? 0);
  }

  /**
   * Put saved chunks, lots and structures back, replacing everything; running totals are recounted.
   * Lots must come with the ids their blocks refer to.
   */
  restore(saved: { chunks: Iterable<{ chunkColumn: number; chunkRow: number; data: Uint8Array }>; lots: Iterable<Lot>; nextLotId: number; structures: Iterable<readonly [number, ElevatedStructure]>; freewayFeet: FreewayFoot[]; paths?: Iterable<RoadPath> }): void {
    this.reset();
    const { blocks, lots, structures, totals } = this.storage;
    for (const { chunkColumn, chunkRow, data } of saved.chunks) {
      const chunk = blocks.restoreChunk(chunkColumn, chunkRow, data);
      const chunkKey = chunkRow * this.chunksPerSide + chunkColumn;
      for (const index of blocks.indicesInChunk(chunk.chunkColumn, chunk.chunkRow)) {
        const view = new TileView(this.storage, index);
        totals.apply(view.kind, view.level, chunkKey, 1);
      }
    }
    for (const lot of saved.lots) lots.add(lot);
    lots.nextLotId = saved.nextLotId;
    for (const [index, structure] of saved.structures) structures.set(index, structure);
    for (const path of saved.paths ?? []) this.storage.paths.add(path);
    this.freewayFeet = saved.freewayFeet;
  }

  /** Back to open grass, e.g. for a new city. */
  reset(): void {
    this.storage.chunkTouches.clear();
    this.storage.blocks.clear();
    this.storage.lots.clear();
    this.storage.structures.clear();
    this.storage.paths.clear();
    this.frontage.clear();
    this.storage.totals.clear();
    this.freewayFeet = [];
    this.fullRebuild = true;
    this.changedTiles.clear();
    this.changedLots.clear();
    this.removedLots.clear();
  }

  /** The block at `index`, as a live view: writing its fields changes the map. */
  tile(index: number): Tile {
    if (!Number.isInteger(index) || index < 0 || index >= TILE_COUNT) throw new RangeError(`No block at index ${String(index)}`);
    return new TileView(this.storage, index);
  }

  /** The block at (column, row), or null off the map. */
  tileAt(column: number, row: number): Tile | null {
    const index = indexIfInside(column, row);
    return index < 0 ? null : this.tile(index);
  }

  /** Replace a block with `tile`'s contents; returns the live view of the new block. */
  setTile(index: number, tile: Tile): Tile {
    const view = this.tile(index);
    const { blocks, totals } = this.storage;
    const chunkKey = blocks.chunkKeyOf(index);
    totals.apply(view.kind, view.level, chunkKey, -1);
    blocks.write('kind', index, encodeKind(tile.kind));
    blocks.write('seed', index, Math.round(tile.seed * SEED_SCALE));
    blocks.write('level', index, tile.level);
    blocks.write('flags', index, 0);
    view.serviceRole = tile.serviceRole;
    view.hasSignals = tile.hasSignals;
    view.medianGap = tile.medianGap;
    view.roadAxes = tile.roadAxes;
    view.lot = tile.lot;
    view.elevated = tile.elevated;
    view.freewayRouteId = tile.freewayRouteId;
    totals.apply(tile.kind, tile.level, chunkKey, 1);
    this.changedTiles.add(index);
    return view;
  }

  /** Visit every block of built land (any chunk that exists), in index order. Untouched grass is skipped. */
  forEachTile(visit: (tile: Tile, index: number) => void): void {
    for (const index of this.storage.blocks.allocatedIndices()) visit(this.tile(index), index);
  }

  /** Indices of built blocks matching a test, ascending. */
  findIndices(test: (tile: Tile, index: number) => boolean): number[] {
    const found: number[] = [];
    this.forEachTile((tile, index) => { if (test(tile, index)) found.push(index); });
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
    this.touchChunk(this.chunkKeyOf(lot.anchorIndex));
  }

  /** A lot is gone: drop it from the store and tell the renderer. */
  markLotRemoved(lot: Lot): void {
    this.touchChunk(this.chunkKeyOf(lot.anchorIndex));
    this.storage.lots.remove(lot);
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
