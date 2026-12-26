/* Citizens for the engine's tests: Maya, Omar, someone idle, and cities made of them. */

import type { MoneyRecord } from '../../../../src/engines/citizen/bills';
import { createCitizen, type Citizen } from '../../../../src/engines/citizen/citizen';
import { LivingCitizens, type CitizensState } from '../../../../src/engines/citizen/living-citizens';
import type { MonthResult } from '../../../../src/engines/citizen/month';
import { MONTH_SETTINGS, type MonthSettings } from '../../../../src/engines/citizen/month-settings';
import type { CitizenTraits } from '../../../../src/engines/citizen/traits';

const MAYA_TRAITS: CitizenTraits = {
  drive: { content: 10, measured: 20, riskTaker: 70 },
  moneyHabit: { stingy: 5, balanced: 25, lavish: 70 },
  lifestyle: { lazy: 10, social: 60, partyAnimal: 30 },
  politics: { left: 60, center: 30, right: 10 },
  temperament: { calm: 20, anxious: 15, hotHeaded: 65 },
};

const OMAR_TRAITS: CitizenTraits = {
  drive: { content: 70, measured: 25, riskTaker: 5 },
  moneyHabit: { stingy: 60, balanced: 35, lavish: 5 },
  lifestyle: { lazy: 30, social: 60, partyAnimal: 10 },
  politics: { left: 10, center: 85, right: 5 },
  temperament: { calm: 50, anxious: 45, hotHeaded: 5 },
};

/** Wants neither to study (-85) nor to work (-37.5). */
export const IDLE_TRAITS: CitizenTraits = {
  drive: { content: 90, measured: 5, riskTaker: 5 },
  moneyHabit: { stingy: 5, balanced: 5, lavish: 90 },
  lifestyle: { lazy: 95, social: 5, partyAnimal: 0 },
  politics: { left: 20, center: 60, right: 20 },
  temperament: { calm: 5, anxious: 5, hotHeaded: 90 },
};

export function homeOf(name: string): { districtId: string; buildingId: string } {
  return { districtId: 'placeholder', buildingId: `home-of-${name}` };
}

export const MAYA = createCitizen({
  id: 'maya', firstName: 'Maya', lastName: 'Costa', birthLastName: 'Costa', sex: 'female', ageMonths: 168, arrivedMonth: null, address: homeOf('maya'), traits: MAYA_TRAITS, birthTraits: MAYA_TRAITS,
  education: 'middle', status: 'lookingForWork', job: null, experience: {}, wealth: 0, health: 80,
  friends: [], partner: null, children: [], siblings: [], family: [],
});

export const OMAR = createCitizen({ ...MAYA, id: 'omar', firstName: 'Omar', lastName: 'Haddad', birthLastName: 'Haddad', sex: 'male', address: homeOf('omar'), traits: OMAR_TRAITS, birthTraits: OMAR_TRAITS, status: 'studying' });

export const IDLE = createCitizen({ ...MAYA, id: 'idle', firstName: 'Idle', address: homeOf('idle'), traits: IDLE_TRAITS, birthTraits: IDLE_TRAITS, status: 'idle' });

/** The game's numbers, but nobody moves to the city. */
export const NOBODY_ARRIVES: MonthSettings = { ...MONTH_SETTINGS, newcomersPerYear: 0 };

/** Nothing happens by chance (no births or newcomers, meetings that lead nowhere, nobody loses touch), and nobody's traits move. */
export const NO_CHANCE: MonthSettings = {
  ...NOBODY_ARRIVES, childChancePercent: 0, coupleChancePercent: { manAndWoman: 0, sameSex: 0 }, friendsCoupleChancePercent: { manAndWoman: 0, sameSex: 0 }, losesTouchPercent: 0, alikeForFriendsPercent: 101, influenceSpeedPercent: 0,
};

/** What someone working has. */
export const WORKING = { status: 'working', job: { roleId: 'helper', companyId: 'placeholder' } } as const;

/** Copies with changes, so tests never share a citizen. */
export function citizenLike(citizen: Citizen, changes: Partial<Citizen> = {}): Citizen {
  return createCitizen({ ...citizen, ...changes });
}

export function cityOf(citizens: readonly Citizen[], changes: Partial<CitizensState> = {}): CitizensState {
  return { seed: 1, monthsLived: 0, nextId: 1000, citizens: citizens.map((citizen) => createCitizen(citizen)), births: {}, ...changes };
}

/** The city once these children are born to these parents. */
export function withChildren(citizens: readonly Citizen[], births: readonly { child: Citizen; parents: readonly string[] }[]): CitizensState {
  const before = cityOf(citizens);
  const living = new LivingCitizens(before);
  for (const { child: born, parents } of births) living.addNewborn(born, living.living(parents));
  return { ...living.stateAfter(before), monthsLived: 0 };
}

export function find(result: MonthResult | CitizensState, id: string): Citizen {
  const citizens = 'state' in result ? result.state.citizens : result.citizens;
  const citizen = citizens.find((candidate) => candidate.id === id);
  if (!citizen) throw new Error(`${id} is not in the city`);
  return citizen;
}

export function moneyOf(result: MonthResult, id: string): MoneyRecord {
  const record = result.money.find((candidate) => candidate.citizenId === id);
  if (!record) throw new Error(`${id} has no money record`);
  return record;
}
