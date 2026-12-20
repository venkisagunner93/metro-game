/* Which parts of the region the simulation works on each day.

   A chunk is active when it's near where the player is looking, or when the player changed something
   in it recently. Only active chunks with zoned land are simulated block by block. Everywhere else
   time still passes: when a chunk wakes up, the days it slept are made up in one go (see
   CitySimulation.catchUp), so a district grows the same whether or not anyone was watching. */

import { CHUNK_SIZE } from '../map/storage/chunked-tile-store';

/** Chunks within this many chunks of the focus are active. */
export const FOCUS_RADIUS_CHUNKS = 2;
/** A chunk stays active this many days after the player last changed it. */
export const RECENT_EDIT_DAYS = 30;

export class RegionActivity {
  private focus: { chunkColumn: number; chunkRow: number } | null = null;
  private readonly lastEdited = new Map<number, number>();
  /** The last day each chunk was simulated: how far behind it is. */
  private readonly lastSimulated = new Map<number, number>();

  constructor(private readonly chunksPerSide: number) {}

  /** Where the player is looking, in blocks. */
  setFocus(column: number, row: number): void {
    const clamp = (value: number) => Math.max(0, Math.min(this.chunksPerSide - 1, Math.floor(value / CHUNK_SIZE)));
    this.focus = { chunkColumn: clamp(column), chunkRow: clamp(row) };
  }

  /** The player changed something in this chunk today. */
  noteEdit(chunkKey: number, day: number): void {
    this.lastEdited.set(chunkKey, day);
  }

  isActive(chunkKey: number, day: number): boolean {
    const edited = this.lastEdited.get(chunkKey);
    if (edited !== undefined && day - edited <= RECENT_EDIT_DAYS) return true;
    if (!this.focus) return false;
    const chunkColumn = chunkKey % this.chunksPerSide;
    const chunkRow = Math.floor(chunkKey / this.chunksPerSide);
    return Math.max(Math.abs(chunkColumn - this.focus.chunkColumn), Math.abs(chunkRow - this.focus.chunkRow)) <= FOCUS_RADIUS_CHUNKS;
  }

  /** Active chunks: those around the focus plus those edited recently. */
  activeChunks(day: number): number[] {
    const keys = new Set<number>();
    if (this.focus) {
      for (let chunkRow = this.focus.chunkRow - FOCUS_RADIUS_CHUNKS; chunkRow <= this.focus.chunkRow + FOCUS_RADIUS_CHUNKS; chunkRow++) {
        for (let chunkColumn = this.focus.chunkColumn - FOCUS_RADIUS_CHUNKS; chunkColumn <= this.focus.chunkColumn + FOCUS_RADIUS_CHUNKS; chunkColumn++) {
          if (chunkRow >= 0 && chunkColumn >= 0 && chunkRow < this.chunksPerSide && chunkColumn < this.chunksPerSide) keys.add(chunkRow * this.chunksPerSide + chunkColumn);
        }
      }
    }
    for (const [chunkKey, edited] of this.lastEdited) {
      if (day - edited <= RECENT_EDIT_DAYS) keys.add(chunkKey);
      else this.lastEdited.delete(chunkKey);
    }
    return [...keys].sort((first, second) => first - second);
  }

  /**
   * Days a chunk missed since it was last simulated, recording that it's simulated up to `day`.
   * A chunk never simulated before missed nothing.
   */
  takeMissedDays(chunkKey: number, day: number): number {
    const last = this.lastSimulated.get(chunkKey);
    this.lastSimulated.set(chunkKey, day);
    return last === undefined ? 0 : Math.max(0, day - last - 1);
  }

  /** The day each chunk was last simulated, for saving. */
  simulatedDays(): [number, number][] {
    return [...this.lastSimulated];
  }

  restoreSimulatedDays(entries: readonly (readonly [number, number])[]): void {
    this.lastSimulated.clear();
    for (const [chunkKey, day] of entries) this.lastSimulated.set(chunkKey, day);
  }

  reset(): void {
    this.lastEdited.clear();
    this.lastSimulated.clear();
  }
}
