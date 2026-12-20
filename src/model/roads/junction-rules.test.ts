import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN } from '../../config';
import { CityModel } from '../city/city-model';
import { indexAt } from '../map/grid';
import { SeededRandom } from '../shared/random';
import { hasCrosswalks, junctionControl } from './junction-rules';

describe('junctionControl', () => {
  it.each([
    ['small', 'small', 'open'],
    ['small', 'medium', 'stop'],
    ['large', 'small', 'stop'],
    ['medium', 'medium', 'signals'],
    ['medium', 'large', 'signals'],
    ['large', 'large', 'signals'],
  ] as const)('%s meeting %s is %s', (first, second, control) => {
    expect(junctionControl(first, second)).toBe(control);
    expect(junctionControl(second, first)).toBe(control);
  });

  it('puts crosswalks wherever an avenue or boulevard is involved, never where two roads meet', () => {
    expect(hasCrosswalks('open')).toBe(false);
    expect(hasCrosswalks('stop')).toBe(true);
    expect(hasCrosswalks('signals')).toBe(true);
  });
});

describe('junctions on the starting city', () => {
  const city = new CityModel(new SeededRandom(2));
  city.newCity();
  city.map.forEachTile((_tile, index) => { city.roads.updateRoadFeatures(index); });
  // The north–south boulevard is columns +12…+14; streets cross it every few rows.
  const boulevardColumns = [CITY_ORIGIN + 12, CITY_ORIGIN + 13, CITY_ORIGIN + 14];
  const streetRow = [...Array(26).keys()].map((offset) => CITY_ORIGIN + offset)
    .find((row) => city.map.tile(indexAt(CITY_ORIGIN + 11, row)).mainRoadTier === 'small' && city.map.tile(indexAt(CITY_ORIGIN + 13, row)).isJunction) ?? -1;

  it('has no lights where a road crosses the boulevard, and roads stop there', () => {
    expect(streetRow).toBeGreaterThan(0);
    for (const column of boulevardColumns) expect(city.map.tile(indexAt(column, streetRow)).hasSignals).toBe(false);
    // A car on the road, arriving from the west, stops before the boulevard …
    expect(city.roads.stopsBefore(indexAt(CITY_ORIGIN + 11, streetRow), indexAt(CITY_ORIGIN + 12, streetRow))).toBe(true);
    // … while boulevard traffic drives straight through.
    expect(city.roads.stopsBefore(indexAt(CITY_ORIGIN + 12, streetRow - 1), indexAt(CITY_ORIGIN + 12, streetRow))).toBe(false);
  });

  it('keeps lights where the two boulevards cross', () => {
    expect(city.map.tile(indexAt(CITY_ORIGIN + 13, CITY_ORIGIN + 14)).hasSignals).toBe(true);
  });
});
