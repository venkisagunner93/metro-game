import { describe, expect, it } from 'vitest';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import type { CitizensState } from '../../../../src/engines/citizen/living-citizens';
import { alikePercent } from '../../../../src/engines/citizen/meetings';
import { liveOneMonth } from '../../../../src/engines/citizen/month';
import type { MonthSettings } from '../../../../src/engines/citizen/month-settings';
import { citizenLike, cityOf, homeOf, MAYA, NOBODY_ARRIVES, OMAR, WORKING } from './test-citizens';

const YEARS = 12;
const ALWAYS = { manAndWoman: 100, sameSex: 100 };
const NEVER = { manAndWoman: 0, sameSex: 0 };
const NEVER_DRIFT: MonthSettings = { ...NOBODY_ARRIVES, losesTouchPercent: 0, childChancePercent: 0 };
const EAGER: MonthSettings = { ...NEVER_DRIFT, coupleChancePercent: ALWAYS, friendsCoupleChancePercent: ALWAYS };
const NO_COUPLES: MonthSettings = { ...NEVER_DRIFT, coupleChancePercent: NEVER, friendsCoupleChancePercent: NEVER };

function adult(id: string, changes: Partial<Citizen> = {}): Citizen {
  return citizenLike(MAYA, { id, firstName: id, ageMonths: 30 * YEARS, address: homeOf(id), ...WORKING, ...changes });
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

describe('friends becoming a couple', () => {
  const alwaysOut = { ...MAYA.traits, lifestyle: { lazy: 0, social: 100, partyAnimal: 0 } };
  const neverOut = { ...MAYA.traits, lifestyle: { lazy: 100, social: 0, partyAnimal: 0 } };
  const FRIENDS_ONLY: MonthSettings = { ...NO_COUPLES, friendsCoupleChancePercent: ALWAYS };
  /** Everyone's partner after these months: two friends, the second with some changes, and any others. */
  const partnersAfter = (settings: MonthSettings, months: number, changes: Partial<Citizen> = {}, others: readonly Citizen[] = []) => live(cityOf([
    adult('one', { traits: alwaysOut, birthTraits: alwaysOut, friends: ['two'] }),
    adult('two', { traits: alwaysOut, birthTraits: alwaysOut, sex: 'male', friends: ['one'], ...changes }),
    ...others,
  ]), months, settings).citizens.map(({ partner }) => partner);

  it('happens to two single friends at 100%, and never at 0%', () => {
    expect(partnersAfter(FRIENDS_ONLY, 1)).toEqual(['two', 'one']);
    expect(partnersAfter(FRIENDS_ONLY, 1, { sex: 'female' })).toEqual(['two', 'one']);
    expect(partnersAfter(NO_COUPLES, 120)).toEqual([null, null]);
  });

  it('has its own chance for a man and a woman, and for the same sex', () => {
    const onlyManAndWoman = { ...NO_COUPLES, friendsCoupleChancePercent: { manAndWoman: 100, sameSex: 0 } };
    expect(partnersAfter(onlyManAndWoman, 1)).toEqual(['two', 'one']);
    expect(partnersAfter(onlyManAndWoman, 24, { sex: 'female' })).toEqual([null, null]);
  });

  it('never happens when one is studying, too young, taken or at home', () => {
    expect(partnersAfter(FRIENDS_ONLY, 1, { status: 'studying', job: null })).toEqual([null, null]);
    expect(partnersAfter(FRIENDS_ONLY, 1, { ageMonths: 17 * YEARS })).toEqual([null, null]);
    expect(partnersAfter(FRIENDS_ONLY, 1, { partner: 'three' }, [adult('three', { partner: 'two', address: homeOf('two') })])).toEqual([null, 'three', 'two']);
    expect(partnersAfter(FRIENDS_ONLY, 1, { traits: neverOut, birthTraits: neverOut })).toEqual([null, null]);
  });
});

describe('who meets whom', () => {
  const SEEDS = Array.from({ length: 40 }, (_, position) => position + 1);
  const newFaces = (newFaceChancePercent: number): MonthSettings => ({ ...NO_COUPLES, newFaceChancePercent });
  const alwaysOut = { ...MAYA.traits, lifestyle: { lazy: 0, social: 100, partyAnimal: 0 } };
  const neverOut = { ...MAYA.traits, lifestyle: { lazy: 100, social: 0, partyAnimal: 0 } };
  const out = (id: string, changes: Partial<Citizen> = {}) => adult(id, { traits: alwaysOut, birthTraits: alwaysOut, ...changes });

  /** Everyone's new friends after a month, for each seed. They are all alike, so two who meet always become friends. */
  const newFriends = (citizens: readonly Citizen[], settings: MonthSettings) => SEEDS.map((seed) => {
    const after = live(cityOf(citizens, { seed }), 1, settings).citizens;
    return Object.fromEntries(after.map(({ id, friends }, position) => [id, friends.filter((friend) => !citizens[position]?.friends.includes(friend))]));
  });
  const everySeed = (expected: Record<string, string[]>) => SEEDS.map(() => expected);

  /** a and b are friends, and so are b and c. The other two know only each other. */
  const chain = (b: Partial<Citizen> = {}, c: Partial<Citizen> = {}, a: Partial<Citizen> = {}) => [
    out('a', { friends: ['b'], ...a }), out('b', { friends: ['a', 'c'], ...b }), out('c', { friends: ['b'], ...c }),
    out('other-1', { friends: ['other-2'] }), out('other-2', { friends: ['other-1'] }),
  ];
  const onlyAAndC = { a: ['c'], b: [], c: ['a'], 'other-1': [], 'other-2': [] };

  it('without new faces, only friends of friends meet', () => {
    expect(newFriends(chain(), newFaces(0))).toEqual(everySeed(onlyAAndC));
  });

  it('the friend in between does not have to be out', () => {
    expect(newFriends(chain({ traits: neverOut, birthTraits: neverOut }), newFaces(0))).toEqual(everySeed(onlyAAndC));
  });

  it('partners, parents, children, brothers and sisters lead to others too', () => {
    const through = (a: Partial<Citizen>, b: Partial<Citizen>) => newFriends([out('a', a), out('b', { traits: neverOut, birthTraits: neverOut, friends: ['c'], ...b }), out('c', { friends: ['b'] })], newFaces(0));
    const met = everySeed({ a: ['c'], b: [], c: ['a'] });
    expect(through({ siblings: ['b'] }, { siblings: ['a'] })).toEqual(met);
    expect(through({ children: ['b'], family: ['b'] }, { family: ['a'] })).toEqual(met);
    expect(through({ family: ['b'] }, { children: ['a'], family: ['a'] })).toEqual(met);
    // Through the partner's grown-up child, as the partner's friends are met in another way too.
    const partnersChild = newFriends([
      out('a', { partner: 'b' }), out('b', { traits: neverOut, birthTraits: neverOut, partner: 'a', children: ['c'], family: ['c'] }), out('c', { family: ['b'] }),
    ], newFaces(0));
    expect(partnersChild).toEqual(met);
  });

  it('someone with no links meets a new face, even without the chance of one', () => {
    for (const friends of newFriends([out('new'), out('one', { friends: ['two'] }), out('two', { friends: ['one'] })], newFaces(0))) {
      expect(friends.new).toHaveLength(1);
    }
  });

  it('with links but nobody two steps away, they meet nobody', () => {
    expect(newFriends(chain().slice(3), newFaces(0))).toEqual(everySeed({ 'other-1': [], 'other-2': [] }));
  });

  it('when every meeting is with a new face, everyone meets at random', () => {
    const pairs = [out('a', { friends: ['b'] }), out('b', { friends: ['a'] }), out('c', { friends: ['d'] }), out('d', { friends: ['c'] })];
    const months = newFriends(pairs, newFaces(100));
    for (const month of months) expect(Object.values(month).map((friends) => friends.length)).toEqual([1, 1, 1, 1]);
    expect(new Set(months.map(({ a }) => a?.[0]))).toEqual(new Set(['c', 'd']));
  });

  it('close family never meet this way, and neither do an adult and an under-18', () => {
    for (const chance of [0, 100]) {
      const together = (a: Partial<Citizen>, c: Partial<Citizen>) => newFriends(chain({}, c, a).slice(0, 3), newFaces(chance));
      const none = everySeed({ a: [], b: [], c: [] });
      expect(together({ family: ['c'] }, { family: ['a'] })).toEqual(none);
      expect(together({ siblings: ['c'] }, { siblings: ['a'] })).toEqual(none);
      expect(together({}, { ageMonths: 15 * YEARS })).toEqual(none);
    }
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
