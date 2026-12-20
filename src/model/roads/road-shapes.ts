/* The shape of a cluster of junction blocks: a crossing, a T, or a bend.

   Where roads along x and z overlap, the blocks carrying both form a junction square (one block
   for two roads, up to 3 × 3 for two boulevards). The roads leaving the square are its arms. A
   square with exactly two arms at right angles, both the same size of road, is a bend: one road
   turning a corner. A bend is drawn as a curve and has no crosswalks, stop signs or lights. */

import { EDGE_NEIGHBOR_OFFSETS } from '../map/grid';
import type { RoadAxes } from '../map/tile';
import type { RoadTier } from './road-tiers';

/** A compass direction on the grid: north is −row, south +row, west −column, east +column. */
/** Whether a road turning a right-angle corner is drawn as a curve. Off: the corner is square. */
export const CURVED_CORNERS: boolean = false;

export type Direction = 'north' | 'south' | 'west' | 'east';

const DIRECTION_OFFSETS: Readonly<Record<Direction, readonly [number, number]>> = {
  north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0],
};

export function directionOffset(direction: Direction): readonly [number, number] {
  return DIRECTION_OFFSETS[direction];
}

/** Roads at a block, or undefined where there is no road. */
export type RoadLookup = (column: number, row: number) => RoadAxes | undefined;

export interface JunctionShape {
  /** The junction square's blocks, as [column, row]. */
  blocks: [number, number][];
  /** The square's corner with the smallest column and row, and its size in blocks. */
  firstColumn: number;
  firstRow: number;
  columns: number;
  rows: number;
  /** Directions in which a road leaves the square. */
  arms: Direction[];
  /** One road turning a corner (two arms at right angles, same size of road). */
  bend: { tier: RoadTier; arms: [Direction, Direction] } | null;
}

/** The junction square containing (column, row), or null when that block isn't a junction. */
export function junctionShapeAt(lookup: RoadLookup, column: number, row: number): JunctionShape | null {
  const isJunctionBlock = (atColumn: number, atRow: number) => {
    const roads = lookup(atColumn, atRow);
    return !!roads?.x && !!roads.z;
  };
  if (!isJunctionBlock(column, row)) return null;

  // The connected junction blocks (a square of at most 3 × 3; a few more are allowed for odd shapes).
  const blocks: [number, number][] = [];
  const seen = new Set<string>();
  const waiting: [number, number][] = [[column, row]];
  while (waiting.length && blocks.length < 16) {
    const [atColumn, atRow] = waiting.pop() ?? [0, 0];
    const key = `${String(atColumn)},${String(atRow)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    blocks.push([atColumn, atRow]);
    for (const [columnOffset, rowOffset] of EDGE_NEIGHBOR_OFFSETS) {
      if (isJunctionBlock(atColumn + columnOffset, atRow + rowOffset)) waiting.push([atColumn + columnOffset, atRow + rowOffset]);
    }
  }
  const columnsUsed = blocks.map(([atColumn]) => atColumn);
  const rowsUsed = blocks.map(([, atRow]) => atRow);
  const firstColumn = Math.min(...columnsUsed);
  const firstRow = Math.min(...rowsUsed);
  const columns = Math.max(...columnsUsed) - firstColumn + 1;
  const rows = Math.max(...rowsUsed) - firstRow + 1;

  // Arms: a road leaving the square in a direction, running along that direction's axis.
  const inSquare = (atColumn: number, atRow: number) => seen.has(`${String(atColumn)},${String(atRow)}`);
  const armTiers = new Map<Direction, RoadTier>();
  for (const [atColumn, atRow] of blocks) {
    for (const direction of ['north', 'south', 'west', 'east'] as const) {
      const [columnOffset, rowOffset] = DIRECTION_OFFSETS[direction];
      const nextColumn = atColumn + columnOffset;
      const nextRow = atRow + rowOffset;
      if (inSquare(nextColumn, nextRow)) continue;
      const road = lookup(nextColumn, nextRow)?.[columnOffset !== 0 ? 'x' : 'z'];
      if (road) armTiers.set(direction, road.tier);
    }
  }
  const arms = [...armTiers.keys()];

  let bend: JunctionShape['bend'] = null;
  const [firstArm, secondArm] = arms;
  if (arms.length === 2 && firstArm && secondArm) {
    const perpendicular = (DIRECTION_OFFSETS[firstArm][0] === 0) !== (DIRECTION_OFFSETS[secondArm][0] === 0);
    const tier = armTiers.get(firstArm);
    if (perpendicular && tier && tier === armTiers.get(secondArm) && columns === rows) bend = { tier, arms: [firstArm, secondArm] };
  }
  return { blocks, firstColumn, firstRow, columns, rows, arms, bend };
}
