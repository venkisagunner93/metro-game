/* Draws the lines, on a canvas of their own under the dots. They are the slow part of the graph:
   while things move they are drawn at one point a pixel, and at the screen's full sharpness as soon
   as everything rests. */

import { LINK_KINDS } from '../game/citizens/citizen-links';
import { CHANGE_SHOWS_MS, type GraphLink } from './graph-city';
import { inView, linkAt } from './graph-detail';
import { clear, penFor, type GraphColours, type GraphFrame } from './graph-drawing';

/** Lines that are not the open citizen's. */
const FADED = 0.06;
/** Between two lines side by side, in pixels. */
const GAP = 1.4;

export class LinksPainter {
  private readonly pen: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement, private readonly colours: GraphColours) {
    this.pen = penFor(canvas);
  }

  paint(frame: GraphFrame, isMoving: boolean): void {
    const { city, choices: { hiddenKinds, selectedId }, dots, scale, now } = frame;
    const sharpness = window.devicePixelRatio || 1;
    clear(this.pen, isMoving ? Math.min(1, sharpness) : sharpness);
    const width = Math.min(2.5, Math.max(1, scale * 1.3));
    const { clientWidth, clientHeight } = this.pen.canvas;
    const seen = new Map([...dots].map(([id, dot]) => [id, inView(dot, clientWidth, clientHeight)]));
    const isShown = ({ kind }: GraphLink) => !hiddenKinds.has(kind);
    const isOpen = ({ one, other }: GraphLink) => one === selectedId || other === selectedId;

    // Friends first, so that the fewer family lines lie on top.
    for (const kind of LINK_KINDS) {
      const links = city.links.filter((link) => link.kind === kind && isShown(link) && !isOpen(link));
      for (const link of links) {
        const strength = linkAt(scale, kind, seen.get(link.one) ?? 0, seen.get(link.other) ?? 0);
        this.line(link, frame, selectedId === null ? strength : Math.min(FADED, strength), width);
      }
    }
    for (const { link, at } of city.ended.values()) {
      if (isShown(link)) this.line(link, frame, 0.8 * (1 - (now - at) / CHANGE_SHOWS_MS), width);
    }
    for (const link of city.links) {
      const at = city.appeared.get(link.key);
      if (at === undefined || !isShown(link)) continue;
      const left = 1 - (now - at) / CHANGE_SHOWS_MS;
      this.line(link, frame, Math.min(1, left * 1.5), width + 2.5 * left);
    }
    for (const link of city.links) if (isShown(link) && isOpen(link)) this.line(link, frame, 1, width + 0.8);
  }

  /** From one dot to the other. Two who are both friends and family have two lines, side by side. */
  private line({ kind, one, other, isDouble }: GraphLink, { dots, choices }: GraphFrame, strength: number, width: number): void {
    const from = dots.get(one);
    const to = dots.get(other);
    if (!from || !to || strength <= 0) return;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const isBeside = isDouble && choices.hiddenKinds.size === 0;
    const aside = isBeside ? (width + GAP) / 2 * (kind === 'friends' ? 1 : -1) / (Math.hypot(dx, dy) || 1) : 0;
    const { pen } = this;
    pen.strokeStyle = this.colours.links[kind];
    pen.globalAlpha = strength;
    pen.lineWidth = width;
    pen.beginPath();
    pen.moveTo(from.x - dy * aside, from.y + dx * aside);
    pen.lineTo(to.x - dy * aside, to.y + dx * aside);
    pen.stroke();
  }
}
