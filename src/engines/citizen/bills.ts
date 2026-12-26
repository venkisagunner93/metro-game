/* A month's money: who earns, who pays for whom, and what is left.

     dependents       pay nothing; the parents they live with pay the child cost for each
     studying         with no living parent, everything is covered
     a couple         pools both salaries after tax and pays all the bills from that; what is left
                      is split in half, and each spends their own share of it on extras
     anyone else      the same, on their own
   Rent is charged once per home. When the salaries do not cover the bills, savings do, each partner
   paying in proportion to what they have. Savings never go below 0: what is missing goes unpaid,
   except that the children of retired citizens help them out (help-for-parents.ts), before spending
   anything on extras. */

import type { Citizen } from './citizen';
import { helpFromChildren, type ShortOfMoney } from './help-for-parents';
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
  /** What they gave retired parents who had run out of money. */
  toParents: number;
  /** What their children gave them, for the same reason. */
  fromChildren: number;
  /** What the partner put in for them, or less than 0 when they put in more than their half. */
  fromPartner: number;
  inherited: number;
  /** Bills that could not be paid. They are not owed later. */
  unpaid: number;
  /** Income, fromChildren, fromPartner and inherited, less tax, food, rent, childCosts, extras and toParents. */
  wealthChange: number;
}

export interface PaidBills {
  /** One for each citizen, by id. */
  records: Map<string, MoneyRecord>;
  /** Everyone living in a home where a bill went unpaid. */
  inUnpaidHomes: Set<Citizen>;
  /** Cents left this month after all bills and help for parents, and before extras, by citizen id: half each for a couple. Below 0 when short. */
  leftOver: Map<string, number>;
}

/** One person, or a couple, with the bills they pay together. Cents. */
interface Payers {
  members: Citizen[];
  dependents: Citizen[];
  rentCost: number;
}

/** What a month costs them, and what they have to pay it with. Cents. */
interface Budget extends Payers {
  people: { citizen: Citizen; income: number; tax: number; savings: number }[];
  foodCost: number;
  childCost: number;
  allCosts: number;
  /** After tax. */
  salaries: number;
  savings: number;
}

/** Everyone's money for the month: changes their wealth, and says where it went. */
export function payBills(living: LivingCitizens, settings: MonthSettings): PaidBills {
  const bills: PaidBills = { records: new Map(), inUnpaidHomes: new Set(), leftOver: new Map() };
  for (const { id } of living.all) bills.records.set(id, emptyRecord(id));
  const budgets = [...everyoneWhoPays(living, settings)].map((payers) => budgetOf(payers, settings));

  const canSpare = new Map<string, number>();
  const short = new Map<Budget, ShortOfMoney>();
  for (const budget of budgets) {
    const { members, allCosts, salaries, savings } = budget;
    afterOwnBills(budget).forEach((amount, position) => { canSpare.set(members[position]?.id ?? '', amount); });
    const missing = allCosts - salaries - savings;
    if (missing > 0 && members.some(({ status }) => status === 'retired')) short.set(budget, { members, missing });
  }
  const { received, given } = helpFromChildren([...short.values()], canSpare, living);

  for (const budget of budgets) {
    const shortOfMoney = short.get(budget);
    pay(budget, (shortOfMoney && received.get(shortOfMoney)) ?? 0, given, living, settings, bills);
  }
  return bills;
}

function emptyRecord(citizenId: string): MoneyRecord {
  return { citizenId, income: 0, tax: 0, food: 0, rent: 0, childCosts: 0, extras: 0, toParents: 0, fromChildren: 0, fromPartner: 0, inherited: 0, unpaid: 0, wealthChange: 0 };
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

function budgetOf(payers: Payers, settings: MonthSettings): Budget {
  const { members, dependents, rentCost } = payers;
  const people = members.map((citizen) => {
    const income = cents(salaryFor(citizen.job, settings));
    return { citizen, income, tax: Math.round(income * settings.taxPercent / 100), savings: Math.max(0, cents(citizen.wealth)) };
  });
  const foodCost = cents(settings.foodPerMonth) * members.length;
  const childCost = cents(settings.childCostPerMonth) * dependents.length;
  return {
    ...payers,
    people,
    foodCost,
    childCost,
    allCosts: foodCost + rentCost + childCost,
    salaries: people.reduce((sum, { income, tax }) => sum + income - tax, 0),
    savings: people.reduce((sum, person) => sum + person.savings, 0),
  };
}

/** What each of them has once their own bills are paid: savings, and their half of what is left of the salaries. */
function afterOwnBills({ people, allCosts, salaries, savings }: Budget): number[] {
  const left = splitEvenly(Math.max(0, salaries - allCosts), people.length);
  const fromSavings = splitBySavings(Math.min(savings, Math.max(0, allCosts - salaries)), people.map((person) => person.savings));
  return people.map((person, position) => person.savings + (left[position] ?? 0) - (fromSavings[position] ?? 0));
}

/** `help` is what their children give them, and `given` what each citizen gives their own parents. */
function pay(budget: Budget, help: number, given: ReadonlyMap<string, number>, living: LivingCitizens, settings: MonthSettings, bills: PaidBills): void {
  const { members, dependents, people, foodCost, rentCost, childCost, allCosts, salaries, savings } = budget;
  // Food first, then rent, then the children: from the salaries, then from savings, then from their children's help.
  const available = salaries + savings + help;
  const food = Math.min(foodCost, available);
  const rent = Math.min(rentCost, available - food);
  const childCosts = Math.min(childCost, available - food - rent);
  const paid = food + rent + childCosts;

  const left = splitEvenly(salaries - allCosts, members.length);
  const fromSavings = splitBySavings(Math.max(0, paid - help - salaries), people.map((person) => person.savings));
  const half = (amount: number, position: number) => splitEvenly(amount, members.length)[position] ?? 0;

  people.forEach(({ citizen, income, tax }, position) => {
    const toParents = given.get(citizen.id) ?? 0;
    const leftHere = (left[position] ?? 0) - toParents;
    // Extras come only out of what is left of this month's salaries, never out of savings.
    const extras = leftHere > 0 ? Math.min(leftHere, Math.round(leftHere * extrasPercentOf(citizen, settings) / 100)) : 0;
    const change = salaries > allCosts ? leftHere - extras : -(fromSavings[position] ?? 0) - toParents;
    const ownPart = income - tax + half(help, position) - half(food, position) - half(rent, position) - half(childCosts, position) - extras - toParents;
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
      toParents: dollars(toParents),
      fromChildren: dollars(half(help, position)),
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
