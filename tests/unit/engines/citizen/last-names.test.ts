import { describe, expect, it } from 'vitest';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import { LivingCitizens } from '../../../../src/engines/citizen/living-citizens';
import { liveOneMonth } from '../../../../src/engines/citizen/month';
import type { MonthSettings } from '../../../../src/engines/citizen/month-settings';
import names from '../../../../src/engines/citizen/names.json';
import { citizenLike, cityOf, MAYA, NOBODY_ARRIVES, OMAR, WORKING } from './test-citizens';

const ALWAYS = { manAndWoman: 100, sameSex: 100 };
/** Two who meet become a couple. Nobody's traits move, so politics are as given. */
const COUPLES: MonthSettings = { ...NOBODY_ARRIVES, coupleChancePercent: ALWAYS, friendsCoupleChancePercent: ALWAYS, childChancePercent: 0, influenceSpeedPercent: 0 };

/** Grown up, and out every month, so that they meet. */
function grown(citizen: Citizen, politics = citizen.traits.politics, changes: Partial<Citizen> = {}): Citizen {
  const traits = { ...citizen.traits, politics, lifestyle: { lazy: 0, social: 100, partyAnimal: 0 } };
  return citizenLike(citizen, { ...WORKING, ageMonths: 30 * 12, traits, birthTraits: traits, ...changes });
}

/** The city with everyone in the birth record. */
function recorded(citizens: readonly Citizen[]) {
  const empty = cityOf([]);
  const living = new LivingCitizens(empty);
  for (const citizen of citizens) living.addNewcomer(citizenLike(citizen));
  return living.stateAfter(empty);
}

function coupleOf(one: Citizen, other: Citizen) {
  const { state } = liveOneMonth(recorded([one, other]), COUPLES);
  expect(state.citizens.map(({ partner }) => partner)).toEqual([other.id, one.id]);
  return state;
}

const lastNames = (citizens: readonly Citizen[]) => citizens.map(({ lastName, birthLastName }) => [lastName, birthLastName]);

describe('last names', () => {
  const RIGHT = { left: 20, center: 30, right: 50 };

  it('Maya keeps hers when she and Omar become a couple, and their child gets his', () => {
    const state = coupleOf(grown(MAYA), grown(OMAR));
    expect(lastNames(state.citizens)).toEqual([['Costa', 'Costa'], ['Haddad', 'Haddad']]);
    const { citizens, births } = liveOneMonth(state, { ...COUPLES, childChancePercent: 1000 }).state;
    expect(lastNames(citizens.slice(2))).toEqual([['Haddad', 'Haddad']]);
    expect(births[citizens[2]?.id ?? '']).toMatchObject({ lastName: 'Haddad', birthLastName: 'Haddad' });
  });

  it('a woman for whom right is the biggest takes his, and keeps it after he dies', () => {
    const state = coupleOf(grown(MAYA, RIGHT), grown(OMAR));
    expect(lastNames(state.citizens)).toEqual([['Haddad', 'Costa'], ['Haddad', 'Haddad']]);
    expect(state.births.maya).toMatchObject({ firstName: 'Maya', lastName: 'Haddad', birthLastName: 'Costa' });
    // He dies, and her politics change.
    const [maya, omar] = state.citizens;
    if (!maya || !omar) throw new Error('expected both');
    const later = liveOneMonth({ ...state, citizens: [{ ...maya, traits: MAYA.traits }, { ...omar, health: 0 }] }, COUPLES).state;
    expect(later.citizens).toHaveLength(1);
    expect(lastNames(later.citizens)).toEqual([['Haddad', 'Costa']]);
    expect(later.births.omar).toMatchObject({ firstName: 'Omar', lastName: 'Haddad' });
  });

  it('follow the same rule again with a new partner', () => {
    const widow = (politics: Citizen['traits']['politics']) => grown(MAYA, politics, { lastName: 'Silva' });
    expect(lastNames(coupleOf(widow(RIGHT), grown(OMAR)).citizens)[0]).toEqual(['Haddad', 'Costa']);
    expect(lastNames(coupleOf(widow(MAYA.traits.politics), grown(OMAR)).citizens)[0]).toEqual(['Silva', 'Costa']);
  });

  it('stay as they are for a tie, for him, and for a couple of the same sex', () => {
    const namesOf = (one: Citizen, other: Citizen) => coupleOf(one, other).citizens.map(({ lastName }) => lastName);
    expect(namesOf(grown(MAYA, { left: 20, center: 40, right: 40 }), grown(OMAR))).toEqual(['Costa', 'Haddad']);
    expect(namesOf(grown(MAYA), grown(OMAR, RIGHT))).toEqual(['Costa', 'Haddad']);
    expect(namesOf(grown(MAYA, RIGHT, { sex: 'male' }), grown(OMAR, RIGHT))).toEqual(['Costa', 'Haddad']);
    expect(namesOf(grown(MAYA, RIGHT), grown(OMAR, RIGHT, { sex: 'female' }))).toEqual(['Costa', 'Haddad']);
  });
});

describe('the lists of names', () => {
  it('have no name twice', () => {
    for (const list of [names.female, names.male, names.last]) expect(new Set(list).size).toBe(list.length);
    expect([names.female.length, names.male.length, names.last.length]).toEqual([120, 120, 142]);
  });
});
