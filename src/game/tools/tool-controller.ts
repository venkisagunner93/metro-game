/* Turns pointer actions on map blocks into editor actions, with hover and drawing previews.

   Roads are laid like the freeway planner's routes: click to start, then each click (or drag) lays
   the next stretch from where the last one ended, along the nearest of eight directions, its centre
   line following the pointer. Corners become curves as stretches join. Clicking the same spot twice,
   pressing Escape or right-clicking finishes. */

import { ROAD_TIERS } from '../../model/roads/road-tiers';
import { CityEditor, type DrawableRoadTier, type PaintTool } from '../../model/city/city-editor';
import type { CityModel } from '../../model/city/city-model';
import type { ExitPlan, RampCell } from '../../model/freeways/exit-planner';
import type { Lot } from '../../model/buildings/lot';
import type { RoadDrawPlan } from '../../model/city/city-editor';
import { columnOf, indexAt, rowOf } from '../../model/map/grid';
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

/** An exit being placed: press on a boulevard under a freeway, release to build. */
interface ExitDrag {
  current: number;
  plan: ExitPlanResult;
}

/** A road being laid, stretch by stretch. Points are in blocks. */
interface RoadChain {
  /** Where the next stretch starts, on the road's centre-line grid. */
  from: [number, number];
  /** Where the pointer is. */
  pointer: [number, number];
  /** Where the button went down, while it's held. */
  pressedAt: [number, number] | null;
  /** This press started the chain: releasing it without dragging keeps the chain waiting. */
  startedByThisPress: boolean;
  plan: RoadDrawPlan | null;
}

type GroundPoint = { column: number; row: number };

/** A press that moves less than this (in blocks) before release is a click, not a drag. */
const CLICK_TOLERANCE = 0.4;

const PLACEABLE_SERVICES = new Set<string>(['School', 'Clinic', 'Police', 'Transit']);

export class ToolController {
  private painting = false;
  private lastPainted = -1;
  private exitDrag: ExitDrag | null = null;
  private chain: RoadChain | null = null;

  constructor(
    private readonly model: CityModel,
    private readonly session: GameSession,
    private readonly feedback: MapFeedback,
  ) {
    session.subscribe(() => {
      this.showSelectionOutline();
      // Picking another tool finishes the road being laid.
      if (this.chain && this.session.tool !== 'road') this.cancelDrawing();
    });
  }

  get isDrawing(): boolean {
    return this.exitDrag !== null || this.chain !== null;
  }

  /** A press on a block (index -1 when off the map), at a point in blocks. Only the left button builds. */
  pointerDown(index: number, button: number, point: GroundPoint | null = null): void {
    if (this.isDrawing && button !== 0) { this.cancelDrawing(); return; }
    const tool = this.session.tool;
    if (button !== 0 || tool === 'look' || index < 0) return;
    if (tool === 'road') {
      const road = this.chosenRoad();
      if (road === 'exit') {
        this.exitDrag = { current: index, plan: this.planExit(index) };
        return;
      }
      const here: [number, number] = point ? [point.column, point.row] : [columnOf(index) + 0.5, rowOf(index) + 0.5];
      if (this.chain) {
        this.chain.pressedAt = here;
        this.chain.pointer = here;
        this.chain.startedByThisPress = false;
      } else {
        this.chain = { from: CityEditor.snapToCentreLine(here, road), pointer: here, pressedAt: here, startedByThisPress: true, plan: null };
      }
      this.updateRoadPreview();
      return;
    }
    this.painting = tool !== 'select';
    this.lastPainted = index;
    this.applyTool(index);
  }

  pointerMove(index: number, point: GroundPoint | null = null): void {
    if (this.exitDrag && index >= 0 && index !== this.exitDrag.current) {
      this.exitDrag.current = index;
      this.exitDrag.plan = this.planExit(index);
    }
    if (this.chain && point) {
      this.chain.pointer = [point.column, point.row];
      this.updateRoadPreview();
    }
    this.showHoverFor(index, point);
    if (this.painting && index >= 0 && index !== this.lastPainted) {
      // Every block on the way from the last one painted, so a fast or diagonal drag leaves no gaps.
      for (const between of blocksBetween(this.lastPainted, index)) this.applyTool(between);
      this.lastPainted = index;
    }
  }

  pointerUp(): void {
    this.painting = false;
    if (this.exitDrag) this.commitExit();
    const chain = this.chain;
    if (!chain?.pressedAt) return;
    const pressedAt = chain.pressedAt;
    chain.pressedAt = null;
    const dragged = Math.hypot(chain.pointer[0] - pressedAt[0], chain.pointer[1] - pressedAt[1]) > CLICK_TOLERANCE;
    const stretch = this.model.editor.planStretch(chain.from, chain.pointer, this.chosenRoadTier());
    if (stretch && (dragged || !chain.startedByThisPress)) {
      // Lay this stretch; the next one starts where it ends.
      const result = this.model.editor.buildRoad(stretch.plan);
      if (result) this.session.showNote(result);
      else chain.from = stretch.end;
    } else if (!stretch && !chain.startedByThisPress) {
      // The same spot clicked again: done.
      this.cancelDrawing();
      return;
    }
    chain.startedByThisPress = false;
    this.updateRoadPreview();
  }

