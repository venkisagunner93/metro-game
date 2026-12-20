/* Blocks stored in 32 × 32 chunks of typed arrays. A chunk exists only once something in it differs
   from untouched grass; everywhere else reads as grass with its default look seed. */

import { defaultSeed, SEED_SCALE } from './tile-encoding';

export const CHUNK_SIZE = 32;
const BLOCKS_PER_CHUNK = CHUNK_SIZE * CHUNK_SIZE;

/** Per-block fields, one typed array each. */
export type TileField = 'kind' | 'level' | 'seed' | 'roadX' | 'roadZ' | 'flags' | 'lotId' | 'routeId';
/** Field order in a packed chunk. */
const PACKED_FIELDS: readonly TileField[] = ['kind', 'level', 'seed', 'roadX', 'roadZ', 'flags', 'lotId', 'routeId'];

/** A rectangle of blocks within a chunk, inclusive, as offsets from its corner. */
export interface ChunkBounds {
  minColumn: number;
  minRow: number;
  maxColumn: number;
  maxRow: number;
}

export class TileChunk {
  readonly kind = new Uint8Array(BLOCKS_PER_CHUNK);
  readonly level = new Uint8Array(BLOCKS_PER_CHUNK);
  readonly seed = new Uint16Array(BLOCKS_PER_CHUNK);
  readonly roadX = new Uint8Array(BLOCKS_PER_CHUNK);
  readonly roadZ = new Uint8Array(BLOCKS_PER_CHUNK);
  readonly flags = new Uint8Array(BLOCKS_PER_CHUNK);
  readonly lotId = new Uint32Array(BLOCKS_PER_CHUNK);
  readonly routeId = new Uint32Array(BLOCKS_PER_CHUNK);
  /** Set by every write; saving uses it to keep only chunks the player changed. */
  modified = false;
  /** Counts writes, so renderers can tell their mesh of this chunk is out of date. */
  version = 0;

  constructor(
    readonly chunkColumn: number,
    readonly chunkRow: number,
  ) {
    for (let offset = 0; offset < BLOCKS_PER_CHUNK; offset++) {
      const column = chunkColumn * CHUNK_SIZE + (offset % CHUNK_SIZE);
      const row = chunkRow * CHUNK_SIZE + Math.floor(offset / CHUNK_SIZE);
      this.seed[offset] = Math.round(defaultSeed(column, row) * SEED_SCALE);
    }
  }

  /** Bytes this chunk holds: 15 per block (1+1+2+1+1+1+4+4). */
  static get bytes(): number {
    return BLOCKS_PER_CHUNK * (1 + 1 + 2 + 1 + 1 + 1 + 4 + 4);
  }

  private boundsCache: { version: number; bounds: ChunkBounds | null } | null = null;

  /** The smallest rectangle (in offsets within the chunk) holding every block that isn't grass, or null. */
  developedBounds(): ChunkBounds | null {
    if (this.boundsCache?.version === this.version) return this.boundsCache.bounds;
    let minColumn = CHUNK_SIZE;
    let minRow = CHUNK_SIZE;
    let maxColumn = -1;
    let maxRow = -1;
    for (let offset = 0; offset < BLOCKS_PER_CHUNK; offset++) {
      if (this.kind[offset] === 0) continue;
      const column = offset % CHUNK_SIZE;
      const row = (offset - column) / CHUNK_SIZE;
      if (column < minColumn) minColumn = column;
      if (column > maxColumn) maxColumn = column;
      if (row < minRow) minRow = row;
      if (row > maxRow) maxRow = row;
    }
    const bounds = maxColumn < 0 ? null : { minColumn, minRow, maxColumn, maxRow };
    this.boundsCache = { version: this.version, bounds };
    return bounds;
  }

  /** Every field's bytes, one after another, for saving. */
  pack(): Uint8Array {
    const packed = new Uint8Array(TileChunk.bytes);
    let offset = 0;
    for (const field of PACKED_FIELDS) {
      const values = this[field];
      packed.set(new Uint8Array(values.buffer, values.byteOffset, values.byteLength), offset);
      offset += values.byteLength;
    }
    return packed;
  }

  /** Fill the fields from `pack`'s output. */
  unpack(packed: Uint8Array): void {
    if (packed.byteLength !== TileChunk.bytes) throw new RangeError(`A packed chunk is ${String(TileChunk.bytes)} bytes, not ${String(packed.byteLength)}`);
    let offset = 0;
    for (const field of PACKED_FIELDS) {
      const values = this[field];
      new Uint8Array(values.buffer, values.byteOffset, values.byteLength).set(packed.subarray(offset, offset + values.byteLength));
      offset += values.byteLength;
    }
  }
}

