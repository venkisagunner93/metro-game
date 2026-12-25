import { describe, expect, it } from 'vitest';
import { SeededRandom, pickOne, randomBetween, shuffled } from '../../../../src/model/shared/random';

describe('SeededRandom', () => {
  it('replays the same sequence for the same seed', () => {
    const first = new SeededRandom(42);
    const second = new SeededRandom(42);
    const firstValues = Array.from({ length: 5 }, () => first.next());
    expect(Array.from({ length: 5 }, () => second.next())).toEqual(firstValues);
  });

  it('stays within [0, 1)', () => {
    const random = new SeededRandom(7);
    for (let draw = 0; draw < 1000; draw++) {
      const value = random.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('random helpers', () => {
  it('shuffles into a permutation without touching the input', () => {
    const items = [1, 2, 3, 4, 5, 6];
    const result = shuffled(new SeededRandom(3), items);
    expect([...result].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('picks only items from the list, and refuses an empty list', () => {
    const random = new SeededRandom(5);
    for (let draw = 0; draw < 20; draw++) expect(['a', 'b', 'c']).toContain(pickOne(random, ['a', 'b', 'c']));
    expect(() => pickOne(random, [])).toThrow();
  });

  it('draws between the bounds', () => {
    const value = randomBetween(new SeededRandom(9), 2, 3);
    expect(value).toBeGreaterThanOrEqual(2);
    expect(value).toBeLessThan(3);
  });
});
