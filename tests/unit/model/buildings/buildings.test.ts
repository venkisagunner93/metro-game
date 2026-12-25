import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN } from '../../../../src/config';
import { BuildingNamer, kindOfUse } from '../../../../src/model/buildings/building-namer';
import { CityMap } from '../../../../src/model/map/city-map';
import { indexAt } from '../../../../src/model/map/grid';
import { districtOf } from '../../../../src/model/city/inspector';
import { Lot } from '../../../../src/model/buildings/lot';
import { LotPlanner } from '../../../../src/model/buildings/lot-planner';
import { SeededRandom } from '../../../../src/model/shared/random';
import { TileRecord } from '../../../../src/model/map/tile';

/** A row of small street at row 10, with homes zoned on the row below it. */
function streetWithHomes(): { map: CityMap; planner: LotPlanner } {
  const map = CityMap.empty();
  for (let column = 0; column < 20; column++) {
    const road = new TileRecord('road', 0.5);
    road.roadAxes.x = { tier: 'small', lane: 0, width: 1 };
    map.setTile(indexAt(column, 10), road);
    for (const row of [11, 12, 13]) map.setTile(indexAt(column, row), new TileRecord('R', 0.5));
  }
  return { map, planner: new LotPlanner(map, new BuildingNamer(new SeededRandom(1)), new SeededRandom(2)) };
}

describe('LotPlanner', () => {
  it('forms a lot on zoned land along a street, facing it', () => {
    const { map, planner } = streetWithHomes();
    const lot = planner.formLot(indexAt(5, 11), 2);
    expect(lot).not.toBeNull();
    expect(lot?.frontage).toBe('N');
    expect(lot?.properties?.id).toBe('B-0001');
    for (const index of lot?.tiles ?? []) expect(map.tile(index).level).toBe(2);
  });

  it('never forms a lot out of reach of a street', () => {
    const { planner } = streetWithHomes();
    expect(planner.formLot(indexAt(5, 13), 1)?.row).not.toBe(13);
    const isolated = CityMap.empty();
    isolated.setTile(indexAt(50, 50), new TileRecord('R', 0.5));
    const isolatedPlanner = new LotPlanner(isolated, new BuildingNamer(new SeededRandom(1)), new SeededRandom(2));
    expect(isolatedPlanner.formLot(indexAt(50, 50), 1)).toBeNull();
  });

  it('shrinks a level-1 building away entirely', () => {
    const { map, planner } = streetWithHomes();
    const lot = planner.formLot(indexAt(5, 11), 1);
    if (!lot) throw new Error('expected a lot');
    planner.shrink(lot);
    expect(lot.level).toBe(0);
    expect(map.tile(indexAt(5, 11)).lot).toBeNull();
    expect(map.takeChanges().removedLots.has(lot)).toBe(true);
  });
});

describe('Lot', () => {
  it('counts spaces by kind and size', () => {
    const lot = new Lot(0, 0, 2, 2, 'R', 2, 0.5);
    lot.properties = { id: 'B-1', name: 'x', kind: 'home', use: 'Apartments', occupancy: 0.5, edited: {} };
    expect(lot.spaces).toBe(4 * 2 * 4);
    lot.properties.kind = 'work';
    expect(lot.spaces).toBe(4 * 2 * 2);
  });
});

describe('BuildingNamer', () => {
  it('classifies uses', () => {
    expect(kindOfUse('Apartments')).toBe('home');
    expect(kindOfUse('Café with apartments above')).toBe('mixed');
    expect(kindOfUse('Factory')).toBe('work');
  });

  it('switches the use with the kind, and renames unless the player named it', () => {
    const namer = new BuildingNamer(new SeededRandom(4));
    const properties = { id: 'B-1', name: 'Old name', kind: 'home' as const, use: 'Apartments', occupancy: 0.5, edited: {} };
    namer.edit(properties, 'kind', 'work');
    expect(properties.use).toBe('Café');
    expect(properties.name).toMatch(/Café$/);
    namer.edit(properties, 'name', 'Corner Spot');
    namer.edit(properties, 'use', 'Bakery');
    expect(properties.name).toBe('Corner Spot');
    expect(properties.edited).toEqual({ kind: true, use: true, name: true });
  });
});

describe('districtOf', () => {
  it('splits the city into four districts', () => {
    expect(districtOf(CITY_ORIGIN + 2, CITY_ORIGIN + 2)).toBe('Old Town');
    expect(districtOf(CITY_ORIGIN + 2, CITY_ORIGIN + 20)).toBe('Harbor');
    expect(districtOf(CITY_ORIGIN + 16, CITY_ORIGIN + 2)).toBe('Eastport');
    expect(districtOf(CITY_ORIGIN + 22, CITY_ORIGIN + 2)).toBe('Docklands');
  });
});
