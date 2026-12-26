/* The graph of who is linked to whom: a dot for every citizen and a line for every link. This puts
   its parts together, frame by frame, and only while something is changing:
     graph-city.ts       what it shows, and what has just changed
     graph-layout.ts     where the dots go
     graph-camera.ts     which part is on screen
     graph-gestures.ts   mouse, touch and keyboard
     links-painter.ts, dots-painter.ts   the drawing, with more detail the closer it is */

import { fullName } from '../engines/citizen/citizen';
import type { TraitName } from '../engines/citizen/traits';
import type { LinkKind } from '../game/citizens/citizen-links';
import { ageText } from '../game/citizens/citizen-view';
import type { Citizens } from '../game/citizens/citizens';
import { DotsPainter } from './dots-painter';
import { element } from './elements';
import { GraphCamera } from './graph-camera';
import { GraphCity } from './graph-city';
import { dotRadiusAt } from './graph-detail';
import { coloursFromPage, type GraphChoices, type GraphFrame } from './graph-drawing';
import { GraphGestures } from './graph-gestures';
import type { Place } from './graph-layout';
import { LinksPainter } from './links-painter';
import { Ticks } from './ticks';

/** Time each frame may spend on the first layout. */
const LAYOUT_BUDGET_MS = 8;

export interface GraphActions {
  /** A dot was clicked. */
  open(id: string): void;
  /** An empty part was clicked. */
  clickEmpty(): void;
}

export class CitizensGraph {
  readonly canvas = element('canvas', 'graph-canvas');
  readonly linesCanvas = element('canvas', 'graph-lines');
  readonly tooltip = element('div', 'graph-tooltip');
  private readonly city = new GraphCity();
  private readonly camera: GraphCamera;
  private readonly choices: GraphChoices = { hiddenKinds: new Set(), colourBy: null, selectedId: null };
  private readonly linksPainter: LinksPainter;
  private readonly dotsPainter: DotsPainter;
  private readonly stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly ticks = new Ticks();
  private pointedAt: string | null = null;
  private isFrameAsked = false;
  private areLinesOld = true;

