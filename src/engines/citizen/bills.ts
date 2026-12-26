/* A month's money: who earns, who pays for whom, and what is left.

     dependents       pay nothing; the parents they live with pay the child cost for each
     studying         with no living parent, everything is covered
     a couple         pools both salaries after tax and pays all the bills from that; what is left
                      is split in half, and each spends their own share of it on extras
     anyone else      the same, on their own
   Rent is charged once per home. When the salaries do not cover the bills, savings do, each partner
   paying in proportion to what they have. Savings never go below 0: what is missing goes unpaid. */

import type { Citizen } from './citizen';
import { shareHome, type LivingCitizens } from './living-citizens';
import { cents, dollars, splitEvenly } from './money';
import { rentFor, salaryFor, type MonthSettings } from './month-settings';
import { TRAIT_SETTINGS } from './traits';

/** Where one citizen's money went in one month, in dollars. Kept beside the citizens, not on them. */
export interface MoneyRecord {
  citizenId: string;
  income: number;
  tax: number;
  /** What was paid, which may be less than what it cost. The same goes for rent and childCosts. */
  food: number;
  rent: number;
  childCosts: number;
  extras: number;
  /** What the partner put in for them, or less than 0 when they put in more than their half. */
  fromPartner: number;
  inherited: number;
  /** Bills that could not be paid. They are not owed later. */
  unpaid: number;
  /** Income, fromPartner and inherited, less tax, food, rent, childCosts and extras. */
  wealthChange: number;
}

export interface PaidBills {
  /** One for each citizen, by id. */
  records: Map<string, MoneyRecord>;
  /** Everyone living in a home where a bill went unpaid. */
  inUnpaidHomes: Set<Citizen>;
  /** Cents left this month after all bills and before extras, by citizen id: half each for a couple. Below 0 when short. */
  leftOver: Map<string, number>;
}

/** One person, or a couple, with the bills they pay together. Cents. */
interface Payers {
  members: Citizen[];
  dependents: Citizen[];
  rentCost: number;
}

/** Everyone's money for the month: changes their wealth, and says where it went. */
export function payBills(living: LivingCitizens, settings: MonthSettings): PaidBills {
  const bills: PaidBills = { records: new Map(), inUnpaidHomes: new Set(), leftOver: new Map() };
  for (const { id } of living.all) bills.records.set(id, emptyRecord(id));
  for (const payers of everyoneWhoPays(living, settings)) pay(payers, living, settings, bills);
  return bills;
}

function emptyRecord(citizenId: string): MoneyRecord {
  return { citizenId, income: 0, tax: 0, food: 0, rent: 0, childCosts: 0, extras: 0, fromPartner: 0, inherited: 0, unpaid: 0, wealthChange: 0 };
}

function everyoneWhoPays(living: LivingCitizens, settings: MonthSettings): Set<Payers> {
  const payersOf = new Map<string, Payers>();
  const dependents: Citizen[] = [];
  for (const citizen of living.all) {
    if (payersOf.has(citizen.id)) continue;
    if (living.isDependent(citizen)) {
      dependents.push(citizen);
      continue;
    }
    const partner = living.partnerOf(citizen);
    // Everything is covered while they study.
    if (citizen.status === 'studying' && !partner) continue;
    const payers: Payers = { members: partner ? [citizen, partner] : [citizen], dependents: [], rentCost: 0 };
    for (const member of payers.members) payersOf.set(member.id, payers);
  }
  for (const dependent of dependents) payersOf.get(living.payerFor(dependent).id)?.dependents.push(dependent);

  // Usually one lot of payers lives in a home, but grown-up orphans can share one: they split the rent.
  const everyone = new Set(payersOf.values());
  const byHome = new Map<string, Payers[]>();
  for (const payers of everyone) {
    const address = payers.members[0]?.address;
    if (!address) continue;
    const home = `${address.districtId}/${address.buildingId}`;
    const sharing = byHome.get(home);
    if (sharing) sharing.push(payers);
    else byHome.set(home, [payers]);
  }
  for (const sharing of byHome.values()) {
    const rents = splitEvenly(cents(rentFor(sharing[0]?.members[0]?.address ?? null, settings)), sharing.length);
    sharing.forEach((payers, position) => { payers.rentCost = rents[position] ?? 0; });
  }
  return everyone;
}

