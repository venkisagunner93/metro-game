/* Chance in the citizens' lives. Every month draws its random numbers from the city's seed and the
   number of months lived, so the same saved city always has the same future. */

import { SeededRandom, type RandomSource } from '../../model/shared/random';

/** The random numbers for one month. */
export function randomForMonth(seed: number, monthsLived: number): RandomSource {
  return new SeededRandom(Math.imul(monthsLived + 1, 0x9e3779b1) ^ seed);
}

/** Whether something with this chance, in percent, happens. */
export function happens(random: RandomSource, chancePercent: number): boolean {
  return random.next() * 100 < chancePercent;
}
