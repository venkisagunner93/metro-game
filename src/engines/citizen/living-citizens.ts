/* Everyone alive during one month, and how they belong together: who is family, who depends on
   whom, and who lives where. The month's steps change it as they go. */

import type { Address, Citizen } from './citizen';
import { birthOf, relationOf, type BirthRecord } from './relatives';

/** The one district there is until there are districts. */
export const PLACEHOLDER_DISTRICT_ID = 'placeholder';

/** All that a month starts from, and leaves behind for the next. */
export interface CitizensState {
  /** The city's own number, set once: all chance follows from it. */
  seed: number;
  monthsLived: number;
  /** The number for the next new citizen or home. Only ever goes up, so no id is used twice. */
  nextId: number;
  citizens: Citizen[];
  /** Everyone who has ever lived here, and who was born to whom: kept beside the citizens, because it outlasts them. */
  births: BirthRecord;
}

export class LivingCitizens {
  readonly all: Citizen[];
  private readonly byId: Map<string, Citizen>;
  /** Each child's living parents, from the children lists. */
  private readonly parents = new Map<string, Citizen[]>();
  private births: BirthRecord;
  private nextId: number;

  /** Works on copies: the state given is left as it was. */
  constructor(state: CitizensState) {
    this.all = state.citizens.map(copyOf);
    this.byId = new Map(this.all.map((citizen) => [citizen.id, citizen]));
    for (const parent of this.all) for (const id of parent.children) this.addParent(id, parent);
    this.births = state.births;
    this.nextId = state.nextId;
  }

  find(id: string): Citizen | undefined {
    return this.byId.get(id);
  }

  partnerOf(citizen: Citizen): Citizen | undefined {
    return citizen.partner === null ? undefined : this.byId.get(citizen.partner);
  }

  /** Their living parents. */
  parentsOf(citizen: Citizen): readonly Citizen[] {
    return this.parents.get(citizen.id) ?? [];
  }

  /** Everyone they are linked to: friends, partner, parents, children, brothers and sisters. */
  linkedTo(citizen: Citizen): Citizen[] {
    const partner = this.partnerOf(citizen);
    return [
      ...this.living(citizen.friends), ...partner ? [partner] : [], ...this.parentsOf(citizen),
      ...this.living(citizen.children), ...this.living(citizen.siblings),
    ];
  }

  /** Someone without a job or a partner who has a living parent, at any age until they retire. */
  isDependent(citizen: Citizen): boolean {
    return !citizen.job && citizen.status !== 'retired' && citizen.partner === null && this.parentsOf(citizen).length > 0;
  }

  /** The parent who pays for a dependent. If that parent is a dependent too, it is the parent's parent who pays. */
  payerFor(dependent: Citizen): Citizen {
    const parents = this.parentsOf(dependent);
    const parent = parents.find((candidate) => shareHome(candidate, dependent)) ?? parents[0];
    return parent && this.isDependent(parent) ? this.payerFor(parent) : parent ?? dependent;
  }

  /** Whether they have a home that they share with nobody but their partner and dependents. */
  hasOwnHome(citizen: Citizen): boolean {
    if (!citizen.address) return false;
    const household = this.householdOf(citizen);
    return this.all.every((other) => !shareHome(citizen, other) || household.has(other));
  }

  /** They move, and their partner and dependents with them. */
  moveTo(citizen: Citizen, address: Address | null): void {
    for (const member of this.householdOf(citizen)) member.address = address && { ...address };
  }

  /** A home nobody has lived in, in the same district as this citizen, if one is given. */
  newHomeFor(citizen?: Citizen): Address {
    return { districtId: citizen?.address?.districtId ?? PLACEHOLDER_DISTRICT_ID, buildingId: this.newId('home') };
  }

  newId(kind: 'citizen' | 'home'): string {
    return `${kind}-${String(this.nextId++)}`;
  }

