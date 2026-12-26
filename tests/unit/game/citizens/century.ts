/* The 100-year checks, shared by the century-*.test.ts files. */

import { beforeAll, describe, expect, it } from 'vitest';
import type { MoneyRecord } from '../../../../src/engines/citizen/bills';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import type { CitizensState } from '../../../../src/engines/citizen/living-citizens';
import { alikePercent } from '../../../../src/engines/citizen/meetings';
import { liveOneMonth, type MonthResult } from '../../../../src/engines/citizen/month';
import { percentageOf, settingsOf, TRAIT_NAMES } from '../../../../src/engines/citizen/traits';
import { linkNumbers } from '../../../../src/game/citizens/citizen-links';
import { startingCity } from '../../../../src/game/citizens/starting-city';

const MONTHS = 100 * 12;
const TIME_LIMIT_MILLISECONDS = 60_000;

const inCents = (amount: number) => Math.round(amount * 100);
const total = <Item>(items: readonly Item[], amount: (item: Item) => number) => items.reduce((sum, item) => sum + inCents(amount(item)), 0);

/** Everything wrong with the links between citizens. */
function brokenLinks(citizens: readonly Citizen[]): string[] {
  const byId = new Map(citizens.map((citizen) => [citizen.id, citizen]));
  const problems: string[] = [];
  if (byId.size !== citizens.length) problems.push('an id is used twice');
  for (const citizen of citizens) {
    if (citizen.friends.length > 10) problems.push(`${citizen.id} has ${String(citizen.friends.length)} friends`);
    for (const list of ['friends', 'siblings', 'family'] as const) {
      for (const id of citizen[list]) if (!byId.get(id)?.[list].includes(citizen.id)) problems.push(`${list}: ${citizen.id} and ${id}`);
    }
    for (const id of citizen.children) if (!byId.get(id)?.family.includes(citizen.id)) problems.push(`children: ${citizen.id} and ${id}`);
    if (citizen.partner === null) continue;
    const partner = byId.get(citizen.partner);
    if (partner?.partner !== citizen.id) problems.push(`partner: ${citizen.id} and ${citizen.partner}`);
    if (JSON.stringify(partner?.address) !== JSON.stringify(citizen.address)) problems.push(`${citizen.id} and ${citizen.partner} live apart`);
    const isClose = (id: string) => citizen.siblings.includes(id) || citizen.family.includes(id);
    if (isClose(citizen.partner)) problems.push(`${citizen.id} and ${citizen.partner} are close family`);
    if (citizen.friends.some((id) => isClose(id) || id === citizen.partner)) problems.push(`${citizen.id} is friends with family`);
  }
  return problems;
}

/** Everything wrong with the money: for each citizen, and for the city as a whole. */
function brokenMoney(before: CitizensState, { state, money, wealthWithoutHeir }: MonthResult): string[] {
  const problems: string[] = [];
  const spent = (record: MoneyRecord) => record.tax + record.food + record.rent + record.childCosts + record.extras + record.toParents;
  const wealthBefore = new Map(before.citizens.map((citizen) => [citizen.id, citizen.wealth]));
  const records = new Map(money.map((record) => [record.citizenId, record]));
  for (const { id, wealth } of state.citizens) {
    const record = records.get(id);
    const change = record ? record.income - spent(record) + record.fromChildren + record.fromPartner + record.inherited : 0;
    if (wealth < 0 || inCents(wealth) !== inCents(wealthBefore.get(id) ?? 0) + inCents(change)) problems.push(`${id}: wealth`);
  }
  if (total(money, (record) => record.fromPartner) !== 0) problems.push('partners gave and got different amounts');
  if (total(money, (record) => record.toParents - record.fromChildren) !== 0) problems.push('children gave and parents got different amounts');
  const expected = total(before.citizens, ({ wealth }) => wealth) + total(money, ({ income, fromChildren }) => income + fromChildren) - total(money, spent) - inCents(wealthWithoutHeir);
  if (total(state.citizens, ({ wealth }) => wealth) !== expected) problems.push('the city\u2019s wealth does not add up');
  return problems;
}

/** Everything wrong with someone's traits. */
function brokenTraits(before: CitizensState, after: CitizensState): string[] {
  const birthTraits = new Map(before.citizens.map((citizen) => [citizen.id, citizen.birthTraits]));
  return after.citizens.flatMap(({ id, traits, birthTraits: birthTraitsNow }) => {
    const problems = TRAIT_NAMES.filter((trait) => {
      const percentages = settingsOf(trait).map((setting) => percentageOf(traits, trait, setting) ?? Number.NaN);
      return !(Math.abs(percentages.reduce((sum, percentage) => sum + percentage, 0) - 100) < 1e-9 && percentages.every((percentage) => percentage >= 0));
    }).map((trait) => `${id}: ${trait} does not add up`);
    const born = birthTraits.get(id);
    // The very same object: nobody replaces or copies them on the way.
    if (born && born !== birthTraitsNow) problems.push(`${id}: birth traits changed`);
    return problems;
  });
}

