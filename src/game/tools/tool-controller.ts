/* Turns pointer actions on map blocks into editor actions, with hover and drawing previews. */

import { ROAD_TIERS } from '../../model/roads/road-tiers';
import type { DrawableRoadTier, PaintTool } from '../../model/city/city-editor';
import type { CityModel } from '../../model/city/city-model';
import type { ExitPlan, RampCell } from '../../model/freeways/exit-planner';
import type { Lot } from '../../model/buildings/lot';
import type { RoadDrawPlan } from '../../model/city/city-editor';
import { columnOf, rowOf } from '../../model/map/grid';
import { isZone, type ServiceKind, type ZoneKind } from '../../model/map/tile';
import type { GameSession } from '../game-session';

/** The visual feedback the controller drives (implemented by the renderer's MapOverlays). */
export interface MapFeedback {
  showHover(index: number, colorHex: number): void;
  showSelection(selection: { lot: Lot | null; index: number } | null): void;
  showGhost(cells: readonly { index: number; status: 'new' | 'change' | 'same' | 'blocked'; rampStep?: number }[]): void;
  clearGhost(): void;
  /** A road being drawn, as a smooth band along its centre line (in blocks); null hides it. */
  showRoadPreview(preview: { centreLine: readonly (readonly [number, number])[]; width: number; buildable: boolean } | null): void;
  /** A round marker where a road would start (a point in blocks); null hides it. */
  showCursor(point: readonly [number, number] | null, colorHex?: number): void;
}

export const HOVER_OK = 0xffffff;
export const HOVER_REFUSED = 0xff6b5a;
const ZONE_HOVER: Readonly<Record<ZoneKind, number>> = { R: 0x6cbf6a, C: 0x5a95dc, I: 0xe0a83a };

type ExitPlanResult = ExitPlan | { error: string; cells: RampCell[] };

interface RoadDrag {
  start: number;
  /** Where in the start block the press landed (0…1 across each way), for placing avenues. */
  startWithin: { column: number; row: number };
  current: number;
  plan: { kind: 'road'; plan: RoadDrawPlan } | { kind: 'exit'; plan: ExitPlanResult };
}

const PLACEABLE_SERVICES = new Set<string>(['School', 'Clinic', 'Police', 'Transit']);

export class ToolController {
  private painting = false;
  private lastPainted = -1;
  private drag: RoadDrag | null = null;

  constructor(
    private readonly model: CityModel,
    private readonly session: GameSession,
    private readonly feedback: MapFeedback,
  ) {
    session.subscribe(() => { this.showSelectionOutline(); });
  }

  get isDrawing(): boolean {
    return this.drag !== null;
  }

  /** A press on a block (index -1 when off the map), at a point in blocks. Only the left button builds. */
  pointerDown(index: number, button: number, point: { column: number; row: number } | null = null): void {
    if (this.drag && button !== 0) { this.cancelDrawing(); return; }
    const tool = this.session.tool;
    if (button !== 0 || tool === 'look' || index < 0) return;
    if (tool === 'road') {
      const startWithin = point ? { column: point.column - Math.floor(point.column), row: point.row - Math.floor(point.row) } : { column: 0.5, row: 0.5 };
      this.drag = { start: index, startWithin, current: index, plan: { kind: 'road', plan: this.model.editor.planRoad(index, index, 'small') } };
      this.drag.plan = this.planDrag(this.drag);
      return;
    }
    this.painting = tool !== 'select';
    this.lastPainted = index;
    this.applyTool(index);
  }

  pointerMove(index: number): void {
    if (this.drag && index >= 0 && index !== this.drag.current) {
      this.drag.current = index;
      this.drag.plan = this.planDrag(this.drag);
    }
    this.showHoverFor(index);
    if (this.painting && index >= 0 && index !== this.lastPainted) {
      this.lastPainted = index;
      this.applyTool(index);
    }
  }

  pointerUp(): void {
    this.painting = false;
    if (this.drag) this.commitDrag();
  }

  hideHover(): void {
    this.feedback.showHover(-1, HOVER_OK);
    this.feedback.showCursor(null);
  }

  cancelDrawing(): void {
    if (!this.drag) return;
    this.drag = null;
    this.feedback.clearGhost();
    this.feedback.showRoadPreview(null);
    this.session.setDrawSummary(null);
  }

