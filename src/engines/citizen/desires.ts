/* What a citizen wants, worked out from their traits: a desire to study and a desire to work.

   Each setting of a trait has two yes/no flags, kept in trait-flags.json:
     effort    will keep at something to get more
     patience  can wait years for the reward
   A setting pulls towards a desire when it has the flags that desire asks for, and away from it otherwise.

   For one trait: score = the percentages pulling towards, minus the percentages pulling away.
   The desire is the average of the scores of the traits that have flags, from -100 to +100.
   Nothing here is random, and nothing is remembered: traits change during the game, so a desire
   is worked out afresh from the traits as they are now. */

import traitFlagsFile from './trait-flags.json';
import { checkTraits, percentageOf, settingsOf, TRAIT_NAMES, type CitizenTraits, type SettingOf, type TraitName } from './traits';

export const DESIRES = ['study', 'work'] as const;
export type Desire = (typeof DESIRES)[number];

export interface SettingFlags {
  /** Will keep at something to get more. */
  readonly effort: boolean;
  /** Can wait years for the reward. */
  readonly patience: boolean;
}

/** The flags of every setting, trait by trait. A trait left out (politics) plays no part in any desire. */
export type TraitFlags = { readonly [Trait in TraitName]?: Readonly<Record<SettingOf<Trait>, SettingFlags>> };

/** The flags the game uses, read from trait-flags.json. */
export const TRAIT_FLAGS: TraitFlags = traitFlagsFile;

/** The rule: what a setting needs to pull towards each desire. */
const PULLS_TOWARDS: Record<Desire, (flags: SettingFlags) => boolean> = {
  study: (flags) => flags.effort && flags.patience,
  work: (flags) => flags.effort,
};

/** Whether a setting with these flags pulls towards the desire (+) or away from it (-). */
export function pullsTowards(desire: Desire, flags: SettingFlags): boolean {
  return PULLS_TOWARDS[desire](flags);
}

/** How one trait bears on one desire. */
export interface TraitScore {
  trait: TraitName;
  /** The settings pulling towards the desire, and their percentages added up. */
  helpingSettings: string[];
  helpsTotal: number;
  /** The settings pulling away from it, and their percentages added up. */
  hurtingSettings: string[];
  hurtsTotal: number;
  /** helpsTotal minus hurtsTotal: -100 to +100. */
  score: number;
}

export interface DesireResult {
  /** The average of the trait scores: -100 to +100. */
  value: number;
  /** One entry for each trait that has flags, so the value can be explained. */
  traits: TraitScore[];
}

export type CitizenDesires = Record<Desire, DesireResult>;

/** A citizen's desire to study and to work, each with the trait-by-trait working behind it.
    Refuses traits whose percentages are negative or do not add up to 100. */
export function desiresOf(traits: CitizenTraits, traitFlags: TraitFlags = TRAIT_FLAGS): CitizenDesires {
  const unchecked: unknown = traits;
  checkTraits(unchecked);
  return {
    study: desireFor('study', traits, traitFlags),
    work: desireFor('work', traits, traitFlags),
  };
}

function desireFor(desire: Desire, traits: CitizenTraits, traitFlags: TraitFlags): DesireResult {
  const traitScores: TraitScore[] = [];
  for (const trait of TRAIT_NAMES) {
    const flagsOfSettings: Readonly<Record<string, SettingFlags>> | undefined = traitFlags[trait];
    if (flagsOfSettings) traitScores.push(scoreTrait(desire, trait, traits, flagsOfSettings));
  }
  let sumOfScores = 0;
  for (const traitScore of traitScores) sumOfScores += traitScore.score;
  const value = traitScores.length > 0 ? sumOfScores / traitScores.length : 0;
  return { value, traits: traitScores };
}

function scoreTrait(
  desire: Desire,
  trait: TraitName,
  traits: CitizenTraits,
  flagsOfSettings: Readonly<Record<string, SettingFlags>>,
): TraitScore {
  const traitScore: TraitScore = { trait, helpingSettings: [], helpsTotal: 0, hurtingSettings: [], hurtsTotal: 0, score: 0 };
  for (const setting of settingsOf(trait)) {
    const flags = flagsOfSettings[setting];
    if (!flags) throw new Error(`${trait}: ${setting} has no flags`);
    const percentage = percentageOf(traits, trait, setting) ?? 0;
    if (pullsTowards(desire, flags)) {
      traitScore.helpingSettings.push(setting);
      traitScore.helpsTotal += percentage;
    } else {
      traitScore.hurtingSettings.push(setting);
      traitScore.hurtsTotal += percentage;
    }
  }
  traitScore.score = traitScore.helpsTotal - traitScore.hurtsTotal;
  return traitScore;
}
