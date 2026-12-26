/* A citizen: plain data, nothing else. It saves to JSON and loads back unchanged.

   Two things are deliberately not kept on a citizen:
     desires   always worked out from the traits as they are now (see desires.ts)
     district  read from the address
   The ids in address and job only point at districts, buildings, roles and companies.
   The ids in friends, partner, children, siblings and family are other living citizens. Parents have
   no list of their own: they are whoever has the citizen among their children. */

import { checkTraits, isRecord, type CitizenTraits } from './traits';

export const EDUCATION_LEVELS = ['none', 'elementary', 'middle', 'high', 'university'] as const;
/** The highest level finished. */
export type Education = (typeof EDUCATION_LEVELS)[number];

export const STATUSES = ['studying', 'lookingForWork', 'working', 'idle', 'retired'] as const;
export type Status = (typeof STATUSES)[number];

export const SEXES = ['female', 'male'] as const;
export type Sex = (typeof SEXES)[number];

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
  firstName: string;
  lastName: string;
  /** Never changes. */
  readonly birthLastName: string;
  /** Set at birth, and never changes. */
  readonly sex: Sex;
  /** A whole number, 0 or more. */
  ageMonths: number;
  /** For someone who moved here: how many months the city had lived by then. Null for everyone else. */
  readonly arrivedMonth: number | null;
  /** Where they live, or null if homeless. */
  address: Address | null;
  traits: CitizenTraits;
  /** The traits they were born with. Never changes. */
  readonly birthTraits: CitizenTraits;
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
  /** Citizen ids. Always two-way. */
  friends: string[];
  /** A citizen id. Always two-way. */
  partner: string | null;
  /** Citizen ids. */
  children: string[];
  /** Brothers and sisters, half ones too: citizen ids. Always two-way. Known from birth, so it outlasts the parents. */
  siblings: string[];
  /** All other close family: parents, children, grandparents, grandchildren, aunts, uncles, nieces, nephews
      and first cousins. Citizen ids. Always two-way, and known from birth too. */
  family: string[];
}

const ATTRIBUTES = [
  'id', 'firstName', 'lastName', 'birthLastName', 'sex', 'ageMonths', 'arrivedMonth', 'address', 'traits', 'birthTraits', 'education', 'status', 'job',
  'experience', 'wealth', 'health', 'friends', 'partner', 'children', 'siblings', 'family',
];

/** Makes a citizen from the data given, as a copy of its own.
    Refuses invalid data with a message that starts with the attribute that is wrong. */
export function createCitizen(data: Citizen): Citizen {
  const unchecked: unknown = data;
  return readCitizen(unchecked);
}

