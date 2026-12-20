/* Lays out small towns straight onto the map, for the large-world benchmark: a grid of streets
   with lots of homes, shops and some industry on every block, no simulation needed.

   A town is 21 × 21 blocks: streets every 5 blocks both ways, and between them 4 × 4 superblocks
   cut into eight lots one block wide and two deep, so every lot faces a street. */

import type { CityMap } from '../model/map/city-map';
import { indexAt } from '../model/map/grid';
import { Lot } from '../model/buildings/lot';
import type { LotPlanner } from '../model/buildings/lot-planner';
import type { RandomSource } from '../model/shared/random';
import type { ZoneKind } from '../model/map/tile';

export const TOWN_SIZE = 21;
const STREET_EVERY = 5;

export class TownBuilder {
  constructor(
    private readonly map: CityMap,
    private readonly lotPlanner: LotPlanner,
  ) {}

  /** Build a town with its top-left corner at (column, row). Returns the number of lots. */
  build(column: number, row: number, random: RandomSource): number {
    this.layStreets(column, row);
    let lots = 0;
    for (let blockRow = 0; blockRow < TOWN_SIZE - 1; blockRow += STREET_EVERY) {
      for (let blockColumn = 0; blockColumn < TOWN_SIZE - 1; blockColumn += STREET_EVERY) {
        lots += this.fillSuperblock(column + blockColumn + 1, row + blockRow + 1, this.zoneFor(blockColumn, blockRow, random), random);
      }
    }
    return lots;
  }

  private layStreets(column: number, row: number): void {
    for (let along = 0; along < TOWN_SIZE; along++) {
      for (let line = 0; line < TOWN_SIZE; line += STREET_EVERY) {
        this.street(column + along, row + line, 'x');
        this.street(column + line, row + along, 'z');
      }
    }
  }

  private street(column: number, row: number, axis: 'x' | 'z'): void {
    const index = indexAt(column, row);
    let tile = this.map.tile(index);
    if (!tile.isRoad) tile = this.map.setTile(index, tile.convertTo('road'));
    tile.setRoadAxis(axis, { tier: 'small', lane: 0, width: 1 });
  }

  /** Shops in the middle, industry in one corner, homes elsewhere. */
  private zoneFor(blockColumn: number, blockRow: number, random: RandomSource): ZoneKind {
    const centre = (TOWN_SIZE - 1) / 2 - STREET_EVERY / 2;
    if (Math.abs(blockColumn - centre) <= STREET_EVERY && Math.abs(blockRow - centre) <= STREET_EVERY) return 'C';
    if (blockColumn === 0 && blockRow === 0) return 'I';
    return random.next() < 0.1 ? 'C' : 'R';
  }

  /** Eight lots, each one block wide and two deep, on a 4 × 4 superblock. */
  private fillSuperblock(column: number, row: number, zone: ZoneKind, random: RandomSource): number {
    let lots = 0;
    for (const lotRow of [row, row + 2]) {
      for (let lotColumn = column; lotColumn < column + 4; lotColumn++) {
        const level = 1 + Math.floor(random.next() * 3);
        const lot = new Lot(lotColumn, lotRow, 1, 2, zone, level, random.next());
        for (const tileIndex of lot.tiles) {
          let tile = this.map.tile(tileIndex);
          if (tile.kind !== zone) tile = this.map.setTile(tileIndex, tile.convertTo(zone));
          tile.lot = lot;
          tile.level = level;
        }
        lot.frontage = this.lotPlanner.frontageOf(lot);
        lots++;
      }
    }
    return lots;
  }
}
