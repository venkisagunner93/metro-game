/* How citizens are related, worked out from the birth record: who was born to whom.

   Nothing is ever taken out of the record. The living are still related through those who have died,
   and the dead are still remembered by name. It is read when a child is born, to fill in the
   siblings and family of everyone living that the child is related to. */

import type { Citizen, Sex } from './citizen';

export interface Birth {
  /** Null only for someone who died before names were kept in the record. */
  readonly firstName: string | null;
  /** The last one they had, and the one they were born with. */
  readonly lastName: string | null;
  readonly birthLastName: string | null;
  readonly sex: Sex | null;
  /** The ids of the mother and the father, in that order, living or not. Empty for those the city started with, and those who moved here. */
  readonly parents: readonly string[];
}

/** Everyone who has ever lived in the city, by id. */
export type BirthRecord = Readonly<Record<string, Birth>>;

/** What the record keeps of a citizen. */
export function birthOf({ firstName, lastName, birthLastName, sex }: Citizen, parents: readonly string[]): Birth {
  return { firstName, lastName, birthLastName, sex, parents };
}

/** Closest first. Half brothers and sisters count as siblings, and so do the relatives through them. */
export type Relation = 'parent' | 'child' | 'sibling' | 'grandparent' | 'grandchild' | 'auntOrUncle' | 'nieceOrNephew' | 'cousin';

/** What `other` is to `one`, or null when they are not close family. */
export function relationOf(one: string, other: string, births: BirthRecord): Relation | null {
  if (one === other) return null;
  const parentsOfOne = parentsIn(births, one);
  const parentsOfOther = parentsIn(births, other);
  if (parentsOfOne.includes(other)) return 'parent';
  if (parentsOfOther.includes(one)) return 'child';
  if (areSiblings(one, other, births)) return 'sibling';
  if (parentsOfOne.some((parent) => parentsIn(births, parent).includes(other))) return 'grandparent';
  if (parentsOfOther.some((parent) => parentsIn(births, parent).includes(one))) return 'grandchild';
  if (parentsOfOne.some((parent) => areSiblings(parent, other, births))) return 'auntOrUncle';
  if (parentsOfOther.some((parent) => areSiblings(parent, one, births))) return 'nieceOrNephew';
  if (parentsOfOne.some((parent) => parentsOfOther.some((otherParent) => areSiblings(parent, otherParent, births)))) return 'cousin';
  return null;
}

/** Everyone in the record who is close family of this citizen, living or not. */
export function relativesOf(id: string, births: BirthRecord): { id: string; relation: Relation }[] {
  return Object.keys(births).flatMap((other) => {
    const relation = relationOf(id, other, births);
    return relation ? [{ id: other, relation }] : [];
  });
}

function areSiblings(one: string, other: string, births: BirthRecord): boolean {
  if (one === other) return false;
  const parentsOfOther = parentsIn(births, other);
  return parentsIn(births, one).some((parent) => parentsOfOther.includes(parent));
}

function parentsIn(births: BirthRecord, id: string): readonly string[] {
  return births[id]?.parents ?? [];
}
