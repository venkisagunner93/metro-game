import { describe, expect, it } from 'vitest';
import type { MoneyRecord } from '../../../../src/engines/citizen/bills';
import { childChancePercent } from '../../../../src/engines/citizen/births';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import { LivingCitizens, type CitizensState } from '../../../../src/engines/citizen/living-citizens';
import { liveOneMonth, type MonthResult } from '../../../../src/engines/citizen/month';
import { MONTH_SETTINGS, type MonthSettings } from '../../../../src/engines/citizen/month-settings';
import { relationOf, relativesOf } from '../../../../src/engines/citizen/relatives';
import { citizenLike, cityOf, homeOf, IDLE, IDLE_TRAITS, MAYA, NOBODY_ARRIVES, OMAR, WORKING } from './test-citizens';

/** Nothing happens by chance (no births or newcomers, meetings that lead nowhere, nobody loses touch), and nobody's traits move. */
const NO_CHANCE: MonthSettings = {
  ...NOBODY_ARRIVES, childChancePercent: 0, coupleChancePercent: { manAndWoman: 0, sameSex: 0 }, friendsCoupleChancePercent: { manAndWoman: 0, sameSex: 0 }, losesTouchPercent: 0, alikeForFriendsPercent: 101, influenceSpeedPercent: 0,
};

const YEARS = 12;
const OUR_HOME = homeOf('maya-and-omar');

/** Maya and Omar as a couple, both working, at 30. */
function couple(maya: Partial<Citizen> = {}, omar: Partial<Citizen> = {}): Citizen[] {
  return [
    citizenLike(MAYA, { ageMonths: 30 * YEARS, address: OUR_HOME, partner: 'omar', ...WORKING, ...maya }),
    citizenLike(OMAR, { ageMonths: 30 * YEARS, address: OUR_HOME, partner: 'maya', ...WORKING, ...omar }),
  ];
}

/** A child of Omar's kind (who keeps studying), unless told otherwise. */
function child(id: string, changes: Partial<Citizen> = {}): Citizen {
  return citizenLike(OMAR, { id, firstName: id, ageMonths: 5 * YEARS, education: 'none', status: 'studying', address: OUR_HOME, health: 100, ...changes });
}

/** The city once these children are born to these parents. */
function withChildren(citizens: readonly Citizen[], births: readonly { child: Citizen; parents: readonly string[] }[]): CitizensState {
  const before = cityOf(citizens);
  const living = new LivingCitizens(before);
  for (const { child: born, parents } of births) living.addNewborn(born, living.living(parents));
  return { ...living.stateAfter(before), monthsLived: 0 };
}

const BOTH = ['maya', 'omar'];

function find(result: MonthResult | CitizensState, id: string): Citizen {
  const citizens = 'state' in result ? result.state.citizens : result.citizens;
  const citizen = citizens.find((candidate) => candidate.id === id);
  if (!citizen) throw new Error(`${id} is not in the city`);
  return citizen;
}

function moneyOf(result: MonthResult, id: string): MoneyRecord {
  const record = result.money.find((candidate) => candidate.citizenId === id);
  if (!record) throw new Error(`${id} has no money record`);
  return record;
}

