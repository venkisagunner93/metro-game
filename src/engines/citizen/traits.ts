/* A citizen's personality: five traits, each a mix of three settings.
   The citizen holds a percentage for each setting, and the three percentages of a trait add up to 100.
   Traits change during the game, so nothing worked out from them is ever kept: ask again each time. */

/** Every trait and its three settings, in the order they are always listed. */
export const TRAIT_SETTINGS = {
  drive: ['content', 'measured', 'riskTaker'],
  moneyHabit: ['stingy', 'balanced', 'lavish'],
  lifestyle: ['lazy', 'social', 'partyAnimal'],
  politics: ['left', 'center', 'right'],
  temperament: ['calm', 'anxious', 'hotHeaded'],
} as const;

export type TraitName = keyof typeof TRAIT_SETTINGS;
export type SettingOf<Trait extends TraitName> = (typeof TRAIT_SETTINGS)[Trait][number];

/** One trait: a percentage for each of its settings. */
export type TraitMix<Trait extends TraitName> = Readonly<Record<SettingOf<Trait>, number>>;

/** A whole personality: a mix for each of the five traits. */
export type CitizenTraits = { readonly [Trait in TraitName]: TraitMix<Trait> };

export const TRAIT_NAMES = Object.keys(TRAIT_SETTINGS) as TraitName[];

/** A trait's percentages must add up to 100; this much is let through for rounding. */
export const SUM_TOLERANCE = 0.01;

/** The settings of one trait, in order. */
export function settingsOf(trait: TraitName): readonly string[] {
  return TRAIT_SETTINGS[trait];
}

/** A setting's percentage, or undefined when the citizen has none for it. */
export function percentageOf(traits: CitizenTraits, trait: TraitName, setting: string): number | undefined {
  const mix: Readonly<Record<string, number>> = traits[trait];
  return mix[setting];
}

/** Five traits from any amount for each setting: amounts below 0 become 0, and each trait is scaled to add up to 100. */
export function traitsFrom(amountFor: (trait: TraitName, setting: string) => number): CitizenTraits {
  const traits: Record<string, Record<string, number>> = {};
  for (const trait of TRAIT_NAMES) {
    const settings = settingsOf(trait);
    const amounts = settings.map((setting) => Math.max(0, amountFor(trait, setting)));
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    traits[trait] = Object.fromEntries(settings.map((setting, position) => [setting, total > 0 ? (amounts[position] ?? 0) * (100 / total) : 100 / settings.length]));
  }
  return traits as unknown as CitizenTraits;
}

/** Refuses a personality with a missing or negative percentage, or a trait that does not add up to 100.
    Every trait is checked, including the ones no desire uses. Each message starts with the attribute
    that is wrong, such as "traits.drive"; `attribute` is the name to use for it. */
export function checkTraits(traits: unknown, attribute = 'traits'): asserts traits is CitizenTraits {
  if (!isRecord(traits)) throw new Error(`${attribute}: needs the five traits`);
  for (const trait of TRAIT_NAMES) {
    const mix = traits[trait];
    if (!isRecord(mix)) throw new Error(`${attribute}.${trait}: needs a percentage for each of its settings`);
    let sum = 0;
    for (const setting of settingsOf(trait)) {
      const percentage = mix[setting];
      if (typeof percentage !== 'number' || !Number.isFinite(percentage)) {
        throw new Error(`${attribute}.${trait}: ${setting} needs a percentage`);
      }
      if (percentage < 0) {
        throw new Error(`${attribute}.${trait}: ${setting} is ${String(percentage)}, and a percentage cannot be negative`);
      }
      sum += percentage;
    }
    if (Math.abs(sum - 100) > SUM_TOLERANCE) {
      throw new Error(`${attribute}.${trait}: its percentages add up to ${String(sum)}, not 100`);
    }
  }
}

/** Whether a value is an object with named fields (not null, not a list). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