  /** `cover` is the panel that may lie over a part of the graph. */
  constructor(actions: GraphActions, cover: HTMLElement) {
    this.camera = new GraphCamera(this.canvas, cover);
    const colours = coloursFromPage();
    this.linksPainter = new LinksPainter(this.linesCanvas, colours);
    this.dotsPainter = new DotsPainter(this.canvas, colours);
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'application');
    this.canvas.setAttribute('aria-label', 'Graph of who is linked to whom. Arrow keys move it, plus and minus zoom.');
    this.tooltip.hidden = true;
    new GraphGestures(this.canvas, {
      move: (dx, dy) => { this.camera.moveBy(dx, dy); this.wake(); },
      zoom: (factor, point) => { this.camera.zoomBy(factor, point); this.wake(); },
      pointAt: (point, reach) => { this.pointAt(point && this.dotNear(point, reach)); },
      click: (point, reach) => {
        const id = this.dotNear(point, reach);
        if (id === null) actions.clickEmpty();
        else actions.open(id);
      },
    });
    new ResizeObserver(() => { this.wake(); }).observe(this.canvas);
  }

  /** The citizens as they are now. */
  show(citizens: Citizens): void {
    if (this.city.show(citizens, performance.now())) this.camera.followEveryone();
    this.wake();
  }

  setKindShown(kind: LinkKind, isShown: boolean): void {
    if (isShown) this.choices.hiddenKinds.delete(kind);
    else this.choices.hiddenKinds.add(kind);
    this.wake();
  }

  setColourBy(trait: TraitName | null): void {
    this.choices.colourBy = trait;
    this.wake();
  }

  /** Highlight one citizen and their lines, or nobody. Their dot is not left under the panel. */
  select(id: string | null): void {
    this.choices.selectedId = id;
    const place = id === null ? undefined : this.city.layout.placeOf(id);
    if (id !== null && place) this.camera.uncover(id, place);
    else this.camera.letGo();
    this.wake();
  }

  /** Move to this citizen's dot. */
  goTo(id: string): void {
    this.camera.followCitizen(id);
    this.wake();
  }

  /** Everything on screen again. */
  fit(): void {
    this.camera.followEveryone();
    this.wake();
  }

  /** Where a citizen's dot is on the canvas, in pixels. */
  positionOf(id: string): Place | null {
    const place = this.city.layout.placeOf(id);
    return place ? this.camera.onScreen(place) : null;
  }

  /** Draw in the next frame. Pointing at a dot leaves the lines as they are. */
  private wake(areLinesOld = true): void {
    if (areLinesOld) {
      this.areLinesOld = true;
      this.canvas.setAttribute('aria-busy', 'true');
    }
    if (this.isFrameAsked) return;
    this.isFrameAsked = true;
    requestAnimationFrame(() => { this.frame(); });
  }

  private frame(): void {
    this.isFrameAsked = false;
    const now = performance.now();
    const { layout } = this.city;
    const { whole, passed } = this.ticks.since(now);
    const wasArranging = layout.isArrangingFirst;
    if (wasArranging) this.arrange(now);
    else for (let tick = 0; tick < whole; tick++) layout.step();
    this.city.forgetOldChanges(now);
    const isCameraMoving = this.camera.advance(this.city, passed, wasArranging || this.stillness.matches, now);
    const isMoving = isCameraMoving || !layout.isSettled || this.city.isChanging;
    if (!(layout.isArrangingFirst && this.stillness.matches)) this.draw(now, isMoving);
    this.canvas.setAttribute('aria-busy', String(isMoving));
    if (isMoving) this.wake();
    else this.ticks.stop();
  }

  /** The first layout takes as many steps as fit in the frame. After that the dots go at an even pace. */
  private arrange(frameStart: number): void {
    const { layout } = this.city;
    do layout.step(); while (layout.isArrangingFirst && performance.now() - frameStart < LAYOUT_BUDGET_MS);
  }

  private draw(now: number, isMoving: boolean): void {
    const dots = new Map<string, Place>();
    const area = this.camera.area();
    for (const [id, { place }] of this.city.died) dots.set(id, this.camera.onScreen(place, area));
    for (const { id } of this.city.citizens) {
      const place = this.city.layout.placeOf(id);
      if (place) dots.set(id, this.camera.onScreen(place, area));
    }
    const frame: GraphFrame = { city: this.city, choices: this.choices, dots, scale: this.camera.view.scale, now };
    if (isMoving || this.areLinesOld) {
      this.linksPainter.paint(frame, isMoving);
      // Drawn less sharply while moving, so once more at rest.
      this.areLinesOld = isMoving;
    }
    this.dotsPainter.paint(frame);
    this.showTooltip(dots);
  }

  private pointAt(id: string | null): void {
    if (this.pointedAt === id) return;
    this.pointedAt = id;
    this.wake(false);
  }

  /** The nearest dot to a point, if it is within reach. */
  private dotNear(point: Place, reach: number): string | null {
    let nearest: string | null = null;
    let closest = Math.max(reach, dotRadiusAt(this.camera.view.scale));
    for (const { id } of this.city.citizens) {
      const dot = this.positionOf(id);
      const distance = dot ? Math.hypot(dot.x - point.x, dot.y - point.y) : Infinity;
      if (distance > closest) continue;
      closest = distance;
      nearest = id;
    }
    return nearest;
  }

  /** The name and age of the dot pointed at, above it, or below when there is no room. */
  private showTooltip(dots: ReadonlyMap<string, Place>): void {
    const citizen = this.city.citizens.find(({ id }) => id === this.pointedAt);
    const dot = citizen && dots.get(citizen.id);
    this.tooltip.hidden = !dot;
    this.canvas.classList.toggle('is-pointing', dot !== undefined);
    if (!dot) return;
    this.tooltip.replaceChildren(element('b', '', fullName(citizen)), ` ${ageText(citizen.ageMonths)}`);
    const away = dotRadiusAt(this.camera.view.scale) + 8;
    const half = this.tooltip.offsetWidth / 2;
    const x = Math.min(this.canvas.clientWidth - half - 4, Math.max(half + 4, dot.x)) - half;
    const above = dot.y - away - this.tooltip.offsetHeight;
    this.tooltip.style.transform = `translate(${String(Math.round(x))}px, ${String(Math.round(above > 4 ? above : dot.y + away))}px)`;
  }
}