/** "Maya Costa" */
export function fullName({ firstName, lastName }: Pick<Citizen, 'firstName' | 'lastName'>): string {
  return `${firstName} ${lastName}`;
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

/** Citizens from data already read (a data file, say), each one checked, and the links between them too. */
export function citizensFrom(saved: unknown): Citizen[] {
  if (!Array.isArray(saved)) throw new Error('The saved citizens must be a list');
  const citizens = saved.map(readCitizen);
  const seen = new Set<string>();
  for (const citizen of citizens) {
    if (seen.has(citizen.id)) throw new Error(`id: "${citizen.id}" is used by more than one citizen`);
    seen.add(citizen.id);
  }
  checkLinks(citizens);
  return citizens;
}

/** Refuses a link to someone who is not there, and a two-way link that does not come back. */
function checkLinks(citizens: readonly Citizen[]): void {
  const byId = new Map(citizens.map((citizen) => [citizen.id, citizen]));
  const linked = (attribute: string, citizen: Citizen, id: string): Citizen => {
    const other = byId.get(id);
    if (!other || other === citizen) throw new Error(`${attribute}: ${citizen.id} has "${id}", who is not another citizen`);
    return other;
  };
  for (const citizen of citizens) {
    for (const attribute of ['friends', 'siblings', 'family'] as const) {
      for (const id of citizen[attribute]) {
        if (!linked(attribute, citizen, id)[attribute].includes(citizen.id)) throw new Error(`${attribute}: ${citizen.id} has ${id}, but not the other way round`);
      }
    }
    for (const id of citizen.children) {
      if (!linked('children', citizen, id).family.includes(citizen.id)) throw new Error(`children: ${citizen.id} has ${id}, who does not have them as family`);
    }
    if (citizen.partner !== null && linked('partner', citizen, citizen.partner).partner !== citizen.id) {
      throw new Error(`partner: ${citizen.id} has ${citizen.partner}, but not the other way round`);
    }
  }
}

function readCitizen(data: unknown): Citizen {
  if (!isRecord(data)) throw new Error('A citizen needs its attributes');
  for (const attribute of Object.keys(data)) {
    if (!ATTRIBUTES.includes(attribute)) throw new Error(`${attribute}: is not something a citizen keeps`);
  }
  const { id, firstName, lastName, birthLastName, sex, ageMonths, arrivedMonth, address, traits, birthTraits, education, status, job, experience, wealth, health, friends, partner, children, siblings, family } = data;

  if (typeof id !== 'string' || id === '') throw new Error('id: needs some text');
  if (typeof ageMonths !== 'number' || !Number.isInteger(ageMonths) || ageMonths < 0) {
    throw new Error(`ageMonths: is ${describe(ageMonths)}, and must be a whole number, 0 or more`);
  }
  if (arrivedMonth !== null && (typeof arrivedMonth !== 'number' || !Number.isInteger(arrivedMonth) || arrivedMonth < 0)) {
    throw new Error(`arrivedMonth: is ${describe(arrivedMonth)}, and must be a whole number, 0 or more, or null`);
  }
  if (!isOneOf(SEXES, sex)) throw new Error(`sex: is ${describe(sex)}, and must be one of ${SEXES.join(', ')}`);
  checkTraits(traits);
  checkTraits(birthTraits, 'birthTraits');
  if (!isOneOf(EDUCATION_LEVELS, education)) throw new Error(`education: is ${describe(education)}, and must be one of ${EDUCATION_LEVELS.join(', ')}`);
  if (!isOneOf(STATUSES, status)) throw new Error(`status: is ${describe(status)}, and must be one of ${STATUSES.join(', ')}`);
  const readJob = readIds('job', job, 'roleId', 'companyId');
  if (readJob && status !== 'working') throw new Error(`job: is set, but the status is ${status}, not working`);
  if (!readJob && status === 'working') throw new Error('job: is missing, but the status is working');
  if (typeof wealth !== 'number' || !Number.isFinite(wealth)) throw new Error(`wealth: is ${describe(wealth)}, and must be a number of dollars`);
  if (typeof health !== 'number' || !Number.isFinite(health) || health < 0 || health > 100) {
    throw new Error(`health: is ${describe(health)}, and must be from 0 to 100`);
  }
  if (partner !== null && (typeof partner !== 'string' || partner === '')) throw new Error('partner: must be a citizen id or null');
  const readAddress = readIds('address', address, 'districtId', 'buildingId');

  return {
    id,
    firstName: readText('firstName', firstName),
    lastName: readText('lastName', lastName),
    birthLastName: readText('birthLastName', birthLastName),
    sex,
    ageMonths,
    arrivedMonth,
    address: readAddress && { districtId: readAddress.first, buildingId: readAddress.second },
    traits: structuredClone(traits),
    birthTraits: structuredClone(birthTraits),
    education,
    status,
    job: readJob && { roleId: readJob.first, companyId: readJob.second },
    experience: readExperience(experience),
    wealth,
    health,
    friends: readCitizenIds('friends', friends),
    partner,
    children: readCitizenIds('children', children),
    siblings: readCitizenIds('siblings', siblings),
    family: readCitizenIds('family', family),
  };
}

function readText(attribute: string, value: unknown): string {
  if (typeof value !== 'string' || value === '') throw new Error(`${attribute}: needs some text`);
  return value;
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

/** A list of citizen ids, none of them twice. */
function readCitizenIds(attribute: string, value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error(`${attribute}: must be a list of citizen ids, or empty`);
  const ids = new Set<string>();
  for (const id of value as unknown[]) {
    if (typeof id !== 'string' || id === '') throw new Error(`${attribute}: has ${describe(id)}, which is not a citizen id`);
    if (ids.has(id)) throw new Error(`${attribute}: has "${id}" twice`);
    ids.add(id);
  }
  return [...ids];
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

export function isSex(value: unknown): value is Sex {
  return isOneOf(SEXES, value);
}

function isOneOf<Choice extends string>(choices: readonly Choice[], value: unknown): value is Choice {
  return typeof value === 'string' && (choices as readonly string[]).includes(value);
}

function describe(value: unknown): string {
  return value === undefined ? 'missing' : JSON.stringify(value);
}
