/* Lots live here, outside the chunks, because a lot can straddle chunk edges. Blocks refer to their
   lot by id; 0 means "no lot". */

import type { Lot } from '../lot';

export class LotStore {
  private readonly lotsById = new Map<number, Lot>();
  private nextId = 1;

  /** Register a lot, giving it an id if it has none; returns the id. */
  add(lot: Lot): number {
    if (lot.id === 0) lot.id = this.nextId++;
    this.lotsById.set(lot.id, lot);
    return lot.id;
  }

  get(id: number): Lot | null {
    return id === 0 ? null : this.lotsById.get(id) ?? null;
  }

  remove(lot: Lot): void {
    this.lotsById.delete(lot.id);
  }

  get count(): number {
    return this.lotsById.size;
  }

  all(): IterableIterator<Lot> {
    return this.lotsById.values();
  }

  clear(): void {
    this.lotsById.clear();
  }
}
