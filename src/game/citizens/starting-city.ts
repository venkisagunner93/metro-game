/* The people a city starts with: the ten in starting-citizens.json, and 190 more made from the
   city's seed. A city saved before there were families gets the same: its own ten are kept as they
   are, their new attributes filled in, and the 190 join them. */

import { randomName, randomSex } from '../../engines/citizen/births';
import { citizensFrom, type Address, type Citizen, type Education, type Sex } from '../../engines/citizen/citizen';
import { PLACEHOLDER_DISTRICT_ID, type CitizensState } from '../../engines/citizen/living-citizens';
import { MONTH_SETTINGS } from '../../engines/citizen/month-settings';
import type { BirthRecord } from '../../engines/citizen/relatives';
import { nextLevelAfter, statusWithoutJob } from '../../engines/citizen/status';
import { isRecord, traitsFrom, type CitizenTraits } from '../../engines/citizen/traits';
import { SeededRandom, type RandomSource } from '../../model/shared/random';
import startingCitizensFile from './starting-citizens.json';

const MADE_FROM_SEED = 190;
const OLDEST_YEARS = 70;
const STARTING_HEALTH = 80;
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
  for (let count = 0; count < MADE_FROM_SEED; count++) made.push(citizenFromSeed(nextId++, random));
  const citizens = citizensFrom([...kept, ...made]);
  return { seed, monthsLived, nextId, citizens, births: withEveryone({}, citizens) };
}

/** The birth record with everyone living in it: those who are missing were there when the city started. */
export function withEveryone(births: BirthRecord, citizens: readonly Citizen[]): BirthRecord {
  const missing = citizens.filter(({ id }) => !(id in births));
  return { ...births, ...Object.fromEntries(missing.map(({ id, name, sex }) => [id, { name, sex, parents: [] }])) };
}

function withFamilyDefaults(saved: Record<string, unknown>, home: Address, random: RandomSource): Record<string, unknown> {
  const sex = randomSex(random);
  return {
    ...saved,
    address: hasPlaceholderAddress(saved.address) ? home : saved.address,
    sex: (typeof saved.id === 'string' ? KNOWN_SEXES[saved.id] : undefined) ?? sex,
    birthTraits: saved.traits,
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

function citizenFromSeed(number: number, random: RandomSource): Citizen {
  const ageMonths = Math.floor(random.next() * (OLDEST_YEARS * 12 + 1));
  const sex = randomSex(random);
  const traits = traitsFrom(() => random.next());
  const education = educationAt(ageMonths, traits);
  return {
    id: `citizen-${String(number)}`,
    name: randomName(sex, random),
    sex,
    ageMonths,
    address: homeAt(number),
    traits,
    birthTraits: traits,
    education,
    status: statusWithoutJob(traits, education),
    job: null,
    experience: {},
    wealth: 0,
    health: STARTING_HEALTH,
    friends: [],
    partner: null,
    children: [],
    siblings: [],
    family: [],
  };
}

/** How far someone gets in school by this age: on to the next level for as long as they would choose to study. */
export function educationAt(ageMonths: number, traits: CitizenTraits): Education {
  let education: Education = 'none';
  while (statusWithoutJob(traits, education) === 'studying') {
    const next = nextLevelAfter(education);
    if (!next || ageMonths < MONTH_SETTINGS.finishingAge[next] * 12) break;
    education = next;
  }
  return education;
}

function homeAt(number: number): Address {
  return { districtId: PLACEHOLDER_DISTRICT_ID, buildingId: `home-${String(number)}` };
}

/** 12 for "citizen-12", or 0 when there is no number. */
function numberInId(saved: unknown): number {
  const id = isRecord(saved) && typeof saved.id === 'string' ? saved.id : '';
  return Number(/^citizen-(\d+)$/.exec(id)?.[1] ?? 0);
}
