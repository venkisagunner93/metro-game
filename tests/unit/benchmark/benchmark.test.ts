import { describe, expect, it } from 'vitest';
import { CityModel } from '../../../src/model/city/city-model';
import { SeededRandom } from '../../../src/model/shared/random';
import { buildBenchmarkWorld } from '../../../src/benchmark/benchmark-world';
import { FrameStats } from '../../../src/benchmark/frame-stats';

describe('benchmark world', () => {
  it('fills a corner of the map with towns whose every lot faces a street, plus finished freeways', () => {
    const city = new CityModel(new SeededRandom(1));
    const summary = buildBenchmarkWorld(city, new SeededRandom(2), { chunksPerSide: 12, freewayChunkRows: [3, 7] });
    expect(summary.towns).toBe(36);
    expect(summary.lots).toBe(36 * 128);
    for (const lot of city.map.lots.all()) expect(city.lotPlanner.lotTouchesStreet(lot)).toBe(true);
    for (const route of city.freeways.allRoutes) expect(route.isFinished).toBe(true);
    // Totals agree with what was built.
    expect(city.map.totals.homeLevels + city.map.totals.commercialLevels + city.map.totals.industrialLevels).toBeGreaterThan(36 * 128 * 2);
  });
});

describe('FrameStats', () => {
  it('sums up frame times, budget overruns and draw calls', () => {
    const stats = new FrameStats();
    for (let frame = 0; frame < 99; frame++) stats.record({ frameMilliseconds: 16, workMilliseconds: 5, renderMilliseconds: 3, drawCalls: 100, triangles: 1000 });
    stats.record({ frameMilliseconds: 50, workMilliseconds: 20, renderMilliseconds: 9, drawCalls: 200, triangles: 5000 });
    const summary = stats.summary();
    expect(summary.frames).toBe(100);
    expect(summary.longestFrameMilliseconds).toBe(50);
    expect(summary.p95FrameMilliseconds).toBe(16);
    expect(summary.framesOverBudget).toBe(1);
    expect(summary.maxDrawCalls).toBe(200);
    expect(summary.longestRenderMilliseconds).toBe(9);
    expect(summary.averageFps).toBeCloseTo(1000 / 16.34, 1);
  });
});
