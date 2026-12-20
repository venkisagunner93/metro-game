/* Lays out the zoning cells along roads off the grid, and keeps them true as the map changes.

   Cells line up with their road: rows FRONTAGE_DEPTH deep on both sides, turning with the road.
   A cell exists only on open land clear of every road and of other cells (the first road there
   keeps its cells), and each is backed by a free world block at or beside its middle. */

import type { LotPlanner } from '../buildings/lot-planner';
import type { CityMap } from '../map/city-map';
import { indexAt, isInsideGrid } from '../map/grid';
import type { FrontageCell } from '../map/storage/frontage-store';
import { TileRecord, isZone } from '../map/tile';
import type { RoadNetwork } from './road-network';
import type { FrontagePlace, RoadPath } from './road-path';

/** How many rows of cells each side of a road: as deep as the deepest lot. */
export const FRONTAGE_DEPTH = 3;
/** A cell's middle keeps this far from every road's edge (a little under half a cell). */
const ROAD_CLEARANCE = 0.42;
/** Two cells' middles closer than this overlap too much: the later one isn't made. */
const CELL_SPACING = 0.8;

export class FrontagePlanner {
  constructor(
    private readonly map: CityMap,
    private readonly roads: RoadNetwork,
    private readonly lotPlanner: LotPlanner,
  ) {}

  /**
   * Give a new path its cells. Cells of the path it replaces (when a road is extended) that are
   * still in place keep their backing blocks, and so their zones and buildings; the rest are let go.
   */
  pathAdded(path: RoadPath, replaced?: RoadPath): void {
    const carried = replaced ? [...this.map.frontage.cellsOf(replaced.id)] : [];
    if (replaced) this.map.frontage.remove(replaced.id);
    const cells = this.layOut(path, carried);
    const kept = new Set(cells.map((cell) => cell.tile));
    for (const old of carried) if (!kept.has(old.tile)) this.release(old.tile);
    this.map.frontage.set(path.id, cells);
    for (const cell of cells) this.map.markChanged(cell.tile);
  }

  /** A path is gone: its cells go, and their blocks return to grass. */
  pathRemoved(path: RoadPath): void {
    const cells = [...this.map.frontage.cellsOf(path.id)];
    this.map.frontage.remove(path.id);
    for (const cell of cells) this.release(cell.tile);
  }

  /** Put back saved cells: [place number, backing block] pairs for a path. */
  restore(path: RoadPath, saved: readonly (readonly [number, number])[]): void {
    const places = new Map(path.frontagePlaces(FRONTAGE_DEPTH).map((place) => [place.number, place]));
    const cells: FrontageCell[] = [];
    for (const [number, tile] of saved) {
      const place = places.get(number);
      if (place) cells.push({ ...place, path, tile });
    }
    this.map.frontage.set(path.id, cells);
  }

  /** After roads change: drop cells a road now runs over, or whose backing block was taken. */
  revalidate(): void {
    for (const path of this.map.paths.all()) {
      const cells = this.map.frontage.cellsOf(path.id);
      const valid = cells.filter((cell) => {
        const tile = this.map.tile(cell.tile);
        return (tile.kind === 'grass' || isZone(tile.kind)) && this.isClearOfRoads(cell);
      });
      if (valid.length === cells.length) continue;
      const kept = new Set(valid);
      for (const cell of cells) if (!kept.has(cell)) this.release(cell.tile);
      this.map.frontage.set(path.id, valid);
    }
  }

  /** The cells a path gets, in order from the road outwards. */
  private layOut(path: RoadPath, carried: readonly FrontageCell[]): FrontageCell[] {
    const places = path.frontagePlaces(FRONTAGE_DEPTH).sort((first, second) => first.depth - second.depth || first.number - second.number);
    const cells: FrontageCell[] = [];
    const taken = new Set<number>();
    for (const place of places) {
      if (!this.isClearOfRoads(place)) continue;
      // Clear of other roads' cells, and of this road's own (inside a bend they crowd together).
      const crowded = (other: FrontagePlace) => Math.hypot(other.column - place.column, other.row - place.row) < CELL_SPACING;
      const before = carried.find((old) => Math.hypot(old.column - place.column, old.row - place.row) < 0.05);
      if (cells.some(crowded) || this.map.frontage.cellsNear(place.column, place.row).some((other) => other.path !== path && crowded(other))) continue;
      const tile = before && !taken.has(before.tile) ? before.tile : this.freeBlockFor(place, taken, carried);
      if (tile < 0) continue;
      taken.add(tile);
      cells.push({ ...place, path, tile });
    }
    return cells;
  }

  /** A cell's middle must be off every road: bands of roads off the grid, and grid road blocks. */
  private isClearOfRoads(place: FrontagePlace): boolean {
    if (this.roads.pathCovers(place.column, place.row, ROAD_CLEARANCE)) return false;
    for (const [columnStep, rowStep] of [[0, 0], [ROAD_CLEARANCE, 0], [-ROAD_CLEARANCE, 0], [0, ROAD_CLEARANCE], [0, -ROAD_CLEARANCE]] as const) {
      const column = Math.floor(place.column + columnStep);
      const row = Math.floor(place.row + rowStep);
      if (!isInsideGrid(column, row)) return false;
      const tile = this.map.tile(indexAt(column, row));
      if (tile.isRoad && (tile.roadAxes.x !== undefined || tile.roadAxes.z !== undefined)) return false;
    }
    return true;
  }

  /**
   * A free world block to back a cell: the one under its middle if it can be, else the nearest
   * beside it. Free means open grass that no other cell uses and no grid road's zoning reaches.
   * −1 when the cell's own spot is built on, or nothing near is free.
   */
  private freeBlockFor(place: FrontagePlace, taken: ReadonlySet<number>, carried: readonly FrontageCell[]): number {
    const column = Math.floor(place.column);
    const row = Math.floor(place.row);
    if (!isInsideGrid(column, row)) return -1;
    const under = this.map.tile(indexAt(column, row));
    const carriedTiles = new Set(carried.map((cell) => cell.tile));
    // The land under the cell must be open: grass, a road off the grid's own block, or another cell's backing block.
    const underIsOpen = under.kind === 'grass' || this.map.frontage.cellOfTile(indexAt(column, row)) !== undefined || carriedTiles.has(indexAt(column, row))
      || (under.isRoad && !under.roadAxes.x && !under.roadAxes.z);
    // Land a grid road's zoning reaches belongs to that road's blocks.
    if (!underIsOpen || this.roads.zoneReachAt(indexAt(column, row)) !== null) return -1;
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let rowStep = -1; rowStep <= 1; rowStep++) {
      for (let columnStep = -1; columnStep <= 1; columnStep++) {
        if (!isInsideGrid(column + columnStep, row + rowStep)) continue;
        const index = indexAt(column + columnStep, row + rowStep);
        const tile = this.map.tile(index);
        if (tile.kind !== 'grass' || tile.lot || taken.has(index) || carriedTiles.has(index) || this.map.frontage.cellOfTile(index)) continue;
        if (this.roads.zoneReachAt(index) !== null) continue;
        const distance = Math.hypot(column + columnStep + 0.5 - place.column, row + rowStep + 0.5 - place.row);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
    }
    return best;
  }

  /** A cell's backing block goes back to grass, with whatever was built on it. */
  private release(index: number): void {
    const tile = this.map.tile(index);
    if (!isZone(tile.kind)) return;
    if (tile.lot) this.lotPlanner.removeLot(tile.lot);
    this.map.setTile(index, new TileRecord('grass', tile.seed));
    this.map.markChangedAround(index);
  }
}
