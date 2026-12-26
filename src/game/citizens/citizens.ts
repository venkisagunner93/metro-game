/* The city's citizens, how many months they have lived, and what happened last month and last year.
   A new city starts with 200 of them (starting-city.ts).

   The citizens keep a date of their own: it moves only when they live a month, so it always agrees
   with their ages. The map's date runs separately. */

import type { MoneyRecord } from '../../engines/citizen/bills';
import { citizensFrom, createCitizen, fullName, isSex, type Citizen, type Sex } from '../../engines/citizen/citizen';
import type { CitizensState } from '../../engines/citizen/living-citizens';
import { liveOneMonth } from '../../engines/citizen/month';
import { birthOf, relativesOf, type Birth, type BirthRecord, type Relation } from '../../engines/citizen/relatives';
import { isRecord } from '../../engines/citizen/traits';
import { giveLastNames, hasOneName, withFirstName } from './older-names';
import { cityFromBeforeFamilies, startingCity, withEveryone } from './starting-city';

/** How many were born, moved here and died in one month. */
export interface MonthCount {
  births: number;
  newcomers: number;
  deaths: number;
}

/** Someone's close family, living or not. */
export interface Relative {
  id: string;
  /** First and last. Null for someone who died before the birth record kept names. The same goes for their sex. */
  name: string | null;
  sex: Sex | null;
  relation: Relation;
  hasDied: boolean;
}

/** What is saved of the citizens. */
export interface CitizensSave extends CitizensState {
  /** Last month's money, one record per citizen alive when it began. Empty before the first month. */
  lastMonth: MoneyRecord[];
  /** The last twelve months, or fewer in a young city. */
  lastYear: MonthCount[];
  /** Dollars left to the city so far, by citizens who died with no partner and no children. */
  wealthWithoutHeir: number;
}

export class Citizens {
  private state: CitizensState;
  private money: MoneyRecord[] = [];
  private lastYear: MonthCount[] = [];
  private withoutHeir = 0;

  /** `newSeed` chooses the seed of a new city: anything at all, unless a test wants the same city each time. */
  constructor(private readonly newSeed: () => number = randomSeed) {
    this.state = startingCity(this.newSeed());
  }

  get all(): readonly Citizen[] {
    return this.state.citizens;
  }

  get count(): number {
    return this.state.citizens.length;
  }

  /** The city's own number, set once. */
  get seed(): number {
    return this.state.seed;
  }

  /** Months lived since the city started. */
  get monthsLived(): number {
    return this.state.monthsLived;
  }

  find(id: string): Citizen | undefined {
    return this.state.citizens.find((citizen) => citizen.id === id);
  }

  /** All their close family, from the birth record: those who have died too. */
  relativesOf(id: string): Relative[] {
    const { births } = this.state;
    const living = new Set(this.state.citizens.map((citizen) => citizen.id));
    return relativesOf(id, births).map(({ id: relative, relation }) => {
      const { firstName = null, lastName = null, sex = null } = births[relative] ?? {};
      return { id: relative, name: firstName !== null && lastName !== null ? fullName({ firstName, lastName }) : null, sex, relation, hasDied: !living.has(relative) };
    });
  }

  get birthsLastYear(): number {
    return this.lastYear.reduce((sum, month) => sum + month.births, 0);
  }

  get newcomersLastYear(): number {
    return this.lastYear.reduce((sum, month) => sum + month.newcomers, 0);
  }

  get deathsLastYear(): number {
    return this.lastYear.reduce((sum, month) => sum + month.deaths, 0);
  }

  /** Dollars left to the city so far, by citizens who died with no partner and no children. */
  get wealthWithoutHeir(): number {
    return this.withoutHeir;
  }

  /** Where a citizen's money went last month, or undefined before their first month. */
  lastMonthOf(id: string): MoneyRecord | undefined {
    return this.money.find((record) => record.citizenId === id);
  }

