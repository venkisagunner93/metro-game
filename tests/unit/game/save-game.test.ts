import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN, GRID_SIZE } from '../../../src/config';
import { CityModel } from '../../../src/model/city/city-model';
import { indexAt } from '../../../src/model/map/grid';
import { SeededRandom } from '../../../src/model/shared/random';
import { Citizens } from '../../../src/game/citizens/citizens';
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
  const citizens = new Citizens();
  return { city, planner, citizens, saves: new SaveGame(city, planner, citizens, backend, GRID_SIZE) };
}

describe('SaveGame', () => {
  it('saves the citizens with the city, and brings them back as they were', async () => {
    const backend = new MemorySaveBackend();
    const first = newGame(backend);
    first.city.startEmpty();
    const maya = first.citizens.find('citizen-1');
    if (!maya) throw new Error('expected Maya');
    maya.health = 55;
    maya.ageMonths = 171;
    await first.saves.save();

    const second = newGame(backend, 2);
    expect(second.citizens.find('citizen-1')?.health).toBe(80);
    expect(await second.saves.load()).toBe(true);
    expect(second.citizens.all).toEqual(first.citizens.all);
    expect(second.citizens.find('citizen-1')).toMatchObject({ health: 55, ageMonths: 171 });

    // The Citizens page reads the day and the citizens without the map.
    expect(await backend.loadCitizens()).toEqual({ day: first.city.simulation.day, citizens: first.citizens.all });
  });

  it('has no citizens to read before anything is saved', async () => {
    expect(await new MemorySaveBackend().loadCitizens()).toBeNull();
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
