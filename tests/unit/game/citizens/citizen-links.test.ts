import { describe, expect, it } from 'vitest';
import { linkNumbers, linksBetween } from '../../../../src/game/citizens/citizen-links';
import { Citizens } from '../../../../src/game/citizens/citizens';
import { citizenLike, MAYA, OMAR } from '../../engines/citizen/test-citizens';
import { FIVE, FIVE_WITH_A_DOUBLE } from './five-citizens';

describe('links', () => {
  it('are counted once each, and put into numbers', () => {
    const numbers = linkNumbers(FIVE);
    expect(numbers).toMatchObject({ citizens: 5, friendLinks: 1, familyLinks: 3, friendsEach: 0.4, inBiggestGroupPercent: 80, alone: 1 });
    // A is one step from B, C and D, and B from C. From B or C to D it is two.
    expect(numbers.stepsBetweenTwo).toBeCloseTo(1.33, 2);
  });

  it('of both kinds between the same two are both counted, but the two are one step apart', () => {
    const between = linksBetween(FIVE_WITH_A_DOUBLE).filter(({ one, other }) => one === 'C' && other === 'D');
    expect(between.map(({ kind }) => kind).sort()).toEqual(['family', 'friends']);
    const numbers = linkNumbers(FIVE_WITH_A_DOUBLE);
    expect(numbers).toMatchObject({ friendLinks: 2, familyLinks: 4, friendsEach: 0.8 });
    // Of the six pairs only B and D are two steps apart now.
    expect(numbers.stepsBetweenTwo).toBeCloseTo(7 / 6, 10);
  });

  it('are all zero in an empty city', () => {
    expect(linkNumbers([])).toEqual({ citizens: 0, friendLinks: 0, familyLinks: 0, friendsEach: 0, inBiggestGroupPercent: 0, alone: 0, stepsBetweenTwo: 0 });
  });

  it('are none when nobody knows anybody: no group, and everyone alone', () => {
    expect(linkNumbers([MAYA, OMAR])).toMatchObject({ citizens: 2, inBiggestGroupPercent: 0, alone: 2, stepsBetweenTwo: 0 });
  });

  it('give the same average as walking from every citizen, in a real city', () => {
    const citizens = new Citizens(() => 1);
    citizens.live(120);
    const { all } = citizens;
    const neighbours = new Map(all.map(({ id }) => [id, new Set<string>()]));
    for (const { one, other } of linksBetween(all)) {
      neighbours.get(one)?.add(other);
      neighbours.get(other)?.add(one);
    }
    const walks = all.map(({ id }) => {
      const steps = new Map([[id, 0]]);
      for (const [at, distance] of steps) for (const next of neighbours.get(at) ?? []) if (!steps.has(next)) steps.set(next, distance + 1);
      return [...steps.values()];
    });
    const biggest = Math.max(...walks.map(({ length }) => length));
    const total = walks.filter(({ length }) => length === biggest).flat().reduce((sum, distance) => sum + distance, 0);
    expect(linkNumbers(all).stepsBetweenTwo).toBeCloseTo(total / (biggest * (biggest - 1)), 10);
    expect(linkNumbers(all).inBiggestGroupPercent).toBeCloseTo(biggest / all.length * 100, 10);
  });

  it('take the biggest of several groups, and leave out who is not in the city', () => {
    const friends = (id: string, ids: string[]) => citizenLike(MAYA, { id, friends: ids });
    const numbers = linkNumbers([friends('a', ['b']), friends('b', ['a']), friends('c', ['d']), friends('d', ['c', 'e']), friends('e', ['d', 'gone'])]);
    expect(numbers).toMatchObject({ friendLinks: 3, inBiggestGroupPercent: 60, alone: 0 });
    expect(numbers.stepsBetweenTwo).toBeCloseTo(4 / 3, 10);
  });
});
