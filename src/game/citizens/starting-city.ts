/* The people a city starts with: the ten in starting-citizens.json, and 190 more made from the
   city's seed. A city saved before there were families gets the same: its own ten are kept as they
   are, their new attributes filled in, and the 190 join them. */

import { citizensFrom, type Address, type Citizen, type Sex } from '../../engines/citizen/citizen';
import { PLACEHOLDER_DISTRICT_ID, type CitizensState } from '../../engines/citizen/living-citizens';
import { MONTH_SETTINGS } from '../../engines/citizen/month-settings';
import { randomCitizen, randomLastName, randomSex } from '../../engines/citizen/random-citizen';
import { birthOf, type BirthRecord } from '../../engines/citizen/relatives';
import { isRecord } from '../../engines/citizen/traits';
import { SeededRandom, type RandomSource } from '../../model/shared/random';
import startingCitizensFile from './starting-citizens.json';

const MADE_FROM_SEED = 190;
const OLDEST_YEARS = 70;
/** The two whose sex is already known. */
const KNOWN_SEXES: Readonly<Record<string, Sex>> = { 'citizen-1': 'female', 'citizen-2': 'male' };

/** A new city's people. The same seed always gives the same ones. */
export function startingCity(seed: number): CitizensState {
  return cityFromBeforeFamilies(startingCitizensFile, 0, seed);
}

/** People saved before there were families, with what they lack filled in, and the 190 added. */
export function cityFromBeforeFamilies(savedCitizens: unknown, monthsLived: number, seed: number): CitizensState {
  if (!Array.isArray(savedCitizens)) throw new Error('The saved citizens must be a list');
  const random = new SeededRandom(seed);
  let nextId = 1 + Math.max(0, ...savedCitizens.map((saved: unknown) => numberInId(saved)));
  const kept = savedCitizens.map((saved: unknown) => {
    if (!isRecord(saved)) return saved;
    // Their home has their own number, unless they somehow have no number to use.
    const number = numberInId(saved) || nextId++;
    return withFamilyDefaults(saved, homeAt(number), random);
  });
  const made: Citizen[] = [];
  for (let count = 0; count < MADE_FROM_SEED; count++) {
    const number = nextId++;
    const ageMonths = { from: 0, to: OLDEST_YEARS * 12 };
    made.push(randomCitizen({ id: `citizen-${String(number)}`, address: homeAt(number), ageMonths, mayBeIdle: true, arrivedMonth: null }, MONTH_SETTINGS, random));
  }
  const citizens = citizensFrom([...kept, ...made]);
  return { seed, monthsLived, nextId, citizens, births: withEveryone({}, citizens) };
}

/** The birth record with everyone living in it: those who are missing were there when the city started. */
export function withEveryone(births: BirthRecord, citizens: readonly Citizen[]): BirthRecord {
  const missing = citizens.filter(({ id }) => !(id in births));
  return { ...births, ...Object.fromEntries(missing.map((citizen) => [citizen.id, birthOf(citizen, [])])) };
}

function withFamilyDefaults({ name, ...saved }: Record<string, unknown>, home: Address, random: RandomSource): Record<string, unknown> {
  const sex = randomSex(random);
  const lastName = randomLastName(random);
  return {
    ...saved,
    firstName: name,
    lastName,
    birthLastName: lastName,
    address: hasPlaceholderAddress(saved.address) ? home : saved.address,
    sex: (typeof saved.id === 'string' ? KNOWN_SEXES[saved.id] : undefined) ?? sex,
    birthTraits: saved.traits,
    arrivedMonth: null,
    friends: [],
    partner: null,
    children: [],
    siblings: [],
    family: [],
  };
}

/** No address, or the one everybody shared before each home had its own. */
function hasPlaceholderAddress(address: unknown): boolean {
  return address === null || (isRecord(address) && address.buildingId === 'placeholder');
}

function homeAt(number: number): Address {
  return { districtId: PLACEHOLDER_DISTRICT_ID, buildingId: `home-${String(number)}` };
}

/** 12 for "citizen-12", or 0 when there is no number. */
function numberInId(saved: unknown): number {
  const id = isRecord(saved) && typeof saved.id === 'string' ? saved.id : '';
  return Number(/^citizen-(\d+)$/.exec(id)?.[1] ?? 0);
}
