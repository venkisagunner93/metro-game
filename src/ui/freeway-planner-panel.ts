/* The freeway planner: a full-map overlay for sketching routes the city will build. */

import { CITY_ORIGIN, CITY_SIZE } from '../config';
import type { FreewayPlanBook, PlannedRoute } from '../game/freeway-planning/freeway-plan-book';
import type { GameSession } from '../game/game-session';
import { PlannerViewport } from '../game/freeway-planning/planner-viewport';
import type { CityModel } from '../model/city/city-model';
import { FreewayDraft, type ExitMark, type LargeRoadKind, type PlannerPoint } from '../model/freeways/freeway-draft';

/** The mini-map is drawn at most this many pixels across, however much of the map is in view. */
const MINI_MAP_PIXELS = 384;
/** Each wheel notch or zoom button press changes the view by this factor. */
const ZOOM_STEP = 1.5;

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function svgElement<Tag extends keyof SVGElementTagNameMap>(tag: Tag, attributes: Record<string, string>): SVGElementTagNameMap[Tag] {
  const created = document.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  return created;
}

function htmlElement<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string): HTMLElementTagNameMap[Tag] {
  const created = document.createElement(tag);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

const pathThrough = (points: readonly PlannerPoint[]) => (points.length ? `M${points.map(([column, row]) => `${column.toFixed(2)} ${row.toFixed(2)}`).join('L')}` : '');
const dotsAt = (centres: readonly PlannerPoint[], radius: number) =>
  centres.map(([column, row]) => `M${(column - radius).toFixed(2)} ${row.toFixed(2)}a${String(radius)} ${String(radius)} 0 1 0 ${String(2 * radius)} 0a${String(radius)} ${String(radius)} 0 1 0 ${String(-2 * radius)} 0`).join('');
const routeLength = (points: readonly PlannerPoint[]) => Math.round(points.reduce((total, point, position) => {
  const previous = points[position - 1];
  return previous ? total + Math.hypot(point[0] - previous[0], point[1] - previous[1]) : total;
}, 0));

/** Mini-map colours by block kind. */
const MINI_MAP_COLORS: Readonly<Record<string, string>> = {
  road: '#5d626b', R: '#8fc47a', C: '#6f9fd6', I: '#d6b46e', park: '#5fae52', grass: '#6E8C5F', elevated: '#d9d3c4',
};
const BUILT_LOT_COLORS: Readonly<Record<string, string>> = { R: '#6aa356', C: '#4f7fbf', I: '#bf9a4f' };

export class FreewayPlannerPanel {
  private readonly overlay: HTMLElement;
  private readonly map: SVGSVGElement;
  private readonly cityImage: SVGImageElement;
  private readonly paths: Record<'plans' | 'planDashes' | 'draft' | 'previewOk' | 'previewBad' | 'dots' | 'exitFits' | 'exitNoFit', SVGPathElement>;
  private readonly draftBox: HTMLElement;
  private readonly draftMessage: HTMLElement;
  private readonly finishButton: HTMLButtonElement;
  private readonly routeList: HTMLElement;
  private readonly emptyMessage: HTMLElement;
  private draft = new FreewayDraft(null);
  private cursor: PlannerPoint | null = null;
  private viewport = new PlannerViewport(CITY_ORIGIN + CITY_SIZE / 2, CITY_ORIGIN + CITY_SIZE / 2);
  private readonly grid: SVGPathElement;
  private readonly cityOutline: SVGRectElement;
  private readonly cityLabel: SVGTextElement;
  private panFrom: { x: number; y: number } | null = null;
  private miniMapPending = false;

  constructor(
    stage: HTMLElement,
    private readonly model: CityModel,
    private readonly planBook: FreewayPlanBook,
    session: GameSession,
    /** Called as the planner opens, e.g. to cancel a road being drawn on the map. */
    private readonly onOpen: () => void,
    /** The block the camera is looking at: the planner opens centred there. */
    private readonly cameraFocus: () => PlannerPoint = () => [CITY_ORIGIN + CITY_SIZE / 2, CITY_ORIGIN + CITY_SIZE / 2],
  ) {
    this.overlay = htmlElement('section', 'freeway-planner');
    this.overlay.setAttribute('aria-label', 'Freeway planner');
    this.overlay.tabIndex = 0;
    this.overlay.hidden = true;
    this.overlay.addEventListener('keydown', (event) => { this.handleKey(event); });

    const mapArea = htmlElement('div', 'planner-map-area');
    this.map = svgElement('svg', { role: 'img', 'aria-label': 'Region map. Click to place freeway points; scroll to zoom, right-drag to pan.', class: 'planner-map' });
    this.grid = svgElement('path', { stroke: '#7E9B6E', fill: 'none' });
    this.map.append(this.grid);
    this.cityImage = svgElement('image', { preserveAspectRatio: 'none', class: 'planner-city-image' });
    this.map.append(this.cityImage);
    this.cityOutline = svgElement('rect', { x: String(CITY_ORIGIN - 0.5), y: String(CITY_ORIGIN - 0.5), width: String(CITY_SIZE + 1), height: String(CITY_SIZE + 1), fill: 'none', stroke: '#E8EBF0', rx: '0.6' });
    this.map.append(this.cityOutline);
    this.cityLabel = svgElement('text', { x: String(CITY_ORIGIN + 13), 'text-anchor': 'middle', 'font-weight': '700', fill: '#F4F6F8', 'font-family': 'Public Sans, sans-serif' });
    this.cityLabel.textContent = 'Port Ashford';
    this.map.append(this.cityLabel);
    const stroke = (color: string, width: string, extra: Record<string, string> = {}) => svgElement('path', { stroke: color, 'stroke-width': width, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...extra });
    this.paths = {
      plans: stroke('#F5B83D', '3', { 'stroke-opacity': '0.55' }),
      planDashes: stroke('#FFF4D6', '0.25', { 'stroke-dasharray': '1 1' }),
      draft: stroke('#FFFFFF', '3', { 'stroke-opacity': '0.85' }),
      previewOk: stroke('#FFFFFF', '3', { 'stroke-opacity': '0.5' }),
      previewBad: stroke('#F2545B', '3', { 'stroke-opacity': '0.75' }),
      dots: svgElement('path', { fill: '#1B2027', stroke: '#FFFFFF', 'stroke-width': '0.3' }),
      exitFits: svgElement('path', { fill: '#5CD68A', stroke: '#1B2027', 'stroke-width': '0.25' }),
      exitNoFit: svgElement('path', { fill: '#8A93A3', stroke: '#1B2027', 'stroke-width': '0.25' }),
    };
    this.map.append(...Object.values(this.paths));
    this.map.addEventListener('pointerdown', (event) => {
      if (event.button === 0) { this.placePoint(event); return; }
      // Right or middle button: drag the view around.
      event.preventDefault();
      this.panFrom = { x: event.clientX, y: event.clientY };
      this.map.setPointerCapture(event.pointerId);
    });
    this.map.addEventListener('pointermove', (event) => {
      if (this.panFrom) {
        const blocksPerPixel = this.viewport.span / this.mapSidePixels();
        this.viewport.pan(-(event.clientX - this.panFrom.x) * blocksPerPixel, -(event.clientY - this.panFrom.y) * blocksPerPixel);
        this.panFrom = { x: event.clientX, y: event.clientY };
        this.applyViewport();
        return;
      }
      this.cursor = this.pointOnMap(event);
      this.render();
    });
    this.map.addEventListener('pointerup', () => { this.panFrom = null; });
    this.map.addEventListener('pointerleave', () => { this.cursor = null; this.render(); });
    this.map.addEventListener('contextmenu', (event) => { event.preventDefault(); });
    this.map.addEventListener('wheel', (event) => {
      event.preventDefault();
      const [fractionAcross, fractionDown] = this.fractionOnMap(event);
      this.viewport.zoom(event.deltaY > 0 ? ZOOM_STEP : 1 / ZOOM_STEP, fractionAcross, fractionDown);
      this.applyViewport();
    }, { passive: false });
    this.map.addEventListener('dblclick', () => { this.finishRoute(); });
    mapArea.append(this.map);

    const aside = htmlElement('aside', 'planner-aside');
    const header = htmlElement('div', 'planner-header');
    header.append(htmlElement('b', 'planner-title', 'Freeway plan'));
    const done = this.button('Done', 'primary-pill', () => { this.close(); });
    header.append(done);
    const zoomRow = htmlElement('div', 'planner-zoom');
    zoomRow.append(
      this.button('Zoom in', 'secondary-pill', () => { this.viewport.zoom(1 / ZOOM_STEP); this.applyViewport(); }),
      this.button('Zoom out', 'secondary-pill', () => { this.viewport.zoom(ZOOM_STEP); this.applyViewport(); }),
    );
    aside.append(header, zoomRow, htmlElement('span', 'planner-instructions', 'Click to place points. Each stretch runs straight or at 45°, and corners are rounded. Cross large roads straight on to get an exit there.'));
    const legend = htmlElement('div', 'planner-legend');
    legend.append(this.legendRow('#5CD68A', 'Exit fits at this crossing'), this.legendRow('#8A93A3', 'Passes over, needs 8 straight blocks each side for an exit'));
    aside.append(legend);

    this.draftBox = htmlElement('div', 'planner-card');
    this.draftBox.append(htmlElement('b', 'planner-card-title', 'New route'));
    this.draftMessage = htmlElement('span', 'planner-card-note');
    const draftButtons = htmlElement('div', 'planner-card-buttons');
    this.finishButton = this.button('Finish', 'primary-pill grow', () => { this.finishRoute(); });
    draftButtons.append(this.finishButton, this.button('Undo point', 'secondary-pill', () => { this.draft.undo(); this.render(); }), this.button('Cancel', 'secondary-pill', () => { this.draft.clear(); this.render(); }));
    this.draftBox.append(this.draftMessage, draftButtons);
    this.routeList = htmlElement('div', 'planner-routes');
    this.emptyMessage = htmlElement('span', 'planner-empty', 'No routes yet. Click a starting point, then click where each stretch should end. Double-click or press Finish to end the route.');
    aside.append(this.draftBox, this.routeList, this.emptyMessage);

    this.overlay.append(mapArea, aside);
    stage.append(this.overlay);
    session.subscribe(() => { if (!this.overlay.hidden) this.renderRouteList(); });
  }

  private button(label: string, className: string, onClick: () => void): HTMLButtonElement {
    const created = htmlElement('button', className, label);
    created.type = 'button';
    created.addEventListener('click', onClick);
    return created;
  }

  private legendRow(color: string, text: string): HTMLElement {
    const row = htmlElement('span', 'planner-legend-row');
    const dot = htmlElement('span', 'planner-legend-dot');
    dot.style.background = color;
    row.append(dot, text);
    return row;
  }

  get isOpen(): boolean {
    return !this.overlay.hidden;
  }

  open(): void {
    this.onOpen();
    this.draft = new FreewayDraft((column, row) => this.largeRoadAt(column, row));
    this.cursor = null;
    const [focusColumn, focusRow] = this.cameraFocus();
    this.viewport = new PlannerViewport(focusColumn, focusRow);
    this.overlay.hidden = false;
    this.applyViewport();
    this.overlay.focus({ preventScroll: true });
  }

  close(): void {
    this.draft.clear();
    this.overlay.hidden = true;
  }

  /** What large road is at a block, looked up only where the draft asks. */
  private largeRoadAt(column: number, row: number): LargeRoadKind {
    const tile = this.model.map.tileAt(column, row);
    if (!tile?.isRoad) return 'none';
    const alongX = tile.hasLargeRoadAlong('x');
    const alongZ = tile.hasLargeRoadAlong('z');
    return alongX && alongZ ? 'junction' : alongX ? 'alongX' : alongZ ? 'alongZ' : 'none';
  }

  /** Point the SVG at the viewport, rescale lines and labels, and redraw the mini-map. */
  private applyViewport(): void {
    const view = this.viewport;
    const scale = view.scale;
    this.map.setAttribute('viewBox', view.viewBox);
    // Grid lines every 8 blocks close up, spreading out as the view widens.
    const spacing = 8 * Math.pow(2, Math.max(0, Math.ceil(Math.log2(scale))));
    let grid = '';
    const firstColumn = Math.ceil(view.left / spacing) * spacing;
    const firstRow = Math.ceil(view.top / spacing) * spacing;
    for (let line = firstColumn; line < view.left + view.span; line += spacing) grid += `M${String(line)} ${String(view.top)}V${String(view.top + view.span)}`;
    for (let line = firstRow; line < view.top + view.span; line += spacing) grid += `M${String(view.left)} ${String(line)}H${String(view.left + view.span)}`;
    this.grid.setAttribute('d', grid);
    this.grid.setAttribute('stroke-width', String(0.15 * scale));
    this.cityOutline.setAttribute('stroke-width', String(0.25 * scale));
    this.cityOutline.setAttribute('stroke-dasharray', `${String(scale)} ${String(0.6 * scale)}`);
    this.cityLabel.setAttribute('font-size', String(2.2 * scale));
    this.cityLabel.setAttribute('y', String(CITY_ORIGIN - 1.7 * scale));
    for (const [key, width] of [['plans', 3], ['planDashes', 0.25], ['draft', 3], ['previewOk', 3], ['previewBad', 3], ['dots', 0.3], ['exitFits', 0.25], ['exitNoFit', 0.25]] as const) {
      this.paths[key].setAttribute('stroke-width', String(width * scale));
    }
    this.paths.planDashes.setAttribute('stroke-dasharray', `${String(scale)} ${String(scale)}`);
    this.scheduleMiniMap();
    this.render();
  }

  /** Redraw the mini-map at most once per frame while the view is moving. */
  private scheduleMiniMap(): void {
    if (this.miniMapPending) return;
    this.miniMapPending = true;
    requestAnimationFrame(() => {
      this.miniMapPending = false;
      const view = this.viewport;
      this.cityImage.setAttribute('x', String(view.left));
      this.cityImage.setAttribute('y', String(view.top));
      this.cityImage.setAttribute('width', String(view.span));
      this.cityImage.setAttribute('height', String(view.span));
      this.cityImage.setAttribute('href', this.miniMapImage());
    });
  }

  /** The visible window as a picture of at most MINI_MAP_PIXELS across, one sample per pixel. */
  private miniMapImage(): string {
    const view = this.viewport;
    const pixels = Math.min(MINI_MAP_PIXELS, Math.ceil(view.span));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = pixels;
    const context = canvas.getContext('2d');
    if (!context) return '';
    context.fillStyle = MINI_MAP_COLORS.grass ?? '#6E8C5F';
    context.fillRect(0, 0, pixels, pixels);
    const blocksPerPixel = view.span / pixels;
    for (let pixelRow = 0; pixelRow < pixels; pixelRow++) {
      for (let pixelColumn = 0; pixelColumn < pixels; pixelColumn++) {
        const tile = this.model.map.tileAt(Math.floor(view.left + (pixelColumn + 0.5) * blocksPerPixel), Math.floor(view.top + (pixelRow + 0.5) * blocksPerPixel));
        if (!tile || tile.kind === 'grass') continue;
        let color = MINI_MAP_COLORS[tile.kind] ?? '#b7b0d8';
        if (tile.elevated) color = '#d9d3c4';
        else if (tile.isRoad && (tile.hasLargeRoadAlong('x') || tile.hasLargeRoadAlong('z'))) color = '#E3E6EA';
        else if (tile.lot && tile.lot.level > 0) color = BUILT_LOT_COLORS[tile.kind] ?? color;
        context.fillStyle = color;
        context.fillRect(pixelColumn, pixelRow, 1, 1);
      }
    }
    return canvas.toDataURL();
  }

  /** The map keeps its square shape inside its box; this is its side in pixels. */
  private mapSidePixels(): number {
    const bounds = this.map.getBoundingClientRect();
    return Math.min(bounds.width, bounds.height) || 1;
  }

  /** Where an event falls across the square map, as fractions 0–1. */
  private fractionOnMap(event: { clientX: number; clientY: number }): [number, number] {
    const bounds = this.map.getBoundingClientRect();
    const side = this.mapSidePixels();
    const left = bounds.left + (bounds.width - side) / 2;
    const top = bounds.top + (bounds.height - side) / 2;
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    return [clamp((event.clientX - left) / side), clamp((event.clientY - top) / side)];
  }

  /** The pointer in block coordinates. */
  private pointOnMap(event: PointerEvent): PlannerPoint {
    const [fractionAcross, fractionDown] = this.fractionOnMap(event);
    return this.viewport.pointAt(fractionAcross, fractionDown);
  }

  private placePoint(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.draft.addPointNear(this.pointOnMap(event));
    this.render();
  }

  private finishRoute(): void {
    if (!this.draft.canFinish) return;
    const path = this.draft.smoothedPath();
    this.planBook.add(path, this.draft.exitMarks(path));
    this.draft.clear();
    this.render();
  }

  private handleKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') { event.preventDefault(); this.finishRoute(); }
    else if (event.key === 'Escape') {
      event.preventDefault();
      if (!this.draft.isEmpty) { this.draft.clear(); this.render(); } else this.close();
    } else if (event.key === 'Backspace') { event.preventDefault(); this.draft.undo(); this.render(); }
    else if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      const step = this.viewport.span / 8;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const [columns, rows] = moves[event.key] ?? [0, 0];
      this.viewport.pan(columns, rows);
      this.applyViewport();
    } else if (event.key === '+' || event.key === '=') { this.viewport.zoom(1 / ZOOM_STEP); this.applyViewport(); }
    else if (event.key === '-' || event.key === '_') { this.viewport.zoom(ZOOM_STEP); this.applyViewport(); }
  }

  private render(): void {
    const draftPoints = this.draft.points;
    const lastPoint = draftPoints[draftPoints.length - 1];
    const candidate = this.cursor && lastPoint ? this.draft.snap(this.cursor) : null;
    const problem = candidate ? this.draft.problemWith(candidate) : '';
    const preview = candidate && lastPoint && problem !== 'same' ? pathThrough([lastPoint, candidate]) : '';
    const draftPath = this.draft.smoothedPath();

    const plans = this.planBook.plans;
    const planPaths = plans.map((plan) => pathThrough(plan.points)).join('');
    this.paths.plans.setAttribute('d', planPaths);
    this.paths.planDashes.setAttribute('d', planPaths);
    this.paths.draft.setAttribute('d', pathThrough(draftPath));
    this.paths.previewOk.setAttribute('d', problem ? '' : preview);
    this.paths.previewBad.setAttribute('d', problem && problem !== 'same' ? preview : '');
    const hoverDot: PlannerPoint[] = !lastPoint && this.cursor ? [[Math.round(this.cursor[0]), Math.round(this.cursor[1])]] : [];
    this.paths.dots.setAttribute('d', dotsAt([...draftPoints, ...hoverDot], 0.6 * this.viewport.scale));
    const marks: ExitMark[] = [...plans.flatMap((plan) => plan.exitMarks), ...(draftPoints.length >= 2 ? this.draft.exitMarks(draftPath) : [])];
    this.paths.exitFits.setAttribute('d', dotsAt(marks.filter((mark) => mark.fits).map((mark) => [mark.column, mark.row]), this.viewport.scale));
    this.paths.exitNoFit.setAttribute('d', dotsAt(marks.filter((mark) => !mark.fits).map((mark) => [mark.column, mark.row]), this.viewport.scale));

    this.draftBox.hidden = this.draft.isEmpty;
    const showsProblem = problem !== '' && problem !== 'same';
    this.draftMessage.textContent = showsProblem ? problem : draftPoints.length < 2 ? 'Click where the first stretch should end.' : `${String(draftPoints.length)} points. Keep clicking, or finish.`;
    this.draftMessage.style.color = showsProblem ? '#F2545B' : '#9AA3B0';
    this.finishButton.disabled = !this.draft.canFinish;
    this.renderRouteList();
  }

  private renderRouteList(): void {
    const plans = this.planBook.plans;
    this.emptyMessage.hidden = plans.length > 0 || !this.draft.isEmpty;
    this.routeList.replaceChildren(...plans.map((plan, position) => this.routeCard(plan, position + 1)));
  }

  private routeCard(plan: PlannedRoute, number: number): HTMLElement {
    const progress = this.planBook.progress(plan.id);
    const finished = progress !== null && progress.builtBlocks >= progress.totalBlocks;
    const exits = plan.exitMarks.filter((mark) => mark.fits).length;
    const subtitle = finished
      ? `Built, ${String(progress.totalBlocks)} blocks`
      : plan.build
        ? `Building: ${String(progress?.builtBlocks ?? 0)} of ${String(progress?.totalBlocks ?? routeLength(plan.points))} blocks`
        : `${String(routeLength(plan.points))} blocks, ${String(exits)} ${exits === 1 ? 'exit' : 'exits'}`;

    const card = htmlElement('div', 'route-card');
    card.append(htmlElement('span', 'route-dot'));
    const text = htmlElement('span', 'route-text');
    text.append(htmlElement('b', 'route-name', `Route ${String(number)}`), htmlElement('span', 'route-status', subtitle));
    card.append(text);
    if (!plan.build) {
      const build = this.button('Build', 'primary-pill', () => { this.planBook.build(plan.id); });
      build.setAttribute('aria-label', `Build route ${String(number)}`);
      card.append(build);
    }
    const remove = this.button('Remove', 'secondary-pill', () => { this.planBook.remove(plan.id); this.render(); });
    remove.setAttribute('aria-label', `Remove route ${String(number)}`);
    card.append(remove);
    return card;
  }
}
