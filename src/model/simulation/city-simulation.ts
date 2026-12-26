/* The daily simulation: demand, growth, occupancy, the calendar and monthly taxes.

   Demand and money are worked out for the whole city from running totals. Growth and occupancy are
   worked out chunk by chunk, only where the region is active (see RegionActivity); a chunk that slept
   makes up its missed days when it wakes, with a random source seeded by the chunk and the day, so
   the result doesn't depend on when the player happened to look. */

import { CITY_SIZE } from '../../config';
import type { CityMap } from '../map/city-map';
import { columnOf, indexAt, isInsideGrid, rowOf } from '../map/grid';
import type { Lot } from '../buildings/lot';
import type { LotPlanner } from '../buildings/lot-planner';
import { SeededRandom, type RandomSource } from '../shared/random';
import { isZone, type TileKind, type ZoneKind } from '../map/tile';
import type { Treasury } from './treasury';
import { CHUNK_SIZE } from '../map/storage/chunked-tile-store';
import type { RegionActivity } from './region-activity';

/** Jobs per level of a shop or office block, and of an industrial block. */
export const JOBS_PER_COMMERCIAL_LEVEL = 620;
export const JOBS_PER_INDUSTRIAL_LEVEL = 700;
export const JOBS_PER_SERVICE_BLOCK = 150;
export const RESIDENTS_PER_HOME_LEVEL = 900;
/** Share of residents who want a job. */
export const WORKFORCE_SHARE = 0.55;
/** The calendar starts on day 60: March 1st of year 1. */
export const STARTING_DAY = 60;
export const DAYS_PER_MONTH = 30;
/**
 * Growth samples per block per day. The game was tuned with 14 samples a day over the 26 × 26
 * starting city; every active chunk is sampled at that same rate.
 */
const SAMPLES_PER_BLOCK_PER_DAY = 14 / (CITY_SIZE * CITY_SIZE);
const SAMPLES_PER_CHUNK_PER_DAY = SAMPLES_PER_BLOCK_PER_DAY * CHUNK_SIZE * CHUNK_SIZE;
/** A chunk waking up makes up at most this many missed days of growth. */
export const MAX_CATCH_UP_DAYS = 180;
/** Each day occupancy closes this share of the gap to what demand supports. */
const OCCUPANCY_PULL = 0.02;

/** What nearby features do to a block: [reach in blocks, effect]. Positive raises land value. */
const NEARBY_EFFECTS: Partial<Record<TileKind, readonly [number, number]>> = {
  Transit: [3, 14], School: [3, 7], park: [2, 3], Clinic: [3, 5], Police: [3, 4], I: [1, -3], Coal: [4, -16],
};

export interface CityStatistics {
  population: number;
  jobs: number;
  /** Percent. */
  unemployment: number;
  /** 0.05 – 1 each. */
  demandHomes: number;
  demandShops: number;
  demandIndustry: number;
  /** $M per month. */
  income: number;
  upkeep: number;
  /** Percent. */
  workersApproval: number;
  businessApproval: number;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Mar 1, Year 1" for a day number. */
export function calendarDate(day: number): string {
  const monthName = MONTH_NAMES[Math.floor(day / DAYS_PER_MONTH) % 12] ?? 'Jan';
  return `${monthName} ${String((day % DAYS_PER_MONTH) + 1)}, Year ${String(yearOf(day))}`;
}

/** The year a day is in: the city starts in year 1. */
export function yearOf(day: number): number {
  return Math.floor(day / (12 * DAYS_PER_MONTH)) + 1;
}

export class CitySimulation {
  private currentDay = STARTING_DAY;
  private readonly endOfDayHandlers: (() => void)[] = [];

  constructor(
    private readonly map: CityMap,
    private readonly lotPlanner: LotPlanner,
    private readonly treasury: Treasury,
    private readonly random: RandomSource,
    readonly activity: RegionActivity,
  ) {}

  get day(): number {
    return this.currentDay;
  }

  /** Run something once per simulated day, before the month closes (e.g. freeway construction). */
  onEndOfDay(handler: () => void): void {
    this.endOfDayHandlers.push(handler);
  }

  reset(): void {
    this.currentDay = STARTING_DAY;
    this.activity.reset();
  }

  /** Carry on from a saved day. */
  restoreDay(day: number): void {
    this.currentDay = day;
  }

