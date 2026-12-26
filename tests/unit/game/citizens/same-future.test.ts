import { describe, expect, it } from 'vitest';
import { Citizens } from '../../../../src/game/citizens/citizens';

const MONTHS = 100 * 12;
const TIME_LIMIT_MILLISECONDS = 60_000;

describe('a city\u2019s future', () => {
  it('is the same for the same seed, also after saving and loading halfway', () => {
    const straightThrough = new Citizens(() => 9);
    straightThrough.live(MONTHS / 2);
    const saved = JSON.stringify(straightThrough.snapshot());
    straightThrough.live(MONTHS / 2);

    const again = new Citizens(() => 9);
    again.live(MONTHS / 2);
    expect(JSON.stringify(again.snapshot())).toBe(saved);

    const loaded = new Citizens();
    loaded.restore(JSON.parse(saved));
    loaded.live(MONTHS / 2);
    expect(JSON.stringify(loaded.snapshot())).toBe(JSON.stringify(straightThrough.snapshot()));
  }, TIME_LIMIT_MILLISECONDS);
});
