/* Friends and couples: friendships that end, and the people who meet this month.

   Citizens who go out mostly meet a link of one of their links, and only sometimes a new face. They
   meet in their own district, under-18s with under-18s and adults with adults, and never close
   family, a friend or their partner. Two who meet may become a couple, however different they are,
   or friends, if they are alike. Two friends who are both out may become a couple too. */

import { shuffled, pickOne, type RandomSource } from '../../model/shared/random';
import { happens } from './chance';
import type { Citizen } from './citizen';
import { takesPartnersName } from './last-names';
import { areCloseFamily, isAged, type LivingCitizens } from './living-citizens';
import type { CoupleChances, MonthSettings } from './month-settings';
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
  const out = shuffled(random, living.all.filter((citizen) => goesOut(citizen, random)));
  for (const [one, other] of everyoneWhoMeets(out, living, settings, random)) {
    if (!maybeBecomeCouple(one, other, settings.coupleChancePercent, living, settings, random)) maybeBecomeFriends(one, other, settings, random);
  }
  friendsBecomeCouples(new Set(out), living, settings, random);
  for (const citizen of living.all) {
    const partner = living.partnerOf(citizen);
    if (!partner) continue;
    const friends = living.living(partner.friends).filter((friend) => isAdult(friend) === isAdult(citizen) && !areCloseFamily(citizen, friend));
    if (friends.length > 0) maybeBecomeFriends(citizen, pickOne(random, friends), settings, random);
  }
}

/** Each pair of friends who are both out has a chance. */
function friendsBecomeCouples(out: ReadonlySet<Citizen>, living: LivingCitizens, settings: MonthSettings, random: RandomSource): void {
  for (const citizen of living.all) {
    if (!out.has(citizen)) continue;
    for (const friend of living.living(citizen.friends)) {
      // Each friendship is looked at once, from one side.
      if (friend.id < citizen.id || !out.has(friend)) continue;
      maybeBecomeCouple(citizen, friend, settings.friendsCoupleChancePercent, living, settings, random);
    }
  }
}

/** Those who are out, in this order, each with at most one other. */
function everyoneWhoMeets(out: readonly Citizen[], living: LivingCitizens, settings: MonthSettings, random: RandomSource): [Citizen, Citizen][] {
  /** Those who have not met anyone yet this month. */
  const waiting = new Set(out);
  const pairs: [Citizen, Citizen][] = [];
  for (const citizen of out) {
    if (!waiting.has(citizen)) continue;
    const linked = living.linkedTo(citizen);
    const meetsNewFace = linked.length === 0 || happens(random, settings.newFaceChancePercent);
    const candidates = meetsNewFace ? waiting : new Set(linked.flatMap((link) => living.linkedTo(link)));
    const others = [...candidates].filter((other) => waiting.has(other) && canMeet(citizen, other));
    if (others.length === 0) continue;
    const other = pickOne(random, others);
    waiting.delete(citizen);
    waiting.delete(other);
    pairs.push([citizen, other]);
  }
  return pairs;
}

function goesOut(citizen: Citizen, random: RandomSource): boolean {
  return citizen.address !== null && citizen.ageMonths >= MEETS_FROM_AGE * 12
    && happens(random, citizen.traits.lifestyle.social + citizen.traits.lifestyle.partyAnimal);
}

/** Whether two citizens who are both out can meet each other. */
function canMeet(one: Citizen, other: Citizen): boolean {
  return one !== other && one.address?.districtId === other.address?.districtId && isAdult(one) === isAdult(other)
    && !areCloseFamily(one, other) && one.partner !== other.id && !one.friends.includes(other.id);
}

/** Whether they became a couple. */
function maybeBecomeCouple(one: Citizen, other: Citizen, chances: CoupleChances, living: LivingCitizens, settings: MonthSettings, random: RandomSource): boolean {
  if (!couldBeCouple(one, other, settings) || !happens(random, one.sex === other.sex ? chances.sameSex : chances.manAndWoman)) return false;
  becomeCouple(one, other, living);
  return true;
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
  for (const [citizen, partner] of [[one, other], [other, one]] as const) {
    if (takesPartnersName(citizen, partner)) living.changeLastName(citizen, partner.lastName);
  }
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
