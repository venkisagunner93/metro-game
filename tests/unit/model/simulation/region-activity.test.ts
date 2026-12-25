import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN, HALF_GRID } from '../../../../src/config';
import { CityModel } from '../../../../src/model/city/city-model';
import { MAX_CATCH_UP_DAYS } from '../../../../src/model/simulation/city-simulation';
import { indexAt } from '../../../../src/model/map/grid';
import { SeededRandom } from '../../../../src/model/shared/random';
import { CHUNK_SIZE } from '../../../../src/model/map/storage/chunked-tile-store';
import { FOCUS_RADIUS_CHUNKS, RECENT_EDIT_DAYS, RegionActivity } from '../../../../src/model/simulation/region-activity';

describe('RegionActivity', () => {
  const chunksPerSide = 80;
  const key = (chunkColumn: number, chunkRow: number) => chunkRow * chunksPerSide + chunkColumn;

  it('is active around the focus and nowhere else', () => {
    const activity = new RegionActivity(chunksPerSide);
    activity.setFocus(40 * CHUNK_SIZE + 5, 40 * CHUNK_SIZE + 5);
    expect(activity.isActive(key(40, 40), 0)).toBe(true);
    expect(activity.isActive(key(40 + FOCUS_RADIUS_CHUNKS, 40), 0)).toBe(true);
    expect(activity.isActive(key(40 + FOCUS_RADIUS_CHUNKS + 1, 40), 0)).toBe(false);
    expect(activity.activeChunks(0)).toHaveLength((2 * FOCUS_RADIUS_CHUNKS + 1) ** 2);
  });

  it('keeps an edited chunk active for a while after the player leaves', () => {
    const activity = new RegionActivity(chunksPerSide);
    activity.setFocus(0, 0);
    activity.noteEdit(key(60, 60), 100);
    expect(activity.activeChunks(100 + RECENT_EDIT_DAYS)).toContain(key(60, 60));
    expect(activity.activeChunks(101 + RECENT_EDIT_DAYS)).not.toContain(key(60, 60));
  });

  it('reports the days a chunk missed since it was last simulated', () => {
    const activity = new RegionActivity(chunksPerSide);
    expect(activity.takeMissedDays(7, 100)).toBe(0);
    expect(activity.takeMissedDays(7, 101)).toBe(0);
    expect(activity.takeMissedDays(7, 150)).toBe(48);
  });
});

/** A city with a 30 × 30 district of homes zoned far from the starting city, along a street. */
function cityWithDistantDistrict(seed: number): { city: CityModel; district: number[] } {
  const city = new CityModel(new SeededRandom(seed));
  city.newCity();
  const firstColumn = HALF_GRID + 300;
  const firstRow = HALF_GRID + 300;
  const street = city.editor.planRoad(indexAt(firstColumn, firstRow - 1), indexAt(firstColumn + 29, firstRow - 1), 'small');
  city.editor.buildRoad(street);
  const district: number[] = [];
  for (let row = firstRow; row < firstRow + 30; row++) {
    for (let column = firstColumn; column < firstColumn + 30; column++) {
      const index = indexAt(column, row);
      city.editor.paint(index, 'zone', { zone: 'R', service: 'School' });
      district.push(index);
    }
  }
  return { city, district };
}

function builtLevels(city: CityModel, blocks: readonly number[]): number {
  return blocks.reduce((sum, index) => sum + city.map.tile(index).level, 0);
}

describe('regional simulation', () => {
  it('keeps the starting city growing around the default focus', () => {
    const city = new CityModel(new SeededRandom(3));
    city.newCity();
    const before = city.map.totals.homeLevels + city.map.totals.commercialLevels + city.map.totals.industrialLevels;
    for (let day = 0; day < 60; day++) city.simulation.advanceDay();
    const after = city.map.totals.homeLevels + city.map.totals.commercialLevels + city.map.totals.industrialLevels;
    expect(after).not.toBe(before);
  });

  it('grows a district the player just zoned, even with the camera elsewhere', () => {
    const { city, district } = cityWithDistantDistrict(11);
    for (let day = 0; day < 20; day++) city.simulation.advanceDay();
    expect(builtLevels(city, district)).toBeGreaterThan(0);
  });

  it('leaves a dormant district alone, then makes up the missed days when the player comes back', () => {
    const { city, district } = cityWithDistantDistrict(12);
    // Simulate once so the district's chunks are known, then let the edit memory lapse.
    city.simulation.advanceDay();
    for (let day = 0; day <= RECENT_EDIT_DAYS; day++) city.simulation.advanceDay();
    const whenLeft = builtLevels(city, district);
    for (let day = 0; day < 100; day++) city.simulation.advanceDay();
    expect(builtLevels(city, district)).toBe(whenLeft);

    city.simulation.activity.setFocus(HALF_GRID + 315, HALF_GRID + 315);
    city.simulation.advanceDay();
    expect(builtLevels(city, district)).toBeGreaterThan(whenLeft);
  });

  it('catches up the same way whenever the player returns, for the same history', () => {
    const outcomes = [0, 1].map(() => {
      const { city, district } = cityWithDistantDistrict(13);
      for (let day = 0; day <= RECENT_EDIT_DAYS + 1; day++) city.simulation.advanceDay();
      for (let day = 0; day < MAX_CATCH_UP_DAYS; day++) city.simulation.advanceDay();
      city.simulation.activity.setFocus(HALF_GRID + 315, HALF_GRID + 315);
      city.simulation.advanceDay();
      return district.map((index) => city.map.tile(index).level).join('');
    });
    expect(outcomes[0]).toBe(outcomes[1]);
  });

  it('never grows land outside the active chunks', () => {
    const city = new CityModel(new SeededRandom(14));
    city.newCity();
    // Homes along a street ten chunks from the focus, placed straight on the map: no player edit.
    const firstColumn = CITY_ORIGIN + 10 * CHUNK_SIZE;
    const zoned: number[] = [];
    for (let column = firstColumn; column < firstColumn + 30; column++) {
      for (const streetRow of [CITY_ORIGIN, CITY_ORIGIN + 3]) {
        const road = city.map.setTile(indexAt(column, streetRow), city.map.tile(indexAt(column, streetRow)).convertTo('road'));
        road.setRoadAxis('x', { tier: 'small', lane: 0, width: 1 });
      }
      for (const homeRow of [CITY_ORIGIN + 1, CITY_ORIGIN + 2]) {
        const home = indexAt(column, homeRow);
        city.map.setTile(home, city.map.tile(home).convertTo('R'));
        zoned.push(home);
      }
    }
    // Low taxes keep demand for homes up, so growth is quick once the land wakes.
    city.treasury.adjustTaxRate(-7);
    for (let day = 0; day < 120; day++) city.simulation.advanceDay();
    expect(builtLevels(city, zoned)).toBe(0);
    // Looking there wakes it up.
    city.simulation.activity.setFocus(firstColumn + 15, CITY_ORIGIN);
    for (let day = 0; day < 30; day++) city.simulation.advanceDay();
    expect(builtLevels(city, zoned)).toBeGreaterThan(0);
  });
});
