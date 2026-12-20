/* Lots live here, outside the chunks, because a lot can straddle chunk edges. Blocks refer to their
   lot by id (0 means "no lot"), and lots are indexed by the chunk of their top-left block, so a
   renderer or a regional simulation can find a chunk's lots without scanning the map. */

import type { Lot } from '../../buildings/lot';

export class LotStore {
  private readonly lotsById = new Map<number, Lot>();
  private readonly lotsByChunk = new Map<number, Set<Lot>>();
  private nextId = 1;

  /** @param chunkKeyOf the chunk a block belongs to */
  constructor(private readonly chunkKeyOf: (index: number) => number) {}

  /** Register a lot, giving it an id if it has none; returns the id. */
  add(lot: Lot): number {
    if (lot.id === 0) lot.id = this.nextId++;
    if (!this.lotsById.has(lot.id)) {
      this.lotsById.set(lot.id, lot);
      const key = this.chunkKeyOf(lot.anchorIndex);
      let lots = this.lotsByChunk.get(key);
      if (!lots) {
        lots = new Set();
        this.lotsByChunk.set(key, lots);
      }
      lots.add(lot);
    }
    return lot.id;
  }

  get(id: number): Lot | null {
    return id === 0 ? null : this.lotsById.get(id) ?? null;
  }

  remove(lot: Lot): void {
    this.lotsById.delete(lot.id);
    this.lotsByChunk.get(this.chunkKeyOf(lot.anchorIndex))?.delete(lot);
  }

  /** Lots whose top-left block is in this chunk. */
  inChunk(chunkKey: number): ReadonlySet<Lot> {
    return this.lotsByChunk.get(chunkKey) ?? new Set();
  }

  get count(): number {
    return this.lotsById.size;
  }

  all(): IterableIterator<Lot> {
    return this.lotsById.values();
  }

  /** Next id to hand out, for saving. */
  get nextLotId(): number {
    return this.nextId;
  }

  set nextLotId(id: number) {
    this.nextId = id;
  }

  clear(): void {
    this.lotsById.clear();
    this.lotsByChunk.clear();
  }
}
