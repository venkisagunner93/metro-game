import { describe, expect, it } from 'vitest';
import { createCitizen } from '../../../../src/engines/citizen/citizen';
import { liveOneMonth } from '../../../../src/engines/citizen/month';
import { MONTH_SETTINGS } from '../../../../src/engines/citizen/month-settings';
import { educationAt } from '../../../../src/engines/citizen/random-citizen';
import { relativesOf } from '../../../../src/engines/citizen/relatives';
import { statusWithoutJob } from '../../../../src/engines/citizen/status';
import { cityOf, IDLE, MAYA, OMAR } from './test-citizens';

const YEARS = 12;

/** How many arrive in each of these months, in a city that starts empty. */
function arrivals(newcomersPerYear: number, months: number): number[] {
  let state = cityOf([]);
  return Array.from({ length: months }, () => {
    const result = liveOneMonth(state, { ...MONTH_SETTINGS, newcomersPerYear });
    state = result.state;
    return result.newcomers;
  });
}

describe('how many newcomers arrive', () => {
  it('is exactly one every month at 12 a year, and nobody at 0', () => {
    expect(arrivals(12, 60)).toEqual(Array(60).fill(1));
    expect(arrivals(0, 60)).toEqual(Array(60).fill(0));
  });

  it('is by chance for the part that is not a whole number', () => {
    expect(new Set(arrivals(4, 120))).toEqual(new Set([0, 1]));
    expect(new Set(arrivals(30, 120))).toEqual(new Set([2, 3]));
  });
});

describe('a newcomer', () => {
  const start = [MAYA, OMAR, IDLE];
  const newcomers = Array.from({ length: 300 }, (_, position) => {
    const { state } = liveOneMonth(cityOf(start, { seed: position, monthsLived: 7 }), { ...MONTH_SETTINGS, newcomersPerYear: 12 });
    const newcomer = state.citizens.at(-1);
    if (!newcomer || state.citizens.length !== start.length + 1) throw new Error('expected one newcomer');
    return { newcomer, state };
  });

  it('is 18 to 39, healthy, without money, and studies or looks for work', () => {
    for (const { newcomer } of newcomers) {
      expect(() => createCitizen(newcomer)).not.toThrow();
      expect(newcomer).toMatchObject({ health: 80, wealth: 0, job: null, experience: {}, arrivedMonth: 8, birthTraits: newcomer.traits, birthLastName: newcomer.lastName });
      expect(newcomer.education).toBe(educationAt(newcomer.ageMonths, newcomer.traits));
      expect(newcomer.status).toBe(statusWithoutJob(newcomer.traits, newcomer.education));
      expect(newcomer.status).not.toBe('idle');
    }
    const ages = newcomers.map(({ newcomer }) => Math.floor(newcomer.ageMonths / YEARS));
    expect([Math.min(...ages), Math.max(...ages)]).toEqual([18, 39]);
  });

  it('lives alone in a home of their own, and has no relatives or friends', () => {
    for (const { newcomer, state } of newcomers) {
      expect(newcomer).toMatchObject({ friends: [], partner: null, children: [], siblings: [], family: [] });
      expect(state.citizens.filter(({ address }) => address?.buildingId === newcomer.address?.buildingId)).toEqual([newcomer]);
      expect(state.births[newcomer.id]).toEqual({ firstName: newcomer.firstName, lastName: newcomer.lastName, birthLastName: newcomer.lastName, sex: newcomer.sex, parents: [] });
      expect(relativesOf(newcomer.id, state.births)).toEqual([]);
    }
  });
});
