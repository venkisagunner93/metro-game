/* Roads that don't follow the grid (see RoadPath), indexed by the blocks they cover and by chunk, so
   the traffic graph can find the paths through a block and a renderer the paths over a chunk. */

import type { RoadPath } from '../../roads/road-path';

export class RoadPathStore {
  private readonly pathsById = new Map<number, RoadPath>();
  private readonly pathIdsByBlock = new Map<number, Set<number>>();
  private readonly pathIdsByChunk = new Map<number, Set<number>>();
  private nextId = 1;
  private changes = 0;

  /** @param chunkKeyOf the chunk a block belongs to */
  constructor(private readonly chunkKeyOf: (index: number) => number) {}

  /** An id for a new path. */
  takeId(): number {
    return this.nextId++;
  }

  /** Grows whenever a path is added or removed. */
  get version(): number {
    return this.changes;
  }

  add(path: RoadPath): void {
    this.changes++;
    this.pathsById.set(path.id, path);
    this.nextId = Math.max(this.nextId, path.id + 1);
    for (const index of path.footprint) {
      this.indexUnder(this.pathIdsByBlock, index, path.id);
      this.indexUnder(this.pathIdsByChunk, this.chunkKeyOf(index), path.id);
    }
  }

  remove(path: RoadPath): void {
    this.changes++;
    this.pathsById.delete(path.id);
    for (const index of path.footprint) {
      this.pathIdsByBlock.get(index)?.delete(path.id);
      this.pathIdsByChunk.get(this.chunkKeyOf(index))?.delete(path.id);
    }
  }

  get(id: number): RoadPath | undefined {
    return this.pathsById.get(id);
  }

  /** Paths whose band covers this block. */
  at(index: number): RoadPath[] {
    return [...(this.pathIdsByBlock.get(index) ?? [])].flatMap((id) => this.pathsById.get(id) ?? []);
  }

  /** Paths that cover any block of this chunk. */
  inChunk(chunkKey: number): RoadPath[] {
    return [...(this.pathIdsByChunk.get(chunkKey) ?? [])].flatMap((id) => this.pathsById.get(id) ?? []);
  }

  all(): IterableIterator<RoadPath> {
    return this.pathsById.values();
  }

  get count(): number {
    return this.pathsById.size;
  }

  clear(): void {
    this.changes++;
    this.pathsById.clear();
    this.pathIdsByBlock.clear();
    this.pathIdsByChunk.clear();
    this.nextId = 1;
  }

  private indexUnder(index: Map<number, Set<number>>, key: number, id: number): void {
    let ids = index.get(key);
    if (!ids) {
      ids = new Set();
      index.set(key, ids);
    }
    ids.add(id);
  }
}
