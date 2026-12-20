import { beforeEach, describe, expect, it } from 'vitest';
import { GRID_SIZE } from '../../config';
import { CityModel } from '../city/city-model';
import { columnOf, indexAt, rowOf } from '../map/grid';
import { captureCity, restoreCity } from '../save/city-snapshot';
import { SeededRandom } from '../shared/random';
import { RoadPath } from './road-path';

describe('RoadPath', () => {
  it('covers the blocks under its band and drives along the blocks under its centre line', () => {
    const path = new RoadPath(1, 'small', [[10.5, 10.5], [14.5, 14.5]], GRID_SIZE);
    // Centre blocks step diagonally from one block centre to the next.
    expect(path.centreBlocks.map((index) => [columnOf(index), rowOf(index)])).toEqual([[10, 10], [11, 11], [12, 12], [13, 13], [14, 14]]);
    // The band (one block wide) also touches the blocks beside each step.
    expect(path.footprint).toContain(indexAt(11, 10));
    expect(path.footprint).toContain(indexAt(10, 11));
    expect(path.footprint).not.toContain(indexAt(13, 10));
    expect(path.length).toBeCloseTo(4 * Math.SQRT2);
  });

  it('is wider for avenues and boulevards', () => {
    const road = new RoadPath(1, 'small', [[10.5, 10.5], [20.5, 20.5]], GRID_SIZE);
    const boulevard = new RoadPath(2, 'large', [[10.5, 10.5], [20.5, 20.5]], GRID_SIZE);
    expect(boulevard.footprint.length).toBeGreaterThan(road.footprint.length * 2);
  });
});

describe('drawing diagonal roads', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(6));
    city.newCity();
  });
  const at = (column: number, row: number) => indexAt(5 + column, 5 + row);

  it('draws a diagonal when the drag is close to 45°', () => {
    const plan = city.editor.planRoad(at(0, 0), at(6, 5), 'small');
    expect(plan.path?.points).toEqual([[5.5, 5.5], [11.5, 11.5]]);
    expect(city.editor.planRoad(at(0, 0), at(6, 2), 'small').path).toBeUndefined();
  });

  it('builds a diagonal road cars drive along, and bulldozes it as one', () => {
    expect(city.editor.buildRoad(city.editor.planRoad(at(0, 0), at(6, 6), 'medium'))).toBeNull();
    expect(city.map.paths.count).toBe(1);
    const middle = at(3, 3);
    expect(city.map.tile(middle).isRoad).toBe(true);
    expect(city.roads.neighbours(middle).sort((first, second) => first - second)).toEqual([at(2, 2), at(4, 4)]);
    // A verge block beside the centre line is road, but not somewhere cars drive.
    const verge = city.map.paths.get(1)?.footprint.find((index) => !city.map.paths.get(1)?.centreBlocks.includes(index)) ?? -1;
    expect(city.roads.neighbours(verge)).toEqual([]);

    city.editor.paint(verge, 'bulldoze', { zone: 'R', service: 'School' });
    expect(city.map.paths.count).toBe(0);
    expect(city.map.tile(middle).kind).toBe('grass');
  });

  it('keeps diagonal roads through a save', () => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 0), at(8, 8), 'large'));
    const restored = new CityModel(new SeededRandom(7));
    restoreCity(restored, structuredClone(captureCity(city, GRID_SIZE)));
    expect(restored.map.paths.count).toBe(1);
    expect(restored.map.paths.at(at(4, 4))[0]?.tier).toBe('large');
    expect(restored.roads.neighbours(at(4, 4)).length).toBe(2);
  });
});

describe('curves where a stroke continues from a road’s end', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(8));
    city.newCity();
  });
  const at = (column: number, row: number) => indexAt(5 + column, 5 + row);

  it.each(['small', 'medium', 'large'] as const)('turns a %s from the grid onto a 45° diagonal with a curve, and cars can follow it', (tier) => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 10), at(10, 10), tier));
    // From the road's end, drag away diagonally.
    const plan = city.editor.planRoad(at(10, 10), at(16, 16), tier);
    expect(plan.path?.clearsGridBlocks?.length).toBeGreaterThan(0);
    expect(city.editor.buildRoad(plan)).toBeNull();
    const path = [...city.map.paths.all()][0];
    if (!path) throw new Error('the curve is a path');
    // The path starts heading along the grid road and ends heading diagonally.
    const first = path.frame(0);
    const last = path.frame(path.lastSample);
    expect(Math.abs(first.tangentRow)).toBeLessThan(0.05);
    expect(Math.abs(last.tangentColumn)).toBeCloseTo(Math.SQRT1_2, 1);
    // Cars get from the grid road onto the path (on a boulevard, from the carriageways beside the median).
    const join = path.endJoins.find((candidate) => city.map.tile(candidate.beyond).roadAxes.x);
    expect(join).toBeDefined();
    const onRamp = city.roads.neighbours(join?.endBlock ?? -1).filter((node) => city.map.tile(node).roadAxes.x);
    expect(onRamp.length).toBeGreaterThan(0);
    for (const gridBlock of onRamp) expect(city.roads.neighbours(gridBlock)).toContain(join?.endBlock);
  });

  it.each([['45°', [6, 6] as const], ['90°', [6, -2] as const]])('extends a diagonal into a curve when a stroke continues from its end at %s', (_turn, direction) => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 10), at(6, 16), 'small'));
    const before = [...city.map.paths.all()][0];
    const end = before?.centreBlocks[before.centreBlocks.length - 1] ?? -1;
    const target = indexAt(columnOf(end) + direction[0], rowOf(end) + direction[1]);
    const plan = city.editor.planRoad(end, target, 'small');
    expect(plan.path?.replaces).toBe(before?.id);
    city.editor.buildRoad(plan);
    expect(city.map.paths.count).toBe(1);
    expect([...city.map.paths.all()][0]?.points.length).toBe(3);
  });
});
