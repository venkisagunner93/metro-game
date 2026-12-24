/* One month in the life of the city's people.

   People need things (water, food, safety, care) and the same people work in the services that
   provide them. A service gives what the smallest of its limits allows: its able workers, and for
   water also the reserve. Whoever a service misses loses health or money; the sick cannot work;
   and so one shortage becomes the next one's cause.

   The mayor runs the public services (water, care, safety) by choosing how many of their posts to
   pay for. Private ones (food shops, the factory) hire and let go by themselves, following their
   customers and orders.

   Each month ends in a report: who got what, and chains from cause to effect. Nothing in here is
   scripted; the chains are read off what happened. */

import type { RandomSource } from '../../model/shared/random';
import { Citizens, type Job } from './citizens';
import { PEOPLE_RULES, type PeopleRules } from './people-rules';

export type PublicService = 'water' | 'care' | 'safety';
export const PUBLIC_SERVICES: readonly PublicService[] = ['water', 'care', 'safety'];

/** What the built city offers this month. */
export interface CitySupply {
  /** How many people the homes hold. */
  homes: number;
  /** The most jobs each public service's buildings have. */
  posts: Record<PublicService, number>;
  /** The most jobs the food shops and the factories have. */
  shopJobs: number;
  factoryJobs: number;
  /** False while the city has no water service at all: then nobody needs water. */
  waterInPlay: boolean;
}

export interface MonthReport {
  month: number;
  people: number;
  sick: number;
  jobless: number;
  cannotAffordFood: number;
  cityMoney: number;
  water: { reached: number; of: number; limit: 'reserve' | 'workers' | null; reserve: number; rain: number; drySpell: boolean };
  food: { bought: number; of: number; couldNotAfford: number; foundItFull: number; staff: number; staffWanted: number };
  safety: { covered: number; of: number; robbed: number };
  care: { asked: number; treated: number; turnedAway: number; idleStaff: number };
  factory: { orders: number; staff: number; staffWanted: number };
  money: { taxes: number; publicWages: number; trucks: number };
  hired: number;
  letGo: Partial<Record<Job, number>>;
  /** Each chain runs from a cause to where it ended up, in plain words. */
  chains: string[][];
}

export class PeopleEngine {
  readonly people = new Citizens();
  /** The share of each public service's posts the mayor pays for, 0 to 1. */
  readonly funding: Record<PublicService, number> = { water: 1, care: 1, safety: 1 };
  /** Water bought from outside each month, and wells drilled. */
  trucks = 0;
  wells = 0;
  cityMoney = 0;
  waterReserve = 0;
  drySpellMonthsLeft = 0;
  /** Factory orders as a share of its jobs; drifts month to month. */
  ordersShare = 0.85;
  private month = 0;
  private wantedStaff: Record<'food' | 'factory', number> | null = null;

  constructor(
    private readonly random: RandomSource,
    private readonly rules: PeopleRules = PEOPLE_RULES,
  ) {}

  isAble(person: number): boolean {
    return this.people.health(person) >= this.rules.sickBelow;
  }

