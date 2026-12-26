/* One month in the life of every citizen. A pure function: the citizens given are left as they
   were, nothing is random, and the same start always gives the same result.

   For each citizen, in this order:
     1. age              one month older
     2. learn or work    someone looking for work gets a job and starts at once; someone working
                         gains a month of experience; someone studying may finish a school level
     3. wealth           salary, less tax, food, rent and extras; all covered while studying
     4. health           wears down with age, and faster when food or rent went unpaid
     5. status           what they do next, from their desires (status.ts)
   Traits do not change here.

   Money is counted in whole cents, so it is always exact. */

import { createCitizen, EDUCATION_LEVELS, type Citizen, type Job } from './citizen';
import { desiresOf } from './desires';
import { MONTH_SETTINGS, rentFor, salaryFor, type MonthSettings } from './month-settings';
import { statusFrom } from './status';
import { TRAIT_SETTINGS } from './traits';

/** The one job there is until there are companies. */
export const PLACEHOLDER_JOB: Readonly<Job> = { roleId: 'helper', companyId: 'placeholder' };

/** The profession each role belongs to. */
const PROFESSIONS: Readonly<Record<string, string>> = { [PLACEHOLDER_JOB.roleId]: 'general work' };

/** Where one citizen's money went in one month, in dollars. Kept beside the citizens, not on them. */
export interface MoneyRecord {
  citizenId: string;
  income: number;
  tax: number;
  /** What was paid, which may be less than what it cost. */
  food: number;
  /** What was paid, which may be less than what it cost. */
  rent: number;
  extras: number;
  /** Food and rent that could not be paid. It is not owed later. */
  unpaid: number;
  /** Income less tax, food, rent and extras. */
  wealthChange: number;
}

export interface MonthResult {
  citizens: Citizen[];
  /** One for each citizen, in the same order. */
  money: MoneyRecord[];
}

/** Every citizen one month later, and where their money went. */
export function liveOneMonth(citizens: readonly Citizen[], settings: MonthSettings = MONTH_SETTINGS): MonthResult {
  const result: MonthResult = { citizens: [], money: [] };
  for (const before of citizens) {
    const citizen = createCitizen(before);
    citizen.ageMonths += 1;
    learnOrWork(citizen, settings);
    const money = moneyFor(citizen, settings);
    citizen.wealth = dollars(cents(citizen.wealth) + cents(money.wealthChange));
    citizen.health = healthAfter(citizen, money.unpaid > 0, settings);
    citizen.status = nextStatus(citizen);
    result.citizens.push(citizen);
    result.money.push(money);
  }
  return result;
}

/** The profession a job gives experience in. */
export function professionOf(job: Job): string {
  const profession = PROFESSIONS[job.roleId];
  if (profession === undefined) throw new Error(`job.roleId: ${job.roleId} has no profession`);
  return profession;
}

function learnOrWork(citizen: Citizen, settings: MonthSettings): void {
  if (citizen.status === 'lookingForWork') {
    citizen.job = { ...PLACEHOLDER_JOB };
    citizen.status = 'working';
  }
  if (citizen.job) {
    const profession = professionOf(citizen.job);
    citizen.experience[profession] = (citizen.experience[profession] ?? 0) + 1;
  } else if (citizen.status === 'studying') {
    const nextLevel = EDUCATION_LEVELS[EDUCATION_LEVELS.indexOf(citizen.education) + 1];
    if (nextLevel && nextLevel !== 'none' && citizen.ageMonths >= settings.finishingAge[nextLevel] * 12) citizen.education = nextLevel;
  }
}

function moneyFor(citizen: Citizen, settings: MonthSettings): MoneyRecord {
  const record: MoneyRecord = { citizenId: citizen.id, income: 0, tax: 0, food: 0, rent: 0, extras: 0, unpaid: 0, wealthChange: 0 };
  // Everything is covered while they study.
  if (citizen.status === 'studying') return record;

  const income = cents(salaryFor(citizen.job, settings));
  const tax = Math.round(income * settings.taxPercent / 100);
  const foodCost = cents(settings.foodPerMonth);
  const rentCost = cents(rentFor(citizen.address, settings));

  // Food first, then rent, from the salary and then from wealth. What is still missing goes unpaid.
  const available = income - tax + Math.max(0, cents(citizen.wealth));
  const food = Math.min(foodCost, available);
  const rent = Math.min(rentCost, available - food);

  // Extras come only out of what is left of this month's salary, never out of wealth.
  const salaryLeft = Math.max(0, income - tax - foodCost - rentCost);
  const extras = Math.min(salaryLeft, Math.round(salaryLeft * extrasPercentOf(citizen, settings) / 100));

  record.income = dollars(income);
  record.tax = dollars(tax);
  record.food = dollars(food);
  record.rent = dollars(rent);
  record.extras = dollars(extras);
  record.unpaid = dollars(foodCost + rentCost - food - rent);
  record.wealthChange = dollars(income - tax - food - rent - extras);
  return record;
}

/** The share for each money habit, blended by how much of it the citizen has. */
function extrasPercentOf(citizen: Citizen, settings: MonthSettings): number {
  let blended = 0;
  for (const habit of TRAIT_SETTINGS.moneyHabit) blended += citizen.traits.moneyHabit[habit] * settings.extrasPercent[habit];
  return blended / 100;
}

function healthAfter(citizen: Citizen, basicsUnpaid: boolean, settings: MonthSettings): number {
  const lost = healthLostAt(citizen.ageMonths / 12, settings) + (basicsUnpaid ? settings.extraHealthLostIfUnpaid : 0);
  return Math.min(100, Math.max(0, citizen.health - lost));
}

function healthLostAt(ageYears: number, settings: MonthSettings): number {
  if (ageYears < 40) return settings.healthLostPerMonth.under40;
  return ageYears < 65 ? settings.healthLostPerMonth.from40To64 : settings.healthLostPerMonth.from65;
}

function nextStatus(citizen: Citizen): Citizen['status'] {
  if (citizen.job) return 'working';
  const desires = desiresOf(citizen.traits);
  // There is nothing left to study after university.
  if (citizen.education === 'university') return desires.work.value > 0 ? 'lookingForWork' : 'idle';
  return statusFrom(desires, EDUCATION_LEVELS.indexOf(citizen.education) >= EDUCATION_LEVELS.indexOf('middle'));
}

function cents(amount: number): number {
  return Math.round(amount * 100);
}

function dollars(amount: number): number {
  return amount / 100;
}
