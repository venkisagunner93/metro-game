import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_ORIGIN } from '../../../../src/config';
import { CityModel } from '../../../../src/model/city/city-model';
import { columnOf, indexAt, rowOf } from '../../../../src/model/map/grid';
import { DECK_HEIGHT, RAMP_BLOCKS, RAMP_DIVIDER, RAMP_LANE_WIDTH, isOffRamp, rampCentreAcross, rampDividerDashes, rampHeight, rampKindOf, rampWidth, smoothStep } from '../../../../src/model/freeways/ramp-geometry';
import { SeededRandom } from '../../../../src/model/shared/random';
import { ELEVATED_NODE_OFFSET, RoadNetwork } from '../../../../src/model/roads/road-network';
import type { RampPlacement } from '../../../../src/model/map/tile';
import { TrafficSignals } from '../../../../src/model/roads/traffic-signals';

describe('RoadNetwork on the starting city', () => {
  const city = new CityModel(new SeededRandom(2));
  beforeAll(() => {
    city.newCity();
    city.map.forEachTile((_tile, index) => { city.roads.updateRoadFeatures(index); });
  });

  it('puts signals where the boulevards cross, but not at small-street crossings', () => {
    expect(city.map.tile(indexAt(CITY_ORIGIN + 13, CITY_ORIGIN + 14)).hasSignals).toBe(true);
    expect(city.map.tile(indexAt(CITY_ORIGIN + 2, CITY_ORIGIN + 2)).hasSignals).toBe(false);
  });

  it('keeps cars off a boulevard median', () => {
    const median = indexAt(CITY_ORIGIN + 13, CITY_ORIGIN - 5);
    expect(RoadNetwork.isMedian(city.map.tile(median))).toBe(true);
    expect(city.roads.neighbours(median)).toEqual([]);
  });

  it('lets cars carry on straight along a small street', () => {
    const street = indexAt(CITY_ORIGIN + 4, CITY_ORIGIN + 2);
    expect(city.roads.neighbours(street).sort((first, second) => first - second))
      .toEqual([indexAt(CITY_ORIGIN + 3, CITY_ORIGIN + 2), indexAt(CITY_ORIGIN + 5, CITY_ORIGIN + 2)]);
  });

  it('links the freeway deck to the ramps of the exit', () => {
    const rampStarts = city.map.findIndices((tile) => tile.ramp?.step === 0);
    expect(rampStarts).toHaveLength(4);
    const reachableFromDecks = new Set<number>();
    city.map.forEachTile((tile, index) => {
      if (tile.deck) for (const next of city.roads.neighbours(index + ELEVATED_NODE_OFFSET)) reachableFromDecks.add(next);
    });
    const onRamps = rampStarts.filter((index) => reachableFromDecks.has(index + ELEVATED_NODE_OFFSET));
    expect(onRamps.length).toBeGreaterThan(0);
  });
});

describe('ramp geometry', () => {
  it('starts at deck height and lands on the street', () => {
    expect(rampHeight(0)).toBe(DECK_HEIGHT);
    expect(rampHeight(RAMP_BLOCKS)).toBeCloseTo(0);
    expect(rampHeight(3)).toBeLessThan(DECK_HEIGHT);
  });

  it('eases smoothly between 0 and 1', () => {
    expect(smoothStep(-1)).toBe(0);
    expect(smoothStep(0.5)).toBe(0.5);
    expect(smoothStep(2)).toBe(1);
  });

  it('tells off-ramps from on-ramps by side and direction', () => {
    const ramp = (axis: 'x' | 'z', direction: number, side: number): RampPlacement => ({ id: 1, exitId: 1, step: 0, axis, direction, side, startAlong: 0, line: 0, footIndex: 0 });
    expect(isOffRamp(ramp('x', 1, 1))).toBe(true);
    expect(isOffRamp(ramp('x', 1, -1))).toBe(false);
    expect(isOffRamp(ramp('z', 1, -1))).toBe(true);
  });
});

describe('TrafficSignals', () => {
  it('lets x traffic go first, then z, with amber between', () => {
    const signals = new TrafficSignals();
    expect(signals.colorFor('x')).toBe('green');
    expect(signals.colorFor('z')).toBe('red');
    signals.advance(5.5);
    expect(signals.colorFor('x')).toBe('amber');
    signals.advance(1);
    expect(signals.colorFor('x')).toBe('red');
    expect(signals.isGreen('z')).toBe(true);
    signals.advance(5);
    expect(signals.colorFor('z')).toBe('amber');
  });

  it('reports when a light changes', () => {
    const signals = new TrafficSignals();
    expect(signals.advance(1)).toBe(false);
    expect(signals.advance(4.5)).toBe(true);
  });
});