  /** Add a child to the city, and to the lists of everyone they are born into the family of. */
  addNewborn(child: Citizen, parents: readonly Citizen[]): void {
    this.add(child, parents.map((parent) => parent.id));
    for (const other of this.all) {
      const relation = relationOf(child.id, other.id, this.births);
      if (relation) link(child, other, relation === 'sibling' ? 'siblings' : 'family');
    }
    for (const parent of parents) {
      parent.children.push(child.id);
      this.addParent(child.id, parent);
    }
  }

  /** Add someone who moves here, and has nobody in the city. */
  addNewcomer(newcomer: Citizen): void {
    this.add(newcomer, []);
  }

  /** They have a new last name, in the birth record too. */
  changeLastName(citizen: Citizen, lastName: string): void {
    citizen.lastName = lastName;
    const birth = this.births[citizen.id];
    if (birth) this.births = { ...this.births, [citizen.id]: { ...birth, lastName } };
  }

  /** Take someone who died out of the city, and off everyone's lists. */
  remove(dead: Citizen): void {
    this.all.splice(this.all.indexOf(dead), 1);
    this.byId.delete(dead.id);
    for (const list of ['friends', 'siblings', 'family'] as const) {
      for (const other of this.living(dead[list])) other[list] = other[list].filter((id) => id !== dead.id);
    }
    for (const parent of this.parentsOf(dead)) parent.children = parent.children.filter((id) => id !== dead.id);
    this.parents.delete(dead.id);
    for (const child of dead.children) this.parents.set(child, (this.parents.get(child) ?? []).filter((parent) => parent !== dead));
    const partner = this.partnerOf(dead);
    if (partner) partner.partner = null;
  }

  living(ids: readonly string[]): Citizen[] {
    const found: Citizen[] = [];
    for (const id of ids) {
      const citizen = this.byId.get(id);
      if (citizen) found.push(citizen);
    }
    return found;
  }

  /** What the next month starts from. */
  stateAfter(before: CitizensState): CitizensState {
    return { seed: before.seed, monthsLived: before.monthsLived + 1, nextId: this.nextId, citizens: this.all, births: this.births };
  }

  private add(citizen: Citizen, parentIds: readonly string[]): void {
    this.births = { ...this.births, [citizen.id]: birthOf(citizen, parentIds) };
    this.all.push(citizen);
    this.byId.set(citizen.id, citizen);
  }

  private addParent(childId: string, parent: Citizen): void {
    this.parents.set(childId, [...this.parents.get(childId) ?? [], parent]);
  }

  /** The citizen, their partner, and everyone who depends on either. */
  private householdOf(citizen: Citizen): Set<Citizen> {
    const household = new Set<Citizen>([citizen]);
    const partner = this.partnerOf(citizen);
    if (partner) household.add(partner);
    // A Set also visits what is added while it is being walked, so this reaches grandchildren.
    for (const member of household) {
      for (const child of this.living(member.children)) if (this.isDependent(child)) household.add(child);
    }
    return household;
  }
}

/** Anyone from parents, children and siblings out to first cousins. */
export function areCloseFamily(one: Citizen, other: Citizen): boolean {
  return one.siblings.includes(other.id) || one.family.includes(other.id);
}

function link(one: Citizen, other: Citizen, list: 'siblings' | 'family'): void {
  one[list].push(other.id);
  other[list].push(one.id);
}

export function shareHome(one: Citizen, other: Citizen): boolean {
  if (one === other) return true;
  return one.address !== null && other.address !== null
    && one.address.buildingId === other.address.buildingId && one.address.districtId === other.address.districtId;
}

/** Whether their age in whole years is in the range, both ends included. */
export function isAged(citizen: Citizen, ages: { readonly from: number; readonly to: number }): boolean {
  return citizen.ageMonths >= ages.from * 12 && citizen.ageMonths < (ages.to + 1) * 12;
}

/** A copy whose lists can be changed. Traits are shared: they are only ever replaced, never changed in place. */
function copyOf(citizen: Citizen): Citizen {
  return {
    ...citizen,
    address: citizen.address && { ...citizen.address },
    job: citizen.job && { ...citizen.job },
    experience: { ...citizen.experience },
    friends: [...citizen.friends],
    children: [...citizen.children],
    siblings: [...citizen.siblings],
    family: [...citizen.family],
  };
}
