/* What the graph's two painters share: the colours, what is chosen on the page, and their canvases. */

import type { TraitName } from '../engines/citizen/traits';
import type { LinkKind } from '../game/citizens/citizen-links';
import type { GraphCity } from './graph-city';
import type { Place } from './graph-layout';

/** What is chosen on the page. */
export interface GraphChoices {
  hiddenKinds: Set<LinkKind>;
  colourBy: TraitName | null;
  selectedId: string | null;
}

/** All that a painter needs for one frame. */
export interface GraphFrame {
  city: GraphCity;
  choices: Readonly<GraphChoices>;
  /** Where each dot is on the canvas, those who just died included. */
  dots: ReadonlyMap<string, Place>;
  scale: number;
  now: number;
}

export interface GraphColours {
  page: string;
  dot: string;
  text: string;
  links: Readonly<Record<LinkKind, string>>;
  settings: readonly string[];
}

/** The same colours as the legend, from styles/citizens.css. */
export function coloursFromPage(): GraphColours {
  const styles = getComputedStyle(document.documentElement);
  const colour = (name: string) => styles.getPropertyValue(name).trim();
  return {
    page: colour('--page'),
    dot: colour('--dot'),
    text: colour('--text'),
    links: { friends: colour('--link-friends'), family: colour('--link-family') },
    settings: [colour('--share-1'), colour('--share-2'), colour('--share-3')],
  };
}

export function penFor(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  // Asking for this makes the processor draw it. It takes thousands of thin lines in its stride on
  // any computer, where some graphics chips do not.
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) throw new Error('This browser cannot draw the graph');
  return pen;
}

/** An empty canvas of the right size, measured in the page's pixels. */
export function clear(pen: CanvasRenderingContext2D, sharpness: number): void {
  const { canvas } = pen;
  const width = Math.round(canvas.clientWidth * sharpness);
  const height = Math.round(canvas.clientHeight * sharpness);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  pen.setTransform(sharpness, 0, 0, sharpness, 0, 0);
  pen.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
}
