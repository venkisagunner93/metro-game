/* Turns a citizen into what the Citizens page shows: words, numbers and bar sizes. Pure functions,
   so they are unit tested. The desires are worked out here from the traits each time: they are
   never stored. */

import type { Citizen, Education, Status } from '../../engines/citizen/citizen';
import { DESIRES, desiresOf, type Desire, type TraitScore } from '../../engines/citizen/desires';
import { settingsOf, TRAIT_NAMES, type TraitName } from '../../engines/citizen/traits';

const TRAIT_LABELS: Readonly<Record<TraitName, string>> = {
  drive: 'Drive',
  moneyHabit: 'Money habit',
  lifestyle: 'Lifestyle',
  politics: 'Politics',
  temperament: 'Temperament',
};

/** Settings whose name in the data is not how it reads. */
const SETTING_LABELS: Readonly<Record<string, string>> = {
  riskTaker: 'risk taker',
  partyAnimal: 'party-animal',
  hotHeaded: 'hot-headed',
};

const STATUS_LABELS: Readonly<Record<Status, string>> = {
  studying: 'Studying',
  lookingForWork: 'Looking for work',
  working: 'Working',
  idle: 'Idle',
};

const EDUCATION_LABELS: Readonly<Record<Education, string>> = {
  none: 'None',
  elementary: 'Elementary school',
  middle: 'Middle school',
  high: 'High school',
  university: 'University',
};

const DESIRE_LABELS: Readonly<Record<Desire, string>> = { study: 'Study', work: 'Work' };

export type Sign = 'positive' | 'negative' | 'zero';

export interface SettingShare {
  label: string;
  percentage: number;
  /** "70%" */
  text: string;
}

export interface TraitView {
  label: string;
  settings: SettingShare[];
}

/** One trait's part in a desire. */
export interface ReasonView {
  trait: string;
  /** The settings pulling towards the desire ("measured"), or "" when there are none. */
  helps: string;
  helpsTotal: string;
  /** How much of the trait helps, 0 to 100: the rest hurts. For the bar. */
  helpsShare: number;
  /** The settings pulling away from it ("content, risk taker"), or "". */
  hurts: string;
  hurtsTotal: string;
  score: string;
  sign: Sign;
}

export interface DesireView {
  label: string;
  /** "−27.5", "+42.5" or "0" */
  value: string;
  sign: Sign;
  /** Where the value sits on a scale from −100 (0) to +100 (100), as a percentage. */
  position: number;
  reasons: ReasonView[];
}

export interface CitizenView {
  id: string;
  name: string;
  age: string;
  status: string;
  /** The status as kept on the citizen, for colouring. */
  statusKey: Status;
  facts: { label: string; value: string }[];
  traits: TraitView[];
  desires: DesireView[];
}

export function citizenView(citizen: Citizen): CitizenView {
  const desires = desiresOf(citizen.traits);
  return {
    id: citizen.id,
    name: citizen.name,
    age: ageText(citizen.ageMonths),
    status: STATUS_LABELS[citizen.status],
    statusKey: citizen.status,
    facts: [
      { label: 'Education', value: EDUCATION_LABELS[citizen.education] },
      { label: 'Home', value: citizen.address ? `${citizen.address.buildingId}, ${citizen.address.districtId}` : 'No home' },
      { label: 'Job', value: citizen.job ? `${citizen.job.roleId} at ${citizen.job.companyId}` : 'None' },
      { label: 'Wealth', value: moneyText(citizen.wealth) },
      { label: 'Health', value: `${numberText(citizen.health)} of 100` },
      { label: 'Experience', value: experienceText(citizen.experience) },
    ],
    traits: TRAIT_NAMES.map((trait) => ({
      label: TRAIT_LABELS[trait],
      settings: settingsOf(trait).map((setting) => {
        const percentage = percentageIn(citizen, trait, setting);
        return { label: settingLabel(setting), percentage, text: `${numberText(percentage)}%` };
      }),
    })),
    desires: DESIRES.map((desire) => ({
      label: DESIRE_LABELS[desire],
      value: signedText(desires[desire].value),
      sign: signOf(desires[desire].value),
      position: (desires[desire].value + 100) / 2,
      reasons: desires[desire].traits.map(reasonView),
    })),
  };
}

/** "14 years", or "14 years, 3 months". */
export function ageText(ageMonths: number): string {
  const years = Math.floor(ageMonths / 12);
  const months = ageMonths % 12;
  const yearsText = `${String(years)} ${years === 1 ? 'year' : 'years'}`;
  return months ? `${yearsText}, ${String(months)} ${months === 1 ? 'month' : 'months'}` : yearsText;
}

/** A number with its sign, and a real minus: "+42.5", "−27.5", "0". */
export function signedText(value: number): string {
  if (value > 0) return `+${numberText(value)}`;
  if (value < 0) return `−${numberText(-value)}`;
  return '0';
}

function signOf(value: number): Sign {
  if (value > 0) return 'positive';
  return value < 0 ? 'negative' : 'zero';
}

function reasonView(traitScore: TraitScore): ReasonView {
  return {
    trait: TRAIT_LABELS[traitScore.trait],
    helps: traitScore.helpingSettings.map(settingLabel).join(', '),
    helpsTotal: numberText(traitScore.helpsTotal),
    helpsShare: traitScore.helpsTotal,
    hurts: traitScore.hurtingSettings.map(settingLabel).join(', '),
    hurtsTotal: numberText(traitScore.hurtsTotal),
    score: signedText(traitScore.score),
    sign: signOf(traitScore.score),
  };
}

function percentageIn(citizen: Citizen, trait: TraitName, setting: string): number {
  const mix: Readonly<Record<string, number>> = citizen.traits[trait];
  return mix[setting] ?? 0;
}

function settingLabel(setting: string): string {
  return SETTING_LABELS[setting] ?? setting;
}

/** At most one decimal place, and none when it is not needed. */
function numberText(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function moneyText(dollars: number): string {
  const amount = Math.abs(Math.round(dollars)).toLocaleString('en-US');
  return dollars < 0 ? `−$${amount}` : `$${amount}`;
}

function experienceText(experience: Readonly<Record<string, number>>): string {
  const entries = Object.entries(experience);
  if (!entries.length) return 'None';
  return entries.map(([profession, months]) => `${profession} ${String(months)} mo`).join(', ');
}
