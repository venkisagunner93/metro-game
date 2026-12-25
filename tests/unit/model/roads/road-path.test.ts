import { beforeEach, describe, expect, it } from 'vitest';
import { GRID_SIZE } from '../../../../src/config';
import { CityModel } from '../../../../src/model/city/city-model';
import { columnOf, indexAt, rowOf } from '../../../../src/model/map/grid';
import { captureCity, restoreCity } from '../../../../src/model/save/city-snapshot';
import { SeededRandom } from '../../../../src/model/shared/random';
import { RoadPath } from '../../../../src/model/roads/road-path';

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

  it('covers only the blocks under its band, not those its edges run along', () => {
    const path = new RoadPath(1, 'small', [[10, 5.5], [20, 5.5]], GRID_SIZE);
    expect(new Set(path.footprint.map((index) => rowOf(index)))).toEqual(new Set([5]));
  });

  it('crosses a grid road only where it runs across it, not along it', () => {
    const along = new RoadPath(1, 'small', [[10, 5.5], [20, 5.5]], GRID_SIZE);
    expect(along.crossesGridRoadAt(indexAt(12, 5), 'x')).toBe(false);
    const diagonal = new RoadPath(2, 'small', [[10.5, 0.5], [20.5, 10.5]], GRID_SIZE);
    expect(diagonal.crossesGridRoadAt(indexAt(15, 5), 'x')).toBe(true);
  });
});

describe('zoning cells beside a road off the grid', () => {
  const diagonalCity = () => {
    const city = new CityModel(new SeededRandom(9));
    city.editor.allowAngledRoads = true;
    const diagonal = city.editor.planStretch([20.5, 100.5], [30.5, 110.5], 'small');
    if (!diagonal) throw new Error('a diagonal');
    expect(city.editor.buildRoad(diagonal.plan)).toBeNull();
    const path = [...city.map.paths.all()][0];
    if (!path) throw new Error('a path');
    return { city, path };
  };

  it('only the blocks under the band become road', () => {
    const { city } = diagonalCity();
    expect(city.map.tile(indexAt(25, 105)).isRoad).toBe(true);
    expect(city.map.tile(indexAt(26, 105)).kind).toBe('grass');
  });

  it('lays cells in rows along both sides, lined up with the road, each backed by its own block', () => {
    const { city, path } = diagonalCity();
    const cells = city.map.frontage.cellsOf(path.id);
    // 14 cells along (the road is 14.1 blocks long), three rows deep, both sides.
    expect(cells).toHaveLength(14 * 3 * 2);
    expect(new Set(cells.map((cell) => cell.tile)).size).toBe(cells.length);
    for (const cell of cells) {
      expect(cell.tangentColumn).toBeCloseTo(Math.SQRT1_2, 3);
      expect(cell.tangentRow).toBeCloseTo(Math.SQRT1_2, 3);
      // Row by row from the band's edge: middles 1, 2 and 3 blocks from the centre line.
      expect(path.awayFrom(cell.column, cell.row).distance).toBeCloseTo(cell.depth + 1, 2);
      expect(city.map.tile(cell.tile).kind).toBe('grass');
    }
  });

  it('zones the cell under a point, and finds it again there', () => {
    const { city, path } = diagonalCity();
    const cell = city.map.frontage.cellsOf(path.id).find((candidate) => candidate.depth === 0 && candidate.along === 6 && candidate.side === 1);
    if (!cell) throw new Error('a cell');
    expect(city.editor.canZoneAt(cell.column, cell.row)).toBe(true);
    expect(city.editor.paintAt(cell.column + 0.3, cell.row, 'zone', { zone: 'R', service: 'School' })).toBeNull();
    expect(city.map.tile(cell.tile).kind).toBe('R');
    expect(city.map.frontage.cellAt(cell.column, cell.row)).toBe(cell);
    // Parks and services need a plain block: not here.
    city.editor.paintAt(cell.column, cell.row, 'park', { zone: 'R', service: 'School' });
    expect(city.map.tile(cell.tile).kind).toBe('R');
    // Far from any road nothing can be zoned.
    expect(city.editor.canZoneAt(60.5, 100.5)).toBe(false);
  });

  it('grows a building on cells from the road back, turned to face the road', () => {
    const { city, path } = diagonalCity();
    const side = city.map.frontage.cellsOf(path.id).filter((candidate) => candidate.side === 1);
    for (const cell of side) city.editor.paintAt(cell.column, cell.row, 'zone', { zone: 'R', service: 'School' });
    const front = side.find((candidate) => candidate.depth === 0 && candidate.along === 6);
    if (!front) throw new Error('a cell');
    const lot = city.lotPlanner.formLot(front.tile, 1);
    if (!lot?.site) throw new Error('a lot on cells');
    expect(lot.tiles).toContain(front.tile);
    expect(lot.tiles).toHaveLength(lot.width * lot.height);
    // Side +1 of a road heading down-right is up-right of it: the building faces down-left.
    expect(Math.sin(lot.site.angle)).toBeCloseTo(-Math.SQRT1_2, 3);
    expect(Math.cos(lot.site.angle)).toBeCloseTo(Math.SQRT1_2, 3);
    expect(city.lotPlanner.lotTouchesStreet(lot)).toBe(true);
  });

  it('keeps cells, zones and all, when the road is extended, and frees them when it is bulldozed', () => {
    const { city, path } = diagonalCity();
    const cell = city.map.frontage.cellsOf(path.id).find((candidate) => candidate.depth === 1 && candidate.along === 3);
    if (!cell) throw new Error('a cell');
    city.editor.paintAt(cell.column, cell.row, 'zone', { zone: 'C', service: 'School' });
    const end = path.points[path.points.length - 1] as readonly [number, number];
    const further = city.editor.planStretch([end[0], end[1]], [end[0] + 5, end[1] + 5], 'small');
    if (!further) throw new Error('an extension');
    expect(city.editor.buildRoad(further.plan)).toBeNull();
    expect(city.map.tile(cell.tile).kind).toBe('C');
    expect(city.map.frontage.cellOfTile(cell.tile)).toBeDefined();
    // Bulldozing the road takes its cells, and what was zoned on them.
    city.editor.paintAt(25.5, 105.5, 'bulldoze', { zone: 'R', service: 'School' });
    expect(city.map.paths.count).toBe(0);
    expect(city.map.tile(cell.tile).kind).toBe('grass');
    expect(city.map.frontage.cellOfTile(cell.tile)).toBeUndefined();
  });

  it('comes back from a save as it was', () => {
    const { city, path } = diagonalCity();
    const cell = city.map.frontage.cellsOf(path.id)[5];
    if (!cell) throw new Error('a cell');
    city.editor.paintAt(cell.column, cell.row, 'zone', { zone: 'I', service: 'School' });
    const restored = new CityModel(new SeededRandom(2));
    restored.editor.allowAngledRoads = true;
    restoreCity(restored, structuredClone(captureCity(city, GRID_SIZE)));
    const again = restored.map.frontage.cellAt(cell.column, cell.row);
    expect(again?.tile).toBe(cell.tile);
    expect(restored.map.tile(cell.tile).kind).toBe('I');
    expect(restored.map.frontage.cellsOf(path.id)).toHaveLength(city.map.frontage.cellsOf(path.id).length);
  });
});

