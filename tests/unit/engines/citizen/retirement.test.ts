import { describe, expect, it } from 'vitest';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import { liveOneMonth } from '../../../../src/engines/citizen/month';
import { citizenLike, cityOf, find, homeOf, IDLE, MAYA, moneyOf, NO_CHANCE, OMAR, withChildren, WORKING } from './test-citizens';

const YEARS = 12;
const RETIRED = { status: 'retired', job: null, ageMonths: 62 * YEARS } as const;

/** Someone retired and living alone, who needs $1500 a month: 600 for food and 900 for rent. */
function parent(changes: Partial<Citizen> = {}): Citizen {
  return citizenLike(OMAR, { id: 'parent', address: homeOf('parent'), ...RETIRED, ...changes });
}

/** Someone working and living alone, who has $300 a month left after their own bills. */
function worker(id: string, changes: Partial<Citizen> = {}): Citizen {
  return citizenLike(MAYA, { id, ageMonths: 30 * YEARS, address: homeOf(id), ...WORKING, ...changes });
}

function monthWith(parents: readonly Citizen[], children: readonly Citizen[]) {
  const ids = parents.map(({ id }) => id);
  return liveOneMonth(withChildren(parents, children.map((child) => ({ child, parents: ids }))), NO_CHANCE);
}

describe('retiring', () => {
  it('ends work at 60, and not a month earlier', () => {
    const at = (ageMonths: number) => liveOneMonth(cityOf([worker('maya', { ageMonths, wealth: 5000, experience: { 'general work': 9 } })]), NO_CHANCE);
    expect(find(at(60 * YEARS - 2), 'maya')).toMatchObject({ status: 'working', experience: { 'general work': 10 } });
    const retired = at(60 * YEARS - 1);
    expect(find(retired, 'maya')).toMatchObject({ status: 'retired', job: null, experience: { 'general work': 9 } });
    expect(moneyOf(retired, 'maya')).toMatchObject({ income: 0, tax: 0 });
  });

  it.each([['studying', OMAR], ['looking for work', MAYA], ['idle', IDLE]])('comes at 60 for someone %s too, and is for good', (_, citizen) => {
    let state = cityOf([citizenLike(citizen, { ageMonths: 60 * YEARS - 1, wealth: 50_000 })]);
    for (let month = 0; month < 12; month++) {
      state = liveOneMonth(state, NO_CHANCE).state;
      expect(find(state, citizen.id)).toMatchObject({ status: 'retired', job: null });
    }
  });

  it('is living on savings, with nothing for extras', () => {
    const result = liveOneMonth(cityOf([parent({ wealth: 2000 })]), NO_CHANCE);
    expect(moneyOf(result, 'parent')).toMatchObject({ income: 0, food: 600, rent: 900, extras: 0, unpaid: 0, wealthChange: -1500 });
  });

  it('does not make them depend on their own parents', () => {
    const result = monthWith([parent({ ageMonths: 85 * YEARS, wealth: 50_000 })], [parent({ id: 'child', address: homeOf('child'), wealth: 2000 })]);
    expect(moneyOf(result, 'parent').childCosts).toBe(0);
    expect(find(result, 'child')).toMatchObject({ wealth: 500, address: homeOf('child') });
  });
});

describe('children of retired citizens', () => {
  it('pay nothing while there are savings', () => {
    const result = monthWith([parent({ wealth: 1500 })], [worker('ana', { wealth: 5000 })]);
    expect(moneyOf(result, 'parent')).toMatchObject({ fromChildren: 0, unpaid: 0, wealthChange: -1500 });
    expect(moneyOf(result, 'ana')).toMatchObject({ toParents: 0, extras: 258 });
  });

  it('pay what is missing once savings run out, from their pay and then their savings', () => {
    const result = monthWith([parent({ wealth: 100 })], [worker('ana', { wealth: 5000 })]);
    expect(moneyOf(result, 'parent')).toMatchObject({ food: 600, rent: 900, fromChildren: 1400, unpaid: 0, wealthChange: -100 });
    expect(find(result, 'parent').wealth).toBe(0);
    expect(find(result, 'parent').health).toBeCloseTo(79.95, 8);
    expect(moneyOf(result, 'ana')).toMatchObject({ food: 600, rent: 900, toParents: 1400, extras: 0, unpaid: 0, wealthChange: -1100 });
    expect(find(result, 'ana').wealth).toBe(3900);
  });

  it('help before they spend on extras', () => {
    const result = monthWith([parent({ wealth: 1400 })], [worker('ana')]);
    // 200 of the 300 is left, and 86% of that goes on extras.
    expect(moneyOf(result, 'ana')).toMatchObject({ toParents: 100, extras: 172, wealthChange: 28 });
  });

  it('split it evenly, and make up for one who has too little', () => {
    const evenly = monthWith([parent()], [worker('ana', { wealth: 5000 }), worker('ben', { wealth: 5000 })]);
    expect([moneyOf(evenly, 'ana').toParents, moneyOf(evenly, 'ben').toParents]).toEqual([750, 750]);
    const unevenly = monthWith([parent()], [worker('ana', { wealth: 5000 }), worker('ben')]);
    expect([moneyOf(unevenly, 'ana').toParents, moneyOf(unevenly, 'ben').toParents]).toEqual([1200, 300]);
  });

  it('give no more than they have left after their own bills, and the rest goes unpaid', () => {
    const result = monthWith([parent()], [worker('ana')]);
    expect(moneyOf(result, 'ana')).toMatchObject({ food: 600, rent: 900, toParents: 300, unpaid: 0, wealthChange: 0 });
    expect(moneyOf(result, 'parent')).toMatchObject({ food: 300, rent: 0, fromChildren: 300, unpaid: 1200 });
    expect(find(result, 'parent').health).toBeCloseTo(78.95, 8);
  });

  it('do not help without a job, and do not help parents who have not retired', () => {
    const withoutJob = monthWith([parent()], [citizenLike(IDLE, { id: 'ana', ageMonths: 61 * YEARS, status: 'retired', wealth: 9000 })]);
    expect(moneyOf(withoutJob, 'parent')).toMatchObject({ fromChildren: 0, unpaid: 1500 });
    const notRetired = monthWith([citizenLike(IDLE, { id: 'parent', ageMonths: 50 * YEARS })], [worker('ana', { wealth: 9000 })]);
    expect(moneyOf(notRetired, 'parent')).toMatchObject({ fromChildren: 0, unpaid: 1500 });
  });

  it('help a retired couple together', () => {
    const home = homeOf('parents');
    const couple = [parent({ address: home, partner: 'other', wealth: 100 }), parent({ id: 'other', address: home, partner: 'parent' })];
    const result = monthWith(couple, [worker('ana', { wealth: 5000 })]);
    // 1200 for food and 900 for rent, less the 100 one of them had.
    expect(moneyOf(result, 'ana').toParents).toBe(2000);
    expect(moneyOf(result, 'parent')).toMatchObject({ fromChildren: 1000, fromPartner: -50, unpaid: 0, wealthChange: -100 });
    expect(moneyOf(result, 'other')).toMatchObject({ fromChildren: 1000, fromPartner: 50, unpaid: 0, wealthChange: 0 });
  });
});