  hideHover(): void {
    this.feedback.showHover(-1, HOVER_OK);
    this.feedback.showCursor(null);
  }

  /** Stop drawing: finish the road being laid (what's built stays) or drop the exit being placed. */
  cancelDrawing(): void {
    if (!this.isDrawing) return;
    this.exitDrag = null;
    this.chain = null;
    this.feedback.clearGhost();
    this.feedback.showRoadPreview(null);
    this.feedback.showCursor(null);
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
        return (tile.kind === 'grass' || isZone(tile.kind)) && this.model.editor.canZone(index) ? ZONE_HOVER[zone] : HOVER_REFUSED;
      }
      default: return tile.kind === 'grass' ? HOVER_OK : HOVER_REFUSED;
    }
  }

  private showHoverFor(index: number, point: GroundPoint | null = null): void {
    if (index < 0 || this.session.tool === 'look') {
      this.hideHover();
      this.feedback.showCursor(null);
      return;
    }
    // Roads: a round marker on the centre-line point a road would start from (or, while laying a
    // road, where the next stretch starts).
    const road = this.session.tool === 'road' ? this.chosenRoad() : null;
    if (road && road !== 'exit') {
      this.feedback.showHover(-1, HOVER_OK);
      const here: [number, number] = point ? [point.column, point.row] : [columnOf(index) + 0.5, rowOf(index) + 0.5];
      this.feedback.showCursor(this.chain ? this.chain.from : CityEditor.snapToCentreLine(here, road));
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

  /** The road size chosen (for exits, which aren't drawn as roads, plain roads). */
  private chosenRoadTier(): DrawableRoadTier {
    const road = this.chosenRoad();
    return road === 'exit' ? 'small' : road;
  }

  private planExit(index: number): ExitPlanResult {
    const plan = this.model.editor.planExit(index);
    this.feedback.showGhost(plan.cells.map((cell) => ({ index: cell.index, status: cell.status, rampStep: cell.step })));
    this.session.setDrawSummary({ kind: 'exit', cost: 1.2, error: plan.error });
    return plan;
  }

  private commitExit(): void {
    const drag = this.exitDrag;
    if (!drag) return;
    this.exitDrag = null;
    this.feedback.clearGhost();
    const result = this.model.editor.buildExit(drag.plan);
    this.session.setDrawSummary(null);
    if (result) this.session.showNote(result);
  }

  /** Preview the next stretch of the road being laid, from its last point to the pointer. */
  private updateRoadPreview(): void {
    const chain = this.chain;
    if (!chain) return;
    const tier = this.chosenRoadTier();
    const stretch = this.model.editor.planStretch(chain.from, chain.pointer, tier);
    chain.plan = stretch?.plan ?? null;
    this.feedback.showCursor(chain.from);
    if (!stretch) {
      this.feedback.showRoadPreview(null);
      this.session.setDrawSummary(null);
      return;
    }
    const plan = stretch.plan;
    this.feedback.showRoadPreview({
      centreLine: plan.centreLine,
      width: ROAD_TIERS[plan.tier].widthInBlocks,
      buildable: plan.blockedCount === 0 && plan.cost <= this.model.treasury.balance,
    });
    this.session.setDrawSummary({ kind: 'road', buildCount: plan.buildCount, cost: plan.cost, blockedCount: plan.blockedCount, junctions: plan.junctions });
  }

  private showSelectionOutline(): void {
    const index = this.session.selectedIndex;
    if (index < 0 || this.session.tool !== 'select') { this.feedback.showSelection(null); return; }
    this.feedback.showSelection({ lot: this.model.map.tile(index).lot, index });
  }
}

/**
 * The blocks a straight line from one block's middle to another's passes through, after the first
 * and up to the last: where it passes exactly through a corner, both blocks beside it, so the run
 * is joined edge to edge.
 */
export function blocksBetween(from: number, to: number): number[] {
  const fromColumn = columnOf(from);
  const fromRow = rowOf(from);
  const columnSteps = columnOf(to) - fromColumn;
  const rowSteps = rowOf(to) - fromRow;
  const blocks: number[] = [];
  let column = fromColumn;
  let row = fromRow;
  const columnSign = Math.sign(columnSteps);
  const rowSign = Math.sign(rowSteps);
  const columnCount = Math.abs(columnSteps);
  const rowCount = Math.abs(rowSteps);
  let columnsTaken = 0;
  let rowsTaken = 0;
  while (columnsTaken < columnCount || rowsTaken < rowCount) {
    // Which block edge the line reaches next: compare (columnsTaken + 0.5) / columnCount with (rowsTaken + 0.5) / rowCount.
    const decision = (1 + 2 * columnsTaken) * rowCount - (1 + 2 * rowsTaken) * columnCount;
    if (decision === 0) {
      // Through a corner: take the block beside it too, then step diagonally.
      blocks.push(indexAt(column + columnSign, row));
      column += columnSign;
      row += rowSign;
      columnsTaken++;
      rowsTaken++;
    } else if (decision < 0) {
      column += columnSign;
      columnsTaken++;
    } else {
      row += rowSign;
      rowsTaken++;
    }
    blocks.push(indexAt(column, row));
  }
  return blocks;
}
