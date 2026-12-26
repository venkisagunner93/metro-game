import { describe, expect, it } from 'vitest';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import type { CitizensState } from '../../../../src/engines/citizen/living-citizens';
import { alikePercent } from '../../../../src/engines/citizen/meetings';
import { liveOneMonth } from '../../../../src/engines/citizen/month';
import { MONTH_SETTINGS, type MonthSettings } from '../../../../src/engines/citizen/month-settings';
import { citizenLike, cityOf, homeOf, MAYA, OMAR, WORKING } from './test-citizens';

const YEARS = 12;
const NEVER_DRIFT: MonthSettings = { ...MONTH_SETTINGS, losesTouchPercent: 0, childChancePercent: 0 };
const EAGER: MonthSettings = { ...NEVER_DRIFT, coupleChancePercent: { manAndWoman: 100, sameSex: 100 } };
const NO_COUPLES: MonthSettings = { ...NEVER_DRIFT, coupleChancePercent: { manAndWoman: 0, sameSex: 0 } };

function adult(id: string, changes: Partial<Citizen> = {}): Citizen {
  return citizenLike(MAYA, { id, name: id, ageMonths: 30 * YEARS, address: homeOf(id), ...WORKING, ...changes });
}

function live(state: CitizensState, months: number, settings: MonthSettings): CitizensState {
  let current = state;
  for (let month = 0; month < months; month++) current = liveOneMonth(current, settings).state;
  return current;
}

describe('how alike two people are', () => {
  it('Maya and Omar are 47% alike', () => {
    expect(alikePercent(MAYA.traits, OMAR.traits)).toBe(47);
    expect(alikePercent(OMAR.traits, MAYA.traits)).toBe(47);
    expect(alikePercent(MAYA.traits, MAYA.traits)).toBe(100);
  });
});

describe('meeting', () => {
  const omar = citizenLike(OMAR, { ageMonths: 32 * YEARS, ...WORKING });

  it('Maya and Omar can become a couple, and share one home', () => {
    const { citizens } = live(cityOf([adult('maya'), omar]), 24, EAGER);
    expect(citizens.map((citizen) => citizen.partner)).toEqual(['omar', 'maya']);
    expect(citizens[0]?.address).toEqual(citizens[1]?.address);
    expect([homeOf('maya'), homeOf('omar')]).toContainEqual(citizens[0]?.address);
  });

  it('Maya and Omar never become friends', () => {
    for (const citizen of live(cityOf([adult('maya'), omar]), 240, NO_COUPLES).citizens) {
      expect(citizen.friends).toEqual([]);
      expect(citizen.partner).toBeNull();
    }
  });

  it('friends who become a couple stop being friends', () => {
    const { citizens } = live(cityOf([adult('one', { friends: ['two'] }), adult('two', { sex: 'male', friends: ['one'] })]), 24, EAGER);
    expect(citizens.map(({ partner, friends }) => ({ partner, friends }))).toEqual([{ partner: 'two', friends: [] }, { partner: 'one', friends: [] }]);
  });

  it('couples need two single people of 18 to 49, not studying, at most 15 years apart', () => {
    const becomeCouple = (one: Partial<Citizen>, other: Partial<Citizen>) => live(cityOf([adult('one', one), adult('two', other)]), 12, EAGER).citizens.some(({ partner }) => partner !== null);
    expect(becomeCouple({}, {})).toBe(true);
    expect(becomeCouple({}, { ageMonths: 46 * YEARS })).toBe(false);
    expect(becomeCouple({ ageMonths: 50 * YEARS }, { ageMonths: 48 * YEARS })).toBe(false);
    expect(becomeCouple({ ageMonths: 16 * YEARS }, { ageMonths: 16 * YEARS })).toBe(false);
    expect(becomeCouple({ traits: OMAR.traits, status: 'studying', job: null, ageMonths: 19 * YEARS }, { ageMonths: 19 * YEARS })).toBe(false);
  });

  it('under-18s only meet under-18s', () => {
    expect(live(cityOf([adult('grown-up'), adult('teenager', { ageMonths: 15 * YEARS })]), 24, NO_COUPLES).citizens.every(({ friends }) => friends.length === 0)).toBe(true);
    expect(live(cityOf([adult('one', { ageMonths: 15 * YEARS }), adult('two', { ageMonths: 5 * YEARS })]), 24, NO_COUPLES).citizens[0]?.friends).toEqual(['two']);
    // Too young to go out until they are 4.
    expect(live(cityOf([adult('one', { ageMonths: 15 * YEARS }), adult('two', { ageMonths: 2 * YEARS })]), 20, NO_COUPLES).citizens[0]?.friends).toEqual([]);
  });

  it('people in different districts never meet', () => {
    const { citizens } = live(cityOf([adult('here'), adult('there', { address: { districtId: 'riverside', buildingId: 'home-of-there' } })]), 24, EAGER);
    expect(citizens.every(({ partner, friends }) => partner === null && friends.length === 0)).toBe(true);
  });

  it('nobody gets more than 10 friends', () => {
    const crowd = Array.from({ length: 30 }, (_, position) => adult(`citizen-${String(position)}`));
    const friendCounts = live(cityOf(crowd), 60, NO_COUPLES).citizens.map(({ friends }) => friends.length);
    expect(Math.max(...friendCounts)).toBe(10);
  });

  it('someone with a partner gets to know the partner\u2019s friends', () => {
    // Nobody here ever goes out, so the only way to meet is through a partner.
    const homebody = { lifestyle: { lazy: 100, social: 0, partyAnimal: 0 } };
    const traits = { ...MAYA.traits, ...homebody };
    const birthTraits = traits;
    const home = homeOf('one');
    const state = cityOf([
      adult('one', { traits, birthTraits, partner: 'two' }),
      adult('two', { traits, birthTraits, sex: 'male', partner: 'one', address: home, friends: ['friend'] }),
      adult('friend', { traits, birthTraits, friends: ['two'] }),
      adult('stranger', { traits, birthTraits }),
    ]);
    const { citizens } = live(state, 6, NEVER_DRIFT);
    expect(citizens.map(({ friends }) => friends)).toEqual([['friend'], ['friend'], ['two', 'one'], []]);
  });
});

describe('drifting apart', () => {
  const friends = (other: Partial<Citizen>) => cityOf([adult('one', { friends: ['two'] }), adult('two', { friends: ['one'], ...other })]);

  it('ends a friendship between people who are no longer alike enough', () => {
    expect(live(friends({ traits: OMAR.traits }), 1, NO_COUPLES).citizens.map((citizen) => citizen.friends)).toEqual([[], []]);
    expect(live(friends({}), 1, NO_COUPLES).citizens.map((citizen) => citizen.friends)).toEqual([['two'], ['one']]);
  });

  it('ends others by losing touch', () => {
    // They stay at home, so they cannot meet and become friends again.
    const traits = { ...MAYA.traits, lifestyle: { lazy: 100, social: 0, partyAnimal: 0 } };
    const atHome = cityOf(friends({}).citizens.map((citizen) => ({ ...citizen, traits, birthTraits: traits })));
    expect(live(atHome, 24, NO_COUPLES).citizens.map((citizen) => citizen.friends)).toEqual([['two'], ['one']]);
    expect(live(atHome, 1, { ...NO_COUPLES, losesTouchPercent: 100 }).citizens.map((citizen) => citizen.friends)).toEqual([[], []]);
  });
});
