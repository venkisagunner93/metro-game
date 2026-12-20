/* The window of the map the freeway planner shows: a square of `span` blocks centred on a point.
   The player zooms between a close view and the whole map, and pans by dragging or with the keys. */

import { GRID_SIZE } from '../../config';

/** Closest zoom: the size of the original region. */
export const SMALLEST_SPAN = 96;

export class PlannerViewport {
  private centreColumn: number;
  private centreRow: number;
  private currentSpan: number;

  constructor(centreColumn: number, centreRow: number, span = SMALLEST_SPAN) {
    this.currentSpan = PlannerViewport.clampSpan(span);
    this.centreColumn = centreColumn;
    this.centreRow = centreRow;
    this.keepInside();
  }

  private static clampSpan(span: number): number {
    return Math.max(SMALLEST_SPAN, Math.min(GRID_SIZE, span));
  }

  /** Blocks across the view. */
  get span(): number {
    return this.currentSpan;
  }

  /** Left and top edge, in blocks. */
  get left(): number {
    return this.centreColumn - this.currentSpan / 2;
  }

  get top(): number {
    return this.centreRow - this.currentSpan / 2;
  }

  /** Line widths and dot sizes grow with the span so they stay readable. */
  get scale(): number {
    return this.currentSpan / SMALLEST_SPAN;
  }

  /** The SVG viewBox for this window. */
  get viewBox(): string {
    return `${String(this.left)} ${String(this.top)} ${String(this.currentSpan)} ${String(this.currentSpan)}`;
  }

  /** The block point at a fraction (0–1, 0–1) across the view. */
  pointAt(fractionAcross: number, fractionDown: number): [number, number] {
    const clamp = (value: number) => Math.max(0, Math.min(GRID_SIZE, value));
    return [clamp(this.left + fractionAcross * this.currentSpan), clamp(this.top + fractionDown * this.currentSpan)];
  }

  /** Zoom by a factor (below 1 zooms in), keeping the block under the given fraction of the view still. */
  zoom(factor: number, fractionAcross = 0.5, fractionDown = 0.5): void {
    const [anchorColumn, anchorRow] = [this.left + fractionAcross * this.currentSpan, this.top + fractionDown * this.currentSpan];
    this.currentSpan = PlannerViewport.clampSpan(this.currentSpan * factor);
    this.centreColumn = anchorColumn - (fractionAcross - 0.5) * this.currentSpan;
    this.centreRow = anchorRow - (fractionDown - 0.5) * this.currentSpan;
    this.keepInside();
  }

  /** Move by a number of blocks. */
  pan(columns: number, rows: number): void {
    this.centreColumn += columns;
    this.centreRow += rows;
    this.keepInside();
  }

  private keepInside(): void {
    const half = this.currentSpan / 2;
    this.centreColumn = Math.max(half, Math.min(GRID_SIZE - half, this.centreColumn));
    this.centreRow = Math.max(half, Math.min(GRID_SIZE - half, this.centreRow));
  }
}
