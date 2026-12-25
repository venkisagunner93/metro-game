import { describe, expect, it } from 'vitest';
import { FreewayRoute, type FreewayExit } from '../../../../src/model/freeways/freeway-network';
import { partSignature, splitRouteByChunk } from '../../../../src/model/freeways/route-chunks';

/** 32-block chunks on a 4-chunk-wide map. */
const chunkKeyAtPoint = (column: number, row: number) =>
  column < 0 || row < 0 || column >= 128 || row >= 128 ? -1 : Math.floor(row / 32) * 4 + Math.floor(column / 32);

function exitAt(footPosition: number): FreewayExit {
  return {
    side: 1, kind: 'off', farSample: footPosition - 10, endSample: Math.ceil(footPosition), dropFrom: 0, dropTo: 0,
    path: [], footPosition, footIndex: -1, signalAxis: 'z',
  };
}

describe('splitRouteByChunk', () => {
  it('cuts a straight route into one run per chunk, covering every built sample once', () => {
    const route = new FreewayRoute(1, [[2, 40.5], [120, 40.5]]);
    route.builtSamples = route.lastSample;
    const parts = splitRouteByChunk(route, chunkKeyAtPoint);
    expect(parts.map((part) => part.chunkKey)).toEqual([4, 5, 6, 7]);
    expect(parts[0]?.from).toBe(0);
    expect(parts[parts.length - 1]?.to).toBe(route.builtSamples);
    parts.slice(1).forEach((part, position) => { expect(part.from).toBe(parts[position]?.to); });
  });

  it('only covers what is built', () => {
    const route = new FreewayRoute(1, [[2, 40.5], [120, 40.5]]);
    route.builtSamples = 20;
    const parts = splitRouteByChunk(route, chunkKeyAtPoint);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ chunkKey: 4, from: 0, to: 20 });
  });

  it('puts each exit with the chunk its foot is in', () => {
    const route = new FreewayRoute(1, [[2, 40.5], [120, 40.5]]);
    route.builtSamples = route.lastSample;
    // Sample spacing is half a block: sample 140 is near column 72, in the third chunk.
    route.exits = [exitAt(140)];
    const parts = splitRouteByChunk(route, chunkKeyAtPoint);
    expect(parts.find((part) => part.exits.length)?.chunkKey).toBe(6);
  });

  it('changes a part signature when its stretch or exits change', () => {
    const part = { chunkKey: 1, from: 0, to: 10, exits: [] };
    expect(partSignature(part)).toBe(partSignature({ ...part }));
    expect(partSignature(part)).not.toBe(partSignature({ ...part, to: 11 }));
    expect(partSignature(part)).not.toBe(partSignature({ ...part, exits: [exitAt(5)] }));
  });
});
