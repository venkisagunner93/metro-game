import { describe, expect, it } from 'vitest';
import type { MoneyRecord } from '../../../../src/engines/citizen/bills';
import { createCitizen, EDUCATION_LEVELS, saveCitizens, type Citizen } from '../../../../src/engines/citizen/citizen';
import { desiresOf } from '../../../../src/engines/citizen/desires';
import { liveOneMonth, PLACEHOLDER_JOB, professionOf } from '../../../../src/engines/citizen/month';
import { MONTH_SETTINGS, rentFor, salaryFor } from '../../../../src/engines/citizen/month-settings';
import { statusFrom } from '../../../../src/engines/citizen/status';
import { SeededRandom } from '../../../../src/model/shared/random';
import { cityOf, homeOf, IDLE, MAYA, NOBODY_ARRIVES, OMAR } from './test-citizens';

function live(citizens: readonly Citizen[], months: number): Citizen[] {
  let state = cityOf(citizens);
  for (let month = 0; month < months; month++) state = liveOneMonth(state, NOBODY_ARRIVES).state;
  return state.citizens;
}

function only<Item>(items: readonly Item[]): Item {
  const [item] = items;
  if (item === undefined || items.length !== 1) throw new Error('expected exactly one');
  return item;
}

function monthOf(citizen: Citizen): { citizen: Citizen; money: MoneyRecord } {
  const result = liveOneMonth(cityOf([citizen]), NOBODY_ARRIVES);
  return { citizen: only(result.state.citizens), money: only(result.money) };
}

/** What a money record holds about the family, for someone without any. */
const NO_FAMILY_MONEY = { childCosts: 0, toParents: 0, fromChildren: 0, fromPartner: 0, inherited: 0 };

describe('Maya', () => {
  it('after 1 month works and has saved 42', () => {
    const { citizen, money } = monthOf(MAYA);
    expect(citizen).toMatchObject({ ageMonths: 169, status: 'working', job: { roleId: 'helper', companyId: 'placeholder' }, experience: { 'general work': 1 }, wealth: 42 });
    expect(money).toEqual({ citizenId: 'maya', income: 2000, tax: 200, food: 600, rent: 900, extras: 258, unpaid: 0, wealthChange: 42, ...NO_FAMILY_MONEY });
  });

  it('after 1 year has 12 months of experience, 504 and health 79.76', () => {
    const maya = only(live([MAYA], 12));
    expect(maya).toMatchObject({ status: 'working', experience: { 'general work': 12 }, wealth: 504 });
    expect(maya.health).toBeCloseTo(79.76, 8);
  });

  it('after 10 years has 120 months of experience, 5040 and health 77.6', () => {
    const maya = only(live([MAYA], 120));
    expect(maya).toMatchObject({ status: 'working', education: 'middle', experience: { 'general work': 120 }, wealth: 5040 });
    expect(maya.health).toBeCloseTo(77.6, 8);
  });
});

describe('Omar', () => {
  it('after 1 month studies, with everything covered', () => {
    const { citizen, money } = monthOf(OMAR);
    expect(citizen).toMatchObject({ status: 'studying', job: null, experience: {}, wealth: 0 });
    expect(money).toEqual({ citizenId: 'omar', income: 0, tax: 0, food: 0, rent: 0, extras: 0, unpaid: 0, wealthChange: 0, ...NO_FAMILY_MONEY });
  });

  it('after 1 year still studies, with middle school finished', () => {
    const omar = only(live([OMAR], 12));
    expect(omar).toMatchObject({ status: 'studying', education: 'middle', wealth: 0 });
    expect(omar.health).toBeCloseTo(79.76, 8);
  });

  it('finishes high school at 18 and university at 22, then looks for work and works', () => {
    expect(only(live([OMAR], 47)).education).toBe('middle');
    expect(only(live([OMAR], 48))).toMatchObject({ education: 'high', status: 'studying' });
    expect(only(live([OMAR], 95)).education).toBe('high');
    expect(only(live([OMAR], 96))).toMatchObject({ education: 'university', status: 'lookingForWork', job: null, wealth: 0 });
    expect(only(live([OMAR], 97))).toMatchObject({ status: 'working', experience: { 'general work': 1 }, wealth: 186 });
  });

  it('after 10 years has finished university, 24 months of experience, 4464 and health 77.6', () => {
    const omar = only(live([OMAR], 120));
    expect(omar).toMatchObject({ education: 'university', status: 'working', experience: { 'general work': 24 }, wealth: 4464 });
    expect(omar.health).toBeCloseTo(77.6, 8);
  });
});

