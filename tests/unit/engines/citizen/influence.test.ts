import { describe, expect, it } from 'vitest';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import { influence, listeningOf, SOURCES, togetherPercent } from '../../../../src/engines/citizen/influence';
import { LivingCitizens, type CitizensState } from '../../../../src/engines/citizen/living-citizens';
import { liveOneMonth } from '../../../../src/engines/citizen/month';
import { MONTH_SETTINGS, type MonthSettings } from '../../../../src/engines/citizen/month-settings';
import { settingsOf, traitsFrom, percentageOf, TRAIT_NAMES, type CitizenTraits } from '../../../../src/engines/citizen/traits';
import { SeededRandom, shuffled } from '../../../../src/model/shared/random';
import { startingCity } from '../../../../src/game/citizens/starting-city';
import { citizenLike, cityOf, homeOf, IDLE_TRAITS, MAYA, NOBODY_ARRIVES, OMAR, WORKING } from './test-citizens';

const YEARS = 12;
const NO_BIRTHS: MonthSettings = { ...NOBODY_ARRIVES, childChancePercent: 0 };

const grownMaya = citizenLike(MAYA, { ...WORKING, ageMonths: 45 * YEARS });
const grownOmar = citizenLike(OMAR, { ...WORKING, ageMonths: 45 * YEARS });

const LINA_TRAITS: CitizenTraits = {
  drive: { content: 40, measured: 22.5, riskTaker: 37.5 },
  moneyHabit: { stingy: 33, balanced: 30, lavish: 37 },
  lifestyle: { lazy: 15, social: 60, partyAnimal: 25 },
  politics: { left: 35, center: 47.5, right: 17.5 },
  temperament: { calm: 35, anxious: 30, hotHeaded: 35 },
};

function monthLater(state: CitizensState, id: string, settings = NO_BIRTHS): Citizen {
  const citizen = liveOneMonth(state, settings).state.citizens.find((candidate) => candidate.id === id);
  if (!citizen) throw new Error(`${id} is not in the city`);
  return citizen;
}

describe('how much someone listens', () => {
  it('Maya: 15, 12, 54, 19. Omar: 28, 37, 17, 18', () => {
    const shares = (citizen: Citizen) => SOURCES.map((source) => listeningOf(citizen.traits)[source]);
    expect(SOURCES).toEqual(['partner', 'family', 'friends', 'city']);
    expect(shares(MAYA)).toEqual([15, 12, 54, 19]);
    expect(shares(OMAR)).toEqual([28, 37, 17, 18]);
  });
});

describe('time together', () => {
  it('is all of it in one home, and otherwise depends on how much both go out', () => {
    expect(togetherPercent(grownMaya, citizenLike(grownOmar, { address: MAYA.address }))).toBe(100);
    expect(togetherPercent(grownMaya, grownOmar)).toBeCloseTo(63, 8);
  });
});

describe('a month of influence', () => {
  it('Maya and Omar as a couple move towards each other', () => {
    const couple = cityOf([
      citizenLike(grownMaya, { partner: 'omar' }),
      citizenLike(grownOmar, { partner: 'maya', address: MAYA.address }),
    ]);
    expect(monthLater(couple, 'omar').traits.moneyHabit.lavish).toBeCloseTo(5.91, 8);
    expect(monthLater(couple, 'maya').traits.moneyHabit.lavish).toBeCloseTo(69.5125, 8);
    expect(monthLater(couple, 'maya').birthTraits).toEqual(MAYA.traits);
  });

  it('Omar and his child Lina, who lives elsewhere, move towards each other', () => {
    const before = cityOf([grownOmar]);
    const living = new LivingCitizens(before);
    const lina = citizenLike(MAYA, { id: 'lina', firstName: 'Lina', ...WORKING, ageMonths: 20 * YEARS, address: homeOf('lina'), traits: LINA_TRAITS, birthTraits: LINA_TRAITS });
    living.addNewborn(lina, living.living(['omar']));
    const state = living.stateAfter(before);
    expect(togetherPercent(grownOmar, lina)).toBeCloseTo(59.5, 8);
    expect(monthLater(state, 'omar').traits.moneyHabit.lavish).toBeCloseTo(5.35, 2);
    expect(monthLater(state, 'lina').traits.moneyHabit.lavish).toBeCloseTo(36.76, 2);
  });

  it('Omar alone goes back towards the traits he was born with', () => {
    const changed = { ...OMAR.traits, moneyHabit: { stingy: 60, balanced: 25, lavish: 15 } };
    const omar = monthLater(cityOf([citizenLike(grownOmar, { traits: changed })]), 'omar');
    expect(omar.traits.moneyHabit.lavish).toBeCloseTo(14.5, 8);
    expect(omar.traits.moneyHabit.balanced).toBeCloseTo(25.5, 8);
    expect(omar.birthTraits).toEqual(OMAR.traits);
  });

  it('someone with nobody, and the traits they were born with, stays as they are', () => {
    expect(monthLater(cityOf([grownOmar]), 'omar').traits).toEqual(OMAR.traits);
  });

  it('comes before the status, which follows the new traits', () => {
    // Just short of wanting to study, and moving back towards wanting to.
    const between = traitsFrom((trait, setting) => 0.31 * (percentageOf(IDLE_TRAITS, trait, setting) ?? 0) + 0.69 * (percentageOf(OMAR.traits, trait, setting) ?? 0));
    const state = cityOf([citizenLike(OMAR, { traits: between, status: 'idle', ageMonths: 30 * YEARS })]);
    expect(monthLater(state, 'omar', { ...NO_BIRTHS, influenceSpeedPercent: 0 }).status).toBe('lookingForWork');
    expect(monthLater(state, 'omar').status).toBe('studying');
  });

  it('someone with a job keeps it, whatever they want now', () => {
    const state = cityOf([citizenLike(grownOmar, { traits: IDLE_TRAITS, birthTraits: IDLE_TRAITS })]);
    expect(monthLater(state, 'omar')).toMatchObject({ status: 'working', job: { roleId: 'helper', companyId: 'placeholder' } });
  });
});

describe('in a whole city', () => {
  let grown = startingCity(3);
  for (let month = 0; month < 10 * YEARS; month++) grown = liveOneMonth(grown).state;

  const traitsById = (state: CitizensState) => {
    const living = new LivingCitizens(state);
    influence(living, MONTH_SETTINGS);
    return new Map(living.all.map(({ id, traits }) => [id, traits]));
  };

  it('the order of the citizens makes no difference', () => {
    const straight = traitsById(grown);
    const mixedUp = traitsById({ ...grown, citizens: shuffled(new SeededRandom(1), grown.citizens) });
    expect(mixedUp.size).toBe(straight.size);
    for (const [id, traits] of straight) expect(mixedUp.get(id)).toEqual(traits);
  });

  it('every trait still adds up to 100, with nothing below 0', () => {
    for (const traits of traitsById(grown).values()) {
      for (const trait of TRAIT_NAMES) {
        const percentages = settingsOf(trait).map((setting) => percentageOf(traits, trait, setting) ?? Number.NaN);
        expect(percentages.reduce((sum, percentage) => sum + percentage, 0)).toBeCloseTo(100, 9);
        expect(Math.min(...percentages)).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