  /** Everyone lives this many months, one at a time. */
  live(months: number): void {
    for (let month = 0; month < months; month++) {
      const { state, money, births, newcomers, deaths, wealthWithoutHeir } = liveOneMonth(this.state);
      this.state = state;
      this.money = money;
      this.lastYear = [...this.lastYear, { births, newcomers, deaths }].slice(-12);
      this.withoutHeir = Math.round((this.withoutHeir + wealthWithoutHeir) * 100) / 100;
    }
  }

  /** A copy of everything, for saving. */
  snapshot(): CitizensSave {
    return {
      ...this.state,
      citizens: this.state.citizens.map(createCitizen),
      births: structuredClone(this.state.births),
      lastMonth: this.money.map((record) => ({ ...record })),
      lastYear: this.lastYear.map((month) => ({ ...month })),
      wealthWithoutHeir: this.withoutHeir,
    };
  }

  /** Bring back what was saved, checked. Saved data that is not valid is refused. */
  restore(saved: unknown): void {
    // Cities saved before citizens lived through time hold just the list of citizens.
    const record = Array.isArray(saved) ? { monthsLived: 0, citizens: saved, lastMonth: [] } : recordFrom(saved);
    const monthsLived = wholeNumber(record, 'monthsLived');
    if (record.seed === undefined) {
      // Saved before there were families. The seed comes from the save itself, so the same save
      // always becomes the same city, whichever page reads it first.
      const state = cityFromBeforeFamilies(record.citizens, monthsLived, seedFromText(JSON.stringify(saved)));
      this.money = moneyFrom(record.lastMonth, { childCosts: 0, fromPartner: 0, inherited: 0 });
      this.state = state;
      this.lastYear = [];
      this.withoutHeir = 0;
      return;
    }
    const seed = wholeNumber(record, 'seed');
    const savedCitizens = citizensFrom(withNewAttributes(record.citizens));
    const savedBirths = birthsFrom(record.births, savedCitizens);
    const hasOlderNames = Array.isArray(record.citizens) && record.citizens.some(hasOneName);
    const { citizens, births } = hasOlderNames ? giveLastNames(savedCitizens, savedBirths, seed) : { citizens: savedCitizens, births: savedBirths };
    const state: CitizensState = { seed, monthsLived, nextId: wholeNumber(record, 'nextId'), citizens, births };
    const money = moneyFrom(record.lastMonth);
    const lastYear = lastYearFrom(record.lastYear);
    this.withoutHeir = amountIn(record, 'wealthWithoutHeir');
    this.state = state;
    this.money = money;
    this.lastYear = lastYear;
  }