describe('a family\u2019s money', () => {
  it('Maya and Omar with one child have 1200 left: 600 each, then their own extras', () => {
    const result = liveOneMonth(withChildren(couple(), [{ child: child('kid'), parents: BOTH }]), NO_CHANCE);
    expect(moneyOf(result, 'maya')).toEqual({ citizenId: 'maya', income: 2000, tax: 200, food: 600, rent: 450, childCosts: 150, extras: 516, fromPartner: 0, inherited: 0, unpaid: 0, wealthChange: 84 });
    expect(moneyOf(result, 'omar')).toMatchObject({ extras: 228, fromPartner: 0, wealthChange: 372 });
    expect(find(result, 'maya').wealth).toBe(84);
    expect(find(result, 'omar').wealth).toBe(372);
    expect(find(result, 'kid').wealth).toBe(0);
    expect(moneyOf(result, 'kid')).toMatchObject({ income: 0, food: 0, rent: 0, childCosts: 0, wealthChange: 0 });
  });

  it('one salary is shared, and what is short comes from savings in proportion', () => {
    // 1800 after tax, for 900 rent and 1200 food: 300 short.
    const result = liveOneMonth(cityOf(couple({ wealth: 3000 }, { wealth: 1000, status: 'idle', job: null, traits: IDLE_TRAITS })), NO_CHANCE);
    expect(moneyOf(result, 'maya')).toMatchObject({ income: 2000, food: 600, rent: 450, extras: 0, unpaid: 0, wealthChange: -225, fromPartner: -975 });
    expect(moneyOf(result, 'omar')).toMatchObject({ income: 0, food: 600, rent: 450, extras: 0, unpaid: 0, wealthChange: -75, fromPartner: 975 });
    expect(find(result, 'maya').wealth).toBe(2775);
    expect(find(result, 'omar').wealth).toBe(925);
  });

  it('bills left unpaid cost everyone in the home health, the child too', () => {
    const state = withChildren(couple({ wealth: 40 }, { wealth: 60, status: 'idle', job: null, traits: IDLE_TRAITS }), [{ child: child('kid'), parents: BOTH }]);
    const result = liveOneMonth(state, NO_CHANCE);
    // 2400 to pay from 1800 and 100 of savings.
    expect(moneyOf(result, 'maya').unpaid + moneyOf(result, 'omar').unpaid).toBe(500);
    expect([find(result, 'maya').wealth, find(result, 'omar').wealth]).toEqual([0, 0]);
    expect(find(result, 'maya').health).toBeCloseTo(78.98, 8);
    expect(find(result, 'omar').health).toBeCloseTo(78.98, 8);
    expect(find(result, 'kid').health).toBeCloseTo(98.98, 8);
  });

  it('a child who starts working stops costing the parents, and gets a home of their own', () => {
    const teenager = child('teenager', { ageMonths: 14 * YEARS, education: 'middle', status: 'lookingForWork', traits: MAYA.traits });
    const result = liveOneMonth(withChildren(couple(), [{ child: teenager, parents: BOTH }]), NO_CHANCE);
    expect(moneyOf(result, 'maya')).toMatchObject({ childCosts: 0, extras: 645, wealthChange: 105 });
    expect(find(result, 'teenager')).toMatchObject({ status: 'working', address: { districtId: 'placeholder', buildingId: 'home-1000' }, wealth: 42 });
    expect(moneyOf(result, 'teenager')).toMatchObject({ rent: 900, food: 600 });
    expect(find(result, 'maya').address).toEqual(OUR_HOME);
    expect(result.state.nextId).toBe(1001);
  });

  it('a grown-up without a job or partner still depends on their parents', () => {
    const grownUp = child('grown-up', { ageMonths: 12 * YEARS, traits: IDLE_TRAITS });
    let state = withChildren(couple(), [{ child: grownUp, parents: BOTH }]);
    for (let month = 0; month < 8 * YEARS; month++) state = liveOneMonth(state, NO_CHANCE).state;
    const result = liveOneMonth(state, NO_CHANCE);
    expect(find(result, 'grown-up')).toMatchObject({ status: 'idle', wealth: 0, address: OUR_HOME });
    expect(moneyOf(result, 'maya').childCosts + moneyOf(result, 'omar').childCosts).toBe(300);
  });

  it('two grown-up orphans who share a home split its one rent', () => {
    const orphans = [citizenLike(IDLE, { wealth: 5000, address: OUR_HOME }), citizenLike(IDLE, { id: 'idle-2', wealth: 5000, address: OUR_HOME })];
    const result = liveOneMonth(cityOf(orphans), NO_CHANCE);
    expect(result.money.map((record) => record.rent)).toEqual([450, 450]);
  });
});