  /** The colour of the hover square: refused (red) where the tool can't act. */
  hoverColorAt(index: number): number {
    const tile = this.model.map.tile(index);
    switch (this.session.tool) {
      case 'select': return HOVER_OK;
      case 'bulldoze': return HOVER_REFUSED;
      case 'zone': {
        const zone = this.chosenZone();
        return tile.kind === 'grass' || isZone(tile.kind) ? ZONE_HOVER[zone] : HOVER_REFUSED;
      }
      default: return tile.kind === 'grass' ? HOVER_OK : HOVER_REFUSED;
    }
  }

  private showHoverFor(index: number): void {
    if (index < 0 || this.session.tool === 'look') {
      this.hideHover();
      this.feedback.showCursor(null);
      return;
    }
    // Roads: a round marker where the road would start (hidden while dragging: the preview shows).
    if (this.session.tool === 'road' && this.chosenRoad() !== 'exit') {
      this.feedback.showHover(-1, HOVER_OK);
      this.feedback.showCursor(this.drag ? null : [columnOf(index) + 0.5, rowOf(index) + 0.5], this.hoverColorAt(index) === HOVER_REFUSED && !this.model.map.tile(index).isRoad ? HOVER_REFUSED : HOVER_OK);
      return;
    }
    this.feedback.showCursor(null);
    this.feedback.showHover(index, this.hoverColorAt(index));
  }

  private applyTool(index: number): void {
    const tool = this.session.tool;
    if (tool === 'select') {
      this.session.select(index);
      return;
    }
    if (tool === 'zone' || tool === 'park' || tool === 'service' || tool === 'bulldoze') {
      const result = this.model.editor.paint(index, tool satisfies PaintTool, { zone: this.chosenZone(), service: this.chosenService() });
      if (result) this.session.showNote(result);
    }
  }

  private chosenZone(): ZoneKind {
    const zone = this.session.options.zone;
    return zone === 'C' || zone === 'I' ? zone : 'R';
  }

  private chosenService(): Exclude<ServiceKind, 'Coal'> {
    const service = this.session.options.service;
    return service !== undefined && PLACEABLE_SERVICES.has(service) ? (service as Exclude<ServiceKind, 'Coal'>) : 'School';
  }

  private chosenRoad(): DrawableRoadTier | 'exit' {
    const road = this.session.options.road;
    return road === 'medium' || road === 'large' || road === 'exit' ? road : 'small';
  }

  private planDrag(drag: RoadDrag): RoadDrag['plan'] {
    const { start, current: end } = drag;
    const road = this.chosenRoad();
    if (road === 'exit') {
      const plan = this.model.editor.planExit(end);
      this.feedback.showGhost(plan.cells.map((cell) => ({ index: cell.index, status: cell.status, rampStep: cell.step })));
      this.session.setDrawSummary({ kind: 'exit', cost: 1.2, error: plan.error });
      return { kind: 'exit', plan };
    }
    // An avenue's two blocks straddle the line drawn: the second block goes on whichever side of
    // the start block's centre the press landed.
    const runsAlongX = Math.abs(columnOf(end) - columnOf(start)) >= Math.abs(rowOf(end) - rowOf(start));
    const across = runsAlongX ? drag.startWithin.row : drag.startWithin.column;
    const plan = this.model.editor.planRoad(start, end, road, across < 0.5 ? -1 : 1);
    this.feedback.clearGhost();
    this.feedback.showCursor(null);
    this.feedback.showRoadPreview({
      centreLine: plan.centreLine,
      width: ROAD_TIERS[plan.tier].widthInBlocks,
      buildable: plan.blockedCount === 0 && plan.cost <= this.model.treasury.balance,
    });
    this.session.setDrawSummary({ kind: 'road', buildCount: plan.buildCount, cost: plan.cost, blockedCount: plan.blockedCount, junctions: plan.junctions });
    return { kind: 'road', plan };
  }

  private commitDrag(): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.feedback.clearGhost();
    this.feedback.showRoadPreview(null);
    const result = drag.plan.kind === 'exit' ? this.model.editor.buildExit(drag.plan.plan) : this.model.editor.buildRoad(drag.plan.plan);
    this.session.setDrawSummary(null);
    if (result) this.session.showNote(result);
  }

  private showSelectionOutline(): void {
    const index = this.session.selectedIndex;
    if (index < 0 || this.session.tool !== 'select') { this.feedback.showSelection(null); return; }
    this.feedback.showSelection({ lot: this.model.map.tile(index).lot, index });
  }
}
