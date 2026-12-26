/* The city's citizens, how many months they have lived, and where their money went last month.
   A new city starts with the ten citizens in starting-citizens.json.

   The citizens keep a date of their own: it moves only when they live a month, so it always agrees
   with their ages. The map's date runs separately. */

import { citizensFrom, createCitizen, type Address, type Citizen } from '../../engines/citizen/citizen';
import { liveOneMonth, type MoneyRecord } from '../../engines/citizen/month';
import { isRecord } from '../../engines/citizen/traits';
import startingCitizensFile from './starting-citizens.json';

/** Where everyone lives until there are homes to live in. */
export const PLACEHOLDER_ADDRESS: Readonly<Address> = { districtId: 'placeholder', buildingId: 'placeholder' };

/** What is saved of the citizens. */
export interface CitizensSave {
  /** Months lived since the city started. */
  monthsLived: number;
  citizens: Citizen[];
  /** Last month's money, one record per citizen. Empty before the first month. */
  lastMonth: MoneyRecord[];
}

export class Citizens {
  private current: Citizen[] = startingCitizens();
  private months = 0;
  private money: MoneyRecord[] = [];

  get all(): readonly Citizen[] {
    return this.current;
  }

  get count(): number {
    return this.current.length;
  }

  /** Months lived since the city started. */
  get monthsLived(): number {
    return this.months;
  }

  find(id: string): Citizen | undefined {
    return this.current.find((citizen) => citizen.id === id);
  }

  /** Where a citizen's money went last month, or undefined before their first month. */
  lastMonthOf(id: string): MoneyRecord | undefined {
    return this.money.find((record) => record.citizenId === id);
  }

  /** Everyone lives this many months, one at a time. */
  live(months: number): void {
    for (let month = 0; month < months; month++) {
      const result = liveOneMonth(this.current);
      this.current = result.citizens;
      this.money = result.money;
      this.months++;
    }
  }

  /** A copy of everything, for saving. */
  snapshot(): CitizensSave {
    return { monthsLived: this.months, citizens: this.current.map(createCitizen), lastMonth: this.money.map((record) => ({ ...record })) };
  }

  /** Bring back what was saved, checked. Saved data that is not valid is refused. */
  restore(saved: unknown): void {
    // Cities saved before citizens lived through time hold just the list of citizens.
    const { monthsLived, citizens, lastMonth } = Array.isArray(saved) ? { monthsLived: 0, citizens: saved, lastMonth: [] } : recordFrom(saved);
    if (typeof monthsLived !== 'number' || !Number.isInteger(monthsLived) || monthsLived < 0) throw new Error('monthsLived: must be a whole number, 0 or more');
    const restored = citizensFrom(citizens).map(withAddress);
    const money = moneyFrom(lastMonth);
    this.current = restored;
    this.months = monthsLived;
    this.money = money;
  }

  /** Back to the ten a new city starts with. */
  reset(): void {
    this.current = startingCitizens();
    this.months = 0;
    this.money = [];
  }
}

function startingCitizens(): Citizen[] {
  return citizensFrom(startingCitizensFile);
}

/** Citizens saved before anyone had an address get the placeholder one. */
function withAddress(citizen: Citizen): Citizen {
  return citizen.address ? citizen : { ...citizen, address: { ...PLACEHOLDER_ADDRESS } };
}

function recordFrom(saved: unknown): Record<string, unknown> {
  if (!isRecord(saved)) throw new Error('The saved citizens cannot be read');
  return saved;
}

function moneyFrom(saved: unknown): MoneyRecord[] {
  if (!Array.isArray(saved)) throw new Error('lastMonth: must be a list');
  return saved.map((record: unknown) => {
    if (!isRecord(record) || typeof record.citizenId !== 'string') throw new Error('lastMonth: every record needs a citizenId');
    const amount = (name: string): number => {
      const value = record[name];
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`lastMonth.${name}: must be a number of dollars`);
      return value;
    };
    return {
      citizenId: record.citizenId,
      income: amount('income'),
      tax: amount('tax'),
      food: amount('food'),
      rent: amount('rent'),
      extras: amount('extras'),
      unpaid: amount('unpaid'),
      wealthChange: amount('wealthChange'),
    };
  });
}
