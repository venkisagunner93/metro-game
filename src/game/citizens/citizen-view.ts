/* Turns a citizen, and their last month's money, into what the Citizens page shows: words, numbers
   and bar sizes. Pure functions, so they are unit tested. The desires are worked out here from the traits each time: they are
   never stored. */

import type { MoneyRecord } from '../../engines/citizen/bills';
import { fullName, type Citizen, type Education, type Sex, type Status } from '../../engines/citizen/citizen';
import { DESIRES, desiresOf, type Desire } from '../../engines/citizen/desires';
import { PLACEHOLDER_DISTRICT_ID } from '../../engines/citizen/living-citizens';
import { listeningOf, SOURCES, togetherPercent, type Source } from '../../engines/citizen/influence';
import { professionOf } from '../../engines/citizen/month';
import type { Relation } from '../../engines/citizen/relatives';
import { percentageOf, settingsOf, TRAIT_NAMES, type TraitName } from '../../engines/citizen/traits';
import { DAYS_PER_MONTH, STARTING_DAY, yearOf } from '../../model/simulation/city-simulation';
import type { Citizens, Relative } from './citizens';

export const TRAIT_LABELS: Readonly<Record<TraitName, string>> = {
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
  retired: 'Retired',
};

const EDUCATION_LABELS: Readonly<Record<Education, string>> = {
  none: 'None',
  elementary: 'Elementary school',
  middle: 'Middle school',
  high: 'High school',
  university: 'University',
};

/** What each other relative is called, in the order they are listed. Parents, siblings and children have lists of their own. */
const FAMILY_LABELS: readonly (readonly [Relation, Readonly<Record<Sex | 'unknown', string>>])[] = [
  ['grandparent', { female: 'grandmother', male: 'grandfather', unknown: 'grandparent' }],
  ['grandchild', { female: 'granddaughter', male: 'grandson', unknown: 'grandchild' }],
  ['auntOrUncle', { female: 'aunt', male: 'uncle', unknown: 'aunt or uncle' }],
  ['nieceOrNephew', { female: 'niece', male: 'nephew', unknown: 'niece or nephew' }],
  ['cousin', { female: 'cousin', male: 'cousin', unknown: 'cousin' }],
];

const SOURCE_LABELS: Readonly<Record<Source, string>> = { partner: 'Partner', family: 'Family', friends: 'Friends', city: 'City' };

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
  /** Since birth: "+4", "−3" or "+0". */
  change: string;
}

export interface TraitView {
  label: string;
  settings: SettingShare[];
}

/** Someone they are linked to. Only the living can be gone to. */
export interface CitizenLink {
  id: string;
  name: string;
  /** "aunt", in the Family list only. */
  relation?: string;
  /** "60%": the time they spend together, for a partner, parent, child or friend. */
  together?: string;
  hasDied?: boolean;
}

/** What the list shows of each citizen. */
export interface CitizenSummary {
  id: string;
  /** First and last. */
  name: string;
  age: string;
  status: string;
  /** The status as kept on the citizen, for colouring. */
  statusKey: Status;
}

/** Everything about one citizen. */
export interface CitizenView extends CitizenSummary {
  /** "born Costa", or null for someone who still has the last name they were born with. */
  born: string | null;
  facts: LabelledValue[];
  /** 0 to 100, in whole numbers. */
  health: number;
  /** "$1,250.40" */
  wealth: string;
  /** "−27.5", "+42.5" or "0" */
  desires: LabelledValue[];
  /** Where last month's money went, or empty before the first month. */
  lastMonth: LabelledValue[];
  /** How much they listen to their partner, family, friends and city. */
  listening: LabelledValue[];
  /** Partner, parents, children, friends, siblings and other family. */
  related: { label: string; citizens: CitizenLink[] }[];
  traits: TraitView[];
}

export function citizenSummary(citizen: Citizen): CitizenSummary {
  return {
    id: citizen.id,
    name: fullName(citizen),
    age: ageText(citizen.ageMonths),
    status: STATUS_LABELS[citizen.status],
    statusKey: citizen.status,
  };
}

/** Whether this text, in small letters, is a part of their name: as it is now, or with their last name at birth. */
export function isNamed(citizen: Citizen, text: string): boolean {
  return [citizen.lastName, citizen.birthLastName].some((lastName) => fullName({ ...citizen, lastName }).toLowerCase().includes(text));
}

