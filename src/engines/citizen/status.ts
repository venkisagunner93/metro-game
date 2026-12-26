/* What a citizen without a job does, decided from their desires.

   Until middle school is finished they study, whatever they want.
   After it:
     study is 0 or more                 studying, even if work is higher
     study below 0, work above 0        looking for work
     study below 0, work 0 or less      idle
   At retirement age they retire, whatever they did or wanted until then. */

import { EDUCATION_LEVELS, type Education, type Status } from './citizen';
import { desiresOf, type CitizenDesires } from './desires';
import type { MonthSettings } from './month-settings';
import type { CitizenTraits } from './traits';

export function statusFrom(desires: CitizenDesires, finishedMiddleSchool: boolean): Status {
  if (!finishedMiddleSchool) return 'studying';
  if (desires.study.value >= 0) return 'studying';
  if (desires.work.value > 0) return 'lookingForWork';
  return 'idle';
}

/** What someone with this education does while they have no job. */
export function statusWithoutJob(traits: CitizenTraits, education: Education): Status {
  // There is nothing left to study after university.
  if (education === 'university') return desiresOf(traits).work.value > 0 ? 'lookingForWork' : 'idle';
  const finishedMiddleSchool = EDUCATION_LEVELS.indexOf(education) >= EDUCATION_LEVELS.indexOf('middle');
  // Before that, what they want makes no difference.
  if (!finishedMiddleSchool) return 'studying';
  return statusFrom(desiresOf(traits), finishedMiddleSchool);
}

export function isRetirementAge(ageMonths: number, settings: MonthSettings): boolean {
  return ageMonths >= settings.retirementAge * 12;
}

/** The school level after this one, or null after university. */
export function nextLevelAfter(education: Education): Exclude<Education, 'none'> | null {
  const next = EDUCATION_LEVELS[EDUCATION_LEVELS.indexOf(education) + 1];
  return next === undefined || next === 'none' ? null : next;
}