  /** The player changed this block: its chunk stays active for a while. */
  noteEdit(index: number): void {
    this.activity.noteEdit(this.map.chunkKeyOf(index), this.currentDay);
  }

  /** Land-value effects on a block from what's within reach of it, by cause, each within ±25. */
  nearbyEffects(index: number): Partial<Record<TileKind, number>> {
    const column = columnOf(index);
    const row = rowOf(index);
    const effects: Partial<Record<TileKind, number>> = {};
    for (let atRow = row - 4; atRow <= row + 4; atRow++) {
      for (let atColumn = column - 4; atColumn <= column + 4; atColumn++) {
        if (!isInsideGrid(atColumn, atRow)) continue;
        const neighbourIndex = indexAt(atColumn, atRow);
        if (neighbourIndex === index) continue;
        const neighbour = this.map.tile(neighbourIndex);
        const effect = NEARBY_EFFECTS[neighbour.kind];
        if (!effect) continue;
        const [reach, strength] = effect;
        if (Math.abs(atColumn - column) + Math.abs(atRow - row) > reach) continue;
        const scale = neighbour.kind === 'I' ? neighbour.level / 2 : 1;
        const divisor = neighbour.kind === 'park' || neighbour.kind === 'I' ? 1 : 2;
        effects[neighbour.kind] = (effects[neighbour.kind] ?? 0) + strength * scale / divisor;
      }
    }
    for (const kind of Object.keys(effects) as TileKind[]) effects[kind] = Math.max(-25, Math.min(25, effects[kind] ?? 0));
    return effects;
  }

  /** The sum of nearbyEffects: positive is a better place to live. */
  landValueBonus(index: number): number {
    return Object.values(this.nearbyEffects(index)).reduce((sum, value) => sum + value, 0);
  }

  statistics(): CityStatistics {
    // Running totals kept by the map: no block-by-block count, however big the map.
    const { homeLevels, commercialLevels, industrialLevels, serviceBlocks, roadBlocks } = this.map.totals;

    const population = homeLevels * RESIDENTS_PER_HOME_LEVEL;
    const jobs = commercialLevels * JOBS_PER_COMMERCIAL_LEVEL + industrialLevels * JOBS_PER_INDUSTRIAL_LEVEL + serviceBlocks * JOBS_PER_SERVICE_BLOCK;
    const workers = population * WORKFORCE_SHARE;
    const unemployment = workers ? Math.max(2.5, Math.min(30, (workers - jobs) / workers * 100 + 3)) : 0;
    const taxAboveNormal = this.treasury.taxRate - 9;
    const demand = (value: number) => Math.max(0.05, Math.min(1, value));
    const demandHomes = demand(0.5 + (jobs - workers) / Math.max(1, workers) * 3 - taxAboveNormal * 0.03);
    const demandShops = demand(0.5 + (population * 0.3 - commercialLevels * JOBS_PER_COMMERCIAL_LEVEL) / Math.max(1, population * 0.3) * 1.5 - taxAboveNormal * 0.04);
    const demandIndustry = demand(0.5 + (workers - jobs) / Math.max(1, workers) * 3 - taxAboveNormal * 0.05);
    const percent = (value: number) => Math.max(0, Math.min(100, value));

    return {
      population,
      jobs,
      unemployment,
      demandHomes,
      demandShops,
      demandIndustry,
      income: (population / 100000) * this.treasury.taxRate * 0.06 + (jobs / 100000) * this.treasury.taxRate * 0.05,
      upkeep: serviceBlocks * 0.03 + roadBlocks * 0.003,
      workersApproval: percent(72 - unemployment * 2 - taxAboveNormal * 2),
      businessApproval: percent(64 - taxAboveNormal * 4 + (demandShops - 0.5) * 20),
    };
  }

  /** One simulated day. */
  advanceDay(): void {
    const stats = this.statistics();
    for (const chunkKey of this.activity.activeChunks(this.currentDay)) {
      const missedDays = this.activity.takeMissedDays(chunkKey, this.currentDay);
      if (!this.map.chunkTotals(chunkKey).zonedBlocks) continue;
      if (missedDays) this.catchUp(chunkKey, missedDays, stats);
      this.growChunk(chunkKey, SAMPLES_PER_CHUNK_PER_DAY, stats, this.random);
      this.driftOccupancy(chunkKey, stats, 1, this.random);
    }
    this.currentDay++;
    for (const handler of this.endOfDayHandlers) handler();
    if (this.currentDay % DAYS_PER_MONTH === 0) this.treasury.closeMonth(stats.income, stats.upkeep);
  }

