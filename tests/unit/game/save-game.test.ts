import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN, GRID_SIZE } from '../../../src/config';
import { CityModel } from '../../../src/model/city/city-model';
import { indexAt } from '../../../src/model/map/grid';
import { SeededRandom } from '../../../src/model/shared/random';
import { Citizens, type CitizensSave } from '../../../src/game/citizens/citizens';
import { MemorySaveBackend, SaveGame, type PlannerRecord, type PlannerSave } from '../../../src/game/save-game';

class PlannerStub implements PlannerRecord {
  saved: PlannerSave = { plans: [], nextId: 1 };
  snapshot(): PlannerSave {
    return this.saved;
  }
  restore(saved: PlannerSave): void {
    this.saved = saved;
  }
}

function newGame(backend: MemorySaveBackend, seed = 1): { city: CityModel; saves: SaveGame; planner: PlannerStub; citizens: Citizens } {
  const city = new CityModel(new SeededRandom(seed));
  const planner = new PlannerStub();
  const citizens = new Citizens(() => 1);
  return { city, planner, citizens, saves: new SaveGame(city, planner, citizens, backend, GRID_SIZE) };
}

describe('SaveGame', () => {
  it('saves the citizens with the city, and brings them back as they were', async () => {
    const backend = new MemorySaveBackend();
    const first = newGame(backend);
    first.city.startEmpty();
    first.citizens.live(7);
    await first.saves.save();

    const second = newGame(backend, 2);
    expect(second.citizens.monthsLived).toBe(0);
    expect(await second.saves.load()).toBe(true);
    expect(second.citizens.snapshot()).toEqual(first.citizens.snapshot());
    expect(second.citizens.monthsLived).toBe(7);

    // The Citizens page reads the citizens without the map.
    expect(await backend.loadCitizens()).toEqual({ citizens: first.citizens.snapshot() });
  });

  it('puts wealth without an heir in the treasury, once', async () => {
    const backend = new MemorySaveBackend();
    const first = newGame(backend);
    first.city.startEmpty();
    await first.saves.save();
    const balance = first.city.treasury.balance;
    const leaveToCity = (wealthWithoutHeir: number) => backend.updateCitizens(({ citizens }) => ({ ...citizens as CitizensSave, wealthWithoutHeir }));
    const open = async () => {
      const game = newGame(backend);
      await game.saves.load();
      return game;
    };

    await leaveToCity(250_000);
    expect((await open()).city.treasury.balance).toBeCloseTo(balance + 0.25, 9);
    // That map was closed without saving, so the money comes in again, and then stays.
    const second = await open();
    expect(second.city.treasury.balance).toBeCloseTo(balance + 0.25, 9);
    await second.saves.save();
    expect((await open()).city.treasury.balance).toBeCloseTo(balance + 0.25, 9);

    // Later, only what is new comes in.
    await leaveToCity(400_000);
    expect((await open()).city.treasury.balance).toBeCloseTo(balance + 0.4, 9);
  });

  it('has no citizens to read or change before anything is saved', async () => {
    const backend = new MemorySaveBackend();
    expect(await backend.loadCitizens()).toBeNull();
    expect(await backend.updateCitizens(() => new Citizens().snapshot())).toBe(false);
    expect(await backend.loadCitizens()).toBeNull();
  });

  it('keeps months lived on the Citizens page when a map with older citizens saves', async () => {
    const backend = new MemorySaveBackend();
    const { city, saves } = newGame(backend);
    city.startEmpty();
    await saves.save();

    const lived = new Citizens(() => 1);
    lived.live(12);
    expect(await backend.updateCitizens(() => lived.snapshot())).toBe(true);
    await saves.save();
    expect(await backend.loadCitizens()).toEqual({ citizens: lived.snapshot() });

    // A new city does start them again.
    saves.startNewCity();
    await saves.save();
    expect(await backend.loadCitizens()).toEqual({ citizens: new Citizens(() => 1).snapshot() });
  });

  it('finds nothing to load at first, and loads what it saved', async () => {
    const backend = new MemorySaveBackend();
    const first = newGame(backend);
    expect(await first.saves.load()).toBe(false);
    first.city.newCity();
    // Zones keep to roads: lay one beside the block first.
    first.city.editor.buildRoad(first.city.editor.planRoad(indexAt(CITY_ORIGIN + 30, CITY_ORIGIN + 22), indexAt(CITY_ORIGIN + 34, CITY_ORIGIN + 22), 'small'));
    first.city.editor.paint(indexAt(CITY_ORIGIN + 32, CITY_ORIGIN + 21), 'zone', { zone: 'I', service: 'School' });
    first.planner.saved = { plans: [{ id: 4, points: [[1, 2], [3, 4]], build: false, exitMarks: [] }], nextId: 5 };
    await first.saves.save();

    const second = newGame(backend, 2);
    expect(await second.saves.load()).toBe(true);
    expect(second.city.map.tile(indexAt(CITY_ORIGIN + 32, CITY_ORIGIN + 21)).kind).toBe('I');
    expect(second.city.map.totals).toEqual(first.city.map.totals);
    expect(second.planner.saved.nextId).toBe(5);
  });

  it('writes only chunks that changed since the last save', async () => {
    const backend = new MemorySaveBackend();
    const { city, saves } = newGame(backend);
    city.newCity();
    const everything = await saves.save();
    expect(everything).toBe(city.map.chunkCount);
    expect(await saves.save()).toBe(0);
    city.editor.paint(indexAt(CITY_ORIGIN + 32, CITY_ORIGIN + 21), 'park', { zone: 'R', service: 'School' });
    expect(await saves.save()).toBe(1);
  });

  it('replaces the whole save after a new city', async () => {
    const backend = new MemorySaveBackend();
    const { city, saves } = newGame(backend);
    city.newCity();
    // A block far out, in a chunk the new city won't have.
    city.editor.paint(indexAt(CITY_ORIGIN + 500, CITY_ORIGIN + 500), 'park', { zone: 'R', service: 'School' });
    await saves.save();
    const withFarPark = backend.chunkCount;
    city.newCity();
    saves.startNewCity();
    await saves.save();
    expect(backend.chunkCount).toBe(withFarPark - 1);
    expect(backend.chunkCount).toBe(city.map.chunkCount);
  });

  it('runs saves one after another', async () => {
    const backend = new MemorySaveBackend();
    const { city, saves } = newGame(backend);
    city.newCity();
    const [first, second] = await Promise.all([saves.save(), saves.save()]);
    expect(first).toBe(city.map.chunkCount);
    expect(second).toBe(0);
    expect(backend.writes).toBe(2);
  });
});
