/* Turns a citizen into the words and numbers the People panel shows. Pure functions, so they are
   unit tested. The desires are worked out here from the traits each time: they are never stored. */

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

export interface TraitLine {
  label: string;
  /** "content 10 · measured 20 · risk taker 70" */
  mix: string;
}

export interface DesireView {
  label: string;
  /** "−27.5" or "+42.5" */
  value: string;
  isPositive: boolean;
  /** One line per trait used: "Drive −60: measured helps (20); content, risk taker hurt (80)" */
  reasons: string[];
}

export interface PersonView {
  id: string;
  name: string;
  age: string;
  status: string;
  /** The status as kept on the citizen, for colouring. */
  statusKey: Status;
  facts: { label: string; value: string }[];
  traits: TraitLine[];
  desires: DesireView[];
}

export function personView(citizen: Citizen): PersonView {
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
      { label: 'Health', value: String(citizen.health) },
      { label: 'Experience', value: experienceText(citizen.experience) },
    ],
    traits: TRAIT_NAMES.map((trait) => ({
      label: TRAIT_LABELS[trait],
      mix: settingsOf(trait).map((setting) => `${settingLabel(setting)} ${numberText(percentageIn(citizen, trait, setting))}`).join(' · '),
    })),
    desires: DESIRES.map((desire) => ({
      label: DESIRE_LABELS[desire],
      value: signedText(desires[desire].value),
      isPositive: desires[desire].value > 0,
      reasons: desires[desire].traits.map(reasonText),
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

function reasonText(traitScore: TraitScore): string {
  const sides: string[] = [];
  if (traitScore.helpingSettings.length) sides.push(`${traitScore.helpingSettings.map(settingLabel).join(', ')} ${traitScore.helpingSettings.length === 1 ? 'helps' : 'help'} (${numberText(traitScore.helpsTotal)})`);
  if (traitScore.hurtingSettings.length) sides.push(`${traitScore.hurtingSettings.map(settingLabel).join(', ')} ${traitScore.hurtingSettings.length === 1 ? 'hurts' : 'hurt'} (${numberText(traitScore.hurtsTotal)})`);
  return `${TRAIT_LABELS[traitScore.trait]} ${signedText(traitScore.score)}: ${sides.join('; ')}`;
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
