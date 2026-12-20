/* The benchmark's world: Port Ashford, surrounded by a grid of towns across the whole region
   (about 200,000 buildings) and crossed by east–west freeways, all built at once. */

import { CITY_ORIGIN, CITY_SIZE, GRID_SIZE } from '../config';
import type { CityModel } from '../model/city/city-model';
import type { RandomSource } from '../model/shared/random';
import { CHUNK_SIZE } from '../model/map/storage/chunked-tile-store';
import { TOWN_SIZE, TownBuilder } from './town-builder';

export interface BenchmarkWorldOptions {
  /** Towns sit in every other chunk; this many chunks per side are used (the whole map by default). */
  chunksPerSide?: number;
  /** Chunk rows (odd, between towns) where an east–west freeway runs. */
  freewayChunkRows?: readonly number[];
}

export interface BenchmarkWorldSummary {
  towns: number;
  lots: number;
  freeways: number;
  chunks: number;
  milliseconds: number;
}

/** Inset of a town inside its chunk. */
const TOWN_INSET = Math.floor((CHUNK_SIZE - TOWN_SIZE) / 2);
const DEFAULT_FREEWAY_ROWS = [9, 21, 33, 47, 59, 71];

/** Whether a chunk is too close to the starting city or its freeway for a town. */
function isReserved(chunkColumn: number, chunkRow: number): boolean {
  const cityFirst = Math.floor((CITY_ORIGIN - 4) / CHUNK_SIZE);
  const cityLast = Math.floor((CITY_ORIGIN + CITY_SIZE + 4) / CHUNK_SIZE);
  const freewayChunkRow = Math.floor((CITY_ORIGIN + 28) / CHUNK_SIZE);
  const nearCity = chunkColumn >= cityFirst && chunkColumn <= cityLast && chunkRow >= cityFirst && chunkRow <= cityLast;
  return nearCity || chunkRow === freewayChunkRow;
}

export function buildBenchmarkWorld(model: CityModel, random: RandomSource, options: BenchmarkWorldOptions = {}): BenchmarkWorldSummary {
  const started = performance.now();
  model.newCity();
  const towns = new TownBuilder(model.map, model.lotPlanner);
  const chunksPerSide = Math.min(options.chunksPerSide ?? model.map.chunksPerSide, model.map.chunksPerSide);
  let townCount = 0;
  let lotCount = 0;
  for (let chunkRow = 0; chunkRow < chunksPerSide; chunkRow += 2) {
    for (let chunkColumn = 0; chunkColumn < chunksPerSide; chunkColumn += 2) {
      if (isReserved(chunkColumn, chunkRow)) continue;
      lotCount += towns.build(chunkColumn * CHUNK_SIZE + TOWN_INSET, chunkRow * CHUNK_SIZE + TOWN_INSET, random);
      townCount++;
    }
  }

  const freewayRows = (options.freewayChunkRows ?? DEFAULT_FREEWAY_ROWS).filter((chunkRow) => chunkRow < chunksPerSide);
  const plans = freewayRows.map((chunkRow, position) => {
    const row = chunkRow * CHUNK_SIZE + CHUNK_SIZE / 2 + 0.5;
    return { id: 1000 + position, points: [[2, row], [Math.min(GRID_SIZE, chunksPerSide * CHUNK_SIZE) - 2, row]] as [number, number][], build: true };
  });
  model.freeways.syncPlans(plans);
  for (const plan of plans) model.freeways.completeRoute(plan.id);

  return {
    towns: townCount,
    lots: lotCount,
    freeways: plans.length,
    chunks: model.map.chunkCount,
    milliseconds: performance.now() - started,
  };
}
