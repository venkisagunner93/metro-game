/* The freeway planner: a full-map overlay for sketching routes the city will build. */

import { CITY_ORIGIN, CITY_SIZE, GRID_SIZE } from '../config';
import type { FreewayPlanBook, PlannedRoute } from '../game/freeway-plan-book';
import type { GameSession } from '../game/game-session';
import type { CityModel } from '../model/city-model';
import { FreewayDraft, type ExitMark, type LargeRoadKind, type PlannerPoint } from '../model/freeway-draft';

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

  constructor(
    stage: HTMLElement,
    private readonly model: CityModel,
    private readonly planBook: FreewayPlanBook,
    session: GameSession,
    /** Called as the planner opens, e.g. to cancel a road being drawn on the map. */
    private readonly onOpen: () => void,
  ) {
    this.overlay = htmlElement('section', 'freeway-planner');
    this.overlay.setAttribute('aria-label', 'Freeway planner');
    this.overlay.tabIndex = 0;
    this.overlay.hidden = true;
    this.overlay.addEventListener('keydown', (event) => { this.handleKey(event); });

    const mapArea = htmlElement('div', 'planner-map-area');
    this.map = svgElement('svg', { viewBox: `0 0 ${String(GRID_SIZE)} ${String(GRID_SIZE)}`, role: 'img', 'aria-label': 'Region map. Click to place freeway points.', class: 'planner-map' });
    let grid = '';
    for (let line = 8; line < GRID_SIZE; line += 8) grid += `M${String(line)} 0V${String(GRID_SIZE)}M0 ${String(line)}H${String(GRID_SIZE)}`;
    this.map.append(svgElement('path', { d: grid, stroke: '#7E9B6E', 'stroke-width': '0.15', fill: 'none' }));
    this.cityImage = svgElement('image', { x: '0', y: '0', width: String(GRID_SIZE), height: String(GRID_SIZE), preserveAspectRatio: 'none', class: 'planner-city-image' });
    this.map.append(this.cityImage);
    this.map.append(svgElement('rect', { x: String(CITY_ORIGIN - 0.5), y: String(CITY_ORIGIN - 0.5), width: String(CITY_SIZE + 1), height: String(CITY_SIZE + 1), fill: 'none', stroke: '#E8EBF0', 'stroke-width': '0.25', rx: '0.6', 'stroke-dasharray': '1 0.6' }));
    const cityLabel = svgElement('text', { x: String(CITY_ORIGIN + 13), y: String(CITY_ORIGIN - 1.7), 'text-anchor': 'middle', 'font-size': '2.2', 'font-weight': '700', fill: '#F4F6F8', 'font-family': 'Public Sans, sans-serif' });
    cityLabel.textContent = 'Port Ashford';
    this.map.append(cityLabel);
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
    this.map.addEventListener('pointerdown', (event) => { this.placePoint(event); });
    this.map.addEventListener('pointermove', (event) => { this.cursor = this.pointOnMap(event); this.render(); });
    this.map.addEventListener('pointerleave', () => { this.cursor = null; this.render(); });
    this.map.addEventListener('dblclick', () => { this.finishRoute(); });
    mapArea.append(this.map);

    const aside = htmlElement('aside', 'planner-aside');
    const header = htmlElement('div', 'planner-header');
    header.append(htmlElement('b', 'planner-title', 'Freeway plan'));
    const done = this.button('Done', 'primary-pill', () => { this.close(); });
    header.append(done);
    aside.append(header, htmlElement('span', 'planner-instructions', 'Click to place points. Each stretch runs straight or at 45°, and corners are rounded. Cross large roads straight on to get an exit there.'));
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
    this.draft = new FreewayDraft(this.largeRoadMap());
    this.cursor = null;
    this.cityImage.setAttribute('href', this.miniMapImage());
    this.overlay.hidden = false;
    this.render();
    this.overlay.focus({ preventScroll: true });
  }

  close(): void {
    this.draft.clear();
    this.overlay.hidden = true;
  }

  private largeRoadMap(): LargeRoadKind[] {
    // Untouched land has no roads, so start from 'none' and fill in built blocks.
    const kinds = new Array<LargeRoadKind>(GRID_SIZE * GRID_SIZE).fill('none');
    this.model.map.forEachTile((tile, index) => {
      const alongX = tile.isRoad && tile.hasLargeRoadAlong('x');
      const alongZ = tile.isRoad && tile.hasLargeRoadAlong('z');
      kinds[index] = alongX && alongZ ? 'junction' : alongX ? 'alongX' : alongZ ? 'alongZ' : 'none';
    });
    return kinds;
  }

  /** The region as a 96 × 96 picture, one pixel per block. */
  private miniMapImage(): string {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = GRID_SIZE;
    const context = canvas.getContext('2d');
    if (!context) return '';
    // Untouched land is grass; then paint every built block.
    context.fillStyle = MINI_MAP_COLORS.grass ?? '#6E8C5F';
    context.fillRect(0, 0, GRID_SIZE, GRID_SIZE);
    this.model.map.forEachTile((tile, index) => {
      let color = MINI_MAP_COLORS[tile.kind] ?? '#b7b0d8';
      if (tile.elevated) color = '#d9d3c4';
      else if (tile.isRoad && (tile.hasLargeRoadAlong('x') || tile.hasLargeRoadAlong('z'))) color = '#E3E6EA';
      else if (tile.lot && tile.lot.level > 0) color = BUILT_LOT_COLORS[tile.kind] ?? color;
      context.fillStyle = color;
      context.fillRect(index % GRID_SIZE, Math.floor(index / GRID_SIZE), 1, 1);
    });
    return canvas.toDataURL();
  }

  /** The pointer in region block coordinates (the map keeps its square shape inside the box). */
  private pointOnMap(event: PointerEvent): PlannerPoint {
    const bounds = this.map.getBoundingClientRect();
    const side = Math.min(bounds.width, bounds.height);
    const left = bounds.left + (bounds.width - side) / 2;
    const top = bounds.top + (bounds.height - side) / 2;
    const clamp = (value: number) => Math.max(0, Math.min(GRID_SIZE, value));
    return [clamp((event.clientX - left) / side * GRID_SIZE), clamp((event.clientY - top) / side * GRID_SIZE)];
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
    this.paths.dots.setAttribute('d', dotsAt([...draftPoints, ...hoverDot], 0.6));
    const marks: ExitMark[] = [...plans.flatMap((plan) => plan.exitMarks), ...(draftPoints.length >= 2 ? this.draft.exitMarks(draftPath) : [])];
    this.paths.exitFits.setAttribute('d', dotsAt(marks.filter((mark) => mark.fits).map((mark) => [mark.column, mark.row]), 1));
    this.paths.exitNoFit.setAttribute('d', dotsAt(marks.filter((mark) => !mark.fits).map((mark) => [mark.column, mark.row]), 1));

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
