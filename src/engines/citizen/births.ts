/* Births: which couples have a child this month, and what the child is like. */

import { pickOne, randomBetween, type RandomSource } from '../../model/shared/random';
import { happens } from './chance';
import type { Citizen, Sex } from './citizen';
import { isAged, type LivingCitizens } from './living-citizens';
import { cents } from './money';
import type { MonthSettings } from './month-settings';
import namesFile from './names.json';
import { percentageOf, settingsOf, TRAIT_NAMES, type CitizenTraits, type TraitName } from './traits';

const NAMES: Readonly<Record<Sex, readonly string[]>> = namesFile;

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
    if (!happens(random, settings.childChancePercent)) continue;
    living.addNewborn(newborn(living.newId('citizen'), mother, father, settings, random), [mother, father]);
    births++;
  }
  return births;
}

function newborn(id: string, mother: Citizen, father: Citizen, settings: MonthSettings, random: RandomSource): Citizen {
  const traits = traitsFrom((trait, setting) => {
    const average = ((percentageOf(mother.traits, trait, setting) ?? 0) + (percentageOf(father.traits, trait, setting) ?? 0)) / 2;
    return average + randomBetween(random, -settings.childTraitDifference, settings.childTraitDifference);
  });
  const sex = randomSex(random);
  return {
    id,
    name: randomName(sex, random),
    sex,
    ageMonths: 0,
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

/** Five traits from any amount for each setting: amounts below 0 become 0, and each trait is scaled to add up to 100. */
export function traitsFrom(amountFor: (trait: TraitName, setting: string) => number): CitizenTraits {
  const traits: Record<string, Record<string, number>> = {};
  for (const trait of TRAIT_NAMES) {
    const settings = settingsOf(trait);
    const amounts = settings.map((setting) => Math.max(0, amountFor(trait, setting)));
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    traits[trait] = Object.fromEntries(settings.map((setting, position) => [setting, total > 0 ? (amounts[position] ?? 0) / total * 100 : 100 / settings.length]));
  }
  return traits as unknown as CitizenTraits;
}

export function randomSex(random: RandomSource): Sex {
  return happens(random, 50) ? 'female' : 'male';
}

export function randomName(sex: Sex, random: RandomSource): string {
  return pickOne(random, NAMES[sex]);
}
