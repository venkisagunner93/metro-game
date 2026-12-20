/* Lays out Port Ashford, the starting city, on an empty region. */

import { CITY_ORIGIN, CITY_SIZE, GRID_SIZE } from '../../config';
import type { BuildingNamer } from '../buildings/building-namer';
import type { CityMap } from '../map/city-map';
import type { ExitPlanner } from '../freeways/exit-planner';
import { indexAt, isInsideGrid, type Axis } from '../map/grid';
import type { LotPlanner } from '../buildings/lot-planner';
import { shuffled, type RandomSource } from '../shared/random';
import { laneOffsets, ROAD_TIERS, type RoadTier } from '../roads/road-tiers';
import { TileRecord, isZone, type ServiceKind, type TileKind } from '../map/tile';
import { defaultSeed } from '../map/storage/tile-encoding';

/** Streets run every STREET_SPACING blocks, offset by STREET_OFFSET. */
const STREET_SPACING = 6;
const STREET_OFFSET = 2;
/** Rows of the region-wide freeway's centre lane, relative to the city origin. */
export const FREEWAY_ROW_IN_CITY = 28;

/** Services placed at the start: [column, row in the city, width, height]. */
const STARTING_SERVICES: readonly (readonly [ServiceKind, number, number, number, number])[] = [
  ['School', 3, 3, 2, 2],
  ['Clinic', 15, 9, 2, 2],
  ['Police', 9, 16, 2, 2],
  ['Transit', 15, 3, 2, 1],
  ['Coal', 21, 21, 3, 3],
];

export class CityGenerator {
  constructor(
    private readonly map: CityMap,
    private readonly lotPlanner: LotPlanner,
    private readonly exitPlanner: ExitPlanner,
    private readonly namer: BuildingNamer,
    private readonly random: RandomSource,
  ) {}

  generate(): void {
    this.exitPlanner.reset();
    this.namer.reset();
    this.map.reset();
    this.layZonedLand();

    for (const [kind, column, row, width, height] of STARTING_SERVICES) this.placeService(kind, column, row, width, height);
    this.placeCentralPark();
    this.assignGridStreetAxes();
    this.layRoad('z', CITY_ORIGIN + 13, CITY_ORIGIN - 12, CITY_ORIGIN + 40, 'large');
    this.layRoad('x', CITY_ORIGIN + 14, CITY_ORIGIN, CITY_ORIGIN + 25, 'large');
    this.layStraightFreeway(CITY_ORIGIN + FREEWAY_ROW_IN_CITY);
    this.giveEveryRoadAnAxis();

    const exit = this.exitPlanner.planExitAt(indexAt(CITY_ORIGIN + 13, CITY_ORIGIN + FREEWAY_ROW_IN_CITY));
    if ('ramps' in exit && !exit.error) this.exitPlanner.buildExit(exit);

    this.growStartingBuildings();
  }

  /**
   * The base layer: a street grid, a strip of park, homes in the west, shops in the middle,
   * industry in the south-east. Each zoned block gets a starting level that rises towards the centre.
   * Only the city's own blocks are written: the rest of the map stays untouched grass.
   */
  private layZonedLand(): void {
    for (let cityRow = 0; cityRow < CITY_SIZE; cityRow++) {
      for (let cityColumn = 0; cityColumn < CITY_SIZE; cityColumn++) {
        const column = CITY_ORIGIN + cityColumn;
        const row = CITY_ORIGIN + cityRow;
        const kind = CityGenerator.startingKind(cityColumn, cityRow);
        if (kind === 'grass') continue;
        const hash = (column * 73 + row * 151 + column * row * 7) % 100;
        const tile = new TileRecord(kind, defaultSeed(column, row));
        if (isZone(kind)) tile.level = CityGenerator.startingLevel(hash, cityColumn, cityRow);
        this.map.setTile(indexAt(column, row), tile);
      }
    }
  }

  static startingKind(cityColumn: number, cityRow: number): TileKind {
    const inCity = cityColumn >= 0 && cityRow >= 0 && cityColumn < CITY_SIZE && cityRow < CITY_SIZE;
    if (!inCity) return 'grass';
    if (cityColumn % STREET_SPACING === STREET_OFFSET || cityRow % STREET_SPACING === STREET_OFFSET) return 'road';
    if (cityRow < 2 && cityColumn < 8) return 'park';
    if (cityColumn < 14) return 'R';
    if (cityColumn < 20) return 'C';
    if (cityRow >= 14) return 'I';
    return 'grass';
  }

