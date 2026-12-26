/* Friends and couples: friendships that end, and the people who meet this month.

   In each district, everyone who goes out is paired up at random: under-18s with under-18s, adults
   with adults, and never close family. Two people who meet may become a couple, however different
   they are, or friends, if they are alike. */

import { shuffled, pickOne, type RandomSource } from '../../model/shared/random';
import { happens } from './chance';
import type { Citizen } from './citizen';
import { areCloseFamily, isAged, type LivingCitizens } from './living-citizens';
import type { MonthSettings } from './month-settings';
import { settingsOf, TRAIT_NAMES, percentageOf, type CitizenTraits } from './traits';

/** Younger children do not go out to meet anyone. */
const MEETS_FROM_AGE = 4;
const ADULT_AGE = 18;

/** How alike two people are, 0 to 100: for each trait the smaller percentage of each setting added up, averaged over the traits. */
export function alikePercent(one: CitizenTraits, other: CitizenTraits): number {
  let shared = 0;
  for (const trait of TRAIT_NAMES) {
    for (const setting of settingsOf(trait)) shared += Math.min(percentageOf(one, trait, setting) ?? 0, percentageOf(other, trait, setting) ?? 0);
  }
  return shared / TRAIT_NAMES.length;
}

/** Friendships end when two people are no longer alike enough, or lose touch. */
export function driftApart(living: LivingCitizens, settings: MonthSettings, random: RandomSource): void {
  for (const citizen of living.all) {
    for (const friend of living.living(citizen.friends)) {
      // Each friendship is looked at once, from one side.
      if (friend.id < citizen.id) continue;
      if (alikePercent(citizen.traits, friend.traits) < settings.alikeForFriendsPercent || happens(random, settings.losesTouchPercent)) endFriendship(citizen, friend);
    }
  }
}

export function meet(living: LivingCitizens, settings: MonthSettings, random: RandomSource): void {
  for (const [one, other] of everyoneWhoMeets(living, random)) {
    if (couldBeCouple(one, other, settings) && happens(random, one.sex === other.sex ? settings.coupleChancePercent.sameSex : settings.coupleChancePercent.manAndWoman)) {
      becomeCouple(one, other, living);
    } else {
      maybeBecomeFriends(one, other, settings, random);
    }
  }
  for (const citizen of living.all) {
    const partner = living.partnerOf(citizen);
    if (!partner) continue;
    const friends = living.living(partner.friends).filter((friend) => isAdult(friend) === isAdult(citizen) && !areCloseFamily(citizen, friend));
    if (friends.length > 0) maybeBecomeFriends(citizen, pickOne(random, friends), settings, random);
  }
}

function everyoneWhoMeets(living: LivingCitizens, random: RandomSource): [Citizen, Citizen][] {
  const districts = new Map<string, { adults: Citizen[]; under18s: Citizen[] }>();
  for (const citizen of living.all) {
    if (!citizen.address || citizen.ageMonths < MEETS_FROM_AGE * 12) continue;
    if (!happens(random, citizen.traits.lifestyle.social + citizen.traits.lifestyle.partyAnimal)) continue;
    let out = districts.get(citizen.address.districtId);
    if (!out) {
      out = { adults: [], under18s: [] };
      districts.set(citizen.address.districtId, out);
    }
    (isAdult(citizen) ? out.adults : out.under18s).push(citizen);
  }
  const pairs: [Citizen, Citizen][] = [];
  for (const { adults, under18s } of districts.values()) {
    pairs.push(...pairUp(shuffled(random, under18s)), ...pairUp(shuffled(random, adults)));
  }
  return pairs;
}

/** Each with the next one along who is not close family. Someone may be left over. */
function pairUp(waiting: Citizen[]): [Citizen, Citizen][] {
  const pairs: [Citizen, Citizen][] = [];
  for (let one = waiting.shift(); one; one = waiting.shift()) {
    const next = one;
    const position = waiting.findIndex((candidate) => !areCloseFamily(next, candidate));
    const [other] = position < 0 ? [] : waiting.splice(position, 1);
    if (other) pairs.push([next, other]);
  }
  return pairs;
}

function couldBeCouple(one: Citizen, other: Citizen, settings: MonthSettings): boolean {
  const isFree = (citizen: Citizen) => citizen.partner === null && citizen.status !== 'studying' && isAdult(citizen) && isAged(citizen, settings.coupleAges);
  return isFree(one) && isFree(other) && Math.abs(one.ageMonths - other.ageMonths) <= settings.coupleBiggestAgeGap * 12;
}

/** They share the home one of them has to themselves, or a new one if neither does. Their dependents come along. */
function becomeCouple(one: Citizen, other: Citizen, living: LivingCitizens): void {
  const host = [one, other].find((citizen) => living.hasOwnHome(citizen));
  const home = host?.address ?? living.newHomeFor(one);
  endFriendship(one, other);
  one.partner = other.id;
  other.partner = one.id;
  living.moveTo(one, home);
}

function maybeBecomeFriends(one: Citizen, other: Citizen, settings: MonthSettings, random: RandomSource): void {
  if (one.partner === other.id || one.friends.includes(other.id)) return;
  if (one.friends.length >= settings.mostFriends || other.friends.length >= settings.mostFriends) return;
  const alike = alikePercent(one.traits, other.traits);
  if (alike < settings.alikeForFriendsPercent || !happens(random, alike)) return;
  one.friends.push(other.id);
  other.friends.push(one.id);
}

function endFriendship(one: Citizen, other: Citizen): void {
  one.friends = one.friends.filter((id) => id !== other.id);
  other.friends = other.friends.filter((id) => id !== one.id);
}

function isAdult(citizen: Citizen): boolean {
  return citizen.ageMonths >= ADULT_AGE * 12;
}
