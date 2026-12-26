/* One month in the life of every citizen. A pure function: what it is given is left as it was, and
   the same start always gives the same result, chance included (see chance.ts).

   In this order, each step for everyone before the next one starts:
     1. age, and learn or work   one month older; someone looking for work gets a job and starts at
                                 once; someone working gains a month of experience; someone
                                 studying may finish a school level; at 60 everyone retires, for good
     2. wealth                   salaries, bills and extras, home by home (bills.ts)
     3. health                   wears down with age, and faster in a home with unpaid bills
     4. deaths                   (deaths.ts)
     5. friends drifting apart   (meetings.ts)
     6. meeting                  new friends and couples (meetings.ts)
     7. births                   (births.ts)
     8. influence                traits move towards the people close to them, and back towards the
                                 traits they were born with (influence.ts)
     9. status                   what they do next, from the desires their new traits give
                                 (status.ts); someone with a job keeps it, and
                                 someone retired stays retired
    10. newcomers                citizens who move here (newcomers.ts) */

import { payBills, type MoneyRecord } from './bills';
import { haveChildren } from './births';
import { randomForMonth } from './chance';
import type { Citizen, Job } from './citizen';
import { letDie } from './deaths';
import { influence } from './influence';
import { LivingCitizens, type CitizensState } from './living-citizens';
import { driftApart, meet } from './meetings';
import { MONTH_SETTINGS, type MonthSettings } from './month-settings';
import { letArrive } from './newcomers';
import { isRetirementAge, nextLevelAfter, statusWithoutJob } from './status';

/** The one job there is until there are companies. */
export const PLACEHOLDER_JOB: Readonly<Job> = { roleId: 'helper', companyId: 'placeholder' };

/** The profession each role belongs to. */
const PROFESSIONS: Readonly<Record<string, string>> = { [PLACEHOLDER_JOB.roleId]: 'general work' };

export interface MonthResult {
  state: CitizensState;
  /** One for each citizen alive when the month began, in order: those who died in it too. */
  money: MoneyRecord[];
  births: number;
  newcomers: number;
  deaths: number;
  /** Dollars that go to the city, from citizens who died with no partner and no children. */
  wealthWithoutHeir: number;
}

/** Everyone one month later, and what happened. */
export function liveOneMonth(before: CitizensState, settings: MonthSettings = MONTH_SETTINGS): MonthResult {
  const living = new LivingCitizens(before);
  const random = randomForMonth(before.seed, before.monthsLived);

  for (const citizen of living.all) {
    citizen.ageMonths += 1;
    learnOrWork(citizen, living, settings);
  }
  const bills = payBills(living, settings);
  for (const citizen of living.all) citizen.health = healthAfter(citizen, bills.inUnpaidHomes.has(citizen), settings);
  const deaths = letDie(living, bills.records, settings, random);
  driftApart(living, settings, random);
  meet(living, settings, random);
  const births = haveChildren(living, bills.leftOver, settings, random);
  influence(living, settings);
  for (const citizen of living.all) {
    if (citizen.status === 'retired') continue;
    citizen.status = citizen.job ? 'working' : statusWithoutJob(citizen.traits, citizen.education);
  }
  const newcomers = letArrive(living, before.monthsLived + 1, settings, random);

  return {
    state: living.stateAfter(before),
    money: [...bills.records.values()],
    births,
    newcomers,
    deaths: deaths.count,
    wealthWithoutHeir: deaths.wealthWithoutHeir,
  };
}

/** The profession a job gives experience in. */
export function professionOf(job: Job): string {
  const profession = PROFESSIONS[job.roleId];
  if (profession === undefined) throw new Error(`job.roleId: ${job.roleId} has no profession`);
  return profession;
}

function learnOrWork(citizen: Citizen, living: LivingCitizens, settings: MonthSettings): void {
  if (isRetirementAge(citizen.ageMonths, settings)) {
    citizen.job = null;
    citizen.status = 'retired';
    return;
  }
  if (citizen.status === 'lookingForWork') {
    citizen.job = { ...PLACEHOLDER_JOB };
    citizen.status = 'working';
    // They get a home of their own, unless the one they have already is.
    if (citizen.address && !living.hasOwnHome(citizen)) living.moveTo(citizen, living.newHomeFor(citizen));
  }
  if (citizen.job) {
    const profession = professionOf(citizen.job);
    citizen.experience[profession] = (citizen.experience[profession] ?? 0) + 1;
  } else if (citizen.status === 'studying') {
    const nextLevel = nextLevelAfter(citizen.education);
    if (nextLevel && citizen.ageMonths >= settings.finishingAge[nextLevel] * 12) citizen.education = nextLevel;
  }
}

function healthAfter(citizen: Citizen, billsUnpaid: boolean, settings: MonthSettings): number {
  const lost = healthLostAt(citizen.ageMonths / 12, settings) + (billsUnpaid ? settings.extraHealthLostIfUnpaid : 0);
  return Math.min(100, Math.max(0, citizen.health - lost));
}

function healthLostAt(ageYears: number, settings: MonthSettings): number {
  if (ageYears < 40) return settings.healthLostPerMonth.under40;
  return ageYears < 65 ? settings.healthLostPerMonth.from40To64 : settings.healthLostPerMonth.from65;
}
