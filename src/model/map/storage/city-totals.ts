/* Running totals of what drives the simulation, kept up to date as blocks change, for the whole
   map and per chunk. Statistics read these instead of counting every block. */

import { isService, type TileKind } from '../tile';

export interface DevelopmentTotals {
  homeLevels: number;
  commercialLevels: number;
  industrialLevels: number;
  serviceBlocks: number;
  roadBlocks: number;
  /** Blocks zoned for homes, shops or industry, built on or not: where the city can grow. */
  zonedBlocks: number;
}

function emptyTotals(): DevelopmentTotals {
  return { homeLevels: 0, commercialLevels: 0, industrialLevels: 0, serviceBlocks: 0, roadBlocks: 0, zonedBlocks: 0 };
}

export class CityTotals {
  readonly map: DevelopmentTotals = emptyTotals();
  private readonly byChunk = new Map<number, DevelopmentTotals>();

  /** Add (sign +1) or remove (sign −1) one block's contribution. */
  apply(kind: TileKind, level: number, chunkKey: number, sign: 1 | -1): void {
    if (kind === 'grass') return;
    let chunk = this.byChunk.get(chunkKey);
    if (!chunk) {
      chunk = emptyTotals();
      this.byChunk.set(chunkKey, chunk);
    }
    for (const totals of [this.map, chunk]) {
      if (kind === 'R' || kind === 'C' || kind === 'I') totals.zonedBlocks += sign;
      if (kind === 'R') totals.homeLevels += sign * level;
      else if (kind === 'C') totals.commercialLevels += sign * level;
      else if (kind === 'I') totals.industrialLevels += sign * level;
      else if (isService(kind)) totals.serviceBlocks += sign;
      else if (kind === 'road') totals.roadBlocks += sign;
    }
  }

  chunk(chunkKey: number): DevelopmentTotals {
    return this.byChunk.get(chunkKey) ?? emptyTotals();
  }

  clear(): void {
    Object.assign(this.map, emptyTotals());
    this.byChunk.clear();
  }
}
