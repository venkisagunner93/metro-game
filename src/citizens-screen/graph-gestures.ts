/* Mouse, touch and keyboard on the graph, as what they mean: move, zoom, point at and click. */

import type { Place } from './graph-layout';

/** How far a click may be from a dot and still mean it, in pixels. */
const REACH = { mouse: 12, touch: 22 };
/** Moving further than this is not a click any more. */
const CLICK_MOVES = 5;
const KEY_MOVES_BY = 60;
const KEY_ZOOMS_BY = 1.25;
/** The arrow keys move the view, so the graph goes the other way. */
const KEY_MOVES: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [KEY_MOVES_BY, 0],
  ArrowRight: [-KEY_MOVES_BY, 0],
  ArrowUp: [0, KEY_MOVES_BY],
  ArrowDown: [0, -KEY_MOVES_BY],
};
const KEY_ZOOMS: Readonly<Record<string, number>> = { '+': KEY_ZOOMS_BY, '=': KEY_ZOOMS_BY, '-': 1 / KEY_ZOOMS_BY };

export interface GraphGestureActions {
  move(dx: number, dy: number): void;
  /** Around a point of the canvas, or its middle. */
  zoom(factor: number, point?: Place): void;
  /** The mouse is here, or nowhere on the graph. */
  pointAt(point: Place | null, reach: number): void;
  click(point: Place, reach: number): void;
}

export class GraphGestures {
  /** Every finger or button that is down, and where. */
  private readonly pointers = new Map<number, Place>();
  private moved = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly actions: GraphGestureActions) {
    canvas.addEventListener('pointerdown', (event) => { this.press(event); });
    canvas.addEventListener('pointermove', (event) => {
      if (this.pointers.has(event.pointerId)) this.drag(event);
      else if (event.pointerType === 'mouse') actions.pointAt(this.pointOf(event), REACH.mouse);
    });
    canvas.addEventListener('pointerup', (event) => { this.release(event); });
    canvas.addEventListener('pointercancel', (event) => { this.pointers.delete(event.pointerId); });
    canvas.addEventListener('pointerleave', () => { actions.pointAt(null, 0); });
    canvas.addEventListener('wheel', (event) => { this.turnWheel(event); }, { passive: false });
    canvas.addEventListener('keydown', (event) => { this.pressKey(event); });
  }

  private press(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.canvas.setPointerCapture(event.pointerId);
    if (this.pointers.size === 0) this.moved = 0;
    this.pointers.set(event.pointerId, this.pointOf(event));
  }

  private release(event: PointerEvent): void {
    if (!this.pointers.delete(event.pointerId) || this.pointers.size > 0 || this.moved > CLICK_MOVES) return;
    this.actions.click(this.pointOf(event), event.pointerType === 'mouse' ? REACH.mouse : REACH.touch);
  }

  /** One pointer moves the graph. Two zoom it, and move it too. */
  private drag(event: PointerEvent): void {
    const before = [...this.pointers.values()];
    const from = this.pointers.get(event.pointerId);
    const to = this.pointOf(event);
    this.pointers.set(event.pointerId, to);
    this.moved += from ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    if (this.moved <= CLICK_MOVES) return;
    const after = [...this.pointers.values()];
    const [oldMiddle, newMiddle] = [middleOf(before), middleOf(after)];
    this.actions.pointAt(null, 0);
    this.actions.move(newMiddle.x - oldMiddle.x, newMiddle.y - oldMiddle.y);
    if (after.length > 1) this.actions.zoom(spreadOf(after) / spreadOf(before), newMiddle);
  }

  private turnWheel(event: WheelEvent): void {
    event.preventDefault();
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
    // Pinching on a trackpad arrives as a wheel with Ctrl held, in much smaller amounts.
    this.actions.zoom(Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.0015)), this.pointOf(event));
  }

  private pressKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const move = KEY_MOVES[event.key];
    const zoom = KEY_ZOOMS[event.key];
    if (move) this.actions.move(...move);
    else if (zoom !== undefined) this.actions.zoom(zoom);
    else return;
    event.preventDefault();
  }

  private pointOf(event: MouseEvent): Place {
    const { left, top } = this.canvas.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  }
}

function middleOf(points: readonly Place[]): Place {
  const sum = points.reduce((total, { x, y }) => ({ x: total.x + x, y: total.y + y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function spreadOf([one, other]: readonly Place[]): number {
  return one && other ? Math.max(1, Math.hypot(one.x - other.x, one.y - other.y)) : 1;
}