describe('a grid road running into a road off the grid', () => {
  it('stops at its centre line, so no square end pokes out past it', () => {
    const city = new CityModel(new SeededRandom(3));
    city.editor.allowAngledRoads = true;
    // A diagonal avenue, then an avenue along x ending into it from the east.
    const diagonal = city.editor.planStretch([3, 63], [15, 75], 'medium');
    if (!diagonal) throw new Error('a diagonal');
    expect(city.editor.buildRoad(diagonal.plan)).toBeNull();
    expect(city.editor.buildRoad(city.editor.planRoad(indexAt(20, 68), indexAt(8, 68), 'medium'))).toBeNull();
    // Lanes at rows 68 and 69 (centre line at row 69); the diagonal's centre crosses row 68.5 at
    // column 8.5 and row 69.5 at 9.5: each lane keeps the part up to there.
    const cutOf = (column: number, row: number) => city.roads.gridCutAt(indexAt(column, row));
    for (const [column, row, from] of [[8, 68, 8.5], [9, 69, 9.5]] as const) {
      const cut = cutOf(column, row);
      expect(cut?.axis).toBe('x');
      expect(cut?.from).toBeCloseTo(from, 6);
      expect(cut?.to).toBe(column + 1);
    }
    expect(cutOf(12, 68)).toBeNull();
    expect(city.roads.gridRoadReaches(8.2, 68.5)).toBe(false);
    expect(city.roads.gridRoadReaches(8.7, 68.5)).toBe(true);
  });
});