export function citizenView(citizen: Citizen, citizens: Pick<Citizens, 'find' | 'relativesOf' | 'lastMonthOf'>): CitizenView {
  const desires = desiresOf(citizen.traits);
  const lastMonth = citizens.lastMonthOf(citizen.id);
  const listening = listeningOf(citizen.traits);
  const together = (other: Citizen) => ({ together: `${String(Math.round(togetherPercent(citizen, other)))}%` });
  const linksTo = (ids: readonly string[]): CitizenLink[] => ids.flatMap((id) => {
    const other = citizens.find(id);
    return other ? [{ id, name: fullName(other), ...together(other) }] : [];
  });
  const relatives = citizens.relativesOf(citizen.id);
  const relativesWho = (relation: Relation, showTogether: boolean): CitizenLink[] => relatives.filter((relative) => relative.relation === relation).map((relative) => {
    const living = showTogether ? citizens.find(relative.id) : undefined;
    return { ...relativeLink(relative), ...living && together(living) };
  });
  return {
    ...citizenSummary(citizen),
    born: citizen.lastName === citizen.birthLastName ? null : `born ${citizen.birthLastName}`,
    facts: [
      { label: 'Sex', value: capitalised(citizen.sex) },
      ...citizen.arrivedMonth === null ? [] : [{ label: 'Arrived', value: `Year ${String(yearOf(STARTING_DAY + citizen.arrivedMonth * DAYS_PER_MONTH))}` }],
      { label: 'Address', value: addressText(citizen.address) },
      { label: 'Profession', value: citizen.job ? capitalised(professionOf(citizen.job)) : 'None' },
      { label: 'Education', value: EDUCATION_LABELS[citizen.education] },
      { label: 'Experience', value: experienceText(citizen.experience) },
    ],
    health: Math.round(citizen.health),
    wealth: moneyText(citizen.wealth),
    desires: DESIRES.map((desire) => ({ label: DESIRE_LABELS[desire], value: signedText(desires[desire].value) })),
    lastMonth: lastMonth ? moneyLines(lastMonth) : [],
    listening: SOURCES.map((source) => ({ label: SOURCE_LABELS[source], value: `${String(Math.round(listening[source]))}%` })),
    related: [
      { label: 'Partner', citizens: linksTo(citizen.partner === null ? [] : [citizen.partner]) },
      { label: 'Parents', citizens: relativesWho('parent', true) },
      { label: 'Children', citizens: relativesWho('child', true) },
      { label: 'Friends', citizens: linksTo(citizen.friends) },
      { label: 'Siblings', citizens: relativesWho('sibling', false) },
      { label: 'Family', citizens: familyLinks(relatives) },
    ],
    traits: TRAIT_NAMES.map((trait) => ({
      label: TRAIT_LABELS[trait],
      settings: settingsOf(trait).map((setting) => {
        const percentage = percentageOf(citizen.traits, trait, setting) ?? 0;
        const change = Math.round(percentage - (percentageOf(citizen.birthTraits, trait, setting) ?? 0));
        return { label: settingLabel(setting), percentage, text: `${String(Math.round(percentage))}%`, change: change < 0 ? `−${String(-change)}` : `+${String(change)}` };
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

/** Everyone who is the same to them comes together: all aunts, then all uncles. */
function familyLinks(relatives: readonly Relative[]): CitizenLink[] {
  return FAMILY_LABELS.flatMap(([relation, labels]) => (['female', 'male', 'unknown'] as const).flatMap((sex) => relatives
    .filter((relative) => relative.relation === relation && (relative.sex ?? 'unknown') === sex)
    .map((relative) => ({ ...relativeLink(relative), relation: labels[sex] }))));
}

function relativeLink({ id, name, hasDied }: Relative): CitizenLink {
  return { id, name: name ?? 'Name not known', ...hasDied && { hasDied } };
}

/** Family money only shows up in a month when there was some. */
function moneyLines(money: MoneyRecord): LabelledValue[] {
  return [
    { label: 'Income', value: moneyText(money.income) },
    { label: 'Tax', value: moneyText(-money.tax) },
    { label: 'Food', value: moneyText(-money.food) },
    { label: 'Rent', value: moneyText(-money.rent) },
    ...whenAny('Child costs', -money.childCosts),
    ...whenAny('To parents', -money.toParents),
    { label: 'Extras', value: moneyText(-money.extras) },
    ...whenAny('From children', money.fromChildren),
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

export function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function settingLabel(setting: string): string {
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
