/* Turns a citizen, and their last month's money, into what the Citizens page shows: words, numbers
   and bar sizes. Pure functions, so they are unit tested. The desires are worked out here from the traits each time: they are
   never stored. */

import type { MoneyRecord } from '../../engines/citizen/bills';
import type { Citizen, Education, Sex, Status } from '../../engines/citizen/citizen';
import { DESIRES, desiresOf, type Desire } from '../../engines/citizen/desires';
import { PLACEHOLDER_DISTRICT_ID } from '../../engines/citizen/living-citizens';
import { professionOf } from '../../engines/citizen/month';
import type { Relation } from '../../engines/citizen/relatives';
import { settingsOf, TRAIT_NAMES, type TraitName } from '../../engines/citizen/traits';
import type { Citizens } from './citizens';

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

/** What each relative is called, in the order they are listed. Parents and children have lists of their own. */
const RELATION_LABELS: readonly (readonly [Relation, Readonly<Record<Sex, string>>])[] = [
  ['sibling', { female: 'sister', male: 'brother' }],
  ['grandparent', { female: 'grandmother', male: 'grandfather' }],
  ['grandchild', { female: 'granddaughter', male: 'grandson' }],
  ['auntOrUncle', { female: 'aunt', male: 'uncle' }],
  ['nieceOrNephew', { female: 'niece', male: 'nephew' }],
  ['cousin', { female: 'cousin', male: 'cousin' }],
];

const DESIRE_LABELS: Readonly<Record<Desire, string>> = { study: 'Desire to study', work: 'Desire to work' };

/** A name and what it is: "Education", "Middle school". */
export interface LabelledValue {
  label: string;
  value: string;
}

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

/** Another citizen, to go to. */
export interface CitizenLink {
  id: string;
  name: string;
  /** "aunt", in the Family list only. */
  relation?: string;
}

/** What the list shows of each citizen. */
export interface CitizenSummary {
  id: string;
  name: string;
  age: string;
  status: string;
  /** The status as kept on the citizen, for colouring. */
  statusKey: Status;
}

/** Everything about one citizen. */
export interface CitizenView extends CitizenSummary {
  facts: LabelledValue[];
  /** "−27.5", "+42.5" or "0" */
  desires: LabelledValue[];
  /** Where last month's money went, or empty before the first month. */
  lastMonth: LabelledValue[];
  /** Partner, parents, children, friends and other family. */
  related: { label: string; citizens: CitizenLink[] }[];
  traits: TraitView[];
}

export function citizenSummary(citizen: Citizen): CitizenSummary {
  return {
    id: citizen.id,
    name: citizen.name,
    age: ageText(citizen.ageMonths),
    status: STATUS_LABELS[citizen.status],
    statusKey: citizen.status,
  };
}

export function citizenView(citizen: Citizen, citizens: Pick<Citizens, 'find' | 'parentsOf' | 'relationOf' | 'lastMonthOf'>): CitizenView {
  const desires = desiresOf(citizen.traits);
  const lastMonth = citizens.lastMonthOf(citizen.id);
  const linksTo = (ids: readonly string[]): CitizenLink[] => ids.flatMap((id) => {
    const other = citizens.find(id);
    return other ? [{ id, name: other.name }] : [];
  });
  return {
    ...citizenSummary(citizen),
    facts: [
      { label: 'Sex', value: capitalised(citizen.sex) },
      { label: 'Address', value: addressText(citizen.address) },
      { label: 'Profession', value: citizen.job ? capitalised(professionOf(citizen.job)) : 'None' },
      { label: 'Education', value: EDUCATION_LABELS[citizen.education] },
      { label: 'Experience', value: experienceText(citizen.experience) },
      { label: 'Wealth', value: moneyText(citizen.wealth) },
      { label: 'Health', value: `${String(Math.round(citizen.health))} of 100` },
    ],
    desires: DESIRES.map((desire) => ({ label: DESIRE_LABELS[desire], value: signedText(desires[desire].value) })),
    lastMonth: lastMonth ? moneyLines(lastMonth) : [],
    related: [
      { label: 'Partner', citizens: linksTo(citizen.partner === null ? [] : [citizen.partner]) },
      { label: 'Parents', citizens: citizens.parentsOf(citizen.id).map(({ id, name }) => ({ id, name })) },
      { label: 'Children', citizens: linksTo(citizen.children) },
      { label: 'Friends', citizens: linksTo(citizen.friends) },
      { label: 'Family', citizens: familyLinks(citizen, citizens) },
    ],
    traits: TRAIT_NAMES.map((trait) => ({
      label: TRAIT_LABELS[trait],
      settings: settingsOf(trait).map((setting) => {
        const percentage = percentageIn(citizen, trait, setting);
        return { label: settingLabel(setting), percentage, text: `${String(Math.round(percentage))}%` };
      }),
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

/** Siblings first, then the rest of the family, each with what they are to this citizen. */
function familyLinks(citizen: Citizen, citizens: Pick<Citizens, 'find' | 'relationOf'>): CitizenLink[] {
  const relatives = [...citizen.siblings, ...citizen.family].map((id) => ({ other: citizens.find(id), relation: citizens.relationOf(citizen.id, id) }));
  return RELATION_LABELS.flatMap(([wanted, labels]) => relatives.flatMap(({ other, relation }) => (
    other && relation === wanted ? [{ id: other.id, name: other.name, relation: labels[other.sex] }] : []
  )));
}

/** Family money only shows up in a month when there was some. */
function moneyLines(money: MoneyRecord): LabelledValue[] {
  return [
    { label: 'Income', value: moneyText(money.income) },
    { label: 'Tax', value: moneyText(-money.tax) },
    { label: 'Food', value: moneyText(-money.food) },
    { label: 'Rent', value: moneyText(-money.rent) },
    ...whenAny('Child costs', -money.childCosts),
    { label: 'Extras', value: moneyText(-money.extras) },
    ...whenAny('From partner', money.fromPartner),
    ...whenAny('Inherited', money.inherited),
    { label: 'Added to wealth', value: moneyText(money.wealthChange) },
  ];
}

function whenAny(label: string, amount: number): LabelledValue[] {
  return amount === 0 ? [] : [{ label, value: moneyText(amount) }];
}

function addressText(address: Citizen['address']): string {
  if (!address) return 'None';
  const building = capitalised(address.buildingId.replace('-', ' '));
  return address.districtId === PLACEHOLDER_DISTRICT_ID ? building : `${building}, ${address.districtId}`;
}

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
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

/** "$42", "−$900" or "$258.27": cents only when there are some. */
export function moneyText(dollars: number): string {
  const digits = Number.isInteger(dollars) ? 0 : 2;
  const amount = Math.abs(dollars).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return dollars < 0 ? `−$${amount}` : `$${amount}`;
}

function experienceText(experience: Readonly<Record<string, number>>): string {
  const entries = Object.entries(experience);
  if (!entries.length) return 'None';
  return entries.map(([profession, months]) => `${capitalised(profession)}, ${String(months)} ${months === 1 ? 'month' : 'months'}`).join('; ');
}