describe('deaths', () => {
  const dying = { health: 0.01 };

  it('a widow inherits everything, and is single again', () => {
    const state = withChildren(couple({ wealth: 100 }, { ...dying, wealth: 5000 }), [{ child: child('kid'), parents: BOTH }]);
    const result = liveOneMonth(state, NO_CHANCE);
    expect(result.deaths).toBe(1);
    expect(result.wealthWithoutHeir).toBe(0);
    expect(result.state.citizens.map((citizen) => citizen.id)).toEqual(['maya', 'kid']);
    // Omar's 5000 and the 372 he kept this month.
    expect(moneyOf(result, 'maya')).toMatchObject({ inherited: 5372, wealthChange: 5456 });
    expect(find(result, 'maya')).toMatchObject({ partner: null, wealth: 5556, children: ['kid'], family: ['kid'] });
    expect(find(result, 'kid')).toMatchObject({ wealth: 0, family: ['maya'] });
  });

  it('without a partner, the living children share it to the cent', () => {
    const state = withChildren([citizenLike(MAYA, { ...WORKING, ...dying, ageMonths: 40 * YEARS, address: OUR_HOME, wealth: 100.01 })], [
      { child: child('one'), parents: ['maya'] }, { child: child('two', { ageMonths: 3 * YEARS }), parents: ['maya'] },
    ]);
    // A salary covers rent, food and one child, but not two: 300 short, which takes all 100.01 of it.
    const poor = liveOneMonth(state, NO_CHANCE);
    expect(poor.money.map((record) => record.inherited)).toEqual([0, 0, 0]);
    const rich = liveOneMonth({ ...state, citizens: state.citizens.map((citizen) => citizen.id === 'maya' ? { ...citizen, wealth: 1000.01 } : citizen) }, NO_CHANCE);
    expect(find(rich, 'one').wealth).toBe(350.01);
    expect(find(rich, 'two').wealth).toBe(350);
    expect(rich.wealthWithoutHeir).toBe(0);
  });

  it('with neither, it is recorded as left without an heir', () => {
    const friend = citizenLike(OMAR, { friends: ['maya'] });
    const result = liveOneMonth(cityOf([citizenLike(MAYA, { ...dying, wealth: 1000, friends: ['omar'] }), friend]), NO_CHANCE);
    expect(result.wealthWithoutHeir).toBe(1042);
    expect(find(result, 'omar').friends).toEqual([]);
  });

  it('an orphan still studies for free, in the same home', () => {
    let state = withChildren(couple(dying, dying), [{ child: child('kid'), parents: BOTH }, { child: child('little', { ageMonths: 3 * YEARS }), parents: BOTH }]);
    const first = liveOneMonth(state, NO_CHANCE);
    expect(first.deaths).toBe(2);
    state = first.state;
    const result = liveOneMonth(state, NO_CHANCE);
    expect(find(result, 'kid')).toMatchObject({ status: 'studying', address: OUR_HOME, siblings: ['little'], family: [] });
    expect(moneyOf(result, 'kid')).toMatchObject({ food: 0, rent: 0, unpaid: 0, wealthChange: 0 });
    expect(find(result, 'kid').wealth).toBe(find(first, 'kid').wealth);
    expect(find(result, 'kid').health).toBeCloseTo(99.96, 8);
  });

  it('someone widowed without a job goes back to living on their parents, children and all', () => {
    const parents = [citizenLike(MAYA, { id: 'grandma', ageMonths: 55 * YEARS, address: homeOf('grandma'), ...WORKING, wealth: 5000 })];
    const daughter = citizenLike(IDLE, { id: 'maya', ageMonths: 30 * YEARS, partner: null, address: OUR_HOME });
    const state = withChildren([...parents, ...couple().filter(({ id }) => id === 'omar').map((omar) => citizenLike(omar, { ...dying, partner: null }))], [{ child: daughter, parents: ['grandma'] }]);
    find(state, 'maya').partner = 'omar';
    find(state, 'omar').partner = 'maya';
    const family = withChildrenAdded(state, child('kid'), BOTH);
    const widowed = liveOneMonth(family, NO_CHANCE);
    expect(find(widowed, 'maya').address).toEqual(homeOf('grandma'));
    expect(find(widowed, 'kid').address).toEqual(homeOf('grandma'));
    expect(moneyOf(liveOneMonth(widowed.state, NO_CHANCE), 'grandma').childCosts).toBe(600);
  });

  it('get more likely each year past 65, and never happen by chance before', () => {
    const always = { ...NO_CHANCE, deathChancePercentPerYearPast65: 100 };
    const deathsAt = (years: number) => liveOneMonth(cityOf([citizenLike(MAYA, { ageMonths: years * YEARS })]), always).deaths;
    expect(deathsAt(64)).toBe(0);
    expect(deathsAt(66)).toBe(1);
  });
});

function withChildrenAdded(state: CitizensState, born: Citizen, parents: readonly string[]): CitizensState {
  const living = new LivingCitizens(state);
  living.addNewborn(born, living.living(parents));
  return living.stateAfter(state);
}

