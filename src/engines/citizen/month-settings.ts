/* The numbers behind a citizen's month, read from month-settings.json. They are levers: other
   engines will change them later, so rent is only ever read through rentFor and salary through
   salaryFor. */

import type { Address, Education, Job } from './citizen';
import settingsFile from './month-settings.json';
import type { SettingOf } from './traits';

export interface MonthSettings {
  /** Dollars. */
  readonly salaryPerMonth: number;
  /** Of the salary. */
  readonly taxPercent: number;
  /** Dollars. */
  readonly rentPerMonth: number;
  /** Dollars. */
  readonly foodPerMonth: number;
  /** How much of the salary left after tax, food and rent goes on extras, by money habit. */
  readonly extrasPercent: Readonly<Record<SettingOf<'moneyHabit'>, number>>;
  /** The age, in years, at which each school level is finished. */
  readonly finishingAge: Readonly<Record<Exclude<Education, 'none'>, number>>;
  /** In years. From then on nobody works, studies or looks for work. */
  readonly retirementAge: number;
  /** By age in years. */
  readonly healthLostPerMonth: { readonly under40: number; readonly from40To64: number; readonly from65: number };
  /** On top of the loss for their age, in a month when food or rent was not fully paid. */
  readonly extraHealthLostIfUnpaid: number;
  /** The chance that a meeting is with a new face, and not with a link of a link. */
  readonly newFaceChancePercent: number;
  /** Each time two people who could become a couple meet. */
  readonly coupleChancePercent: CoupleChances;
  /** Each month, for two friends who could become a couple and both go out. */
  readonly friendsCoupleChancePercent: CoupleChances;
  /** In years, both ends included. */
  readonly coupleAges: AgeRange;
  /** In years. */
  readonly coupleBiggestAgeGap: number;
  /** How alike two people must be to become, and stay, friends. */
  readonly alikeForFriendsPercent: number;
  readonly mostFriends: number;
  /** The chance each month that a friendship ends. */
  readonly losesTouchPercent: number;
  /** When someone can have a child: in years, both ends included. */
  readonly parentAges: AgeRange;
  /** The average: a month's share of them that is not a whole number is the chance of one more. */
  readonly newcomersPerYear: number;
  /** In years, both ends included. */
  readonly newcomerAges: AgeRange;
  /** Each month, for a couple who can have one and are not stingy at all. */
  readonly childChancePercent: number;
  readonly monthsBetweenBirths: number;
  /** Each of a child's percentages differs from the parents' average by up to this much, up or down. */
  readonly childTraitDifference: number;
  /** Dollars, for each dependent. Also what must be left over in a month to have a child. */
  readonly childCostPerMonth: number;
  readonly healthAtBirth: number;
  /** The chance of dying in a month, for each year past 65. */
  readonly deathChancePercentPerYearPast65: number;
  /** How much of the pull on their traits people give in to each month. */
  readonly influenceSpeedPercent: number;
  /** How strongly birth traits pull back, where 1 is as strong as someone listened to completely. */
  readonly birthPullStrength: number;
}

export interface CoupleChances {
  readonly manAndWoman: number;
  readonly sameSex: number;
}

export interface AgeRange {
  readonly from: number;
  readonly to: number;
}

/** The settings the game uses. */
export const MONTH_SETTINGS: MonthSettings = settingsFile;

/** A month's rent in dollars: nothing without an address. */
export function rentFor(address: Address | null, settings: MonthSettings): number {
  return address ? settings.rentPerMonth : 0;
}

/** A month's salary in dollars: nothing without a job. */
export function salaryFor(job: Job | null, settings: MonthSettings): number {
  return job ? settings.salaryPerMonth : 0;
}
