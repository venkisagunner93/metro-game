/* What a citizen without a job does, decided from their desires.

   Until middle school is finished they study, whatever they want.
   After it:
     study is 0 or more                 studying, even if work is higher
     study below 0, work above 0        looking for work
     study below 0, work 0 or less      idle */

import type { Status } from './citizen';
import type { CitizenDesires } from './desires';

export function statusFrom(desires: CitizenDesires, finishedMiddleSchool: boolean): Status {
  if (!finishedMiddleSchool) return 'studying';
  if (desires.study.value >= 0) return 'studying';
  if (desires.work.value > 0) return 'lookingForWork';
  return 'idle';
}
