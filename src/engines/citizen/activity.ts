/* What a citizen does, decided from their desires and how far they have got in school.

   Until middle school is finished they study, whatever they want.
   After it, study comes first: a citizen who does not mind studying (0 or above) studies,
   even when they want to work more. One who does not want to study looks for a job if they
   want to work, and otherwise does nothing. */

import type { CitizenDesires } from './desires';

export const ACTIVITIES = ['study', 'lookForJob', 'idle'] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Takes the desires as they are now (see desiresOf): they are never stored. */
export function decideActivity(desires: CitizenDesires, middleSchoolFinished: boolean): Activity {
  if (!middleSchoolFinished) return 'study';
  if (desires.study.value >= 0) return 'study';
  if (desires.work.value > 0) return 'lookForJob';
  return 'idle';
}