  /** A new city, with a new seed. */
  reset(): void {
    this.state = startingCity(this.newSeed());
    this.money = [];
    this.lastYear = [];
    this.withoutHeir = 0;
  }
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** A number that is always the same for the same text, and very likely different for any other (FNV-1a). */
function seedFromText(text: string): number {
  let hash = 0x811c9dc5;
  for (let position = 0; position < text.length; position++) hash = Math.imul(hash ^ text.charCodeAt(position), 0x01000193);
  return hash >>> 0;
}

function recordFrom(saved: unknown): Record<string, unknown> {
  if (!isRecord(saved)) throw new Error('The saved citizens cannot be read');
  return saved;
}

function wholeNumber(record: Record<string, unknown>, name: string): number {
  const value = record[name];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error(`${name}: must be a whole number, 0 or more`);
  return value;
}

function amountIn(record: Record<string, unknown>, name: string, prefix = ''): number {
  const value = record[name];
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${prefix}${name}: must be a number of dollars`);
  return value;
}

/** Last month's records, each one checked. `defaults` stands in for amounts an older save does not have. */
function moneyFrom(saved: unknown, defaults: Partial<MoneyRecord> = {}): MoneyRecord[] {
  if (!Array.isArray(saved)) throw new Error('lastMonth: must be a list');
  return saved.map((item: unknown) => {
    if (!isRecord(item) || typeof item.citizenId !== 'string') throw new Error('lastMonth: every record needs a citizenId');
    // Nobody retired in a month saved before there was retiring.
    const record = { toParents: 0, fromChildren: 0, ...defaults, ...item };
    const amount = (name: string) => amountIn(record, name, 'lastMonth.');
    return {
      citizenId: item.citizenId,
      income: amount('income'),
      tax: amount('tax'),
      food: amount('food'),
      rent: amount('rent'),
      childCosts: amount('childCosts'),
      extras: amount('extras'),
      toParents: amount('toParents'),
      fromChildren: amount('fromChildren'),
      fromPartner: amount('fromPartner'),
      inherited: amount('inherited'),
      unpaid: amount('unpaid'),
      wealthChange: amount('wealthChange'),
    };
  });
}

/** What citizens in an older save lack. Those saved before anyone moved here have always been here. */
function withNewAttributes(saved: unknown): unknown {
  if (!Array.isArray(saved)) return saved;
  return saved.map((citizen: unknown) => isRecord(citizen) ? { arrivedMonth: null, ...hasOneName(citizen) ? withFirstName(citizen) : citizen } : citizen);
}

/** The birth record, checked. An older one holds only parent ids, and lacks some who have died: what is still known is filled in. */
function birthsFrom(saved: unknown, citizens: readonly Citizen[]): BirthRecord {
  if (!isRecord(saved)) throw new Error('births: must list everyone who has lived here');
  const living = new Map(citizens.map((citizen) => [citizen.id, citizen]));
  const births: Record<string, Birth> = {};
  /** What is known without a record of their own. */
  const known = (id: string, sex: Sex | null, parents: string[]): Birth => {
    const citizen = living.get(id);
    return citizen ? birthOf(citizen, parents) : { firstName: null, lastName: null, birthLastName: null, sex, parents };
  };
  for (const [id, birth] of Object.entries(saved)) {
    births[id] = Array.isArray(birth) ? known(id, null, parentIdsFrom(birth, id)) : birthFrom(birth, id);
  }
  for (const { parents } of Object.values(births)) {
    // Parents missing from an older record have died, or were there from the start. The mother comes first.
    parents.forEach((parent, position) => {
      const sex = position === 0 ? 'female' : 'male';
      const birth = births[parent] ?? known(parent, sex, []);
      births[parent] = { ...birth, sex: birth.sex ?? sex };
    });
  }
  return withEveryone(births, citizens);
}

function birthFrom(saved: unknown, id: string): Birth {
  if (!isRecord(saved)) throw new Error(`births.${id}: needs names, a sex and parents`);
  // An older record has just one name.
  const { firstName, lastName, birthLastName, sex, parents } = 'name' in saved ? { ...saved, firstName: saved.name, lastName: null, birthLastName: null } : saved;
  const text = (name: unknown): string | null => {
    if (name !== null && typeof name !== 'string') throw new Error(`births.${id}: its names must be some text, or null`);
    return name;
  };
  if (sex !== null && !isSex(sex)) throw new Error(`births.${id}: its sex must be female, male or null`);
  return { firstName: text(firstName), lastName: text(lastName), birthLastName: text(birthLastName), sex, parents: parentIdsFrom(parents, id) };
}

function parentIdsFrom(saved: unknown, id: string): string[] {
  if (!Array.isArray(saved) || !saved.every((parent) => typeof parent === 'string')) throw new Error(`births.${id}: its parents must be a list of citizen ids`);
  return [...saved];
}

function lastYearFrom(saved: unknown): MonthCount[] {
  if (!Array.isArray(saved)) throw new Error('lastYear: must be a list');
  return saved.map((month: unknown) => {
    if (!isRecord(month)) throw new Error('lastYear: every month needs its births and deaths');
    // Nobody moved here in a month saved before there were newcomers.
    return { births: wholeNumber(month, 'births'), newcomers: wholeNumber({ newcomers: 0, ...month }, 'newcomers'), deaths: wholeNumber(month, 'deaths') };
  });
}
