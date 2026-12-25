import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_ORIGIN, GRID_SIZE } from '../../../../src/config';
import { CityGenerator, FREEWAY_ROW_IN_CITY } from '../../../../src/model/city/city-generator';
import { CityModel } from '../../../../src/model/city/city-model';
import { indexAt } from '../../../../src/model/map/grid';
import type { Lot } from '../../../../src/model/buildings/lot';
import { SeededRandom } from '../../../../src/model/shared/random';
import { isZone } from '../../../../src/model/map/tile';

describe('CityGenerator layout rules', () => {
  it.each([
    [2, 0, 'road'], [0, 2, 'road'], [0, 0, 'park'], [0, 3, 'R'], [15, 3, 'C'], [21, 15, 'I'], [21, 3, 'grass'], [-1, 0, 'grass'], [26, 5, 'grass'],
  ])('puts a %s, %s city block as %s', (cityColumn, cityRow, expected) => {
    expect(CityGenerator.startingKind(cityColumn, cityRow)).toBe(expected);
  });

  it('leaves some lots empty and builds higher near the centre', () => {
    expect(CityGenerator.startingLevel(10, 13, 9)).toBe(0);
    expect(CityGenerator.startingLevel(29, 13, 9)).toBe(3);
    expect(CityGenerator.startingLevel(14, 0, 25)).toBe(1);
  });
});

describe('a generated city', () => {
  const city = new CityModel(new SeededRandom(1));
  beforeAll(() => { city.newCity(); });
  const at = (column: number, row: number) => city.map.tile(indexAt(column, row));

  it('places each starting service with one anchor block', () => {
    expect(at(CITY_ORIGIN + 3, CITY_ORIGIN + 3).kind).toBe('School');
    expect(at(CITY_ORIGIN + 3, CITY_ORIGIN + 3).serviceRole).toBe('anchor');
    expect(at(CITY_ORIGIN + 4, CITY_ORIGIN + 4).serviceRole).toBe('part');
    expect(at(CITY_ORIGIN + 23, CITY_ORIGIN + 23).kind).toBe('Coal');
  });

  it('lays the two boulevards as three-lane large roads crossing at a junction', () => {
    const crossing = at(CITY_ORIGIN + 13, CITY_ORIGIN + 14);
    expect(crossing.roadAxes.x).toEqual({ tier: 'large', lane: 1, width: 3 });
    expect(crossing.roadAxes.z).toEqual({ tier: 'large', lane: 1, width: 3 });
  });

  it('runs a freeway deck across the whole region', () => {
    const centreRow = CITY_ORIGIN + FREEWAY_ROW_IN_CITY;
    for (let column = 0; column < GRID_SIZE; column += 7) {
      expect(at(column, centreRow - 1).deck?.lane).toBe(0);
      expect(at(column, centreRow).deck?.lane).toBe(1);
      expect(at(column, centreRow + 1).deck?.lane).toBe(2);
    }
  });

  it('builds one exit of four ramps where the boulevard passes under the freeway', () => {
    const ramps = city.map.findIndices((tile) => tile.ramp !== null).map((index) => city.map.tile(index).ramp);
    expect(new Set(ramps.map((ramp) => ramp?.exitId)).size).toBe(1);
    expect(new Set(ramps.map((ramp) => ramp?.id)).size).toBe(4);
    for (const ramp of ramps) expect(city.map.tile(ramp?.footIndex ?? -1).isRoad).toBe(true);
  });

  it('gives every built zone block a lot that fronts a street, with a unique building id', () => {
    const lots = new Set<Lot>();
    city.map.forEachTile((tile) => {
      if (!isZone(tile.kind)) return;
      if (tile.level > 0) expect(tile.lot).not.toBeNull();
      if (tile.lot) lots.add(tile.lot);
    });
    expect(lots.size).toBeGreaterThan(50);
    for (const lot of lots) expect(city.lotPlanner.lotTouchesStreet(lot)).toBe(true);
    const ids = [...lots].map((lot) => lot.properties?.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('reports a full rebuild to the renderer', () => {
    expect(city.map.takeChanges().fullRebuild).toBe(true);
    expect(city.map.takeChanges().fullRebuild).toBe(false);
  });
});