  advanceMonth(supply: CitySupply): MonthReport {
    const { people, rules, random } = this;
    this.month++;
    this.matchPopulation(supply.homes);
    const count = people.count;

    // Staff: public services want the posts the mayor pays for; private ones what they decided last month.
    const wanted: Record<Exclude<Job, 'none'>, number> = {
      water: Math.round(supply.posts.water * this.funding.water),
      care: Math.round(supply.posts.care * this.funding.care),
      safety: Math.round(supply.posts.safety * this.funding.safety),
      food: Math.min(supply.shopJobs, this.wantedStaff?.food ?? Math.ceil(count / rules.eachServes.food)),
      factory: Math.min(supply.factoryJobs, this.wantedStaff?.factory ?? Math.round(supply.factoryJobs * this.ordersShare)),
    };
    const { hired, letGo } = this.matchStaff(wanted);
    const able = this.countAbleStaff();

    // Water. Adds: rain, wells, trucks. Takes: people drinking it. The smaller of reserve and delivery decides.
    let reached = count;
    let waterLimit: 'reserve' | 'workers' | null = null;
    let rain = 0;
    let trucked = 0;
    const drySpell = this.rollDrySpell();
    if (supply.waterInPlay) {
      const rainShare = drySpell
        ? rules.dryRainLowest + random.next() * (rules.dryRainHighest - rules.dryRainLowest)
        : rules.rainLowest + random.next() * (rules.rainHighest - rules.rainLowest);
      rain = Math.round(count * rainShare);
      trucked = this.cityMoney >= this.trucks * rules.truckPrice ? this.trucks : 0;
      const reserveMax = Math.round(count * rules.reservePerPerson);
      this.waterReserve = Math.min(reserveMax, this.waterReserve + rain + this.wells * rules.wellGives + trucked);
      const canDeliver = able.water * rules.eachServes.water;
      reached = Math.min(this.waterReserve, canDeliver, count);
      if (reached < count) waterLimit = this.waterReserve <= canDeliver ? 'reserve' : 'workers';
      this.waterReserve -= reached;
    }
    const gotWater = this.pickSome(this.everyone(), reached);

    // Pay day. City money adds: tax from everyone with a job. Takes: public posts, trucks.
    let employed = 0;
    let publicStaff = 0;
    for (let person = 0; person < count; person++) {
      const job = people.job(person);
      if (job === 'none') continue;
      employed++;
      if (job === 'water' || job === 'care' || job === 'safety') publicStaff++;
      people.setMoney(person, people.money(person) + rules.pay - rules.tax);
    }
    const taxes = employed * rules.tax;
    const publicWages = publicStaff * rules.postCost;
    const truckBill = trucked * rules.truckPrice;
    this.cityMoney += taxes - publicWages - truckBill;

    // Food: everyone who can pay comes; the shops' able staff serve as many as they can.
    const customers: number[] = [];
    for (let person = 0; person < count; person++) if (people.money(person) >= rules.foodPrice) customers.push(person);
    const fed = this.pickSome(customers, able.food * rules.eachServes.food);
    for (const person of fed) people.setMoney(person, people.money(person) - rules.foodPrice);
    const couldNotAfford = count - customers.length;
    const foundItFull = customers.length - fed.size;

    // Health: every need met brings it back up; each one missed costs some.
    const wasSick = new Uint8Array(count);
    for (let person = 0; person < count; person++) wasSick[person] = this.isAble(person) ? 0 : 1;
    let sickFromWater = 0;
    let sickFromFood = 0;
    for (let person = 0; person < count; person++) {
      const missed = (gotWater.has(person) ? 0 : 1) + (fed.has(person) ? 0 : 1);
      const health = people.health(person);
      people.setHealth(person, missed ? health - rules.healthLostPerMiss * missed : Math.min(rules.normalHealth, health + rules.healthRegained));
      if (!this.isAble(person) && !wasSick[person]) {
        if (!gotWater.has(person)) sickFromWater++;
        else sickFromFood++;
      }
    }

    // Safety: people the police cannot cover may be robbed.
    const covered = Math.min(count, able.safety * rules.eachServes.safety);
    let robbed = 0;
    for (const person of this.pickSome(this.everyone(), count - covered)) {
      if (random.next() < rules.robberyChance && people.money(person) > 0) {
        people.setMoney(person, people.money(person) - rules.robberyTakes);
        robbed++;
      }
    }

    // Care: the sick ask; able staff treat as many as they can.
    const asking: number[] = [];
    for (let person = 0; person < count; person++) if (!this.isAble(person)) asking.push(person);
    const canTreat = able.care * rules.eachServes.care;
    const treated = this.pickSome(asking, canTreat);
    for (const person of treated) people.setHealth(person, rules.normalHealth);
    const turnedAway = asking.length - treated.size;
    const idleStaff = Math.max(0, Math.floor((canTreat - asking.length) / rules.eachServes.care));

    // The factory sells outside the city; its orders drift. Both kinds of business then set next month's staff.
    this.ordersShare = Math.max(rules.ordersLowest, Math.min(rules.ordersHighest, this.ordersShare + (random.next() * 2 - 1) * rules.ordersDrift));
    const orders = Math.round(supply.factoryJobs * this.ordersShare);
    const staffNow = this.countStaff();
    const towards = (now: number, needed: number) => now + Math.sign(needed - now) * Math.ceil(Math.abs(needed - now) * rules.hiringStep);
    this.wantedStaff = {
      food: Math.max(0, towards(staffNow.food, Math.ceil(customers.length / rules.eachServes.food))),
      factory: Math.max(0, towards(staffNow.factory, orders)),
    };

    let sick = 0;
    let jobless = 0;
    let cannotAffordFood = 0;
    let sickWorkers = 0;
    for (let person = 0; person < count; person++) {
      const isSick = !this.isAble(person);
      if (isSick) sick++;
      if (people.job(person) === 'none') jobless++;
      else if (isSick) sickWorkers++;
      if (people.money(person) < rules.foodPrice) cannotAffordFood++;
    }

    // The same month again, as chains from cause to effect.
    const publicCut = (letGo.water ?? 0) + (letGo.care ?? 0) + (letGo.safety ?? 0);
    const net = taxes - publicWages - truckBill;
    const chain = (...links: (string | false)[]) => links.filter((link): link is string => Boolean(link));
    const chains = [
      reached < count && chain(drySpell && 'Dry spell', waterLimit === 'reserve' ? 'Water reserve ran out' : 'Too few water workers', `${String(count - reached)} got no water`, sickFromWater ? `${String(sickFromWater)} fell sick` : 'their health is dropping'),
      (couldNotAfford > 0 || hired + publicCut + (letGo.factory ?? 0) + (letGo.food ?? 0) > 0) && jobless > 0
        && chain(!!letGo.factory && `Factory let ${String(letGo.factory)} go`, publicCut > 0 && `You cut ${String(publicCut)} public jobs`, !!letGo.food && `Shops let ${String(letGo.food)} go`, `${String(jobless)} have no job`,
          couldNotAfford > 0 && `${String(couldNotAfford)} can’t afford food`, sickFromFood > 0 ? `${String(sickFromFood)} fell sick` : couldNotAfford > 0 && 'their health is dropping'),
      foundItFull > 0 && chain('Shops have too few workers', `${String(foundItFull)} found them full`, 'their health is dropping'),
      covered < count && chain(`Police cover only ${String(covered)} of ${String(count)}`, robbed ? `${String(robbed)} robbed` : 'nobody robbed this month', robbed > 0 && 'they have less for food'),
      (turnedAway > 0 || sickWorkers > 0) && chain(`${String(asking.length)} sick`, `care can treat ${String(canTreat)}`, turnedAway > 0 && `${String(turnedAway)} turned away, still sick`, sickWorkers > 0 && `${String(sickWorkers)} workers can’t work`),
      net < 0 && chain(`${String(employed)} people pay taxes`, `taxes ${String(taxes)}, public workers cost ${String(publicWages + truckBill)}`, `city loses ${String(-net)} a month`),
    ].filter((links): links is string[] => Array.isArray(links) && links.length > 1);

    return {
      month: this.month, people: count, sick, jobless, cannotAffordFood, cityMoney: this.cityMoney,
      water: { reached, of: count, limit: waterLimit, reserve: this.waterReserve, rain, drySpell },
      food: { bought: fed.size, of: count, couldNotAfford, foundItFull, staff: staffNow.food, staffWanted: this.wantedStaff.food },
      safety: { covered, of: count, robbed },
      care: { asked: asking.length, treated: treated.size, turnedAway, idleStaff },
      factory: { orders, staff: staffNow.factory, staffWanted: this.wantedStaff.factory },
      money: { taxes, publicWages, trucks: truckBill },
      hired, letGo, chains,
    };
  }

