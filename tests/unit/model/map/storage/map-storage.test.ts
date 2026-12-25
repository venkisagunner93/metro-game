import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN, GRID_SIZE } from '../../../../../src/config';
import { CityMap } from '../../../../../src/model/map/city-map';
import { CityModel } from '../../../../../src/model/city/city-model';
import { TILE_COUNT, indexAt } from '../../../../../src/model/map/grid';
import { Lot } from '../../../../../src/model/buildings/lot';
import { SeededRandom } from '../../../../../src/model/shared/random';
import { TileRecord } from '../../../../../src/model/map/tile';
import { CHUNK_SIZE, ChunkedTileStore, TileChunk } from '../../../../../src/model/map/storage/chunked-tile-store';
import { decodeKind, decodeRoadLane, defaultSeed, encodeKind, encodeRoadLane, readServiceRole, writeServiceRole } from '../../../../../src/model/map/storage/tile-encoding';

describe('tile encoding', () => {
  it('round-trips every road lane the game uses', () => {
    for (const tier of ['small', 'medium', 'large', 'highway'] as const) {
      for (const width of [1, 2, 3]) {
        for (let lane = 0; lane < width; lane++) expect(decodeRoadLane(encodeRoadLane({ tier, lane, width }))).toEqual({ tier, lane, width });
      }
    }
    expect(encodeRoadLane(undefined)).toBe(0);
    expect(decodeRoadLane(0)).toBeUndefined();
  });

  it('keeps grass as kind 0, so empty memory reads as grass', () => {
    expect(encodeKind('grass')).toBe(0);
    expect(decodeKind(encodeKind('Transit'))).toBe('Transit');
  });

  it('packs the service role without disturbing other flags', () => {
    const flags = writeServiceRole(0b11, 'part');
    expect(readServiceRole(flags)).toBe('part');
    expect(flags & 0b11).toBe(0b11);
  });
});

describe('ChunkedTileStore', () => {
  it('reads untouched land as grass with its default seed, holding no chunks', () => {
    const store = new ChunkedTileStore(GRID_SIZE);
    const index = indexAt(70, 11);
    expect(store.read('kind', index)).toBe(0);
    expect(store.read('seed', index) / 65535).toBeCloseTo(defaultSeed(70, 11), 4);
    expect(store.chunkCount).toBe(0);
  });

  it('does not create a chunk for a write that changes nothing', () => {
    const store = new ChunkedTileStore(GRID_SIZE);
    store.write('flags', indexAt(5, 5), 0);
    expect(store.chunkCount).toBe(0);
  });

  it('creates exactly one chunk for a real change, and marks it modified', () => {
    const store = new ChunkedTileStore(GRID_SIZE);
    store.write('level', indexAt(CHUNK_SIZE + 3, 2), 2);
    expect(store.chunkCount).toBe(1);
    expect(store.read('level', indexAt(CHUNK_SIZE + 3, 2))).toBe(2);
    expect(store.allocatedIndices()).toContain(indexAt(CHUNK_SIZE + 3, 2));
    expect(store.allocatedIndices()).toHaveLength(CHUNK_SIZE * CHUNK_SIZE);
  });

  it('spends 15 bytes per block of an existing chunk', () => {
    expect(TileChunk.bytes).toBe(CHUNK_SIZE * CHUNK_SIZE * 15);
  });
});

describe('CityMap on chunked storage', () => {
  it('writes through a block view: kind, roads, flags, lot, structure and route', () => {
    const map = CityMap.empty();
    const index = indexAt(10, 10);
    const road = map.setTile(index, new TileRecord('road', 0.25));
    road.setRoadAxis('x', { tier: 'large', lane: 1, width: 3 });
    road.hasSignals = true;
    road.freewayRouteId = 7;
    road.elevated = { type: 'deck', axis: 'x', lane: 0, droppedForExit: null, dropOpen: false };
    const reread = map.tile(index);
    expect(reread.kind).toBe('road');
    expect(reread.seed).toBeCloseTo(0.25, 4);
    expect(reread.roadAxes).toEqual({ x: { tier: 'large', lane: 1, width: 3 } });
    expect(reread.hasSignals).toBe(true);
    expect(reread.medianGap).toBe(false);
    expect(reread.freewayRouteId).toBe(7);
    expect(reread.deck?.lane).toBe(0);

    const lot = new Lot(10, 11, 1, 1, 'R', 1, 0.5);
    map.tile(indexAt(10, 11)).lot = lot;
    expect(lot.id).toBeGreaterThan(0);
    expect(map.tile(indexAt(10, 11)).lot).toBe(lot);
  });

  it('holds the starting city in a handful of chunks instead of the whole map', () => {
    const city = new CityModel(new SeededRandom(1));
    city.newCity();
    const chunksPerSide = Math.ceil(GRID_SIZE / CHUNK_SIZE);
    expect(city.map.chunkCount).toBeLessThan(chunksPerSide * chunksPerSide);
    expect(city.map.tile(indexAt(CITY_ORIGIN - 20, CITY_ORIGIN - 20)).kind).toBe('grass');
    expect(TILE_COUNT).toBe(GRID_SIZE * GRID_SIZE);
  });

  it('starts empty again after reset', () => {
    const city = new CityModel(new SeededRandom(2));
    city.newCity();
    city.map.reset();
    expect(city.map.chunkCount).toBe(0);
    expect(city.map.lots.count).toBe(0);
  });
});

