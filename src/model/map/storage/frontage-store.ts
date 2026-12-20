/* Zoning cells along roads off the grid. Each cell is a one-block square lined up with its road,
   and is backed by a world block near it: the block holds what the cell is zoned as and what is
   built on it, so the rest of the city (growth, counts, saving) sees an ordinary zoned block. */

import type { FrontagePlace, RoadPath } from '../../roads/road-path';

/** A zoning cell: its place beside its road, and the world block that backs it. */
export interface FrontageCell extends FrontagePlace {
  path: RoadPath;
  tile: number;
}

export class FrontageStore {
  private readonly cellsByPath = new Map<number, FrontageCell[]>();
  private readonly cellByTile = new Map<number, FrontageCell>();
  /** Cells by the block their middle is over, for finding the cell at a point. */
  private readonly cellsByBlock = new Map<number, FrontageCell[]>();
  private changes = 0;

  constructor(private readonly gridSize: number) {}

  /** Grows whenever cells are set or removed. */
  get version(): number {
    return this.changes;
  }

  cellsOf(pathId: number): readonly FrontageCell[] {
    return this.cellsByPath.get(pathId) ?? [];
  }

  /** The cell a world block backs, if any. */
  cellOfTile(index: number): FrontageCell | undefined {
    return this.cellByTile.get(index);
  }

  /** Cells whose middle is over this block. */
  cellsOverBlock(index: number): readonly FrontageCell[] {
    return this.cellsByBlock.get(index) ?? [];
  }

  /** The cell covering a point (in blocks), if any. */
  cellAt(column: number, row: number): FrontageCell | undefined {
    return this.cellsNear(column, row).find((cell) => {
      const offsetColumn = column - cell.column;
      const offsetRow = row - cell.row;
      const along = offsetColumn * cell.tangentColumn + offsetRow * cell.tangentRow;
      const across = -offsetColumn * cell.tangentRow + offsetRow * cell.tangentColumn;
      return Math.abs(along) <= 0.5 && Math.abs(across) <= 0.5;
    });
  }

  /** Cells whose middle is over the block under a point or one of the eight around it. */
  cellsNear(column: number, row: number): FrontageCell[] {
    const blockColumn = Math.floor(column);
    const blockRow = Math.floor(row);
    const found: FrontageCell[] = [];
    for (let rowStep = -1; rowStep <= 1; rowStep++) {
      for (let columnStep = -1; columnStep <= 1; columnStep++) {
        const atColumn = blockColumn + columnStep;
        const atRow = blockRow + rowStep;
        if (atColumn < 0 || atRow < 0 || atColumn >= this.gridSize || atRow >= this.gridSize) continue;
        const cells = this.cellsByBlock.get(atRow * this.gridSize + atColumn);
        if (cells) found.push(...cells);
      }
    }
    return found;
  }

  all(): IterableIterator<FrontageCell> {
    return this.cellByTile.values();
  }

  /** Replace a path's cells. */
  set(pathId: number, cells: FrontageCell[]): void {
    this.remove(pathId);
    this.changes++;
    this.cellsByPath.set(pathId, cells);
    for (const cell of cells) {
      this.cellByTile.set(cell.tile, cell);
      const block = Math.floor(cell.row) * this.gridSize + Math.floor(cell.column);
      const over = this.cellsByBlock.get(block);
      if (over) over.push(cell);
      else this.cellsByBlock.set(block, [cell]);
    }
  }

  remove(pathId: number): void {
    const cells = this.cellsByPath.get(pathId);
    if (!cells) return;
    this.changes++;
    this.cellsByPath.delete(pathId);
    for (const cell of cells) {
      if (this.cellByTile.get(cell.tile) === cell) this.cellByTile.delete(cell.tile);
      const block = Math.floor(cell.row) * this.gridSize + Math.floor(cell.column);
      const over = this.cellsByBlock.get(block);
      if (over) {
        const position = over.indexOf(cell);
        if (position >= 0) over.splice(position, 1);
        if (over.length === 0) this.cellsByBlock.delete(block);
      }
    }
  }

  clear(): void {
    this.changes++;
    this.cellsByPath.clear();
    this.cellByTile.clear();
    this.cellsByBlock.clear();
  }
}