function pay({ members, dependents, rentCost }: Payers, living: LivingCitizens, settings: MonthSettings, bills: PaidBills): void {
  const people = members.map((citizen) => {
    const income = cents(salaryFor(citizen.job, settings));
    return { citizen, income, tax: Math.round(income * settings.taxPercent / 100), savings: Math.max(0, cents(citizen.wealth)) };
  });
  const foodCost = cents(settings.foodPerMonth) * members.length;
  const childCost = cents(settings.childCostPerMonth) * dependents.length;
  const allCosts = foodCost + rentCost + childCost;
  const salaries = people.reduce((sum, { income, tax }) => sum + income - tax, 0);
  const savings = people.reduce((sum, person) => sum + person.savings, 0);

  // Food first, then rent, then the children, from the salaries and then from savings.
  const available = salaries + savings;
  const food = Math.min(foodCost, available);
  const rent = Math.min(rentCost, available - food);
  const childCosts = Math.min(childCost, available - food - rent);
  const paid = food + rent + childCosts;

  const left = splitEvenly(salaries - allCosts, members.length);
  const fromSavings = splitBySavings(Math.max(0, paid - salaries), people.map((person) => person.savings));
  const half = (amount: number, position: number) => splitEvenly(amount, members.length)[position] ?? 0;

  people.forEach(({ citizen, income, tax }, position) => {
    const leftHere = left[position] ?? 0;
    // Extras come only out of what is left of this month's salaries, never out of savings.
    const extras = salaries > allCosts ? Math.min(leftHere, Math.round(leftHere * extrasPercentOf(citizen, settings) / 100)) : 0;
    const change = salaries > allCosts ? leftHere - extras : -(fromSavings[position] ?? 0);
    const ownPart = income - tax - half(food, position) - half(rent, position) - half(childCosts, position) - extras;
    citizen.wealth = dollars(cents(citizen.wealth) + change);
    bills.leftOver.set(citizen.id, leftHere);
    bills.records.set(citizen.id, {
      citizenId: citizen.id,
      income: dollars(income),
      tax: dollars(tax),
      food: dollars(half(food, position)),
      rent: dollars(half(rent, position)),
      childCosts: dollars(half(childCosts, position)),
      extras: dollars(extras),
      fromPartner: dollars(change - ownPart),
      inherited: 0,
      unpaid: dollars(half(allCosts - paid, position)),
      wealthChange: dollars(change),
    });
  });

  if (paid < allCosts) {
    for (const person of [...members, ...dependents]) bills.inUnpaidHomes.add(person);
    for (const other of living.all) if (members.some((member) => shareHome(member, other))) bills.inUnpaidHomes.add(other);
  }
}

/** Splits what must come out of savings (never more than there is) in proportion to what each has. */
function splitBySavings(amount: number, savings: readonly number[]): number[] {
  const [first = 0, second] = savings;
  if (second === undefined) return [amount];
  if (amount === 0) return [0, 0];
  const fromFirst = Math.min(first, Math.max(amount - second, Math.round(amount * first / (first + second))));
  return [fromFirst, amount - fromFirst];
}

/** The extras share for each money habit, blended by how much of it the citizen has. */
function extrasPercentOf(citizen: Citizen, settings: MonthSettings): number {
  let blended = 0;
  for (const habit of TRAIT_SETTINGS.moneyHabit) blended += citizen.traits.moneyHabit[habit] * settings.extrasPercent[habit];
  return blended / 100;
}
