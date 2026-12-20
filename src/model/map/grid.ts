/* Block coordinates. A block is addressed by its index, row × GRID_SIZE + column.
   World space puts the region's centre at the origin, so block (column, row) has its
   centre at x = column − HALF_GRID + 0.5, z = row − HALF_GRID + 0.5. */

import { GRID_SIZE, HALF_GRID } from '../../config';

export const TILE_COUNT = GRID_SIZE * GRID_SIZE;

export type Axis = 'x' | 'z';

export function columnOf(index: number): number {
  return index % GRID_SIZE;
}

export function rowOf(index: number): number {
  return Math.floor(index / GRID_SIZE);
}

export function indexAt(column: number, row: number): number {
  return row * GRID_SIZE + column;
}

export function isInsideGrid(column: number, row: number): boolean {
  return column >= 0 && row >= 0 && column < GRID_SIZE && row < GRID_SIZE;
}

/** The block index for a column and row, or -1 when it is off the map. */
export function indexIfInside(column: number, row: number): number {
  return isInsideGrid(column, row) ? indexAt(column, row) : -1;
}

/** The block under a point given in block units (fractions allowed), or -1. */
export function indexAtPoint(columnPosition: number, rowPosition: number): number {
  return indexIfInside(Math.floor(columnPosition), Math.floor(rowPosition));
}

export function worldX(index: number): number {
  return columnOf(index) - HALF_GRID + 0.5;
}

export function worldZ(index: number): number {
  return rowOf(index) - HALF_GRID + 0.5;
}

/** The four blocks sharing an edge with (column, row), as [column, row] offsets. */
export const EDGE_NEIGHBOR_OFFSETS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