describe('births', () => {
  // High enough to be certain for stingy couples too.
  const always = { ...NO_CHANCE, childChancePercent: 1000 };

  it('are less likely the stingier the couple: 2.7% for Maya and Omar, 3.8% for two like Maya, 1.6% for two like Omar', () => {
    expect(childChancePercent(MAYA, OMAR, MONTH_SETTINGS)).toBeCloseTo(2.7, 8);
    expect(childChancePercent(MAYA, MAYA, MONTH_SETTINGS)).toBeCloseTo(3.8, 8);
    expect(childChancePercent(OMAR, OMAR, MONTH_SETTINGS)).toBeCloseTo(1.6, 8);
    // By the traits they have now, not those they were born with.
    expect(childChancePercent(citizenLike(MAYA, { traits: OMAR.traits }), OMAR, MONTH_SETTINGS)).toBeCloseTo(1.6, 8);
  });

  it('a child is born into the family, in the family home', () => {
    const result = liveOneMonth(cityOf(couple()), always);
    expect(result.births).toBe(1);
    const newborn = find(result, 'citizen-1000');
    expect(newborn).toMatchObject({ ageMonths: 0, status: 'studying', education: 'none', wealth: 0, health: 100, address: OUR_HOME, family: ['maya', 'omar'], siblings: [], partner: null, friends: [] });
    expect(newborn.birthTraits.drive.content).toBeCloseTo(newborn.traits.drive.content, 8);
    expect(find(result, 'maya')).toMatchObject({ children: ['citizen-1000'], family: ['citizen-1000'] });
    expect(result.state.births).toEqual({ 'citizen-1000': { firstName: newborn.firstName, lastName: 'Haddad', birthLastName: 'Haddad', sex: newborn.sex, parents: ['maya', 'omar'] } });
    // Between the parents' average (40, 22.5, 37.5) and 30 either way, before it is scaled back to 100.
    for (const mix of Object.values(newborn.traits)) {
      const shares: number[] = Object.values(mix);
      expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(100, 8);
      expect(Math.min(...shares)).toBeGreaterThanOrEqual(0);
    }
  });

  it('come at least 12 months apart, and stop when less than 300 is left over', () => {
    let state = cityOf(couple());
    const bornIn: number[] = [];
    for (let month = 1; month <= 80; month++) {
      const result = liveOneMonth(state, always);
      if (result.births > 0) bornIn.push(month);
      state = result.state;
    }
    // Both salaries leave 1500: room for five children.
    expect(bornIn).toEqual([1, 13, 25, 37, 49]);
    expect(find(state, 'citizen-1000').siblings).toHaveLength(4);
  });

  it('need a man and a woman who are a couple, both aged 20 to 39', () => {
    const births = (maya: Partial<Citizen>, omar: Partial<Citizen> = {}) => liveOneMonth(cityOf(couple(maya, omar)), always).births;
    expect(births({ sex: 'male' })).toBe(0);
    expect(births({ ageMonths: 20 * YEARS - 2 })).toBe(0);
    expect(births({ ageMonths: 20 * YEARS - 1 })).toBe(1);
    expect(births({}, { ageMonths: 40 * YEARS - 2 })).toBe(1);
    expect(births({}, { ageMonths: 40 * YEARS - 1 })).toBe(0);
    expect(births({ partner: null }, { partner: null })).toBe(0);
  });
});

