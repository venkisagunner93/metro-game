/* Where each citizen's dot goes. Dots push each other away, links pull their two ends together, and
   everything is drawn a little to the middle, so linked citizens end up close and nobody drifts off.

   It works in small steps, so the page can do a few of them each frame and never freezes. There is no
   chance in it: the same citizens and links always give the same places. No screen code, so it is
   unit tested. Distances are in the graph's own units, not pixels. */

import type { CitizenPair, LinkKind } from '../game/citizens/citizen-links';

export const DOT_RADIUS = 8;
/** Two dots' centres are never closer than this once the layout has settled. */
export const CLOSEST_DOTS = DOT_RADIUS * 2 + 3;

/** Steps for the first layout, and for a change to one that is already there. */
export const FIRST_LAYOUT_STEPS = 300;
const CHANGE_STEPS = 300;
/** How strongly everything moves at the first step: all out the first time, gently after a change. Just
    strong enough that a new family still finds each other when years go by in one press. */
const FIRST_WARMTH = 1;
const CHANGE_WARMTH = 0.3;
/** After a change no dot moves further than this in one step. */
const GENTLE_MOVE = 1;

const LINK_PULL: Readonly<Record<LinkKind, { length: number; strength: number }>> = {
  friends: { length: 60, strength: 0.12 },
  family: { length: 24, strength: 1.4 },
};
const PUSH = 95;
const PULL_TO_MIDDLE = 0.07;
const SPEED_KEPT = 0.6;
/** Room for each dot at the start, before any forces. */
const STARTING_SPACING = 30;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export interface Place {
  x: number;
  y: number;
}

interface Pull {
  one: number;
  other: number;
  length: number;
  strength: number;
}

export class GraphLayout {
  private ids: string[] = [];
  private positions = new Map<string, number>();
  private x = new Float64Array(0);
  private y = new Float64Array(0);
  private speedX = new Float64Array(0);
  private speedY = new Float64Array(0);
  private pulls: Pull[] = [];
  /** How strongly each dot is drawn to the middle: twice as much for someone alone, whom no link holds. */
  private toMiddle = new Float64Array(0);
  private stepsLeft = 0;
  private stepsPlanned = 1;
  private warmth = 0;
  private isFirst = true;

  get isSettled(): boolean {
    return this.stepsLeft === 0;
  }

  /** Whether this is still the first layout of a city, rather than a change to one already there. */
  get isArrangingFirst(): boolean {
    return this.isFirst && !this.isSettled;
  }

  placeOf(id: string): Place | undefined {
    const position = this.positions.get(id);
    return position === undefined ? undefined : { x: this.x[position] ?? 0, y: this.y[position] ?? 0 };
  }

  /** The citizens and links as they are now. Those already there keep their places, and shift gently from
      there. Someone new appears next to the first of `closeTo` who has a place, or else at the edge. */
  update(ids: readonly string[], links: readonly CitizenPair[], closeTo: (id: string) => readonly string[] = () => []): void {
    const places = ids.map((id) => this.placeOf(id));
    const isFirst = !places.some((place) => place !== undefined);
    const known = new Map(ids.flatMap((id, position) => places[position] ? [[id, places[position]]] : []));
    const edge = Math.max(0, ...places.map((place) => place ? Math.hypot(place.x, place.y) : 0)) + CLOSEST_DOTS;
    ids.forEach((id, position) => {
      if (places[position]) return;
      const near = closeTo(id).map((other) => known.get(other)).find((place) => place !== undefined);
      // Each new one starts in a direction of its own, so that twins do not land on the same spot.
      const angle = position * GOLDEN_ANGLE;
      const distance = near ? CLOSEST_DOTS : !isFirst ? edge : STARTING_SPACING * Math.sqrt((position + 0.5) / Math.PI);
      places[position] = { x: (near?.x ?? 0) + Math.cos(angle) * distance, y: (near?.y ?? 0) + Math.sin(angle) * distance };
      known.set(id, places[position]);
    });

    this.ids = [...ids];
    this.positions = new Map(ids.map((id, position) => [id, position]));
    this.x = Float64Array.from(places, (place) => place?.x ?? 0);
    this.y = Float64Array.from(places, (place) => place?.y ?? 0);
    this.speedX = new Float64Array(ids.length);
    this.speedY = new Float64Array(ids.length);
    this.connect(links);
    this.isFirst = isFirst;
    this.stepsPlanned = isFirst ? FIRST_LAYOUT_STEPS : CHANGE_STEPS;
    this.stepsLeft = ids.length > 0 ? this.stepsPlanned : 0;
    this.warmth = isFirst ? FIRST_WARMTH : CHANGE_WARMTH;
  }

  /** One small step. Does nothing once settled. */
  step(): void {
    if (this.stepsLeft === 0) return;
    const warmth = this.warmth * (this.stepsLeft / this.stepsPlanned) ** 2;
    this.stepsLeft--;
    this.pullLinks(warmth);
    this.pushApart(warmth);
    this.move(warmth);
    this.separate(2);
    // At the end of all the steps, whatever still overlaps is moved apart.
    if (this.stepsLeft === 0) this.separate(200);
  }

