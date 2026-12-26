/* Draws the dots, and close up the names under them. */

import { fullName, type Citizen } from '../engines/citizen/citizen';
import { biggestSettingOf } from '../game/citizens/city-view';
import { CHANGE_SHOWS_MS } from './graph-city';
import { dotRadiusAt, namesAt } from './graph-detail';
import { clear, penFor, type GraphColours, type GraphFrame } from './graph-drawing';

/** Dots with no link to the open citizen. */
const FADED = 0.22;
const NAME_FONT = "600 13px 'Public Sans', system-ui, sans-serif";

export class DotsPainter {
  private readonly pen: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement, private readonly colours: GraphColours) {
    this.pen = penFor(canvas);
  }

  paint(frame: GraphFrame): void {
    const { city, choices: { selectedId }, scale, now } = frame;
    const { pen, colours } = this;
    clear(pen, window.devicePixelRatio || 1);
    const radius = dotRadiusAt(scale);
    const near = linkedToOpen(frame);
    const strengthOf = ({ id }: Citizen) => near === null || near.has(id) ? 1 : FADED;

    for (const [id, { at }] of city.died) this.dot(frame, id, radius, colours.dot, 1 - (now - at) / CHANGE_SHOWS_MS);
    for (const citizen of city.citizens) {
      // The page's colour first, so that no line shows through a faded dot.
      this.dot(frame, citizen.id, radius + 1, colours.page, 1);
      this.dot(frame, citizen.id, radius, this.colourOf(citizen, frame), strengthOf(citizen));
    }
    for (const [id, at] of city.appeared) {
      const left = Math.max(0, 1 - (now - at) / CHANGE_SHOWS_MS);
      this.ring(frame, id, radius + 4 + 10 * (1 - left), left);
    }
    if (selectedId !== null) this.ring(frame, selectedId, radius + 4, 1);

    const names = namesAt(scale);
    if (names > 0) for (const citizen of city.citizens) this.name(frame, citizen, radius, names * strengthOf(citizen));
  }

  private colourOf(citizen: Citizen, { choices: { colourBy } }: GraphFrame): string {
    return (colourBy && this.colours.settings[biggestSettingOf(citizen, colourBy)]) ?? this.colours.dot;
  }

  private dot({ dots }: GraphFrame, id: string, size: number, colour: string, strength: number): void {
    const place = dots.get(id);
    if (!place) return;
    this.pen.globalAlpha = Math.max(0, strength);
    this.pen.fillStyle = colour;
    this.pen.beginPath();
    this.pen.arc(place.x, place.y, size, 0, Math.PI * 2);
    this.pen.fill();
  }

  private ring({ dots }: GraphFrame, id: string, size: number, strength: number): void {
    const place = dots.get(id);
    if (!place) return;
    this.pen.globalAlpha = strength;
    this.pen.strokeStyle = this.colours.text;
    this.pen.lineWidth = 2.5;
    this.pen.beginPath();
    this.pen.arc(place.x, place.y, size, 0, Math.PI * 2);
    this.pen.stroke();
  }

  private name({ dots }: GraphFrame, citizen: Citizen, radius: number, strength: number): void {
    const place = dots.get(citizen.id);
    if (!place) return;
    const { pen, colours } = this;
    pen.globalAlpha = strength;
    pen.font = NAME_FONT;
    pen.textAlign = 'center';
    pen.textBaseline = 'top';
    pen.lineJoin = 'round';
    pen.lineWidth = 3;
    pen.strokeStyle = colours.page;
    pen.fillStyle = colours.text;
    pen.strokeText(fullName(citizen), place.x, place.y + radius + 3);
    pen.fillText(fullName(citizen), place.x, place.y + radius + 3);
  }
}

/** The open citizen and everyone a line shown leads to, or null when nobody is open. */
function linkedToOpen({ city, choices: { selectedId, hiddenKinds } }: GraphFrame): Set<string> | null {
  if (selectedId === null) return null;
  const near = new Set([selectedId]);
  for (const { kind, one, other } of city.links) {
    if (hiddenKinds.has(kind)) continue;
    if (one === selectedId) near.add(other);
    if (other === selectedId) near.add(one);
  }
  return near;
}
