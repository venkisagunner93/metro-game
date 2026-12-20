/* A building's plot: a rectangle of 1×1 up to 3×3 blocks of one zone, touching a road. Beside a
   road off the grid (a diagonal or curve) it's a rectangle of that road's zoning cells instead,
   lined up with the road (see LotSite). */

import { indexAt } from '../map/grid';
import type { ZoneKind } from '../map/tile';

/** The side of the lot that faces its street. */
export type Frontage = 'N' | 'S' | 'W' | 'E';

export type UseKind = 'home' | 'work' | 'mixed';

/**
 * Where a lot on zoning cells beside a road off the grid is: the world blocks backing its cells,
 * its middle (in blocks), and the angle its building is turned by to face the road (radians about
 * the vertical, from facing south). Its width runs along the road and its height back from it.
 */
export interface LotSite {
  tiles: number[];
  centreColumn: number;
  centreRow: number;
  angle: number;
}

/** What the city decided this building is; the player can override name, kind and use. */
export interface BuildingProperties {
  id: string;
  name: string;
  kind: UseKind;
  use: string;
  /** 0–1 share of spaces in use. */
  occupancy: number;
  edited: { name?: boolean; kind?: boolean; use?: boolean };
}

export class Lot {
  /** Given by the map's lot store when the lot is placed; 0 until then. */
  id = 0;
  readonly tiles: readonly number[];
  frontage: Frontage = 'S';
  properties: BuildingProperties | null = null;

  constructor(
    readonly column: number,
    readonly row: number,
    readonly width: number,
    readonly height: number,
    readonly zone: ZoneKind,
    /** 1 … 3 while standing; 0 once demolished. */
    public level: number,
    /** Re-rolled on every level change so the new building looks different. */
    public seed: number,
    /** Set for a lot on zoning cells beside a road off the grid; `column` and `row` are then the block under its middle. */
    readonly site: LotSite | null = null,
  ) {
    if (site) {
      this.tiles = [...site.tiles];
      return;
    }
    const tiles: number[] = [];
    for (let rowOffset = 0; rowOffset < height; rowOffset++) {
      for (let columnOffset = 0; columnOffset < width; columnOffset++) tiles.push(indexAt(column + columnOffset, row + rowOffset));
    }
    this.tiles = tiles;
  }

  /** A lot on zoning cells: `width` cells along the road by `height` back from it. */
  static onCells(site: LotSite, width: number, height: number, zone: ZoneKind, level: number, seed: number): Lot {
    return new Lot(Math.floor(site.centreColumn), Math.floor(site.centreRow), width, height, zone, level, seed, site);
  }

  /** The lot's middle, in blocks. */
  get centreColumn(): number {
    return this.site ? this.site.centreColumn : this.column + this.width / 2;
  }

  get centreRow(): number {
    return this.site ? this.site.centreRow : this.row + this.height / 2;
  }

  /** The top-left block; it carries the building in the renderer. */
  get anchorIndex(): number {
    return this.site ? (this.tiles[0] ?? indexAt(this.column, this.row)) : indexAt(this.column, this.row);
  }

  get area(): number {
    return this.width * this.height;
  }

  /** How many homes or workplaces this building holds. */
  get spaces(): number {
    const units = this.tiles.length * Math.max(1, this.level);
    const kind = this.properties?.kind ?? 'work';
    return kind === 'home' ? units * 4 : kind === 'mixed' ? units * 3 : units * 2;
  }
}
