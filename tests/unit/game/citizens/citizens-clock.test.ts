import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GRID_SIZE } from '../../../../src/config';
import { Citizens } from '../../../../src/game/citizens/citizens';
import { CitizensClock, PLAY_MILLISECONDS_PER_MONTH } from '../../../../src/game/citizens/citizens-clock';
import { MemorySaveBackend, SaveGame } from '../../../../src/game/save-game';
import { CityModel } from '../../../../src/model/city/city-model';
import { SeededRandom } from '../../../../src/model/shared/random';

async function savedCity(): Promise<{ backend: MemorySaveBackend; saves: SaveGame }> {
  const backend = new MemorySaveBackend();
  const city = new CityModel(new SeededRandom(1));
  city.startEmpty();
  const planner = { snapshot: () => ({ plans: [], nextId: 1 }), restore: () => undefined };
  const saves = new SaveGame(city, planner, new Citizens(() => 1), backend, GRID_SIZE);
  await saves.save();
  return { backend, saves };
}

/** The citizens as saved, after living this many months from the start. */
function livedFor(months: number): { citizens: unknown } {
  const citizens = new Citizens(() => 1);
  citizens.live(months);
  return { citizens: citizens.snapshot() };
}

function livedCount(months: number): number {
  const citizens = new Citizens(() => 1);
  citizens.live(months);
  return citizens.count;
}

describe('CitizensClock', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('lives months one after another, saving each step with the city', async () => {
    const { backend } = await savedCity();
    const clock = new CitizensClock(backend, () => undefined);
    await clock.refresh();
    expect(clock.isSaved).toBe(true);
    await Promise.all([clock.live(1), clock.live(12), clock.live(1)]);
    expect(clock.citizens.monthsLived).toBe(14);
    expect(await backend.loadCitizens()).toEqual(livedFor(14));

    // The page opened again carries on from there.
    const reopened = new CitizensClock(backend, () => undefined);
    await reopened.refresh();
    expect(reopened.citizens.monthsLived).toBe(14);
  });

  it('carries on from what is saved now, so a new city started elsewhere is not overwritten', async () => {
    const { backend, saves } = await savedCity();
    const clock = new CitizensClock(backend, () => undefined);
    await clock.live(24);
    saves.startNewCity();
    await saves.save();
    await clock.live(1);
    expect(clock.citizens.monthsLived).toBe(1);
    expect(await backend.loadCitizens()).toEqual(livedFor(1));
  });

  it('plays a month at a time until paused', async () => {
    const { backend } = await savedCity();
    let changes = 0;
    const clock = new CitizensClock(backend, () => { changes++; });
    clock.play();
    clock.play();
    expect(clock.isPlaying).toBe(true);
    await vi.advanceTimersByTimeAsync(3 * PLAY_MILLISECONDS_PER_MONTH);
    expect(clock.citizens.monthsLived).toBe(3);
    await clock.finish();
    expect(clock.isPlaying).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * PLAY_MILLISECONDS_PER_MONTH);
    expect(clock.citizens.monthsLived).toBe(3);
    expect(await backend.loadCitizens()).toEqual(livedFor(3));
    // Play, three months, pause.
    expect(changes).toBe(5);
  });

  it('remembers every month it lives, a whole year at once too', async () => {
    const { backend } = await savedCity();
    const clock = new CitizensClock(backend, () => undefined);
    await clock.refresh();
    await clock.live(1);
    expect(clock.history.lastMonth).not.toBeNull();
    expect(clock.history.aYearAgo).toBeNull();
    await clock.live(12);
    expect(clock.history.aYearAgo?.citizens).toBe(livedCount(1));
    await clock.live(1);
    expect(clock.history.aYearAgo?.citizens).toBe(livedCount(2));
  });

  it('still lives, unsaved, when there is no saved city', async () => {
    for (const backend of [new MemorySaveBackend(), null]) {
      const clock = new CitizensClock(backend, () => undefined);
      await clock.refresh();
      await clock.live(2);
      await clock.refresh();
      expect(clock.isSaved).toBe(false);
      expect(clock.citizens.monthsLived).toBe(2);
    }
  });

  it('carries on after a step that failed', async () => {
    const { backend } = await savedCity();
    const clock = new CitizensClock(backend, () => undefined);
    vi.spyOn(backend, 'updateCitizens').mockRejectedValueOnce(new Error('storage is full'));
    await expect(clock.live(1)).rejects.toThrow('storage is full');
    await clock.live(1);
    expect(clock.citizens.monthsLived).toBe(1);
  });
});
