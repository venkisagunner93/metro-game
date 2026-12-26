/* Who is linked to whom, and the numbers that describe all the links together.
   Pure functions, so they are unit tested. They only read the citizens. */

import type { Citizen } from '../../engines/citizen/citizen';

export const LINK_KINDS = ['friends', 'family'] as const;
/** Family here is partners, parents and children, brothers and sisters. */
export type LinkKind = (typeof LINK_KINDS)[number];

/** Two citizens who are friends, or family. A pair who are both have two links. */
export interface CitizenPair {
  readonly kind: LinkKind;
  readonly one: string;
  readonly other: string;
}

/** What the page's table shows about the whole city. */
export interface LinkNumbers {
  citizens: number;
  /** Each friendship counted once. */
  friendLinks: number;
  /** Each pair counted once. */
  familyLinks: number;
  /** The average. */
  friendsEach: number;
  /** % of citizens in the biggest group who can all reach each other through links. 0 when nobody has a link. */
  inBiggestGroupPercent: number;
  /** Citizens with no links at all. */
  alone: number;
  /** The average shortest path between two citizens of the biggest group. 0 when there is no group. */
  stepsBetweenTwo: number;
}

/** Links already worked out. A list of citizens is never changed, only replaced by the next month's. */
const linksKnown = new WeakMap<readonly Citizen[], readonly CitizenPair[]>();

/** Every link between the citizens given, each one once. */
export function linksBetween(citizens: readonly Citizen[]): readonly CitizenPair[] {
  let links = linksKnown.get(citizens);
  if (!links) {
    links = findLinks(citizens);
    linksKnown.set(citizens, links);
  }
  return links;
}

function findLinks(citizens: readonly Citizen[]): CitizenPair[] {
  const living = new Set(citizens.map(({ id }) => id));
  const links = new Map<string, CitizenPair>();
  const add = (kind: LinkKind, id: string, others: readonly string[]) => {
    for (const otherId of others) {
      if (!living.has(otherId) || otherId === id) continue;
      const [one, other] = id < otherId ? [id, otherId] : [otherId, id];
      links.set(linkKey({ kind, one, other }), { kind, one, other });
    }
  };
  for (const { id, friends, partner, children, siblings } of citizens) {
    add('friends', id, friends);
    add('family', id, [...partner === null ? [] : [partner], ...children, ...siblings]);
  }
  return [...links.values()];
}

/** The same text for the same link, whenever it is worked out. */
export function linkKey({ kind, one, other }: CitizenPair): string {
  return `${kind} ${one} ${other}`;
}

export function linkNumbers(citizens: readonly Citizen[]): LinkNumbers {
  const links = linksBetween(citizens);
  const friendLinks = links.filter(({ kind }) => kind === 'friends').length;
  const neighbours = neighboursOf(citizens, links);
  const group = biggestGroup(neighbours);
  return {
    citizens: citizens.length,
    friendLinks,
    familyLinks: links.length - friendLinks,
    friendsEach: citizens.length > 0 ? friendLinks * 2 / citizens.length : 0,
    inBiggestGroupPercent: citizens.length > 0 ? group.length / citizens.length * 100 : 0,
    alone: neighbours.filter((linked) => linked.length === 0).length,
    stepsBetweenTwo: averageSteps(group, neighbours),
  };
}

/** For each citizen, by position in the list, the positions of everyone they have a link to: once each, whatever the kind. */
function neighboursOf(citizens: readonly Citizen[], links: readonly CitizenPair[]): number[][] {
  const positions = new Map(citizens.map(({ id }, position) => [id, position]));
  const neighbours = citizens.map(() => new Set<number>());
  for (const { one, other } of links) {
    const first = positions.get(one);
    const second = positions.get(other);
    if (first === undefined || second === undefined) continue;
    neighbours[first]?.add(second);
    neighbours[second]?.add(first);
  }
  return neighbours.map((linked) => [...linked]);
}

/** The first of the biggest groups. Someone alone is not a group. */
function biggestGroup(neighbours: readonly number[][]): number[] {
  const seen = new Set<number>();
  let biggest: number[] = [];
  neighbours.forEach((linked, position) => {
    if (seen.has(position) || linked.length === 0) return;
    const group = new Set([position]);
    // A Set also visits what is added while it is being walked, so this reaches everyone.
    for (const member of group) for (const next of neighbours[member] ?? []) group.add(next);
    for (const member of group) seen.add(member);
    if (group.size > biggest.length) biggest = [...group];
  });
  return biggest;
}

/** The average shortest path between two of the group, who can all reach each other.

    Everyone starts by reaching only themselves. With each step they also reach all that their
    neighbours reached before it. A pair is as many steps apart as there were steps after which one
    had not reached the other yet, so adding up those pairs, step after step, gives all paths together.
    Who is reached is kept as bits, 32 citizens to a number, which keeps this quick in a big city. */
function averageSteps(group: readonly number[], neighbours: readonly number[][]): number {
  const size = group.length;
  if (size < 2) return 0;
  const places = new Map(group.map((position, place) => [position, place]));
  const linked = group.map((position) => (neighbours[position] ?? []).map((next) => places.get(next) ?? 0));
  const width = Math.ceil(size / 32);
  let reached = new Int32Array(size * width);
  for (let place = 0; place < size; place++) reached[place * width + (place >> 5)] = 1 << (place & 31);

  let steps = 0;
  for (let missing = size * size - bitsIn(reached); missing > 0; missing = size * size - bitsIn(reached)) {
    steps += missing;
    const after = reached.slice();
    linked.forEach((nexts, place) => {
      for (const next of nexts) {
        for (let word = 0; word < width; word++) after[place * width + word] = (after[place * width + word] ?? 0) | (reached[next * width + word] ?? 0);
      }
    });
    reached = after;
  }
  return steps / (size * (size - 1));
}

/** How many bits are set in all the numbers together. */
function bitsIn(numbers: Int32Array): number {
  let count = 0;
  for (const number of numbers) {
    // Adds up neighbouring bits, then pairs, then fours, and then all bytes at once.
    let bits = number - ((number >>> 1) & 0x55555555);
    bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
    count += Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }
  return count;
}
