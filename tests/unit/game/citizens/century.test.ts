import { describe, expect, it } from 'vitest';
import type { MoneyRecord } from '../../../../src/engines/citizen/bills';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import type { CitizensState } from '../../../../src/engines/citizen/living-citizens';
import { liveOneMonth, type MonthResult } from '../../../../src/engines/citizen/month';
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
  const spent = (record: MoneyRecord) => record.tax + record.food + record.rent + record.childCosts + record.extras;
  const wealthBefore = new Map(before.citizens.map((citizen) => [citizen.id, citizen.wealth]));
  const records = new Map(money.map((record) => [record.citizenId, record]));
  for (const { id, wealth } of state.citizens) {
    const record = records.get(id);
    const change = record ? record.income - spent(record) + record.fromPartner + record.inherited : 0;
    if (wealth < 0 || inCents(wealth) !== inCents(wealthBefore.get(id) ?? 0) + inCents(change)) problems.push(`${id}: wealth`);
  }
  if (total(money, (record) => record.fromPartner) !== 0) problems.push('partners gave and got different amounts');
  const expected = total(before.citizens, ({ wealth }) => wealth) + total(money, ({ income }) => income) - total(money, spent) - inCents(wealthWithoutHeir);
  if (total(state.citizens, ({ wealth }) => wealth) !== expected) problems.push('the city\u2019s wealth does not add up');
  return problems;
}

describe('200 citizens over 100 years', () => {
  it.each([1, 2, 3, 4, 5])('seed %i: links, ids and money hold every month, and 100 to 600 people are left', (seed) => {
    let state = startingCity(seed);
    const everSeen = new Set(state.citizens.map(({ id }) => id));
    for (let month = 1; month <= MONTHS; month++) {
      const result = liveOneMonth(state);
      const before = new Set(state.citizens.map(({ id }) => id));
      const problems = [...brokenLinks(result.state.citizens), ...brokenMoney(state, result)];
      for (const { id } of result.state.citizens) {
        if (before.has(id)) continue;
        if (everSeen.has(id)) problems.push(`${id} was used before`);
        everSeen.add(id);
      }
      if (result.state.citizens.length !== state.citizens.length + result.births - result.deaths) problems.push('births and deaths do not add up');
      if (problems.length > 0) throw new Error(`Month ${String(month)}: ${problems.slice(0, 5).join('; ')}`);
      state = result.state;
    }
    expect(state.citizens.length).toBeGreaterThanOrEqual(100);
    expect(state.citizens.length).toBeLessThanOrEqual(600);
  }, TIME_LIMIT_MILLISECONDS);
});
