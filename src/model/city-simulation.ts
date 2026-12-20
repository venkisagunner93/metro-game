/* The daily simulation: demand, growth, occupancy, the calendar and monthly taxes. */

import { CITY_ORIGIN, CITY_SIZE } from '../config';
import type { CityMap } from './city-map';
import { columnOf, indexAt, isInsideGrid, rowOf } from './grid';
import type { Lot } from './lot';
import type { LotPlanner } from './lot-planner';
import type { RandomSource } from './random';
import { isService, isZone, type TileKind, type ZoneKind } from './tile';
import type { Treasury } from './treasury';

/** Jobs per level of a shop or office block, and of an industrial block. */
export const JOBS_PER_COMMERCIAL_LEVEL = 620;
export const JOBS_PER_INDUSTRIAL_LEVEL = 700;
export const JOBS_PER_SERVICE_BLOCK = 150;
export const RESIDENTS_PER_HOME_LEVEL = 900;
/** Share of residents who want a job. */
export const WORKFORCE_SHARE = 0.55;
/** The calendar starts on day 60: March 1st of year 1. */
export const STARTING_DAY = 60;
const DAYS_PER_MONTH = 30;
/** Blocks sampled for growth each day. */
const BLOCKS_SAMPLED_PER_DAY = 14;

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
  return `${monthName} ${String((day % DAYS_PER_MONTH) + 1)}, Year ${String(Math.floor(day / 360) + 1)}`;
}

export class CitySimulation {
  private currentDay = STARTING_DAY;
  private readonly endOfDayHandlers: (() => void)[] = [];

  constructor(
    private readonly map: CityMap,
    private readonly lotPlanner: LotPlanner,
    private readonly treasury: Treasury,
    private readonly random: RandomSource,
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
    let homeLevels = 0;
    let commercialLevels = 0;
    let industrialLevels = 0;
    let serviceBlocks = 0;
    let roadBlocks = 0;
    this.map.forEachTile((tile) => {
      if (tile.kind === 'R') homeLevels += tile.level;
      else if (tile.kind === 'C') commercialLevels += tile.level;
      else if (tile.kind === 'I') industrialLevels += tile.level;
      else if (isService(tile.kind)) serviceBlocks++;
      else if (tile.isRoad) roadBlocks++;
    });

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
    const demandFor: Record<ZoneKind, number> = { R: stats.demandHomes, C: stats.demandShops, I: stats.demandIndustry };

    for (let sample = 0; sample < BLOCKS_SAMPLED_PER_DAY; sample++) {
      const index = this.randomCityBlock();
      const tile = this.map.tile(index);
      if (!isZone(tile.kind)) continue;
      const demand = demandFor[tile.kind];
      const appeal = tile.kind === 'R' ? this.landValueBonus(index) : 0;
      const growthChance = demand * 0.3 * (1 + appeal / 40);
      if (tile.lot) this.evolveLot(tile.lot, demand, growthChance);
      else if (this.random.next() < growthChance) this.lotPlanner.formLot(index, 1);
    }

    this.driftOccupancy(stats);
    this.currentDay++;
    for (const handler of this.endOfDayHandlers) handler();
    if (this.currentDay % DAYS_PER_MONTH === 0) this.treasury.closeMonth(stats.income, stats.upkeep);
  }

  private evolveLot(lot: Lot, demand: number, growthChance: number): void {
    if (!this.lotPlanner.lotTouchesStreet(lot)) {
      if (this.random.next() < 0.3) this.lotPlanner.shrink(lot);
    } else if (lot.level < 3 && this.random.next() < growthChance / Math.sqrt(lot.tiles.length)) {
      this.lotPlanner.setLevel(lot, lot.level + 1);
    } else if (this.random.next() < (1 - demand) * 0.03) {
      this.lotPlanner.shrink(lot);
    }
  }

  /** Occupancy creeps towards what demand supports, with a little noise. */
  private driftOccupancy(stats: CityStatistics): void {
    const seen = new Set<Lot>();
    this.map.forEachTile((tile) => {
      const lot = tile.lot;
      if (!lot?.properties || seen.has(lot)) return;
      seen.add(lot);
      const properties = lot.properties;
      const supported = properties.kind === 'home'
        ? 0.45 + stats.demandHomes * 0.5
        : properties.kind === 'mixed'
          ? 0.45 + (stats.demandHomes + stats.demandShops) * 0.25
          : 0.4 + (lot.zone === 'I' ? stats.demandIndustry : stats.demandShops) * 0.55;
      properties.occupancy += (Math.min(1, supported) - properties.occupancy) * 0.02 + (this.random.next() - 0.5) * 0.02;
      properties.occupancy = Math.max(0, Math.min(1, properties.occupancy));
    });
  }

  private randomCityBlock(): number {
    const column = CITY_ORIGIN + Math.floor(this.random.next() * CITY_SIZE);
    const row = CITY_ORIGIN + Math.floor(this.random.next() * CITY_SIZE);
    return indexAt(column, row);
  }
}
