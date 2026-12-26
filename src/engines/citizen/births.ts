/* Births: which couples have a child this month, and what the child is like. */

import { randomBetween, type RandomSource } from '../../model/shared/random';
import { happens } from './chance';
import type { Citizen } from './citizen';
import { isAged, type LivingCitizens } from './living-citizens';
import { cents } from './money';
import type { MonthSettings } from './month-settings';
import { randomFirstName, randomSex } from './random-citizen';
import { percentageOf, traitsFrom } from './traits';

/** Returns how many were born. `leftOver` is each citizen's cents left after this month's bills. */
export function haveChildren(living: LivingCitizens, leftOver: ReadonlyMap<string, number>, settings: MonthSettings, random: RandomSource): number {
  let births = 0;
  // A copy of the list: newborns are added to it on the way.
  for (const mother of [...living.all]) {
    const father = living.partnerOf(mother);
    if (mother.sex !== 'female' || father?.sex !== 'male') continue;
    if (!isAged(mother, settings.parentAges) || !isAged(father, settings.parentAges)) continue;
    if ((leftOver.get(mother.id) ?? 0) + (leftOver.get(father.id) ?? 0) < cents(settings.childCostPerMonth)) continue;
    if (living.living([...mother.children, ...father.children]).some((child) => child.ageMonths < settings.monthsBetweenBirths)) continue;
    if (!happens(random, childChancePercent(mother, father, settings))) continue;
    living.addNewborn(newborn(living.newId('citizen'), mother, father, settings, random), [mother, father]);
    births++;
  }
  return births;
}

/** The stingier the two are, the less likely. */
export function childChancePercent(mother: Citizen, father: Citizen, settings: MonthSettings): number {
  const stingyPercent = (mother.traits.moneyHabit.stingy + father.traits.moneyHabit.stingy) / 2;
  return settings.childChancePercent * (100 - stingyPercent) / 100;
}

function newborn(id: string, mother: Citizen, father: Citizen, settings: MonthSettings, random: RandomSource): Citizen {
  const traits = traitsFrom((trait, setting) => {
    const average = ((percentageOf(mother.traits, trait, setting) ?? 0) + (percentageOf(father.traits, trait, setting) ?? 0)) / 2;
    return average + randomBetween(random, -settings.childTraitDifference, settings.childTraitDifference);
  });
  const sex = randomSex(random);
  return {
    id,
    firstName: randomFirstName(sex, random),
    lastName: father.lastName,
    birthLastName: father.lastName,
    sex,
    ageMonths: 0,
    arrivedMonth: null,
    address: mother.address && { ...mother.address },
    traits,
    birthTraits: traits,
    education: 'none',
    status: 'studying',
    job: null,
    experience: {},
    wealth: 0,
    health: settings.healthAtBirth,
    friends: [],
    partner: null,
    children: [],
    siblings: [],
    family: [],
  };
}