describe('exit ramps on the starting freeway', () => {
  const city = new CityModel(new SeededRandom(5));
  city.newCity();
  const lastBlocks = city.map.findIndices((tile) => tile.ramp?.step === RAMP_BLOCKS - 1).map((index) => city.map.tile(index).ramp);

  it('has two off-ramps and two on-ramps', () => {
    expect(lastBlocks.filter((ramp) => ramp && isOffRamp(ramp))).toHaveLength(2);
    expect(lastBlocks.filter((ramp) => ramp && !isOffRamp(ramp))).toHaveLength(2);
  });

  it('swings exits out beyond the freeway deck by their foot', () => {
    for (const ramp of lastBlocks.filter((candidate) => candidate && isOffRamp(candidate))) {
      if (!ramp) continue;
      const rampOuterEdge = rampCentreAcross(ramp, RAMP_BLOCKS) + ramp.side * rampWidth(RAMP_BLOCKS, 'off') / 2;
      const deckOuterEdge = ramp.line - ramp.side + 0.5 * ramp.side;
      expect((rampOuterEdge - deckOuterEdge) * ramp.side).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('opens exits from one lane at the freeway to two at the street', () => {
    expect(rampWidth(0, 'off')).toBe(RAMP_LANE_WIDTH);
    expect(rampWidth(RAMP_BLOCKS, 'off')).toBeCloseTo(2 * RAMP_LANE_WIDTH);
  });

  it('keeps entries a single lane, the right turn onto the freeway', () => {
    expect(rampWidth(0, 'on')).toBe(RAMP_LANE_WIDTH);
    expect(rampWidth(RAMP_BLOCKS, 'on')).toBe(RAMP_LANE_WIDTH);
  });

  it('runs every ramp right against the deck, with no gap, all the way along', () => {
    for (const ramp of lastBlocks) {
      if (!ramp) continue;
      const deckEdge = ramp.line - ramp.side;
      for (const distance of [0, 1, 2, 3.5, 5, RAMP_BLOCKS]) {
        const innerEdge = rampCentreAcross(ramp, distance) - ramp.side * rampWidth(distance, rampKindOf(ramp)) / 2;
        expect((innerEdge - deckEdge) * ramp.side).toBeCloseTo(0);
      }
    }
  });
});

describe('rampDividerDashes', () => {
  it('draws eighth-of-a-block dashes with equal gaps once an exit is two lanes wide', () => {
    const dashes = rampDividerDashes(5, 6, 'off');
    expect(dashes).toEqual([[5, 5.125], [5.25, 5.375], [5.5, 5.625], [5.75, 5.875]]);
    for (const [start, end] of dashes) expect(end - start).toBeCloseTo(RAMP_DIVIDER.dashLength);
  });

  it('gives the same dashes however a stretch is split into pieces', () => {
    const whole = rampDividerDashes(2, 7, 'off');
    const inHalfBlocks = Array.from({ length: 10 }, (_unused, piece) => rampDividerDashes(2 + piece / 2, 2.5 + piece / 2, 'off')).flat();
    expect(inHalfBlocks.reduce((total, [start, end]) => total + end - start, 0)).toBeCloseTo(whole.reduce((total, [start, end]) => total + end - start, 0));
  });

  it('leaves single-lane stretches and entries without a divider', () => {
    expect(rampDividerDashes(0, 1, 'off')).toEqual([]);
    expect(rampDividerDashes(0, RAMP_BLOCKS, 'on')).toEqual([]);
  });
});

describe('signals where an exit lands on the boulevard', () => {
  const city = new CityModel(new SeededRandom(6));
  city.newCity();
  city.map.forEachTile((_tile, index) => { city.roads.updateRoadFeatures(index); });
  const offRampFeet = city.map.findIndices((tile) => tile.ramp?.step === RAMP_BLOCKS - 1 && isOffRamp(tile.ramp))
    .map((index) => city.map.tile(index).ramp?.footIndex ?? -1);

  it('stops both directions of the boulevard, not just the lane the ramp lands on', () => {
    expect(offRampFeet).toHaveLength(2);
    for (const foot of offRampFeet) {
      const row = rowOf(foot);
      const boulevard = [CITY_ORIGIN + 12, CITY_ORIGIN + 13, CITY_ORIGIN + 14].map((column) => city.map.tile(indexAt(column, row)));
      // The median opening is part of the junction too, so a car turning left through it doesn't stop twice.
      expect(boulevard.map((tile) => tile.hasSignals)).toEqual([true, true, true]);
    }
  });

  it('leaves the boulevard unsignalled away from the exit', () => {
    const foot = offRampFeet[0] ?? -1;
    const fourBlocksAway = indexAt(columnOf(foot), rowOf(foot) + 4);
    expect(city.map.tile(fourBlocksAway).hasSignals).toBe(false);
  });
});

