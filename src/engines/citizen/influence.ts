/* Influence: once a month, every setting of every citizen's traits moves a little towards the people
   they are linked to, and a little back to the traits they were born with.

     how much they listen   to each source (partner, family, friends, city), from their own traits:
                            the percentages of the settings listed for it in listening.json,
                            averaged over the five traits. The four add up to 100
     time together          with each person: all of it in the same home, and otherwise one's
                            social and party-animal percentages times the other's
     the pull of a source   (their % - mine) x time together, averaged over everyone in it, times
                            how much the citizen listens to it
     the pull of birth      (birth % - mine) x its strength

   Family here means living parents and children. The city pulls nobody yet. The share of a source
   with nobody in it goes unused. Nothing here is chance. */

import type { Citizen } from './citizen';
import { shareHome, type LivingCitizens } from './living-citizens';
import listeningFile from './listening.json';
import type { MonthSettings } from './month-settings';
import { percentageOf, settingsOf, traitsFrom, TRAIT_NAMES, type CitizenTraits } from './traits';

export const SOURCES = ['partner', 'family', 'friends', 'city'] as const;
export type Source = (typeof SOURCES)[number];

/** The settings that make someone listen to each source. */
const LISTENING: Readonly<Record<Source, readonly string[]>> = listeningFile;

/** Every setting of every trait in one line, so that a personality can be handled as a plain list of percentages. */
const ALL_SETTINGS = TRAIT_NAMES.flatMap((trait) => settingsOf(trait).map((setting) => ({ trait, setting })));
const POSITION_OF: ReadonlyMap<string, number> = new Map(ALL_SETTINGS.map(({ setting }, position) => [setting, position]));

/** How much someone listens to each source, in percent. */
export function listeningOf(traits: CitizenTraits): Record<Source, number> {
  return listeningFrom(percentagesOf(traits));
}

function listeningFrom(percentages: readonly number[]): Record<Source, number> {
  const share = (source: Source) => {
    let sum = 0;
    for (const setting of LISTENING[source]) sum += percentages[POSITION_OF.get(setting) ?? -1] ?? 0;
    return sum / TRAIT_NAMES.length;
  };
  return { partner: share('partner'), family: share('family'), friends: share('friends'), city: share('city') };
}

function percentagesOf(traits: CitizenTraits): number[] {
  return ALL_SETTINGS.map(({ trait, setting }) => percentageOf(traits, trait, setting) ?? 0);
}

/** How much time two linked people spend together, in percent. */
export function togetherPercent(one: Citizen, other: Citizen): number {
  return shareHome(one, other) ? 100 : goesOutPercent(one) * goesOutPercent(other) / 100;
}

/** Everyone's traits move at once, each worked out from everyone's traits as they were before. */
export function influence(living: LivingCitizens, settings: MonthSettings): void {
  const before = new Map(living.all.map((citizen) => [citizen.id, percentagesOf(citizen.traits)]));
  const changed = living.all.map((citizen) => traitsAfter(citizen, before, living, settings));
  living.all.forEach((citizen, position) => { citizen.traits = changed[position] ?? citizen.traits; });
}

function traitsAfter(citizen: Citizen, before: ReadonlyMap<string, readonly number[]>, living: LivingCitizens, settings: MonthSettings): CitizenTraits {
  const mine = before.get(citizen.id) ?? [];
  const listening = listeningFrom(mine);
  const partner = living.partnerOf(citizen);
  const sources: readonly (readonly [Source, readonly Citizen[]])[] = [
    ['partner', partner ? [partner] : []],
    ['family', [...living.parentsOf(citizen), ...living.living(citizen.children)]],
    ['friends', living.living(citizen.friends)],
  ];
  // Each person's part of the whole pull: what they are listened to, shared out over their source.
  const pulls = sources.flatMap(([source, others]) => others.map((other) => ({
    percentages: before.get(other.id) ?? [],
    weight: listening[source] / 100 / others.length * togetherPercent(citizen, other) / 100,
    id: other.id,
  })));
  // Added up in an order of their own, so the order of the citizens makes no difference, not even in rounding.
  pulls.sort((one, other) => (one.id < other.id ? -1 : 1));

  const speed = settings.influenceSpeedPercent / 100;
  return traitsFrom((trait, setting) => {
    const position = POSITION_OF.get(setting) ?? -1;
    const now = mine[position] ?? 0;
    let pull = ((percentageOf(citizen.birthTraits, trait, setting) ?? 0) - now) * settings.birthPullStrength;
    for (const { percentages, weight } of pulls) pull += ((percentages[position] ?? 0) - now) * weight;
    return now + speed * pull;
  });
}

function goesOutPercent({ traits }: Citizen): number {
  return traits.lifestyle.social + traits.lifestyle.partyAnimal;
}
