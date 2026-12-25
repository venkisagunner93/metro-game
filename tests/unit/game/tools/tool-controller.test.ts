import { describe, expect, it } from 'vitest';
import { indexAt } from '../../../../src/model/map/grid';
import { blocksBetween } from '../../../../src/game/tools/tool-controller';

describe('blocksBetween (painting with a drag)', () => {
  const blocks = (from: [number, number], to: [number, number]) => blocksBetween(indexAt(...from), indexAt(...to));

  it('follows a straight drag block by block', () => {
    expect(blocks([10, 10], [13, 10])).toEqual([indexAt(11, 10), indexAt(12, 10), indexAt(13, 10)]);
  });

  it('joins a diagonal drag edge to edge, with no gaps between corners', () => {
    expect(blocks([10, 10], [12, 12])).toEqual([indexAt(11, 10), indexAt(11, 11), indexAt(12, 11), indexAt(12, 12)]);
  });

  it('covers every block a shallow line passes through', () => {
    const covered = blocks([0 + 100, 100], [104, 102]);
    expect(covered[covered.length - 1]).toBe(indexAt(104, 102));
    // Each block shares an edge with the one before.
    let previous = indexAt(100, 100);
    for (const index of covered) {
      const apart = Math.abs((index % 2560) - (previous % 2560)) + Math.abs(Math.floor(index / 2560) - Math.floor(previous / 2560));
      expect(apart).toBe(1);
      previous = index;
    }
  });
});