describe('where roads off the grid meet others', () => {
  it('knows where a road crosses itself, but not its own band nearby', () => {
    // A loop whose last leg crosses its first at (4, 8).
    const loop = new RoadPath(1, 'small', [[2.5, 6.5], [10.5, 14.5], [16.5, 8.5], [10.5, 2.5], [2.5, 10.5]], GRID_SIZE);
    const nearCrossing = loop.nearestSample(4.5, 8.5).sample;
    expect(loop.covers(4.5, 8.5, 0, nearCrossing)).toBe(true);
    const alongFirstLeg = loop.nearestSample(7.5, 11.5).sample;
    expect(loop.covers(7.5, 11.5, 0, alongFirstLeg)).toBe(false);
  });

  it('rounds the four corners where a diagonal crosses a grid road', () => {
    const city = new CityModel(new SeededRandom(5));
    city.editor.allowAngledRoads = true;
    expect(city.editor.buildRoad(city.editor.planRoad(indexAt(20, 90), indexAt(40, 90), 'small'))).toBeNull();
    const diagonal = city.editor.planStretch([24.5, 84.5], [36.5, 96.5], 'small');
    if (!diagonal) throw new Error('a diagonal');
    expect(city.editor.buildRoad(diagonal.plan)).toBeNull();
    const path = [...city.map.paths.all()][0];
    if (!path) throw new Error('a path');
    const corners = city.roads.curbCornersOf(path);
    expect(corners).toHaveLength(4);
    // Each on one of the grid road's sides, with its two curbs 45° or 135° apart.
    for (const corner of corners) {
      expect([90, 91]).toContain(corner.row);
      const cosine = corner.towardsPath[0] * corner.towardsGrid[0] + corner.towardsPath[1] * corner.towardsGrid[1];
      expect(Math.abs(Math.abs(cosine) - Math.SQRT1_2)).toBeLessThan(0.05);
    }
  });
});

describe('drawing diagonal roads', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(6));
    city.editor.allowAngledRoads = true;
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
    const verge = city.map.paths.get(1)?.roadBlocks.find((index) => !city.map.paths.get(1)?.centreBlocks.includes(index)) ?? -1;
    expect(city.roads.neighbours(verge)).toEqual([]);

    city.editor.paint(verge, 'bulldoze', { zone: 'R', service: 'School' });
    expect(city.map.paths.count).toBe(0);
    expect(city.map.tile(middle).kind).toBe('grass');
  });

  it('keeps diagonal roads through a save', () => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 0), at(8, 8), 'large'));
    const restored = new CityModel(new SeededRandom(7));
    restored.editor.allowAngledRoads = true;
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
    city.editor.allowAngledRoads = true;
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

describe('junctions where a diagonal meets a road', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(9));
    city.editor.allowAngledRoads = true;
    city.newCity();
  });
  const at = (column: number, row: number) => indexAt(5 + column, 5 + row);

  it('follows the junction rules where a diagonal crosses grid roads', () => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 6), at(14, 6), 'medium'));
    city.editor.buildRoad(city.editor.planRoad(at(0, 10), at(14, 10), 'small'));
    const plan = city.editor.planRoad(at(2, 2), at(12, 12), 'small');
    expect(plan.junctions).toEqual({ open: 1, stop: 1, signals: 0 });
    city.editor.buildRoad(plan);
    city.map.forEachTile((_tile, index) => { city.roads.updateRoadFeatures(index); });
    const path = [...city.map.paths.all()][0];
    if (!path) throw new Error('drawn');
    const crossedAvenue = path.centreBlocks.find((index) => city.map.tile(index).mainRoadTier === 'medium') ?? -1;
    expect(city.roads.junctionControlAt(crossedAvenue)).toBe('stop');
    // A car on the diagonal stops before the avenue; avenue traffic doesn't.
    const before = path.centreBlocks[path.centreBlocks.indexOf(crossedAvenue) - 1] ?? -1;
    expect(city.roads.stopsBefore(before, crossedAvenue)).toBe(true);
    expect(city.roads.stopsBefore(crossedAvenue - 1, crossedAvenue)).toBe(false);
  });

  it('puts lights where a diagonal avenue crosses a boulevard', () => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 8), at(16, 8), 'large'));
    city.editor.buildRoad(city.editor.planRoad(at(2, 2), at(14, 14), 'medium'));
    city.map.forEachTile((_tile, index) => { city.roads.updateRoadFeatures(index); });
    const path = [...city.map.paths.all()][0];
    const crossed = path?.centreBlocks.filter((index) => city.map.tile(index).mainRoadTier === 'large') ?? [];
    expect(crossed.length).toBeGreaterThan(0);
    for (const index of crossed) expect(city.roads.junctionControlAt(index)).toBe('signals');
    expect(crossed.some((index) => city.map.tile(index).hasSignals)).toBe(true);
  });
});
