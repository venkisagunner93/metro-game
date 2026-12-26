/* Which part of the graph is on screen now, and what the view follows: everyone, one citizen, or
   nothing once it has been moved by hand. The maths is in graph-view.ts. */

import type { GraphCity } from './graph-city';
import type { Place } from './graph-layout';
import { CLOSE_UP_SCALE, fitView, isInside, movedBy, toScreen, towards, zoomedAt, type Area, type View } from './graph-view';

/** How much of the way to its goal the view goes in one tick. */
const EASING = 0.16;
/** Moving by hand counts as moving for this long after the last touch. */
const HAND_RESTS_AFTER_MS = 150;

type Goal = { follows: 'everyone' } | { follows: 'citizen'; id: string } | { follows: 'nothing' };

export class GraphCamera {
  view: View = { x: 0, y: 0, scale: 1 };
  private goal: Goal = { follows: 'everyone' };
  private movedByHandAt = -Infinity;

  /** `cover` is the panel that may lie over a part of the canvas. */
  constructor(private readonly canvas: HTMLElement, private readonly cover: HTMLElement) {}

  followEveryone(): void {
    this.goal = { follows: 'everyone' };
  }

  followCitizen(id: string): void {
    this.goal = { follows: 'citizen', id };
  }

  /** Stay where it is, rather than going along with one citizen. */
  letGo(): void {
    if (this.goal.follows === 'citizen') this.goal = { follows: 'nothing' };
  }

  /** Go to a dot that the panel covers. A view of everyone makes room for the panel by itself. */
  uncover(id: string, place: Place): void {
    if (this.goal.follows !== 'everyone' && !isInside(this.onScreen(place), this.area())) this.followCitizen(id);
  }

  moveBy(dx: number, dy: number): void {
    this.setByHand(movedBy(this.view, dx, dy));
  }

  /** Zoom around a point of the canvas, or its middle. */
  zoomBy(factor: number, point?: Place): void {
    const area = this.area();
    this.setByHand(zoomedAt(this.view, factor, point ?? { x: area.left + area.width / 2, y: area.top + area.height / 2 }, area));
  }

  /** Move towards the goal, or right onto it. True while it is not there yet, or is being moved by hand. */
  advance(city: GraphCity, ticks: number, jumps: boolean, now: number): boolean {
    const goal = this.goalView(city);
    this.view = jumps ? goal : towards(this.view, goal, 1 - (1 - EASING) ** ticks);
    return this.view !== goal || now - this.movedByHandAt < HAND_RESTS_AFTER_MS;
  }

  /** Give the area when asking for many places at once: it is worked out from the page each time. */
  onScreen(place: Place, area = this.area()): Place {
    return toScreen(place, this.view, area);
  }

  /** The canvas without the part the panel covers: at the side, or from the bottom on a narrow screen. */
  area(): Area {
    const canvas = this.canvas.getBoundingClientRect();
    const cover = this.cover.getBoundingClientRect();
    if (cover.width === 0) return { left: 0, top: 0, width: canvas.width, height: canvas.height };
    if (cover.width < canvas.width * 0.9) return { left: 0, top: 0, width: Math.max(1, cover.left - canvas.left), height: canvas.height };
    const top = Math.max(0, -canvas.top);
    return { left: 0, top, width: canvas.width, height: Math.max(1, Math.min(canvas.height, cover.top - canvas.top) - top) };
  }

  private setByHand(view: View): void {
    this.goal = { follows: 'nothing' };
    this.view = view;
    this.movedByHandAt = performance.now();
  }

  private goalView(city: GraphCity): View {
    if (this.goal.follows === 'everyone') return fitView(city.places(), this.area());
    const place = this.goal.follows === 'citizen' ? city.layout.placeOf(this.goal.id) : undefined;
    return place ? { ...place, scale: Math.max(this.view.scale, CLOSE_UP_SCALE) } : this.view;
  }
}
