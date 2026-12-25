import { describe, expect, it } from 'vitest';
import { carsForArea, trafficFlowOf } from '../../../../src/model/roads/traffic-flow';

const empty = { homeLevels: 0, commercialLevels: 0, industrialLevels: 0, serviceBlocks: 0, roadBlocks: 0, zonedBlocks: 0 };

describe('traffic flow', () => {
  it('has no flow without roads, and more flow with more building', () => {
    expect(trafficFlowOf({ ...empty, homeLevels: 100 })).toBe(0);
    expect(trafficFlowOf({ ...empty, homeLevels: 100, roadBlocks: 10 })).toBeLessThan(trafficFlowOf({ ...empty, homeLevels: 200, roadBlocks: 10 }));
  });

  it('gives an area its share of the city cars, with a few at least', () => {
    expect(carsForArea(60, 100, 100)).toBe(60);
    expect(carsForArea(60, 50, 100)).toBe(30);
    expect(carsForArea(60, 1, 1000)).toBe(4);
    expect(carsForArea(60, 0, 1000)).toBe(0);
  });
});