  /** Work out how strongly each link pulls, and each dot is drawn to the middle. */
  private connect(links: readonly CitizenPair[]): void {
    const ends = links.flatMap(({ kind, one, other }) => {
      const first = this.positions.get(one);
      const second = this.positions.get(other);
      return first === undefined || second === undefined ? [] : [{ kind, one: first, other: second }];
    });
    const linked = this.ids.map(() => new Set<number>());
    for (const { one, other } of ends) {
      linked[one]?.add(other);
      linked[other]?.add(one);
    }
    this.toMiddle = Float64Array.from(linked, ({ size }) => PULL_TO_MIDDLE * (1 + 1 / (1 + size)));
    this.pulls = ends.map(({ kind, one, other }) => {
      const ofOne = linked[one] ?? new Set();
      const ofOther = linked[other] ?? new Set();
      // Two who know the same citizens belong to one group, and are pulled closer than two who do not.
      let shared = 0;
      for (const id of ofOne) if (ofOther.has(id)) shared++;
      const fewest = Math.min(ofOne.size, ofOther.size);
      const { length, strength } = LINK_PULL[kind];
      return { one, other, length, strength: strength * (1 + shared) / (fewest + 1) };
    });
  }

  private pullLinks(warmth: number): void {
    const { x, y, speedX, speedY } = this;
    for (const { one, other, length, strength } of this.pulls) {
      const dx = at(x, other) - at(x, one);
      const dy = at(y, other) - at(y, one);
      const distance = Math.hypot(dx, dy) || 1;
      const pull = (distance - length) / distance * strength * warmth * 0.5;
      speedX[one] = at(speedX, one) + dx * pull;
      speedY[one] = at(speedY, one) + dy * pull;
      speedX[other] = at(speedX, other) - dx * pull;
      speedY[other] = at(speedY, other) - dy * pull;
    }
  }

  private pushApart(warmth: number): void {
    const { x, y, speedX, speedY } = this;
    const count = x.length;
    const push = PUSH * warmth;
    for (let one = 0; one < count; one++) {
      const oneX = at(x, one);
      const oneY = at(y, one);
      let pushX = 0;
      let pushY = 0;
      for (let other = one + 1; other < count; other++) {
        const dx = oneX - at(x, other);
        const dy = oneY - at(y, other);
        const force = push / (dx * dx + dy * dy + 30);
        pushX += dx * force;
        pushY += dy * force;
        speedX[other] = at(speedX, other) - dx * force;
        speedY[other] = at(speedY, other) - dy * force;
      }
      speedX[one] = at(speedX, one) + pushX;
      speedY[one] = at(speedY, one) + pushY;
    }
  }

  private move(warmth: number): void {
    const { x, y, speedX, speedY, toMiddle } = this;
    for (let dot = 0; dot < x.length; dot++) {
      const towardsX = (at(speedX, dot) - at(x, dot) * at(toMiddle, dot) * warmth) * SPEED_KEPT;
      const towardsY = (at(speedY, dot) - at(y, dot) * at(toMiddle, dot) * warmth) * SPEED_KEPT;
      const speed = Math.hypot(towardsX, towardsY);
      const kept = this.isFirst || speed <= GENTLE_MOVE ? 1 : GENTLE_MOVE / speed;
      speedX[dot] = towardsX * kept;
      speedY[dot] = towardsY * kept;
      x[dot] = at(x, dot) + towardsX * kept;
      y[dot] = at(y, dot) + towardsY * kept;
    }
  }

  /** Move overlapping dots apart, a few rounds at most: it stops as soon as none overlap. */
  private separate(rounds: number): void {
    const { x } = this;
    // From left to right, so that each dot is only compared with the few that are close enough.
    const order = Array.from(x.keys());
    for (let round = 0; round < rounds; round++) {
      order.sort((one, other) => at(x, one) - at(x, other) || one - other);
      let overlaps = 0;
      order.forEach((one, position) => {
        for (let next = position + 1; next < order.length; next++) {
          const other = order[next] ?? 0;
          if (at(x, other) - at(x, one) >= CLOSEST_DOTS) break;
          if (this.moveApart(one, other)) overlaps++;
        }
      });
      if (overlaps === 0) return;
    }
  }

  /** False when the two do not overlap. */
  private moveApart(one: number, other: number): boolean {
    const { x, y } = this;
    const dx = at(x, other) - at(x, one);
    const dy = at(y, other) - at(y, one);
    const distance = Math.hypot(dx, dy);
    if (distance >= CLOSEST_DOTS - 0.01) return false;
    const apart = (CLOSEST_DOTS - distance) / 2;
    const [towardsX, towardsY] = distance > 0 ? [dx / distance, dy / distance] : [1, 0];
    x[one] = at(x, one) - towardsX * apart;
    y[one] = at(y, one) - towardsY * apart;
    x[other] = at(x, other) + towardsX * apart;
    y[other] = at(y, other) + towardsY * apart;
    return true;
  }
}

function at(values: Float64Array, position: number): number {
  return values[position] ?? 0;
}