describe('relatives', () => {
  /** Grandma's children are Maya and Rosa. Maya has a girl, Rosa a boy. */
  function threeGenerations(): CitizensState {
    const grown = { ...WORKING, ageMonths: 40 * YEARS };
    const single = (id: string, changes: Partial<Citizen> = {}) => citizenLike(MAYA, { id, firstName: id, address: homeOf(id), ...changes });
    return withChildren([single('grandma', { ...WORKING, ageMonths: 62 * YEARS })], [
      { child: single('maya', grown), parents: ['grandma'] },
      { child: single('rosa', grown), parents: ['grandma'] },
      { child: single('girl', { ...WORKING, ageMonths: 20 * YEARS }), parents: ['maya'] },
      { child: single('boy', { ...WORKING, ageMonths: 20 * YEARS, sex: 'male' }), parents: ['rosa'] },
    ]);
  }

  it('an aunt finds her sibling\u2019s children, and they find her', () => {
    const state = threeGenerations();
    expect(relationOf('rosa', 'girl', state.births)).toBe('nieceOrNephew');
    expect(relationOf('girl', 'rosa', state.births)).toBe('auntOrUncle');
    expect(find(state, 'rosa').family).toEqual(['grandma', 'girl', 'boy']);
    expect(find(state, 'girl').family).toEqual(['grandma', 'maya', 'rosa', 'boy']);
    expect(find(state, 'rosa').siblings).toEqual(['maya']);
  });

  it('are told apart, from parents to first cousins', () => {
    const { births } = threeGenerations();
    const relation = (one: string, other: string) => relationOf(one, other, births);
    expect(relation('girl', 'maya')).toBe('parent');
    expect(relation('maya', 'girl')).toBe('child');
    expect(relation('maya', 'rosa')).toBe('sibling');
    expect(relation('girl', 'grandma')).toBe('grandparent');
    expect(relation('grandma', 'girl')).toBe('grandchild');
    expect(relation('girl', 'boy')).toBe('cousin');
    expect(relation('girl', 'girl')).toBeNull();
    expect(relation('girl', 'omar')).toBeNull();
  });

  it('include a cousin born after the parent in between has died', () => {
    const before = threeGenerations();
    find(before, 'maya').health = 0.01;
    const { state } = liveOneMonth(before, NO_CHANCE);
    expect(state.citizens.map(({ id }) => id)).toEqual(['grandma', 'rosa', 'girl', 'boy']);
    const after = withChildrenAdded(state, child('late cousin'), ['rosa']);
    expect(relationOf('girl', 'late cousin', after.births)).toBe('cousin');
    expect(find(after, 'girl').family).toContain('late cousin');
    expect(find(after, 'late cousin').family).toContain('girl');
  });

  it('remember everyone who has died, by name', () => {
    const before = threeGenerations();
    for (const id of ['grandma', 'maya']) find(before, id).health = 0.01;
    const { state } = liveOneMonth(before, NO_CHANCE);
    expect(state.citizens.map(({ id }) => id)).toEqual(['rosa', 'girl', 'boy']);
    expect(state.births).toEqual(before.births);
    expect(state.births.maya).toEqual({ firstName: 'maya', lastName: 'Costa', birthLastName: 'Costa', sex: 'female', parents: ['grandma'] });
    expect(relativesOf('girl', state.births)).toEqual([{ id: 'maya', relation: 'parent' }, { id: 'rosa', relation: 'auntOrUncle' }, { id: 'boy', relation: 'cousin' }]);
    expect(relationOf('girl', 'grandma', state.births)).toBe('grandparent');
  });

  /** Whether two people, alone together in a city where everything that can happen does, ever become anything to each other. */
  function everPairUp(state: CitizensState, one: string, other: string): boolean {
    const eager: MonthSettings = { ...NO_CHANCE, coupleChancePercent: { manAndWoman: 50, sameSex: 50 }, alikeForFriendsPercent: 0 };
    const pair = [find(state, one), find(state, other)];
    for (let seed = 1; seed <= 60; seed++) {
      const alone = pair.map((citizen) => ({ ...citizen, friends: [], partner: null, children: [], traits: MAYA.traits, siblings: citizen.siblings.filter((id) => id === one || id === other), family: citizen.family.filter((id) => id === one || id === other) }));
      const result = liveOneMonth(cityOf(alone, { seed }), eager);
      if (result.state.citizens.some((citizen) => citizen.friends.length > 0 || citizen.partner !== null)) return true;
    }
    return false;
  }

  it('never pair up: cousins, aunts, sisters and grandparents', () => {
    const state = threeGenerations();
    expect(everPairUp(state, 'girl', 'boy')).toBe(false);
    expect(everPairUp(state, 'rosa', 'girl')).toBe(false);
    expect(everPairUp(state, 'maya', 'rosa')).toBe(false);
    expect(everPairUp(state, 'grandma', 'girl')).toBe(false);
    expect(everPairUp(state, 'maya', 'girl')).toBe(false);
  });

  it('two siblings never pair up after both parents have died', () => {
    const grown = { ...WORKING, ageMonths: 20 * YEARS };
    const family = withChildren(couple({ health: 0.01 }, { health: 0.01 }), [
      { child: child('sister', { ...grown, sex: 'female', address: homeOf('sister') }), parents: BOTH },
      { child: child('brother', { ...grown, sex: 'male', address: homeOf('brother') }), parents: BOTH },
    ]);
    const { state } = liveOneMonth(family, NO_CHANCE);
    expect(state.citizens.map(({ id }) => id)).toEqual(['sister', 'brother']);
    expect(relationOf('sister', 'brother', state.births)).toBe('sibling');
    expect(everPairUp(state, 'sister', 'brother')).toBe(false);
  });

  it('strangers do pair up, so the tests above mean something', () => {
    const state = threeGenerations();
    const strangers = cityOf([find(state, 'girl'), find(state, 'boy')].map((citizen) => ({ ...citizen, siblings: [], family: [], children: [] })));
    expect(everPairUp(strangers, 'girl', 'boy')).toBe(true);
  });
});
