/* How two citizens are related, worked out from the birth record: who was born to whom.

   The record keeps parents who have died, because the living are still related through them. It is
   read when a child is born, to fill in the siblings and family of everyone the child is related to. */

/** For each citizen born in the city, the ids of their two parents, living or not. */
export type BirthRecord = Record<string, string[]>;

/** Closest first. Half brothers and sisters count as siblings, and so do the relatives through them. */
export type Relation = 'parent' | 'child' | 'sibling' | 'grandparent' | 'grandchild' | 'auntOrUncle' | 'nieceOrNephew' | 'cousin';

/** What `other` is to `one`, or null when they are not close family. */
export function relationOf(one: string, other: string, births: Readonly<BirthRecord>): Relation | null {
  if (one === other) return null;
  const parentsOfOne = births[one] ?? [];
  const parentsOfOther = births[other] ?? [];
  if (parentsOfOne.includes(other)) return 'parent';
  if (parentsOfOther.includes(one)) return 'child';
  if (areSiblings(one, other, births)) return 'sibling';
  if (parentsOfOne.some((parent) => births[parent]?.includes(other))) return 'grandparent';
  if (parentsOfOther.some((parent) => births[parent]?.includes(one))) return 'grandchild';
  if (parentsOfOne.some((parent) => areSiblings(parent, other, births))) return 'auntOrUncle';
  if (parentsOfOther.some((parent) => areSiblings(parent, one, births))) return 'nieceOrNephew';
  if (parentsOfOne.some((parent) => parentsOfOther.some((otherParent) => areSiblings(parent, otherParent, births)))) return 'cousin';
  return null;
}

/** Only the births that can still matter: those of the living, and of their parents. */
export function birthsThatMatter(births: Readonly<BirthRecord>, livingIds: readonly string[]): BirthRecord {
  const kept: BirthRecord = {};
  for (const id of livingIds) {
    for (const relevant of [id, ...births[id] ?? []]) {
      const parents = births[relevant];
      if (parents) kept[relevant] = [...parents];
    }
  }
  return kept;
}

function areSiblings(one: string, other: string, births: Readonly<BirthRecord>): boolean {
  return one !== other && (births[one]?.some((parent) => births[other]?.includes(parent)) ?? false);
}
