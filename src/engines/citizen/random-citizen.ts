/* A citizen made by chance: most of those a city starts with, and everyone who moves here later.
   They have nobody yet, and nothing: no links, no job, no experience and no wealth. */

import { pickOne, type RandomSource } from '../../model/shared/random';
import { happens } from './chance';
import type { Address, Citizen, Education, Sex } from './citizen';
import { MONTH_SETTINGS, type MonthSettings } from './month-settings';
import namesFile from './names.json';
import { isRetirementAge, nextLevelAfter, statusWithoutJob } from './status';
import { traitsFrom, type CitizenTraits } from './traits';

const NAMES: Readonly<Record<Sex | 'last', readonly string[]>> = namesFile;
const STARTING_HEALTH = 80;

export interface RandomCitizenOptions {
  id: string;
  address: Address;
  /** Both ends included. */
  ageMonths: { readonly from: number; readonly to: number };
  /** If not, traits are drawn again until they would study or work. */
  mayBeIdle: boolean;
  /** The month they moved here, or null for someone who was always here. */
  arrivedMonth: number | null;
}

export function randomCitizen({ id, address, ageMonths: ages, mayBeIdle, arrivedMonth }: RandomCitizenOptions, settings: MonthSettings, random: RandomSource): Citizen {
  const ageMonths = ages.from + Math.floor(random.next() * (ages.to - ages.from + 1));
  const sex = randomSex(random);
  const draw = () => {
    const traits = traitsFrom(() => random.next());
    const education = educationAt(ageMonths, traits, settings);
    return { traits, education, status: statusWithoutJob(traits, education) };
  };
  let drawn = draw();
  while (drawn.status === 'idle' && !mayBeIdle) drawn = draw();
  const firstName = randomFirstName(sex, random);
  const lastName = randomLastName(random);
  return {
    id,
    firstName,
    lastName,
    birthLastName: lastName,
    sex,
    ageMonths,
    arrivedMonth,
    address,
    traits: drawn.traits,
    birthTraits: drawn.traits,
    education: drawn.education,
    status: isRetirementAge(ageMonths, settings) ? 'retired' : drawn.status,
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

export function randomSex(random: RandomSource): Sex {
  return happens(random, 50) ? 'female' : 'male';
}

export function randomFirstName(sex: Sex, random: RandomSource): string {
  return pickOne(random, NAMES[sex]);
}

export function randomLastName(random: RandomSource): string {
  return pickOne(random, NAMES.last);
}

/** How far someone gets in school by this age: on to the next level for as long as they would choose to study. */
export function educationAt(ageMonths: number, traits: CitizenTraits, settings: MonthSettings = MONTH_SETTINGS): Education {
  let education: Education = 'none';
  while (statusWithoutJob(traits, education) === 'studying') {
    const next = nextLevelAfter(education);
    if (!next || ageMonths < settings.finishingAge[next] * 12) break;
    education = next;
  }
  return education;
}
