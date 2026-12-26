/* Deaths: at health 0, or by chance from 65, more likely each year. Wealth goes to the partner, or
   else evenly to the living children, or else to the city. */

import type { RandomSource } from '../../model/shared/random';
import type { MoneyRecord } from './bills';
import { happens } from './chance';
import type { Citizen } from './citizen';
import { shareHome, type LivingCitizens } from './living-citizens';
import { cents, dollars, splitEvenly } from './money';
import type { MonthSettings } from './month-settings';

const OLD_AGE = 65;

export interface Deaths {
  count: number;
  /** Dollars that go to the city. */
  wealthWithoutHeir: number;
}

export function letDie(living: LivingCitizens, records: ReadonlyMap<string, MoneyRecord>, settings: MonthSettings, random: RandomSource): Deaths {
  const dying = living.all.filter((citizen) => dies(citizen, settings, random));
  let withoutHeir = 0;
  // One after another: someone who inherits and dies in the same month passes it on.
  for (const dead of dying) {
    const partner = living.partnerOf(dead);
    const heirs = partner ? [partner] : living.living(dead.children);
    living.remove(dead);
    const wealth = cents(dead.wealth);
    if (heirs.length === 0) withoutHeir += wealth;
    else splitEvenly(wealth, heirs.length).forEach((share, position) => { inherit(heirs[position], share, records); });
  }
  if (dying.length > 0) bringDependentsHome(living);
  return { count: dying.length, wealthWithoutHeir: dollars(withoutHeir) };
}

function dies(citizen: Citizen, settings: MonthSettings, random: RandomSource): boolean {
  if (citizen.health <= 0) return true;
  const yearsPast = citizen.ageMonths / 12 - OLD_AGE;
  return yearsPast >= 0 && happens(random, yearsPast * settings.deathChancePercentPerYearPast65);
}

function inherit(heir: Citizen | undefined, amount: number, records: ReadonlyMap<string, MoneyRecord>): void {
  if (!heir) return;
  heir.wealth = dollars(cents(heir.wealth) + amount);
  const record = records.get(heir.id);
  if (!record) return;
  record.inherited = dollars(cents(record.inherited) + amount);
  record.wealthChange = dollars(cents(record.wealthChange) + amount);
}

/** Someone widowed without a job depends on their parents again, if one is living: they move back in. */
function bringDependentsHome(living: LivingCitizens): void {
  for (const citizen of living.all) {
    if (!living.isDependent(citizen)) continue;
    const parents = living.parentsOf(citizen);
    if (!parents.some((parent) => shareHome(parent, citizen))) living.moveTo(citizen, parents[0]?.address ?? null);
  }
}
