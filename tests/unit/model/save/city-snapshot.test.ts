import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN, GRID_SIZE } from '../../../../src/config';
import { CityModel } from '../../../../src/model/city/city-model';
import { indexAt } from '../../../../src/model/map/grid';
import { SeededRandom } from '../../../../src/model/shared/random';
import { captureCity, isLoadable, restoreCity } from '../../../../src/model/save/city-snapshot';

/** A city with some history: a road and a zone painted, a freeway half built, two months gone by. */
function playedCity(): CityModel {
  const city = new CityModel(new SeededRandom(21));
  city.newCity();
  const row = CITY_ORIGIN + 18;
  city.editor.buildRoad(city.editor.planRoad(indexAt(CITY_ORIGIN + 30, row), indexAt(CITY_ORIGIN + 36, row), 'medium'));
  city.editor.paint(indexAt(CITY_ORIGIN + 32, row + 3), 'zone', { zone: 'C', service: 'School' });
  city.freeways.syncPlans([{ id: 3, points: [[CITY_ORIGIN - 20, CITY_ORIGIN + 5], [CITY_ORIGIN + 60, CITY_ORIGIN + 5]], build: true }]);
  for (let day = 0; day < 60; day++) city.simulation.advanceDay();
  return city;
}

/** Every stored block's fields, plus lots and structures, as text: equal cities give equal text. */
function describeCity(city: CityModel): string {
  const lines: string[] = [];
  for (const chunk of city.map.builtChunks()) {
    for (const index of city.map.indicesInChunk(chunk.chunkColumn, chunk.chunkRow)) {
      const tile = city.map.tile(index);
      lines.push(`${String(index)} ${tile.kind} ${String(tile.level)} ${tile.seed.toFixed(4)} ${JSON.stringify(tile.roadAxes)} ${String(tile.lot?.id ?? 0)} ${String(tile.freewayRouteId)} ${String(tile.hasSignals)} ${JSON.stringify(tile.elevated)}`);
    }
  }
  lines.sort();
  for (const lot of [...city.map.lots.all()].sort((first, second) => first.id - second.id)) lines.push(JSON.stringify(lot));
  return lines.join('\n');
}

describe('city snapshots', () => {
  it('restores a played city exactly: blocks, lots, money, calendar and freeways', () => {
    const original = playedCity();
    const snapshot = captureCity(original, GRID_SIZE);
    // Through structured clone, as IndexedDB would store it.
    const stored = structuredClone(snapshot);

    const restored = new CityModel(new SeededRandom(99));
    restoreCity(restored, stored);

    expect(describeCity(restored)).toBe(describeCity(original));
    expect({ ...restored.map.totals }).toEqual({ ...original.map.totals });
    expect(restored.treasury.balance).toBe(original.treasury.balance);
    expect(restored.treasury.fromCitizens).toBe(original.treasury.fromCitizens);
    expect(restored.simulation.day).toBe(original.simulation.day);
    expect(restored.map.lots.nextLotId).toBe(original.map.lots.nextLotId);
    const route = restored.freeways.route(3);
    expect(route?.builtSamples).toBe(original.freeways.route(3)?.builtSamples);
    expect(route?.exits).toEqual(original.freeways.route(3)?.exits);
    expect(restored.map.freewayFeet).toEqual(original.map.freewayFeet);
  });

  it('keeps playing after a restore', () => {
    const restored = new CityModel(new SeededRandom(5));
    restoreCity(restored, structuredClone(captureCity(playedCity(), GRID_SIZE)));
    const before = restored.simulation.day;
    for (let day = 0; day < 40; day++) restored.simulation.advanceDay();
    expect(restored.simulation.day).toBe(before + 40);
    // Construction carries on from where it stopped.
    expect(restored.freeways.route(3)?.builtSamples).toBeGreaterThan(0);
  });

  it('saves only chunks with something in them, a few kilobytes each', () => {
    const city = playedCity();
    const snapshot = captureCity(city, GRID_SIZE);
    expect(snapshot.chunks.length).toBe(city.map.chunkCount);
    expect(snapshot.chunks.length).toBeLessThan(200);
    for (const chunk of snapshot.chunks) expect(chunk.blocks.byteLength).toBe(15 * 1024);
  });

  it('refuses a save from another map size or format', () => {
    const snapshot = captureCity(playedCity(), GRID_SIZE);
    expect(isLoadable(snapshot, GRID_SIZE)).toBe(true);
    expect(isLoadable(snapshot, GRID_SIZE / 2)).toBe(false);
    expect(isLoadable({ ...snapshot, state: { ...snapshot.state, format: 0 } }, GRID_SIZE)).toBe(false);
  });

  it('moves a chunk’s save version when a block or a building’s details change, and only that chunk’s', () => {
    const city = playedCity();
    const versions = () => new Map([...city.map.builtChunks()].map((chunk) => [chunk, city.map.saveVersionOf(chunk)]));
    const before = versions();
    const lot = [...city.map.lots.all()][0];
    if (!lot) throw new Error('the city has buildings');
    city.map.noteLotEdited(lot);
    const after = versions();
    const moved = [...before].filter(([chunk, version]) => after.get(chunk) !== version);
    expect(moved).toHaveLength(1);
    expect(moved[0]?.[0]).toBe(city.map.chunkAt(Math.floor(lot.column / 32), Math.floor(lot.row / 32)));
  });
});
