/* Freeway decks and exit ramps, one per block that has one, indexed by chunk so a renderer can ask
   "what stands above this chunk?" without scanning the map. */

import type { ElevatedStructure } from '../tile';

export class StructureStore {
  private readonly byBlock = new Map<number, ElevatedStructure>();
  private readonly blocksByChunk = new Map<number, Set<number>>();

  /** @param chunkKeyOf the chunk a block belongs to */
  constructor(private readonly chunkKeyOf: (index: number) => number) {}

  get(index: number): ElevatedStructure | null {
    return this.byBlock.get(index) ?? null;
  }

  set(index: number, structure: ElevatedStructure | null): void {
    const key = this.chunkKeyOf(index);
    if (!structure) {
      this.byBlock.delete(index);
      this.blocksByChunk.get(key)?.delete(index);
      return;
    }
    this.byBlock.set(index, structure);
    let blocks = this.blocksByChunk.get(key);
    if (!blocks) {
      blocks = new Set();
      this.blocksByChunk.set(key, blocks);
    }
    blocks.add(index);
  }

  /** Blocks in a chunk that have a structure. */
  blocksInChunk(chunkKey: number): ReadonlySet<number> {
    return this.blocksByChunk.get(chunkKey) ?? new Set();
  }

  /** Every block with a structure, and the structure. */
  entries(): IterableIterator<[number, ElevatedStructure]> {
    return this.byBlock.entries();
  }

  get count(): number {
    return this.byBlock.size;
  }

  clear(): void {
    this.byBlock.clear();
    this.blocksByChunk.clear();
  }
}
