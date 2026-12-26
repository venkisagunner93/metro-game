/* Turns what is known about the whole city into the words and numbers the Citizens page shows
   beside its graph. Pure functions, so they are unit tested. */

import type { Citizen } from '../../engines/citizen/citizen';
import { percentageOf, settingsOf, type TraitName } from '../../engines/citizen/traits';
import { capitalised, settingLabel, type LabelledValue } from './citizen-view';
import type { LinkNumbers } from './citizen-links';
import type { MonthChanges } from './citizens-history';

/** One line of the table. */
export interface NumberRow {
  label: string;
  now: string;
  /** Empty until a year has been seen, like the change. */
  aYearAgo: string;
  change: string;
}

const NUMBERS: readonly { label: string; name: keyof LinkNumbers; decimals: number; unit?: string }[] = [
  { label: 'Citizens', name: 'citizens', decimals: 0 },
  { label: 'Friend links', name: 'friendLinks', decimals: 0 },
  { label: 'Family links', name: 'familyLinks', decimals: 0 },
  { label: 'Friends each', name: 'friendsEach', decimals: 2 },
  { label: 'In the biggest group', name: 'inBiggestGroupPercent', decimals: 0, unit: '%' },
  { label: 'Alone', name: 'alone', decimals: 0 },
  { label: 'Steps between two citizens', name: 'stepsBetweenTwo', decimals: 2 },
];

export function numberRows(now: LinkNumbers, aYearAgo: LinkNumbers | null): NumberRow[] {
  return NUMBERS.map(({ label, name, decimals, unit = '' }) => {
    const text = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: decimals }) + unit;
    if (!aYearAgo) return { label, now: text(now[name]), aYearAgo: '', change: '' };
    // The difference of the two numbers as shown, so that the line adds up.
    const change = rounded(now[name], decimals) - rounded(aYearAgo[name], decimals);
    const sign = change > 0 ? '+' : change < 0 ? '−' : '';
    return { label, now: text(now[name]), aYearAgo: text(aYearAgo[name]), change: sign + text(Math.abs(change)) };
  });
}

/** What happened last month: names where there are few, a count where there are many. */
export function changeLines({ born, arrived, died, newFriendships, endedFriendships, newCouples }: MonthChanges): LabelledValue[] {
  const names = (list: readonly string[]) => list.length > 0 ? list.join(', ') : 'None';
  return [
    { label: 'Births', value: names(born) },
    { label: 'Newcomers', value: names(arrived) },
    { label: 'Deaths', value: names(died) },
    { label: 'New couples', value: names(newCouples.map((couple) => couple.join(' and '))) },
    { label: 'New friendships', value: String(newFriendships) },
    { label: 'Ended friendships', value: String(endedFriendships) },
  ];
}

/** Which of a trait's three settings is the citizen's biggest: 0, 1 or 2. The first of them when two are equal. */
export function biggestSettingOf(citizen: Citizen, trait: TraitName): number {
  const percentages = settingsOf(trait).map((setting) => percentageOf(citizen.traits, trait, setting) ?? 0);
  return percentages.indexOf(Math.max(...percentages));
}

/** "Risk taker": the names of a trait's settings, in order. */
export function settingNames(trait: TraitName): string[] {
  return settingsOf(trait).map((setting) => capitalised(settingLabel(setting)));
}

function rounded(value: number, decimals: number): number {
  return Math.round(value * 10 ** decimals) / 10 ** decimals;
}