  /** People move in while homes have room, and leave when there are too few homes. */
  private matchPopulation(homes: number): void {
    const { people, rules } = this;
    while (people.count < homes) people.add(rules.normalHealth, rules.startingSavings);
    while (people.count > homes) people.remove(Math.floor(this.random.next() * people.count));
  }

  /** Each service lets go or hires until its staff matches what it wants. Only able people without a job are hired. */
  private matchStaff(wanted: Record<Exclude<Job, 'none'>, number>): { hired: number; letGo: Partial<Record<Job, number>> } {
    const { people } = this;
    const staff: Record<Job, number[]> = { none: [], water: [], care: [], safety: [], food: [], factory: [] };
    for (let person = 0; person < people.count; person++) staff[people.job(person)].push(person);
    const letGo: Partial<Record<Job, number>> = {};
    const free = staff.none.filter((person) => this.isAble(person));
    const jobs = Object.keys(wanted) as Exclude<Job, 'none'>[];
    for (const job of jobs) {
      const extra = staff[job].length - wanted[job];
      if (extra <= 0) continue;
      for (const person of this.pickSome(staff[job], extra)) {
        people.setJob(person, 'none');
        if (this.isAble(person)) free.push(person);
      }
      letGo[job] = extra;
    }
    this.shuffle(free);
    let hired = 0;
    for (const job of jobs) {
      for (let open = wanted[job] - staff[job].length; open > 0 && free.length > 0; open--) {
        people.setJob(free.pop() as number, job);
        hired++;
      }
    }
    return { hired, letGo };
  }

  private countStaff(): Record<Job, number> {
    const staff: Record<Job, number> = { none: 0, water: 0, care: 0, safety: 0, food: 0, factory: 0 };
    for (let person = 0; person < this.people.count; person++) staff[this.people.job(person)]++;
    return staff;
  }

  private countAbleStaff(): Record<Job, number> {
    const staff: Record<Job, number> = { none: 0, water: 0, care: 0, safety: 0, food: 0, factory: 0 };
    for (let person = 0; person < this.people.count; person++) if (this.isAble(person)) staff[this.people.job(person)]++;
    return staff;
  }

  private rollDrySpell(): boolean {
    const { rules, random } = this;
    if (this.drySpellMonthsLeft === 0 && random.next() < rules.drySpellChance) {
      this.drySpellMonthsLeft = rules.drySpellShortest + Math.floor(random.next() * (rules.drySpellLongest - rules.drySpellShortest + 1));
    }
    if (this.drySpellMonthsLeft === 0) return false;
    this.drySpellMonthsLeft--;
    return true;
  }

  private everyone(): number[] {
    return Array.from({ length: this.people.count }, (_unused, person) => person);
  }

  private shuffle(list: number[]): void {
    for (let at = list.length - 1; at > 0; at--) {
      const other = Math.floor(this.random.next() * (at + 1));
      const held = list[at] as number;
      list[at] = list[other] as number;
      list[other] = held;
    }
  }

  /** `count` of the list, chosen evenly. */
  private pickSome(list: number[], count: number): Set<number> {
    if (count >= list.length) return new Set(list);
    if (count <= 0) return new Set();
    const pool = [...list];
    this.shuffle(pool);
    return new Set(pool.slice(0, count));
  }
}
