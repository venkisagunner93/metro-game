/* Newcomers: citizens who move to the city, to work or to study. They come alone, to a home of their
   own, and get to know the others from the next month on. */

import type { RandomSource } from '../../model/shared/random';
import { happens } from './chance';
import type { LivingCitizens } from './living-citizens';
import type { MonthSettings } from './month-settings';
import { randomCitizen } from './random-citizen';

/** Returns how many arrived. `month` is how many months the city has lived once this one is over. */
export function letArrive(living: LivingCitizens, month: number, settings: MonthSettings, random: RandomSource): number {
  const perMonth = settings.newcomersPerYear / 12;
  const certain = Math.floor(perMonth);
  const newcomers = certain + (happens(random, (perMonth - certain) * 100) ? 1 : 0);
  const { from, to } = settings.newcomerAges;
  for (let count = 0; count < newcomers; count++) {
    living.addNewcomer(randomCitizen({
      id: living.newId('citizen'),
      address: living.newHomeFor(),
      ageMonths: { from: from * 12, to: to * 12 + 11 },
      mayBeIdle: false,
      arrivedMonth: month,
    }, settings, random));
  }
  return newcomers;
}