/** The standard deviation across people, averaged over the 15 settings. */
function spreadOf(citizens: readonly Citizen[]): number {
  return average(TRAIT_NAMES.flatMap((trait) => settingsOf(trait).map((setting) => {
    const percentages = citizens.map(({ traits }) => percentageOf(traits, trait, setting) ?? 0);
    const middle = average(percentages);
    return Math.sqrt(average(percentages.map((percentage) => (percentage - middle) ** 2)));
  })));
}

function average(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** How alike friends are on average, and how alike any two people are. */
function likeness(citizens: readonly Citizen[]): { friends: number; anyTwo: number } {
  const friends: number[] = [];
  const anyTwo: number[] = [];
  citizens.forEach((one, position) => {
    for (const other of citizens.slice(position + 1)) {
      const alike = alikePercent(one.traits, other.traits);
      anyTwo.push(alike);
      if (one.friends.includes(other.id)) friends.push(alike);
    }
  });
  return { friends: average(friends), anyTwo: average(anyTwo) };
}

/** Lives 100 years, and stops at the first month in which something does not hold. */
function liveACentury(seed: number): { after25Years: CitizensState; after50Years: CitizensState; after100Years: CitizensState } {
  let state = startingCity(seed);
  let after25Years = state;
  let after50Years = state;
  const everSeen = new Set(state.citizens.map(({ id }) => id));
  for (let month = 1; month <= MONTHS; month++) {
    const result = liveOneMonth(state);
    const before = new Set(state.citizens.map(({ id }) => id));
    const problems = [...brokenLinks(result.state.citizens), ...brokenMoney(state, result), ...brokenTraits(state, result.state)];
    for (const { id } of result.state.citizens) {
      if (before.has(id)) continue;
      if (everSeen.has(id)) problems.push(`${id} was used before`);
      everSeen.add(id);
    }
    if (result.state.citizens.length !== state.citizens.length + result.births + result.newcomers - result.deaths) problems.push('births, newcomers and deaths do not add up');
    if (problems.length > 0) throw new Error(`Month ${String(month)}: ${problems.slice(0, 5).join('; ')}`);
    state = result.state;
    if (month === MONTHS / 4) after25Years = state;
    if (month === MONTHS / 2) after50Years = state;
  }
  // Everyone who ever lived is still in the birth record.
  const forgotten = [...everSeen].filter((id) => !state.births[id]?.firstName || !state.births[id].lastName);
  if (forgotten.length > 0) throw new Error(`Not in the birth record: ${forgotten.slice(0, 5).join(', ')}`);
  return { after25Years, after50Years, after100Years: state };
}

/** Temporary, until homes limit how far the city can grow. */
const MOST_CITIZENS = 1000;

/** The tests for one seed. They are spread over a few test files, which run side by side. */
export function describeCentury(seed: number): void {
  describe(`200 citizens over 100 years, seed ${String(seed)}`, () => {
    let century: ReturnType<typeof liveACentury>;

    // Links, ids, money and traits are checked in here, every month.
    beforeAll(() => { century = liveACentury(seed); }, TIME_LIMIT_MILLISECONDS);

    it('after 25 years, friends are more alike than any two people', () => {
      const { friends, anyTwo } = likeness(century.after25Years.citizens);
      expect(friends).toBeGreaterThan(anyTwo);
    });

    it('after 50 years, at least 90% of citizens are in one connected group', () => {
      expect(linkNumbers(century.after50Years.citizens).inBiggestGroupPercent).toBeGreaterThanOrEqual(90);
    });

    it('after 50 years, fewer than 10% of adults have no friends', () => {
      const adults = century.after50Years.citizens.filter(({ ageMonths }) => ageMonths >= 18 * 12);
      expect(adults.filter(({ friends }) => friends.length === 0).length / adults.length * 100).toBeLessThan(10);
    });

    it('after 100 years, people still differ', () => {
      expect(spreadOf(century.after100Years.citizens)).toBeGreaterThan(8);
    });

    it('after 100 years, family links alone connect less than 90% of the city', () => {
      const withoutFriends = century.after100Years.citizens.map((citizen) => ({ ...citizen, friends: [] }));
      expect(linkNumbers(withoutFriends).inBiggestGroupPercent).toBeLessThan(90);
    });

    it('100 to 1000 citizens are left', () => {
      expect(century.after100Years.citizens.length).toBeGreaterThanOrEqual(100);
      expect(century.after100Years.citizens.length).toBeLessThanOrEqual(MOST_CITIZENS);
    });
  });
}