describe('a month', () => {
  it('leaves food and rent unpaid for someone idle with no savings, and their health drops', () => {
    const { citizen, money } = monthOf(IDLE);
    expect(citizen).toMatchObject({ status: 'idle', job: null, wealth: 0 });
    expect(money).toMatchObject({ income: 0, food: 0, rent: 0, extras: 0, unpaid: 1500, wealthChange: 0 });
    expect(citizen.health).toBeCloseTo(78.98, 8);
    // Health runs out after 79 months, and they die.
    expect(only(live([IDLE], 78)).health).toBeGreaterThan(0);
    expect(live([IDLE], 79)).toEqual([]);
  });

  it('pays food first, then rent, out of savings, and never goes below 0', () => {
    const { citizen, money } = monthOf({ ...IDLE, wealth: 1000.25 });
    expect(money).toMatchObject({ food: 600, rent: 400.25, extras: 0, unpaid: 499.75, wealthChange: -1000.25 });
    expect(citizen.wealth).toBe(0);
    expect(citizen.health).toBeCloseTo(78.98, 8);

    const withEnough = monthOf({ ...IDLE, wealth: 1500 });
    expect(withEnough.money).toMatchObject({ food: 600, rent: 900, unpaid: 0, wealthChange: -1500 });
    expect(withEnough.citizen.health).toBeCloseTo(79.98, 8);
  });

  it('uses savings when the salary does not cover food and rent, with nothing for extras', () => {
    const result = liveOneMonth(cityOf([{ ...MAYA, wealth: 1000 }]), { ...NOBODY_ARRIVES, salaryPerMonth: 1000 });
    expect(only(result.money)).toMatchObject({ income: 1000, tax: 100, food: 600, rent: 900, extras: 0, unpaid: 0, wealthChange: -600 });
    expect(only(result.state.citizens).wealth).toBe(400);
  });

  it('charges no rent without an address', () => {
    expect(monthOf({ ...MAYA, address: null }).money).toMatchObject({ rent: 0, extras: 1032, unpaid: 0, wealthChange: 168 });
    expect(rentFor(null, MONTH_SETTINGS)).toBe(0);
    expect(rentFor(homeOf('maya'), MONTH_SETTINGS)).toBe(900);
    expect(salaryFor(null, MONTH_SETTINGS)).toBe(0);
    expect(salaryFor(PLACEHOLDER_JOB, MONTH_SETTINGS)).toBe(2000);
  });

  it('keeps money exact to the cent', () => {
    const result = liveOneMonth(cityOf([MAYA]), { ...NOBODY_ARRIVES, salaryPerMonth: 2000.33, rentPerMonth: 899.99 });
    // 2000.33 - 200.03 - 600 - 899.99 = 300.31 left; 86% of it is 258.2666.
    expect(only(result.money)).toMatchObject({ tax: 200.03, extras: 258.27, wealthChange: 42.04 });
    expect(only(live([{ ...MAYA, wealth: 0.1 }], 3)).wealth).toBe(126.1);
  });

  it('takes more health from 40, and more again from 65', () => {
    const lostAt = (ageMonths: number) => 80 - monthOf({ ...OMAR, ageMonths, wealth: 5000 }).citizen.health;
    expect(lostAt(40 * 12 - 2)).toBeCloseTo(0.02, 8);
    expect(lostAt(40 * 12 - 1)).toBeCloseTo(0.05, 8);
    expect(lostAt(65 * 12 - 2)).toBeCloseTo(0.05, 8);
    expect(lostAt(65 * 12 - 1)).toBeCloseTo(0.1, 8);
  });

  it('finishes at most one school level', () => {
    const late = { ...OMAR, ageMonths: 30 * 12, education: 'none' as const };
    expect(only(live([late], 1)).education).toBe('elementary');
    expect(only(live([late], 2)).education).toBe('middle');
  });

  it('keeps a child studying whatever they want, then follows their desires after middle school', () => {
    const child = { ...MAYA, ageMonths: 10 * 12, education: 'none' as const, status: 'studying' as const };
    expect(only(live([child], 12))).toMatchObject({ education: 'elementary', status: 'studying' });
    expect(only(live([child], 48))).toMatchObject({ education: 'middle', status: 'lookingForWork' });
  });

  it('leaves someone idle after university if they do not want to work', () => {
    const graduate = { ...IDLE, ageMonths: 22 * 12 - 1, education: 'high' as const, status: 'studying' as const };
    expect(monthOf(graduate).citizen).toMatchObject({ education: 'university', status: 'idle' });
  });

  it('leaves the citizens it was given as they were', () => {
    const given = cityOf([MAYA, OMAR, IDLE]);
    const before = JSON.stringify(given);
    liveOneMonth(given);
    expect(JSON.stringify(given)).toBe(before);
  });

  it('refuses a job whose profession is not known', () => {
    expect(() => professionOf({ roleId: 'astronaut', companyId: 'placeholder' })).toThrow(/^job\.roleId:/);
  });
});

