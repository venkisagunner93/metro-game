import { describe, expect, it } from 'vitest';
import { cityAlerts } from '../../../../src/model/city/city-alerts';
import { CityModel } from '../../../../src/model/city/city-model';
import { RESIDENTS_PER_HOME_LEVEL, STARTING_DAY, calendarDate, type CityStatistics } from '../../../../src/model/simulation/city-simulation';
import { SeededRandom } from '../../../../src/model/shared/random';
import { NOT_ENOUGH_MONEY, Treasury } from '../../../../src/model/simulation/treasury';

function newCity(seed: number): CityModel {
  const city = new CityModel(new SeededRandom(seed));
  city.newCity();
  return city;
}

describe('calendarDate', () => {
  it.each([[STARTING_DAY, 'Mar 1, Year 1'], [74, 'Mar 15, Year 1'], [360, 'Jan 1, Year 2']])('day %s is %s', (day, expected) => {
    expect(calendarDate(day)).toBe(expected);
  });
});

describe('CitySimulation', () => {
  it('counts 900 residents per home level', () => {
    const city = newCity(4);
    let homeLevels = 0;
    city.map.forEachTile((tile) => { if (tile.kind === 'R') homeLevels += tile.level; });
    expect(city.simulation.statistics().population).toBe(homeLevels * RESIDENTS_PER_HOME_LEVEL);
  });

  it('keeps demand and approval within their ranges', () => {
    const stats = newCity(5).simulation.statistics();
    for (const demand of [stats.demandHomes, stats.demandShops, stats.demandIndustry]) {
      expect(demand).toBeGreaterThanOrEqual(0.05);
      expect(demand).toBeLessThanOrEqual(1);
    }
    expect(stats.workersApproval).toBeGreaterThanOrEqual(0);
    expect(stats.workersApproval).toBeLessThanOrEqual(100);
  });

  it('cools demand for homes when taxes go up', () => {
    const city = newCity(6);
    const before = city.simulation.statistics().demandHomes;
    city.treasury.adjustTaxRate(5);
    expect(city.simulation.statistics().demandHomes).toBeLessThanOrEqual(before);
  });

  it('closes the month every 30 days, applying income minus upkeep', () => {
    const city = newCity(7);
    const daysToMonthEnd = 90 - STARTING_DAY;
    for (let day = 0; day < daysToMonthEnd - 1; day++) city.simulation.advanceDay();
    expect(city.treasury.monthlyFlow).toBe(0);
    const balanceBefore = city.treasury.balance;
    city.simulation.advanceDay();
    expect(city.simulation.day).toBe(90);
    expect(city.treasury.monthlyFlow).not.toBe(0);
    expect(city.treasury.balance).toBeCloseTo(balanceBefore + city.treasury.monthlyFlow);
  });

  it('rates nearby services: a transit station raises land value', () => {
    const city = newCity(8);
    const transit = city.map.findIndices((tile) => tile.kind === 'Transit')[0] ?? -1;
    expect(city.simulation.nearbyEffects(transit + 2).Transit).toBeGreaterThan(0);
  });
});

describe('Treasury', () => {
  it('only spends what it has', () => {
    const treasury = new Treasury();
    expect(treasury.spend(treasury.balance + 1)).toBe(false);
    expect(treasury.spend(6)).toBe(true);
  });

  it('keeps the tax rate between 2% and 20%', () => {
    const treasury = new Treasury();
    treasury.adjustTaxRate(-100);
    expect(treasury.taxRate).toBe(2);
    treasury.adjustTaxRate(100);
    expect(treasury.taxRate).toBe(20);
  });
});

describe('cityAlerts', () => {
  const calm: CityStatistics = {
    population: 1000, jobs: 1000, unemployment: 4, demandHomes: 0.5, demandShops: 0.5, demandIndustry: 0.5,
    income: 1, upkeep: 0.5, workersApproval: 60, businessApproval: 60,
  };

  it('says nothing about a calm, running city', () => {
    expect(cityAlerts({ stats: calm, balance: 100, paused: false, recentNote: null })).toEqual([]);
  });

  it('puts the latest action message first and shows at most three', () => {
    const alerts = cityAlerts({ stats: { ...calm, unemployment: 12, demandHomes: 0.9 }, balance: 5, paused: true, recentNote: NOT_ENOUGH_MONEY });
    expect(alerts).toHaveLength(3);
    expect(alerts[0]?.title).toBe(NOT_ENOUGH_MONEY);
    expect(alerts[0]?.detail).toBe('Raise taxes or wait for income.');
    expect(alerts[1]?.title).toBe('Time is paused');
  });
});
