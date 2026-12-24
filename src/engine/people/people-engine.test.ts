import { beforeEach, describe, expect, it } from 'vitest';
import { SeededRandom } from '../../model/shared/random';
import { Citizens } from './citizens';
import { PeopleEngine, type CitySupply, type MonthReport } from './people-engine';

/** A town of 100: enough posts for everyone's water, care and safety, shops, and a factory. */
const TOWN: CitySupply = { homes: 100, posts: { water: 10, care: 4, safety: 5 }, shopJobs: 12, factoryJobs: 70, waterInPlay: true };

function play(engine: PeopleEngine, months: number, supply: CitySupply = TOWN): MonthReport[] {
  return Array.from({ length: months }, () => engine.advanceMonth(supply));
}
const total = (reports: MonthReport[], pick: (report: MonthReport) => number) => reports.reduce((sum, report) => sum + pick(report), 0);

describe('Citizens', () => {
  it('keeps each person’s health, money and job, and stays packed when someone leaves', () => {
    const citizens = new Citizens();
    for (let person = 0; person < 600; person++) citizens.add(90, person);
    citizens.setJob(599, 'care');
    citizens.remove(0);
    expect(citizens.count).toBe(599);
    // The last person took the empty slot.
    expect(citizens.money(0)).toBe(599);
    expect(citizens.job(0)).toBe('care');
    expect(citizens.health(0)).toBe(90);
  });
});

describe('PeopleEngine', () => {
  let engine: PeopleEngine;
  beforeEach(() => {
    engine = new PeopleEngine(new SeededRandom(7));
    engine.cityMoney = 300;
    engine.waterReserve = 120;
    engine.ordersShare = 1;
    // No dry spells unless a test starts one.
    engine.drySpellMonthsLeft = 0;
  });
  const noDrySpells = () => new PeopleEngine({ next: (() => { const dice = new SeededRandom(7); return () => Math.max(0.07, dice.next()); })() });

  it('fills the homes, and staffs every service from the people', () => {
    const [first] = play(engine, 1);
    expect(first?.people).toBe(100);
    expect(first?.hired).toBe(10 + 4 + 5 + 10 + 70);
    expect(first?.jobless).toBe(1);
    expect(first?.water.reached).toBe(100);
    expect(first?.safety.covered).toBe(100);
  });

  it('stays quiet when nothing is short', () => {
    const calm = noDrySpells();
    calm.cityMoney = 300;
    calm.waterReserve = 120;
    calm.ordersShare = 1;
    const reports = play(calm, 24, { ...TOWN, factoryJobs: 71 });
    expect(total(reports, (report) => report.care.turnedAway)).toBe(0);
    expect(reports[23]?.sick).toBe(0);
    expect(total(reports, (report) => report.safety.robbed)).toBe(0);
  });

  it('makes people sick when the mayor cuts the water workers, and names the cause', () => {
    play(engine, 2);
    engine.funding.water = 0.4;
    const reports = play(engine, 12);
    expect(reports[0]?.water.limit).toBe('workers');
    expect(reports[0]?.water.reached).toBe(40);
    expect(total(reports, (report) => report.care.asked)).toBeGreaterThan(10);
    expect(reports[0]?.chains.some((chain) => chain.includes('Too few water workers'))).toBe(true);
    // Cutting six posts saved their wages.
    expect(reports[0]?.money.publicWages).toBe((4 + 4 + 5) * 26);
    expect(reports[0]?.letGo.water).toBe(6);
  });

  it('turns a dry spell into an empty reserve: more workers would not help', () => {
    play(engine, 1);
    engine.drySpellMonthsLeft = 6;
    const reports = play(engine, 6);
    const short = reports.find((report) => report.water.reached < 100);
    expect(short?.water.limit).toBe('reserve');
    expect(short?.chains[0]?.[0]).toBe('Dry spell');
  });

  it('carries a factory slump through to hunger and sickness', () => {
    play(engine, 3);
    // Half the factory closes: its workers are out of a job.
    const slump = { ...TOWN, factoryJobs: 35 };
    const reports = play(engine, 18, slump);
    expect(reports[0]?.letGo.factory).toBe(35);
    expect(reports[0]?.jobless).toBeGreaterThan(30);
    // Savings last a while; then people cannot afford food, and their health goes.
    expect(reports[2]?.cannotAffordFood).toBe(0);
    expect(reports[17]?.cannotAffordFood).toBeGreaterThan(20);
    expect(total(reports, (report) => report.care.asked)).toBeGreaterThan(20);
    expect(reports[17]?.chains.some((chain) => chain.some((link) => link.endsWith('can’t afford food')))).toBe(true);
    // Fewer people in work means less tax for the city.
    expect(reports[17]?.money.taxes).toBeLessThan((reports[0]?.money.taxes ?? 0) + 1);
  });

  it('leaves people open to robbery when the police are cut', () => {
    play(engine, 1);
    engine.funding.safety = 0;
    const reports = play(engine, 12);
    expect(reports[0]?.safety.covered).toBe(0);
    expect(total(reports, (report) => report.safety.robbed)).toBeGreaterThan(20);
  });

  it('reports care staff with nothing to do, so the mayor can see the waste', () => {
    const reports = play(engine, 2, { ...TOWN, posts: { ...TOWN.posts, care: 12 } });
    expect(reports[1]?.care.asked).toBe(0);
    expect(reports[1]?.care.idleStaff).toBe(12);
  });

  it('cannot use a sick worker: a sick water worker delivers nothing', () => {
    play(engine, 1);
    for (let person = 0; person < engine.people.count; person++) if (engine.people.job(person) === 'water') engine.people.setHealth(person, 40);
    engine.funding.care = 0;
    const [next] = play(engine, 1);
    expect(next?.water.reached).toBe(0);
    expect(next?.water.limit).toBe('workers');
  });

  it('lets private businesses follow their customers a step at a time', () => {
    const [first, second] = play(engine, 2, { ...TOWN, shopJobs: 2 });
    // Two shop workers serve 20 of the 100 who can pay; the shops want more staff but have no room.
    expect(first?.food.bought).toBe(20);
    expect(first?.food.foundItFull).toBe(80);
    expect(second?.food.staff).toBe(2);
    const grown = play(engine, 6, TOWN);
    expect(grown[5]?.food.staff).toBeGreaterThan(6);
  });

  it('follows the homes: people move in and out', () => {
    play(engine, 1);
    expect(play(engine, 1, { ...TOWN, homes: 140 })[0]?.people).toBe(140);
    expect(play(engine, 1, { ...TOWN, homes: 60 })[0]?.people).toBe(60);
  });

  it('skips water entirely while the city has no water service', () => {
    const reports = play(engine, 12, { ...TOWN, posts: { ...TOWN.posts, water: 0 }, waterInPlay: false });
    expect(reports[11]?.water.reached).toBe(100);
    expect(reports[11]?.sick).toBe(0);
  });

  it('replays exactly from the same seed', () => {
    const again = new PeopleEngine(new SeededRandom(7));
    again.cityMoney = 300;
    again.waterReserve = 120;
    again.ordersShare = 1;
    expect(play(again, 12)).toEqual(play(engine, 12));
  });

  it('handles a quarter of a million people in a month without strain', () => {
    const big = new PeopleEngine(new SeededRandom(3));
    const supply: CitySupply = { homes: 250_000, posts: { water: 25_000, care: 10_000, safety: 12_500 }, shopJobs: 30_000, factoryJobs: 170_000, waterInPlay: true };
    const started = performance.now();
    big.advanceMonth(supply);
    big.advanceMonth(supply);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