/** Three percentages that add up to 100. */
function mix(random: SeededRandom): [number, number, number] {
  const first = Math.floor(random.next() * 101);
  const second = Math.floor(random.next() * (101 - first));
  return [first, second, 100 - first - second];
}

function randomCitizens(count: number, seed: number): Citizen[] {
  const random = new SeededRandom(seed);
  return Array.from({ length: count }, (_, position) => {
    const [content, measured, riskTaker] = mix(random);
    const [stingy, balanced, lavish] = mix(random);
    const [lazy, social, partyAnimal] = mix(random);
    const [left, center, right] = mix(random);
    const [calm, anxious, hotHeaded] = mix(random);
    const traits = {
      drive: { content, measured, riskTaker },
      moneyHabit: { stingy, balanced, lavish },
      lifestyle: { lazy, social, partyAnimal },
      politics: { left, center, right },
      temperament: { calm, anxious, hotHeaded },
    };
    const education = EDUCATION_LEVELS[Math.floor(random.next() * EDUCATION_LEVELS.length)] ?? 'none';
    const works = random.next() < 0.3;
    const finishedMiddleSchool = EDUCATION_LEVELS.indexOf(education) >= EDUCATION_LEVELS.indexOf('middle');
    return createCitizen({
      id: `citizen-${String(position)}`,
      firstName: `Citizen ${String(position)}`,
      lastName: 'Costa',
      birthLastName: 'Costa',
      ageMonths: Math.floor(random.next() * 80 * 12),
      arrivedMonth: null,
      address: random.next() < 0.8 ? homeOf(String(position)) : null,
      sex: random.next() < 0.5 ? 'female' : 'male',
      traits,
      birthTraits: traits,
      education,
      status: works ? 'working' : statusFrom(desiresOf(traits), finishedMiddleSchool),
      job: works ? { ...PLACEHOLDER_JOB } : null,
      experience: {},
      wealth: Math.floor(random.next() * 2_000_000) / 100,
      health: random.next() * 100,
      friends: [],
      partner: null,
      children: [],
      siblings: [],
      family: [],
    });
  });
}

describe('200 citizens over 120 months', () => {
  const inCents = (amount: number) => Math.round(amount * 100);

  it('account for every cent, keep their birth traits, and stay in range', () => {
    let state = cityOf(randomCitizens(200, 7));
    const problems: string[] = [];
    const statusesSeen = new Set<string>();
    let monthsUnpaid = 0;
    for (let month = 1; month <= 120; month++) {
      const before = new Map(state.citizens.map((citizen) => [citizen.id, citizen]));
      const result = liveOneMonth(state);
      const money = new Map(result.money.map((record) => [record.citizenId, record]));
      expect(result.money).toHaveLength(before.size);
      for (const after of result.state.citizens) {
        const earlier = before.get(after.id);
        const record = money.get(after.id);
        // Born this month, or just arrived.
        if (!earlier || !record) continue;
        const label = `${after.id}, month ${String(month)}`;
        const expected = inCents(earlier.wealth) + inCents(record.income) - inCents(record.tax) - inCents(record.food) - inCents(record.rent) - inCents(record.extras)
          - inCents(record.childCosts) - inCents(record.toParents) + inCents(record.fromChildren) + inCents(record.fromPartner) + inCents(record.inherited);
        if (inCents(after.wealth) !== expected || inCents(after.wealth) / 100 !== after.wealth) problems.push(`${label}: wealth`);
        if (inCents(record.wealthChange) !== inCents(after.wealth) - inCents(earlier.wealth)) problems.push(`${label}: change in wealth`);
        if (after.wealth < 0) problems.push(`${label}: wealth below 0`);
        if (after.health < 0 || after.health > 100) problems.push(`${label}: health out of range`);
        if (JSON.stringify(after.birthTraits) !== JSON.stringify(earlier.birthTraits)) problems.push(`${label}: birth traits changed`);
        statusesSeen.add(after.status);
        if (record.unpaid > 0) monthsUnpaid++;
      }
      state = result.state;
    }
    expect(problems).toEqual([]);
    // The crowd is varied enough to mean something.
    expect([...statusesSeen].sort()).toEqual(['idle', 'lookingForWork', 'retired', 'studying', 'working']);
    expect(monthsUnpaid).toBeGreaterThan(0);
  });

  it('live the same lives every time', () => {
    expect(saveCitizens(live(randomCitizens(200, 7), 120))).toBe(saveCitizens(live(randomCitizens(200, 7), 120)));
  });
});
