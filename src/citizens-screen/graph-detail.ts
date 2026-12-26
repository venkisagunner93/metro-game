/* How much of the graph shows at each zoom, like the city on the map: from far away the dots and the
   family groups, closer by the friendships between those in view, and closest of all everyone's name.
   Everything fades in little by little. Pure functions, so they are unit tested. */

import type { LinkKind } from '../game/citizens/citizen-links';
import { DOT_RADIUS, type Place } from './graph-layout';

/** Drawn at `least` up to the first scale, and at `most` from the second one on. */
interface Fade {
  from: number;
  to: number;
  least: number;
  most: number;
}

const LINKS: Readonly<Record<LinkKind, Fade>> = {
  friends: { from: 0.6, to: 1.5, least: 0.07, most: 0.5 },
  family: { from: 0.4, to: 1, least: 0.55, most: 0.9 },
};
const NAMES: Fade = { from: 1.6, to: 2.1, least: 0, most: 1 };
/** What is left of a line that leads out of view. One that only passes through is not drawn. */
const LEADS_OUT: Readonly<Record<LinkKind, number>> = { friends: 0.15, family: 0.5 };
/** Within this many pixels of the edge, a dot is on its way out of view. */
const EDGE = 40;
/** Beyond this scale dots grow more slowly than the room between them, which makes place for names. */
const DOTS_GROW_TO = 1.2;

/** How strongly names are drawn, from 0 (not at all) to 1. */
export function namesAt(scale: number): number {
  return strengthAt(scale, NAMES);
}

/** How strongly a line is drawn, given how far each of its ends is in view. */
export function linkAt(scale: number, kind: LinkKind, oneInView: number, otherInView: number): number {
  const [less, more] = [Math.min(oneInView, otherInView), Math.max(oneInView, otherInView)];
  return strengthAt(scale, LINKS[kind]) * (LEADS_OUT[kind] * more + (1 - LEADS_OUT[kind]) * less);
}

/** From 0, out of view or right at the edge, to 1. */
export function inView({ x, y }: Place, width: number, height: number): number {
  return Math.min(1, Math.max(0, Math.min(x, y, width - x, height - y) / EDGE));
}

/** A dot's size on screen, in pixels. */
export function dotRadiusAt(scale: number): number {
  return DOT_RADIUS * (scale <= DOTS_GROW_TO ? scale : Math.sqrt(scale * DOTS_GROW_TO));
}

function strengthAt(scale: number, { from, to, least, most }: Fade): number {
  return least + (most - least) * Math.min(1, Math.max(0, (scale - from) / (to - from)));
}
