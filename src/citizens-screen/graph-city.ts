/* What the graph shows: the citizens, the links between them, where each dot is, and what has just
   changed. New dots and links are kept for a moment to light them up, and so are those that are gone,
   to let them fade. No drawing here, so it is unit tested. */

import type { Citizen } from '../engines/citizen/citizen';
import { linkKey, linksBetween, type CitizenPair } from '../game/citizens/citizen-links';
import type { Citizens } from '../game/citizens/citizens';
import { GraphLayout, type Place } from './graph-layout';

/** How long something new is lit up, and something gone takes to fade. */
export const CHANGE_SHOWS_MS = 1_600;

export interface GraphLink extends CitizenPair {
  readonly key: string;
  /** Whether the same two also have a link of the other kind, drawn beside this one. */
  readonly isDouble: boolean;
}

export class GraphCity {
  layout = new GraphLayout();
  citizens: readonly Citizen[] = [];
  links: readonly GraphLink[] = [];
  /** When each new citizen or link appeared, by id or link key. */
  readonly appeared = new Map<string, number>();
  /** Links that are gone, and when they went. */
  readonly ended = new Map<string, { link: GraphLink; at: number }>();
  /** Those who died, when, and where they were. */
  readonly died = new Map<string, { place: Place; at: number }>();
  private seed: number | null = null;
  private monthsLived = 0;

  get isChanging(): boolean {
    return this.appeared.size + this.ended.size + this.died.size > 0;
  }

  /** Take in the citizens as they are now. True when this is another city than before, or the first one. */
  show({ seed, monthsLived, all }: Pick<Citizens, 'seed' | 'monthsLived' | 'all'>, now: number): boolean {
    const isAnother = seed !== this.seed || monthsLived < this.monthsLived;
    this.seed = seed;
    this.monthsLived = monthsLived;
    if (isAnother) this.startOver();
    const links = graphLinks(all);
    const hasChanged = this.compare(all, links, now, isAnother);
    this.citizens = all;
    this.links = links;
    if (hasChanged || isAnother) {
      const parents = parentsByChild(all);
      this.layout.update(all.map(({ id }) => id), links, (id) => parents.get(id) ?? []);
    }
    return isAnother;
  }

  places(): Place[] {
    return this.citizens.flatMap(({ id }) => this.layout.placeOf(id) ?? []);
  }

  forgetOldChanges(now: number): void {
    for (const [key, at] of this.appeared) if (now - at > CHANGE_SHOWS_MS) this.appeared.delete(key);
    for (const gone of [this.ended, this.died]) {
      for (const [key, { at }] of gone) if (now - at > CHANGE_SHOWS_MS) gone.delete(key);
    }
  }

  /** Note what is new and what is gone. In a city seen for the first time, nothing counts as new. */
  private compare(citizens: readonly Citizen[], links: readonly GraphLink[], now: number, isFirst: boolean): boolean {
    const [idsBefore, idsNow] = [this.citizens, citizens].map((list) => new Set(list.map(({ id }) => id))) as [Set<string>, Set<string>];
    const [keysBefore, keysNow] = [this.links, links].map((list) => new Set(list.map(({ key }) => key))) as [Set<string>, Set<string>];
    const added = [...idsNow].filter((id) => !idsBefore.has(id)).concat([...keysNow].filter((key) => !keysBefore.has(key)));
    const died = this.citizens.filter(({ id }) => !idsNow.has(id));
    const ended = this.links.filter(({ key }) => !keysNow.has(key));
    if (!isFirst) for (const key of added) this.appeared.set(key, now);
    for (const link of ended) this.ended.set(link.key, { link, at: now });
    for (const { id } of died) {
      const place = this.layout.placeOf(id);
      if (place) this.died.set(id, { place, at: now });
    }
    return added.length + died.length + ended.length > 0;
  }

  private startOver(): void {
    this.layout = new GraphLayout();
    this.citizens = [];
    this.links = [];
    this.appeared.clear();
    this.ended.clear();
    this.died.clear();
  }
}

function graphLinks(citizens: readonly Citizen[]): GraphLink[] {
  const links = linksBetween(citizens);
  const keys = new Set(links.map(linkKey));
  return links.map((link) => ({
    ...link,
    key: linkKey(link),
    isDouble: keys.has(linkKey({ ...link, kind: link.kind === 'friends' ? 'family' : 'friends' })),
  }));
}

function parentsByChild(citizens: readonly Citizen[]): Map<string, string[]> {
  const parents = new Map<string, string[]>();
  for (const { id, children } of citizens) for (const child of children) parents.set(child, [...parents.get(child) ?? [], id]);
  return parents;
}
