/* The last twelve months as this page has seen them, to compare now with a month and a year ago.
   Kept in memory only: a page just opened has seen nothing yet. */

import type { Citizen } from '../../engines/citizen/citizen';
import { linkKey, linkNumbers, linksBetween, type LinkNumbers } from './citizen-links';
import type { Citizens } from './citizens';

const MONTHS_KEPT = 12;

/** What happened between one month and the next. */
export interface MonthChanges {
  born: string[];
  arrived: string[];
  died: string[];
  newFriendships: number;
  /** Those that ended because one of the two died, too. */
  endedFriendships: number;
  /** The two names of each. */
  newCouples: [string, string][];
}

interface MonthSeen {
  citizens: readonly Citizen[];
  numbers?: LinkNumbers;
}

export class CitizensHistory {
  private seed: number | null = null;
  private latest = 0;
  private readonly months = new Map<number, MonthSeen>();

  /** Take in how the citizens are now. Call it after every month. */
  remember({ seed, monthsLived, all }: Pick<Citizens, 'seed' | 'monthsLived' | 'all'>): void {
    // Another city, or this one started again.
    if (seed !== this.seed || monthsLived < this.latest) this.months.clear();
    this.seed = seed;
    this.latest = monthsLived;
    if (!this.months.has(monthsLived)) this.months.set(monthsLived, { citizens: all });
    for (const month of this.months.keys()) if (month < monthsLived - MONTHS_KEPT) this.months.delete(month);
  }

  get now(): LinkNumbers | null {
    return this.numbersIn(this.latest);
  }

  /** Null until a year has been seen. */
  get aYearAgo(): LinkNumbers | null {
    return this.numbersIn(this.latest - 12);
  }

  /** Null until a month has been seen to pass. */
  get lastMonth(): MonthChanges | null {
    const before = this.months.get(this.latest - 1);
    const after = this.months.get(this.latest);
    return before && after ? changesBetween(before.citizens, after.citizens) : null;
  }

  private numbersIn(month: number): LinkNumbers | null {
    const seen = this.months.get(month);
    if (!seen) return null;
    seen.numbers ??= linkNumbers(seen.citizens);
    return seen.numbers;
  }
}

export function changesBetween(before: readonly Citizen[], after: readonly Citizen[]): MonthChanges {
  const livingBefore = new Map(before.map((citizen) => [citizen.id, citizen]));
  const livingAfter = new Map(after.map((citizen) => [citizen.id, citizen]));
  const friendshipsBefore = friendshipsOf(before);
  const friendshipsAfter = friendshipsOf(after);
  const added = after.filter(({ id }) => !livingBefore.has(id));
  return {
    born: added.filter(({ arrivedMonth }) => arrivedMonth === null).map(({ name }) => name),
    arrived: added.filter(({ arrivedMonth }) => arrivedMonth !== null).map(({ name }) => name),
    died: before.filter(({ id }) => !livingAfter.has(id)).map(({ name }) => name),
    newFriendships: [...friendshipsAfter].filter((key) => !friendshipsBefore.has(key)).length,
    endedFriendships: [...friendshipsBefore].filter((key) => !friendshipsAfter.has(key)).length,
    newCouples: after.flatMap((citizen): [string, string][] => {
      const partner = citizen.partner === null ? undefined : livingAfter.get(citizen.partner);
      // Each couple is looked at once, from one side.
      if (!partner || partner.id < citizen.id || livingBefore.get(citizen.id)?.partner === partner.id) return [];
      return [[citizen.name, partner.name]];
    }),
  };
}

function friendshipsOf(citizens: readonly Citizen[]): Set<string> {
  return new Set(linksBetween(citizens).filter(({ kind }) => kind === 'friends').map(linkKey));
}
