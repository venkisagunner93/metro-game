/* A citizen's personality: five traits, each a mix of three settings.
   The citizen holds a percentage for each setting, and the three percentages of a trait add up to 100. */

/** Every trait and its three settings, in the order they are always listed. */
export const TRAIT_SETTINGS = {
  drive: ['content', 'measured', 'riskTaker'],
  moneyHabit: ['stingy', 'balanced', 'lavish'],
  lifestyle: ['lazy', 'social', 'partyAnimal'],
  political: ['left', 'center', 'right'],
  temperament: ['calm', 'anxious', 'hotHeaded'],
} as const;

export type TraitName = keyof typeof TRAIT_SETTINGS;
export type SettingOf<Trait extends TraitName> = (typeof TRAIT_SETTINGS)[Trait][number];

/** One trait: a percentage for each of its settings. */
export type TraitMix<Trait extends TraitName> = Readonly<Record<SettingOf<Trait>, number>>;

/** A whole personality: a mix for each of the five traits. */
export type CitizenTraits = { readonly [Trait in TraitName]: TraitMix<Trait> };

export const TRAIT_NAMES = Object.keys(TRAIT_SETTINGS) as TraitName[];

/** A trait's percentages must add up to 100. Three values each written to one decimal place
    (33.3 / 33.3 / 33.3) can be off by this much together, so that much is let through. */
export const SUM_TOLERANCE = 0.15;

/** The settings of one trait, in order. */
export function settingsOf(trait: TraitName): readonly string[] {
  return TRAIT_SETTINGS[trait];
}

/** A setting's percentage, or undefined when the citizen has none for it. */
export function percentageOf(traits: CitizenTraits, trait: TraitName, setting: string): number | undefined {
  const mix: Readonly<Record<string, number>> = traits[trait];
  return mix[setting];
}

/** Refuses a personality with a missing or negative percentage, or a trait that does not add up to 100.
    Every trait is checked, including the ones no desire uses. */
export function checkTraits(traits: CitizenTraits): void {
  for (const trait of TRAIT_NAMES) {
    let sum = 0;
    for (const setting of settingsOf(trait)) {
      const percentage = percentageOf(traits, trait, setting);
      if (percentage === undefined || !Number.isFinite(percentage)) {
        throw new Error(`${trait}: ${setting} needs a percentage`);
      }
      if (percentage < 0) {
        throw new Error(`${trait}: ${setting} is ${String(percentage)}, and a percentage cannot be negative`);
      }
      sum += percentage;
    }
    if (Math.abs(sum - 100) > SUM_TOLERANCE) {
      throw new Error(`${trait}: its percentages add up to ${String(sum)}, not 100`);
    }
  }
}