  /** 0 for some empty lots, otherwise 1–3, higher near the centre of town. */
  static startingLevel(hash: number, cityColumn: number, cityRow: number): number {
    if (hash < 14) return 0;
    const closenessToCentre = Math.max(0, 1 - (Math.abs(cityColumn - 13) + Math.abs(cityRow - 9)) / 22);
    return Math.min(3, 1 + Math.floor((hash % 30) / 30 * 1.4 + closenessToCentre * 1.4));
  }

  private placeService(kind: ServiceKind, cityColumn: number, cityRow: number, width: number, height: number): void {
    const column = CITY_ORIGIN + cityColumn;
    const row = CITY_ORIGIN + cityRow;
    for (let alongRow = row; alongRow < row + height; alongRow++) {
      for (let alongColumn = column; alongColumn < column + width; alongColumn++) {
        const tile = new TileRecord(kind, 0.5, 1);
        tile.serviceRole = alongColumn === column && alongRow === row ? 'anchor' : 'part';
        this.map.setTile(indexAt(alongColumn, alongRow), tile);
      }
    }
  }

  private placeCentralPark(): void {
    for (let row = CITY_ORIGIN + 9; row < CITY_ORIGIN + 11; row++) {
      for (let column = CITY_ORIGIN + 9; column < CITY_ORIGIN + 11; column++) this.map.setTile(indexAt(column, row), new TileRecord('park', 0.3, 1));
    }
  }

  /** Grid streets run along x on street rows and along z on street columns; crossings get both. */
  private assignGridStreetAxes(): void {
    this.map.forEachTile((tile, index) => {
      if (!tile.isRoad) return;
      const cityColumn = (index % GRID_SIZE) - CITY_ORIGIN;
      const cityRow = Math.floor(index / GRID_SIZE) - CITY_ORIGIN;
      if (cityRow % STREET_SPACING === STREET_OFFSET) tile.setRoadAxis('x', { tier: 'small', lane: 0, width: 1 });
      if (cityColumn % STREET_SPACING === STREET_OFFSET) tile.setRoadAxis('z', { tier: 'small', lane: 0, width: 1 });
    });
  }

  /** A straight road along `axis`, centred on `line`, from `from` to `to` inclusive. */
  private layRoad(axis: Axis, line: number, from: number, to: number, tier: RoadTier): void {
    const width = ROAD_TIERS[tier].widthInBlocks;
    laneOffsets(tier).forEach((offset, lane) => {
      for (let along = from; along <= to; along++) {
        const column = axis === 'x' ? along : line + offset;
        const row = axis === 'x' ? line + offset : along;
        if (!isInsideGrid(column, row)) continue;
        const index = indexAt(column, row);
        let tile = this.map.tile(index);
        if (!tile.isRoad) tile = this.map.setTile(index, new TileRecord('road', tile.seed));
        tile.setRoadAxis(axis, { tier, lane, width });
      }
    });
  }

  /** Three deck lanes across the whole region, raised over whatever is below. */
  private layStraightFreeway(centreRow: number): void {
    [-1, 0, 1].forEach((offset, lane) => {
      for (let column = 0; column < GRID_SIZE; column++) {
        const index = indexAt(column, centreRow + offset);
        let tile = this.map.tile(index);
        if (!tile.isRoad) tile = this.map.setTile(index, new TileRecord('elevated', tile.seed));
        tile.elevated = { type: 'deck', axis: 'x', lane, droppedForExit: null, dropOpen: false };
      }
    });
  }

  private giveEveryRoadAnAxis(): void {
    this.map.forEachTile((tile) => {
      if (tile.isRoad && !tile.roadAxes.x && !tile.roadAxes.z) tile.setRoadAxis('x', { tier: 'small', lane: 0, width: 1 });
    });
  }

  /** Form lots on zoned blocks in random order; blocks left without a lot become empty land. */
  private growStartingBuildings(): void {
    const candidates = this.map.findIndices((tile) => isZone(tile.kind) && tile.level > 0);
    for (const index of shuffled(this.random, candidates)) {
      const tile = this.map.tile(index);
      if (!tile.lot) this.lotPlanner.formLot(index, tile.level);
    }
    this.map.forEachTile((tile) => { if (isZone(tile.kind) && !tile.lot) tile.level = 0; });
  }
}
