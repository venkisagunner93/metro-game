/* What part of the graph is on screen: moving, zooming and fitting, as pure maths, so it is unit
   tested. A view says which place of the graph is in the middle of the free area, and how many
   pixels one of the graph's units takes. */

import { DOT_RADIUS, type Place } from './graph-layout';

export interface View extends Place {
  scale: number;
}

/** The part of the canvas that nothing covers, in pixels. */
export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const SMALLEST_SCALE = 0.1;
export const BIGGEST_SCALE = 5;
/** Going to a citizen zooms in to at least this. */
export const CLOSE_UP_SCALE = 1.2;
/** A small city is not blown up beyond this to fill the screen. */
const BIGGEST_FIT_SCALE = 1.4;
/** Pixels kept free around everything. */
const FIT_MARGIN = 20;

export function toScreen(place: Place, view: View, area: Area): Place {
  return {
    x: area.left + area.width / 2 + (place.x - view.x) * view.scale,
    y: area.top + area.height / 2 + (place.y - view.y) * view.scale,
  };
}

export function isInside(point: Place, { left, top, width, height }: Area): boolean {
  return point.x >= left && point.x <= left + width && point.y >= top && point.y <= top + height;
}

/** The view with every place in it. */
export function fitView(places: readonly Place[], area: Area): View {
  if (places.length === 0) return { x: 0, y: 0, scale: 1 };
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { x, y } of places) {
    left = Math.min(left, x - DOT_RADIUS);
    right = Math.max(right, x + DOT_RADIUS);
    top = Math.min(top, y - DOT_RADIUS);
    bottom = Math.max(bottom, y + DOT_RADIUS);
  }
  const scale = Math.min((area.width - FIT_MARGIN * 2) / (right - left), (area.height - FIT_MARGIN * 2) / (bottom - top), BIGGEST_FIT_SCALE);
  return { x: (left + right) / 2, y: (top + bottom) / 2, scale: Math.max(scale, SMALLEST_SCALE) };
}

/** Everything on screen moved by this many pixels. */
export function movedBy(view: View, dx: number, dy: number): View {
  return { ...view, x: view.x - dx / view.scale, y: view.y - dy / view.scale };
}

/** Zoomed by a factor, with the place under this point of the screen staying where it is. */
export function zoomedAt(view: View, factor: number, point: Place, area: Area): View {
  const scale = Math.min(BIGGEST_SCALE, Math.max(SMALLEST_SCALE, view.scale * factor));
  const fromMiddleX = point.x - (area.left + area.width / 2);
  const fromMiddleY = point.y - (area.top + area.height / 2);
  return {
    x: view.x + fromMiddleX / view.scale - fromMiddleX / scale,
    y: view.y + fromMiddleY / view.scale - fromMiddleY / scale,
    scale,
  };
}

/** A part of the way from one view to another. Arrives exactly once the difference cannot be seen. */
export function towards(view: View, goal: View, part: number): View {
  const isThere = Math.hypot(goal.x - view.x, goal.y - view.y) * goal.scale < 0.3 && Math.abs(goal.scale / view.scale - 1) < 0.001;
  if (isThere) return goal;
  return {
    x: view.x + (goal.x - view.x) * part,
    y: view.y + (goal.y - view.y) * part,
    scale: view.scale * (goal.scale / view.scale) ** part,
  };
}