  /**
   * Make up for days a chunk slept through: the growth those days would have brought, drawn from a
   * random source seeded by the chunk and today, and occupancy moved as far as those days would have
   * moved it (without the daily noise, which averages out).
   */
  private catchUp(chunkKey: number, missedDays: number, stats: CityStatistics): void {
    const days = Math.min(MAX_CATCH_UP_DAYS, missedDays);
    const seeded = new SeededRandom((Math.imul(chunkKey, 2654435761) ^ Math.imul(this.currentDay, 40503)) >>> 0);
    this.growChunk(chunkKey, SAMPLES_PER_CHUNK_PER_DAY * days, stats, seeded);
    this.driftOccupancy(chunkKey, stats, days, null);
  }

  /** Sample blocks of one chunk for growth: `samples` on average (a fraction rounds randomly). */
  private growChunk(chunkKey: number, samples: number, stats: CityStatistics, random: RandomSource): void {
    const demandFor: Record<ZoneKind, number> = { R: stats.demandHomes, C: stats.demandShops, I: stats.demandIndustry };
    const chunksPerSide = this.map.chunksPerSide;
    const firstColumn = (chunkKey % chunksPerSide) * CHUNK_SIZE;
    const firstRow = Math.floor(chunkKey / chunksPerSide) * CHUNK_SIZE;
    const count = Math.floor(samples) + (random.next() < samples % 1 ? 1 : 0);
    for (let sample = 0; sample < count; sample++) {
      const column = firstColumn + Math.floor(random.next() * CHUNK_SIZE);
      const row = firstRow + Math.floor(random.next() * CHUNK_SIZE);
      if (!isInsideGrid(column, row)) continue;
      const index = indexAt(column, row);
      const tile = this.map.tile(index);
      if (!isZone(tile.kind)) continue;
      const demand = demandFor[tile.kind];
      const appeal = tile.kind === 'R' ? this.landValueBonus(index) : 0;
      const growthChance = demand * 0.3 * (1 + appeal / 40);
      if (tile.lot) this.evolveLot(tile.lot, demand, growthChance, random);
      else if (random.next() < growthChance) this.lotPlanner.formLot(index, 1);
    }
  }

  private evolveLot(lot: Lot, demand: number, growthChance: number, random: RandomSource): void {
    if (!this.lotPlanner.lotTouchesStreet(lot)) {
      if (random.next() < 0.3) this.lotPlanner.shrink(lot);
    } else if (lot.level < 3 && random.next() < growthChance / Math.sqrt(lot.tiles.length)) {
      this.lotPlanner.setLevel(lot, lot.level + 1);
    } else if (random.next() < (1 - demand) * 0.03) {
      this.lotPlanner.shrink(lot);
    }
  }

  /**
   * Occupancy creeps towards what demand supports. One day adds a little noise; several days at
   * once (`noise` null) use the closed form: the gap shrinks by (1 − pull) each day.
   */
  private driftOccupancy(chunkKey: number, stats: CityStatistics, days: number, noise: RandomSource | null): void {
    const remainingGap = (1 - OCCUPANCY_PULL) ** days;
    // Occupancy is saved with the chunk's lots.
    this.map.touchChunk(chunkKey);
    for (const lot of this.map.lots.inChunk(chunkKey)) {
      const properties = lot.properties;
      if (!properties) continue;
      const supported = Math.min(1, supportedOccupancy(properties.kind, lot.zone, stats));
      properties.occupancy = supported + (properties.occupancy - supported) * remainingGap;
      if (noise) properties.occupancy += (noise.next() - 0.5) * 0.02;
      properties.occupancy = Math.max(0, Math.min(1, properties.occupancy));
    }
  }
}

/** The share of a building's spaces that demand keeps filled. */
function supportedOccupancy(kind: 'home' | 'work' | 'mixed', zone: ZoneKind, stats: CityStatistics): number {
  if (kind === 'home') return 0.45 + stats.demandHomes * 0.5;
  if (kind === 'mixed') return 0.45 + (stats.demandHomes + stats.demandShops) * 0.25;
  return 0.4 + (zone === 'I' ? stats.demandIndustry : stats.demandShops) * 0.55;
}