export class ChunkedTileStore {
  readonly chunksPerSide: number;
  private readonly chunks = new Map<number, TileChunk>();

  /** @param size blocks per side of the map */
  constructor(readonly size: number) {
    this.chunksPerSide = Math.ceil(size / CHUNK_SIZE);
  }

  private chunkKey(column: number, row: number): number {
    return Math.floor(row / CHUNK_SIZE) * this.chunksPerSide + Math.floor(column / CHUNK_SIZE);
  }

  private static offsetIn(column: number, row: number): number {
    return (row % CHUNK_SIZE) * CHUNK_SIZE + (column % CHUNK_SIZE);
  }

  /** A field of the block at `index`; untouched blocks give grass defaults. */
  read(field: TileField, index: number): number {
    const column = index % this.size;
    const row = (index - column) / this.size;
    const chunk = this.chunks.get(this.chunkKey(column, row));
    if (chunk) return chunk[field][ChunkedTileStore.offsetIn(column, row)] ?? 0;
    return field === 'seed' ? Math.round(defaultSeed(column, row) * SEED_SCALE) : 0;
  }

  /**
   * Write a field. Writing a block's default value into a chunk that doesn't exist does nothing,
   * so code that clears a flag on every block never fills the world with chunks.
   */
  write(field: TileField, index: number, value: number): void {
    const column = index % this.size;
    const row = (index - column) / this.size;
    const key = this.chunkKey(column, row);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      if (value === this.read(field, index)) return;
      chunk = new TileChunk(Math.floor(column / CHUNK_SIZE), Math.floor(row / CHUNK_SIZE));
      this.chunks.set(key, chunk);
    }
    const offset = ChunkedTileStore.offsetIn(column, row);
    if (chunk[field][offset] === value) return;
    chunk[field][offset] = value;
    chunk.modified = true;
    chunk.version++;
  }

  /** The chunk key of a block: row-major over chunks. */
  chunkKeyOf(index: number): number {
    const column = index % this.size;
    return this.chunkKey(column, (index - column) / this.size);
  }

  /** The chunk at chunk coordinates, if it exists. */
  chunkAt(chunkColumn: number, chunkRow: number): TileChunk | undefined {
    if (chunkColumn < 0 || chunkRow < 0 || chunkColumn >= this.chunksPerSide || chunkRow >= this.chunksPerSide) return undefined;
    return this.chunks.get(chunkRow * this.chunksPerSide + chunkColumn);
  }

  /** Every existing chunk. */
  existingChunks(): IterableIterator<TileChunk> {
    return this.chunks.values();
  }

  /** Block indices of one chunk (clipped to the map), in index order. */
  indicesInChunk(chunkColumn: number, chunkRow: number): number[] {
    const indices: number[] = [];
    for (let row = chunkRow * CHUNK_SIZE; row < Math.min(this.size, (chunkRow + 1) * CHUNK_SIZE); row++) {
      for (let column = chunkColumn * CHUNK_SIZE; column < Math.min(this.size, (chunkColumn + 1) * CHUNK_SIZE); column++) indices.push(row * this.size + column);
    }
    return indices;
  }

  /** How many chunks exist: the rest of the world is implicit grass. */
  get chunkCount(): number {
    return this.chunks.size;
  }

  /** Bytes held by block arrays. */
  get bytes(): number {
    return this.chunks.size * TileChunk.bytes;
  }

  /** Every block in an existing chunk, in index order. Untouched land is skipped. */
  allocatedIndices(): number[] {
    const indices: number[] = [];
    for (const chunk of this.chunks.values()) {
      for (let offset = 0; offset < BLOCKS_PER_CHUNK; offset++) {
        const column = chunk.chunkColumn * CHUNK_SIZE + (offset % CHUNK_SIZE);
        const row = chunk.chunkRow * CHUNK_SIZE + Math.floor(offset / CHUNK_SIZE);
        if (column < this.size && row < this.size) indices.push(row * this.size + column);
      }
    }
    return indices.sort((first, second) => first - second);
  }

  /** Put a saved chunk back. */
  restoreChunk(chunkColumn: number, chunkRow: number, packed: Uint8Array): TileChunk {
    const chunk = new TileChunk(chunkColumn, chunkRow);
    chunk.unpack(packed);
    this.chunks.set(chunkRow * this.chunksPerSide + chunkColumn, chunk);
    return chunk;
  }

  clear(): void {
    this.chunks.clear();
  }
}