describe('running totals and indexes', () => {
  function recount(map: CityMap) {
    const totals = { homeLevels: 0, commercialLevels: 0, industrialLevels: 0, serviceBlocks: 0, roadBlocks: 0, zonedBlocks: 0 };
    map.forEachTile((tile) => {
      if (tile.kind === 'R' || tile.kind === 'C' || tile.kind === 'I') totals.zonedBlocks++;
      if (tile.kind === 'R') totals.homeLevels += tile.level;
      else if (tile.kind === 'C') totals.commercialLevels += tile.level;
      else if (tile.kind === 'I') totals.industrialLevels += tile.level;
      else if (['School', 'Clinic', 'Police', 'Transit', 'Coal'].includes(tile.kind)) totals.serviceBlocks++;
      else if (tile.isRoad) totals.roadBlocks++;
    });
    return totals;
  }

  it('match a full recount after growth, shrinking, road building and bulldozing', () => {
    const city = new CityModel(new SeededRandom(11));
    city.newCity();
    for (let day = 0; day < 60; day++) city.simulation.advanceDay();
    city.editor.buildRoad(city.editor.planRoad(indexAt(5, 5), indexAt(12, 5), 'medium'));
    const someLot = city.map.findIndices((tile) => tile.lot !== null)[0] ?? -1;
    city.editor.paint(someLot, 'bulldoze', { zone: 'R', service: 'School' });
    expect({ ...city.map.totals }).toEqual(recount(city.map));
  });

  it('adds up chunk by chunk to the whole map', () => {
    const city = new CityModel(new SeededRandom(12));
    city.newCity();
    let homeLevels = 0;
    for (const chunk of city.map.builtChunks()) homeLevels += city.map.chunkTotals(chunk.chunkRow * city.map.chunksPerSide + chunk.chunkColumn).homeLevels;
    expect(homeLevels).toBe(city.map.totals.homeLevels);
  });

  it('finds every lot through its chunk', () => {
    const city = new CityModel(new SeededRandom(13));
    city.newCity();
    let indexed = 0;
    for (const chunk of city.map.builtChunks()) indexed += city.map.lots.inChunk(chunk.chunkRow * city.map.chunksPerSide + chunk.chunkColumn).size;
    expect(indexed).toBe(city.map.lots.count);
    expect(indexed).toBeGreaterThan(50);
  });

  it('finds freeway structures through their chunk', () => {
    const city = new CityModel(new SeededRandom(14));
    city.newCity();
    let indexed = 0;
    for (const chunk of city.map.builtChunks()) indexed += city.map.structures.blocksInChunk(chunk.chunkRow * city.map.chunksPerSide + chunk.chunkColumn).size;
    expect(indexed).toBe(city.map.structures.count);
  });
});

describe('TileChunk.developedBounds', () => {
  it('wraps every block that is not grass, and follows changes', () => {
    const store = new ChunkedTileStore(GRID_SIZE);
    expect(store.chunkAt(0, 0)).toBeUndefined();
    store.write('kind', indexAt(3, 5), 4);
    store.write('kind', indexAt(10, 2), 4);
    const chunk = store.chunkAt(0, 0);
    expect(chunk?.developedBounds()).toEqual({ minColumn: 3, minRow: 2, maxColumn: 10, maxRow: 5 });
    store.write('kind', indexAt(10, 2), 0);
    expect(chunk?.developedBounds()).toEqual({ minColumn: 3, minRow: 5, maxColumn: 3, maxRow: 5 });
    store.write('kind', indexAt(3, 5), 0);
    expect(chunk?.developedBounds()).toBeNull();
  });
});
