/* A citizen: plain data, nothing else. It saves to JSON and loads back unchanged.

   Two things are deliberately not kept on a citizen:
     desires   always worked out from the traits as they are now (see desires.ts)
     district  read from the address
   The ids in address and job only point at districts, buildings, roles and companies. */

import { checkTraits, isRecord, type CitizenTraits } from './traits';

export const EDUCATION_LEVELS = ['none', 'elementary', 'middle', 'high', 'university'] as const;
/** The highest level finished. */
export type Education = (typeof EDUCATION_LEVELS)[number];

export const STATUSES = ['studying', 'lookingForWork', 'working', 'idle'] as const;
export type Status = (typeof STATUSES)[number];

export interface Address {
  districtId: string;
  buildingId: string;
}

export interface Job {
  roleId: string;
  companyId: string;
}

export interface Citizen {
  /** Unique, and never changes. */
  readonly id: string;
  name: string;
  /** A whole number, 0 or more. */
  ageMonths: number;
  /** Where they live, or null if homeless. */
  address: Address | null;
  traits: CitizenTraits;
  education: Education;
  status: Status;
  /** Set if, and only if, the status is working. */
  job: Job | null;
  /** Months worked, by profession. Empty at first. */
  experience: Record<string, number>;
  /** Dollars. May go below 0. */
  wealth: number;
  /** 0 to 100. */
  health: number;
}

const ATTRIBUTES = ['id', 'name', 'ageMonths', 'address', 'traits', 'education', 'status', 'job', 'experience', 'wealth', 'health'];

/** Makes a citizen from the data given, as a copy of its own.
    Refuses invalid data with a message that starts with the attribute that is wrong. */
export function createCitizen(data: Citizen): Citizen {
  const unchecked: unknown = data;
  return readCitizen(unchecked);
}

/** Citizens as JSON text. */
export function saveCitizens(citizens: readonly Citizen[]): string {
  return JSON.stringify(citizens);
}

/** Citizens back from JSON text, each one checked. Refuses two citizens with the same id. */
export function loadCitizens(json: string): Citizen[] {
  const saved: unknown = JSON.parse(json);
  return citizensFrom(saved);
}

/** Citizens from data already read (a data file, say), each one checked. */
export function citizensFrom(saved: unknown): Citizen[] {
  if (!Array.isArray(saved)) throw new Error('The saved citizens must be a list');
  const citizens = saved.map(readCitizen);
  const seen = new Set<string>();
  for (const citizen of citizens) {
    if (seen.has(citizen.id)) throw new Error(`id: "${citizen.id}" is used by more than one citizen`);
    seen.add(citizen.id);
  }
  return citizens;
}

function readCitizen(data: unknown): Citizen {
  if (!isRecord(data)) throw new Error('A citizen needs its attributes');
  for (const attribute of Object.keys(data)) {
    if (!ATTRIBUTES.includes(attribute)) throw new Error(`${attribute}: is not something a citizen keeps`);
  }
  const { id, name, ageMonths, address, traits, education, status, job, experience, wealth, health } = data;

  if (typeof id !== 'string' || id === '') throw new Error('id: needs some text');
  if (typeof name !== 'string' || name === '') throw new Error('name: needs some text');
  if (typeof ageMonths !== 'number' || !Number.isInteger(ageMonths) || ageMonths < 0) {
    throw new Error(`ageMonths: is ${describe(ageMonths)}, and must be a whole number, 0 or more`);
  }
  checkTraits(traits);
  if (!isOneOf(EDUCATION_LEVELS, education)) throw new Error(`education: is ${describe(education)}, and must be one of ${EDUCATION_LEVELS.join(', ')}`);
  if (!isOneOf(STATUSES, status)) throw new Error(`status: is ${describe(status)}, and must be one of ${STATUSES.join(', ')}`);
  const readJob = readIds('job', job, 'roleId', 'companyId');
  if (readJob && status !== 'working') throw new Error(`job: is set, but the status is ${status}, not working`);
  if (!readJob && status === 'working') throw new Error('job: is missing, but the status is working');
  if (typeof wealth !== 'number' || !Number.isFinite(wealth)) throw new Error(`wealth: is ${describe(wealth)}, and must be a number of dollars`);
  if (typeof health !== 'number' || !Number.isFinite(health) || health < 0 || health > 100) {
    throw new Error(`health: is ${describe(health)}, and must be from 0 to 100`);
  }
  const readAddress = readIds('address', address, 'districtId', 'buildingId');

  return {
    id,
    name,
    ageMonths,
    address: readAddress && { districtId: readAddress.first, buildingId: readAddress.second },
    traits: structuredClone(traits),
    education,
    status,
    job: readJob && { roleId: readJob.first, companyId: readJob.second },
    experience: readExperience(experience),
    wealth,
    health,
  };
}

/** A pair of ids (an address or a job), or null. */
function readIds(attribute: string, value: unknown, firstId: string, secondId: string): { first: string; second: string } | null {
  if (value === null) return null;
  if (!isRecord(value)) throw new Error(`${attribute}: must be { ${firstId}, ${secondId} } or null`);
  const first = value[firstId];
  const second = value[secondId];
  if (typeof first !== 'string' || first === '') throw new Error(`${attribute}.${firstId}: needs some text`);
  if (typeof second !== 'string' || second === '') throw new Error(`${attribute}.${secondId}: needs some text`);
  return { first, second };
}

function readExperience(value: unknown): Record<string, number> {
  if (!isRecord(value)) throw new Error('experience: must list months worked by profession, or be empty');
  const experience: Record<string, number> = {};
  for (const [profession, months] of Object.entries(value)) {
    if (typeof months !== 'number' || !Number.isInteger(months) || months < 0) {
      throw new Error(`experience.${profession}: is ${describe(months)}, and must be a whole number of months, 0 or more`);
    }
    experience[profession] = months;
  }
  return experience;
}

function isOneOf<Choice extends string>(choices: readonly Choice[], value: unknown): value is Choice {
  return typeof value === 'string' && (choices as readonly string[]).includes(value);
}

function describe(value: unknown): string {
  return value === undefined ? 'missing' : JSON.stringify(value);
}
