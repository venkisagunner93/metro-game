import { beforeEach, describe, expect, it } from 'vitest';
import { CITY_ORIGIN } from '../../../../src/config';
import { CityEditor, PARK_COST } from '../../../../src/model/city/city-editor';
import { CityModel } from '../../../../src/model/city/city-model';
import { indexAt } from '../../../../src/model/map/grid';
import { SeededRandom } from '../../../../src/model/shared/random';
import { NOT_ENOUGH_MONEY, STARTING_BALANCE } from '../../../../src/model/simulation/treasury';

/** Countryside well away from the starting city: open grass. */
const OPEN_COLUMN = 5;
const OPEN_ROW = 5;

describe('CityEditor', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(3));
    city.newCity();
  });
  const open = (columnOffset = 0, rowOffset = 0) => indexAt(OPEN_COLUMN + columnOffset, OPEN_ROW + rowOffset);
  const options = { zone: 'R', service: 'School' } as const;

  it('zones open land beside a road for free, but not land too far from one', () => {
    expect(city.editor.paint(open(), 'zone', options)).toBeNull();
    expect(city.map.tile(open()).kind).toBe('grass');
    expect(city.editor.buildRoad(city.editor.planRoad(open(-5, 1), open(5, 1), 'small'))).toBeNull();
    const balance = city.treasury.balance;
    expect(city.editor.paint(open(), 'zone', options)).toBeNull();
    expect(city.map.tile(open()).kind).toBe('R');
    // Three blocks back from the road is as deep as zones go.
    city.editor.paint(open(0, -2), 'zone', options);
    expect(city.map.tile(open(0, -2)).kind).toBe('R');
    city.editor.paint(open(0, -3), 'zone', options);
    expect(city.map.tile(open(0, -3)).kind).toBe('grass');
    expect(city.treasury.balance).toBe(balance);
  });

  it('fills the whole area around a block with a zone, stopping at roads and other land', () => {
    // A ring of road: a square of open land inside, four blocks a side.
    for (const [from, to] of [[open(0, 0), open(5, 0)], [open(0, 5), open(5, 5)], [open(0, 0), open(0, 5)], [open(5, 0), open(5, 5)]] as const) {
      expect(city.editor.buildRoad(city.editor.planRoad(from, to, 'small'))).toBeNull();
    }
    city.editor.paint(open(4, 4), 'park', options);
    expect(city.editor.fillZone(open(2, 2), 'C')).toBe(15);
    expect(city.map.tile(open(1, 1)).kind).toBe('C');
    expect(city.map.tile(open(4, 1)).kind).toBe('C');
    // The park stays, the roads stay, and nothing outside the ring was touched.
    expect(city.map.tile(open(4, 4)).kind).toBe('park');
    expect(city.map.tile(open(0, 2)).isRoad).toBe(true);
    expect(city.map.tile(open(6, 2)).kind).toBe('grass');
    // Filling again with another zone re-zones the same empty land; with the same zone, nothing.
    expect(city.editor.fillZone(open(2, 2), 'C')).toBe(0);
    expect(city.editor.fillZone(open(2, 2), 'R')).toBe(15);
    // Far from any road there is nothing to fill.
    expect(city.editor.fillZone(open(40, 40), 'R')).toBe(0);
  });

  it('charges for a park and a school', () => {
    city.editor.paint(open(), 'park', options);
    city.editor.paint(open(1), 'service', options);
    expect(city.map.tile(open()).kind).toBe('park');
    expect(city.map.tile(open(1)).kind).toBe('School');
    expect(city.treasury.balance).toBeCloseTo(STARTING_BALANCE - PARK_COST - 6);
  });

  it('refuses, and says why, when the treasury cannot pay', () => {
    city.treasury.spend(city.treasury.balance - 1);
    expect(city.editor.paint(open(), 'service', options)).toBe(NOT_ENOUGH_MONEY);
    expect(city.map.tile(open()).kind).toBe('grass');
  });

  it('bulldozes a building and its lot', () => {
    const lotIndex = city.map.findIndices((tile) => tile.lot !== null)[0] ?? -1;
    const lot = city.map.tile(lotIndex).lot;
    city.editor.paint(lotIndex, 'bulldoze', options);
    expect(city.map.tile(lotIndex).kind).toBe('grass');
    expect(lot?.level).toBe(0);
    for (const index of lot?.tiles ?? []) expect(city.map.tile(index).lot).toBeNull();
  });

  it('draws one straight road, along the direction dragged furthest', () => {
    const cells = city.editor.roadCells(open(), open(4, 2), 'small');
    expect(cells).toHaveLength(5);
    expect(cells.every((cell) => cell.axes.x && !cell.axes.z)).toBe(true);
    expect(cells.map((cell) => cell.index)).toEqual([0, 1, 2, 3, 4].map((step) => open(step)));
  });

  it('puts an avenue’s second block on the side of the line the drag started on', () => {
    const below = city.editor.roadCells(open(0, 3), open(4, 3), 'medium', 1);
    const above = city.editor.roadCells(open(0, 3), open(4, 3), 'medium', -1);
    expect(new Set(below.map((cell) => cell.index))).toContain(open(0, 4));
    expect(new Set(above.map((cell) => cell.index))).toContain(open(0, 2));
    // Lane 0 is always the block with the smaller coordinate.
    expect(above.find((cell) => cell.index === open(0, 2))?.axes.x?.lane).toBe(0);
  });

  it('carries a road on across an avenue it ends on, so the junction joins both blocks', () => {
    city.editor.buildRoad(city.editor.planRoad(open(0, 4), open(8, 4), 'medium', 1));
    // A road drawn from the north, stopping on the avenue's first block.
    const cells = city.editor.roadCells(open(3, 0), open(3, 4), 'small');
    expect(cells.map((cell) => cell.index)).toContain(open(3, 5));
    const plan = city.editor.planRoad(open(3, 0), open(3, 4), 'small');
    expect(plan.junctions).toEqual({ open: 0, stop: 1, signals: 0 });
  });

  it('counts the junctions a new road makes, by how they will be controlled', () => {
    city.editor.buildRoad(city.editor.planRoad(open(0, 2), open(10, 2), 'small'));
    city.editor.buildRoad(city.editor.planRoad(open(0, 6), open(10, 6), 'large'));
    const plan = city.editor.planRoad(open(5, 0), open(5, 9), 'medium', 1);
    expect(plan.junctions).toEqual({ open: 0, stop: 1, signals: 1 });
  });

  it('spreads a large road over three parallel lanes', () => {
    const cells = city.editor.roadCells(open(0, 2), open(5, 2), 'large');
    expect(cells).toHaveLength(18);
    expect(new Set(cells.map((cell) => cell.axes.x?.lane))).toEqual(new Set([0, 1, 2]));
  });

  it('builds a road, charging per new block', () => {
    const plan = city.editor.planRoad(open(), open(4), 'medium');
    expect(plan.buildCount).toBe(10);
    expect(city.editor.buildRoad(plan)).toBeNull();
    expect(city.treasury.balance).toBeCloseTo(STARTING_BALANCE - 10 * 0.15);
    expect(city.map.tile(open(2, 1)).roadAxes.x).toEqual({ tier: 'medium', lane: 1, width: 2 });
    // Drawing it again changes nothing and costs nothing.
    expect(city.editor.planRoad(open(), open(4), 'medium').buildCount).toBe(0);
  });

  it('marks blocks with buildings as blocked, and will not build through them', () => {
    const lotIndex = city.map.findIndices((tile) => tile.lot !== null)[0] ?? -1;
    const plan = city.editor.planRoad(lotIndex, lotIndex, 'small');
    expect(plan.blockedCount).toBe(1);
    expect(city.editor.buildRoad(plan)).toBe('Buildings are in the way. Bulldoze them first.');
  });

  it('only builds exits on large roads under a freeway', () => {
    const plainStreet = indexAt(CITY_ORIGIN + 2, CITY_ORIGIN + 3);
    expect(city.editor.planExit(plainStreet).error).toBe('Click a boulevard that passes under a freeway.');
  });

  it('removes a whole exit when one ramp is bulldozed, reopening the freeway lanes', () => {
    const rampIndex = city.map.findIndices((tile) => tile.ramp !== null)[0] ?? -1;
    city.editor.paint(rampIndex, 'bulldoze', options);
    expect(city.map.findIndices((tile) => tile.ramp !== null)).toHaveLength(0);
    expect(city.map.findIndices((tile) => tile.deck?.droppedForExit !== null && tile.deck !== null)).toHaveLength(0);
  });
});

describe('turning corners', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(4));
    city.newCity();
  });
  const at = (column: number, row: number) => indexAt(5 + column, 5 + row);

  it.each([['small', 1], ['medium', 2], ['large', 3]] as const)('turns a %s into a bend when a stroke leaves its end at 90°', (tier, width) => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 4), at(8, 4), tier));
    // Start the second stroke anywhere on the road's last blocks and drag south.
    city.editor.buildRoad(city.editor.planRoad(at(8, 4), at(8, 12), tier));
    city.map.forEachTile((_tile, index) => { city.roads.updateRoadFeatures(index); });
    const corner = city.map.findIndices((tile) => tile.isJunction)[0] ?? -1;
    const shape = city.roads.junctionShapeAt(corner);
    expect(shape?.bend).toMatchObject({ tier });
    expect(shape?.columns).toBe(width);
    expect(shape?.rows).toBe(width);
    expect(city.roads.junctionControlAt(corner)).toBeNull();
    expect(city.map.tile(corner).hasSignals).toBe(false);
  });

  it('keeps a crossing a crossing', () => {
    city.editor.buildRoad(city.editor.planRoad(at(0, 4), at(8, 4), 'medium'));
    city.editor.buildRoad(city.editor.planRoad(at(4, 0), at(4, 9), 'medium'));
    const corner = city.map.findIndices((tile) => tile.isJunction)[0] ?? -1;
    expect(city.roads.junctionShapeAt(corner)?.bend).toBeNull();
    expect(city.roads.junctionControlAt(corner)).toBe('signals');
  });
});

describe('laying roads: straight along the grid, with right-angle corners', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(10));
  });

  it('lays a drag near 45° as a straight road along the grid, never a diagonal', () => {
    const stretch = city.editor.planStretch([5.5, 5.5], [9.9, 10.3], 'small');
    expect(stretch?.plan.path).toBeUndefined();
    // Further down than across: straight down.
    expect(stretch?.end).toEqual([5.5, 10.5]);
    expect(stretch?.plan.cells.every((cell) => cell.axes.z !== undefined)).toBe(true);
  });

  it('turns a corner square where the next stretch starts at the last one\'s end', () => {
    const first = city.editor.planStretch([5.5, 20.5], [12.5, 20.5], 'small');
    if (!first) throw new Error('a stretch');
    expect(city.editor.buildRoad(first.plan)).toBeNull();
    const second = city.editor.planStretch(first.end, [first.end[0] + 0.4, first.end[1] + 6], 'small');
    if (!second) throw new Error('a turn');
    expect(second.plan.path).toBeUndefined();
    expect(city.editor.buildRoad(second.plan)).toBeNull();
    // No road off the grid anywhere: every block of both stretches is a grid road.
    expect(city.map.paths.count).toBe(0);
    expect(city.map.tile(indexAt(12, 20)).isRoad).toBe(true);
    expect(city.map.tile(indexAt(12, 26)).roadAxes.z).toBeDefined();
  });

  it('does not make a diagonal from two blocks that are not in line', () => {
    expect(city.editor.buildRoad(city.editor.planRoad(indexAt(30, 30), indexAt(36, 36), 'small'))).toBeNull();
    expect(city.map.paths.count).toBe(0);
  });
});

describe('laying angled roads stretch by stretch (switched off in the game, kept for later)', () => {
  let city: CityModel;
  beforeEach(() => {
    city = new CityModel(new SeededRandom(10));
    city.newCity();
    city.editor.allowAngledRoads = true;
  });

  it('snaps the start to where the road’s centre line can run', () => {
    expect(CityEditor.snapToCentreLine([10.3, 20.8], 'small')).toEqual([10.5, 20.5]);
    expect(CityEditor.snapToCentreLine([10.3, 20.8], 'large')).toEqual([10.5, 20.5]);
    expect(CityEditor.snapToCentreLine([10.3, 20.8], 'medium')).toEqual([10, 21]);
  });

  it('lays a stretch whose centre line runs from the start point to where it ends', () => {
    const stretch = city.editor.planStretch([5.5, 5.5], [10.2, 5.9], 'small');
    expect(stretch?.end).toEqual([10.5, 5.5]);
    expect(stretch?.plan.cells.map((cell) => cell.index)).toEqual([5, 6, 7, 8, 9, 10].map((column) => indexAt(column, 5)));
    // An avenue from a corner covers the blocks either side of its centre line.
    const avenue = city.editor.planStretch([5, 8], [5, 13], 'medium');
    expect(avenue?.end).toEqual([5, 13]);
    expect(new Set(avenue?.plan.cells.map((cell) => cell.index))).toEqual(new Set([8, 9, 10, 11, 12].flatMap((row) => [indexAt(4, row), indexAt(5, row)])));
    // Close to 45°, a diagonal from the exact start point.
    expect(city.editor.planStretch([5.5, 5.5], [9.9, 10.3], 'small')?.plan.path?.points).toEqual([[5.5, 5.5], [10.5, 10.5]]);
    expect(city.editor.planStretch([5.5, 5.5], [5.6, 5.4], 'small')).toBeNull();
  });

  it('turns a corner with a curve when the next stretch starts where the last ended', () => {
    const first = city.editor.planStretch([5.5, 20.5], [12.5, 20.5], 'small');
    if (!first) throw new Error('a stretch');
    city.editor.buildRoad(first.plan);
    const second = city.editor.planStretch(first.end, [first.end[0] + 5, first.end[1] + 5], 'small');
    expect(second?.plan.path?.clearsGridBlocks?.length).toBeGreaterThan(0);
    if (!second) throw new Error('a curve');
    city.editor.buildRoad(second.plan);
    // A third stretch from where the curve ended extends the same road, with another curve.
    const third = city.editor.planStretch(second.end, [second.end[0], second.end[1] + 6], 'small');
    expect(third?.plan.path?.replaces).toBeDefined();
    if (third) city.editor.buildRoad(third.plan);
    expect(city.map.paths.count).toBe(1);
    expect([...city.map.paths.all()][0]?.points.length).toBe(4);
  });

  it('ends a stretch that stops short of another road on that road\'s centre line', () => {
    expect(city.editor.buildRoad(city.editor.planRoad(indexAt(10, 60), indexAt(30, 60), 'small'))).toBeNull();
    // A diagonal heading for the road, a block short of it: it joins the road's centre line.
    const short = city.editor.planStretch([14.5, 54.5], [19.4, 59.2], 'small');
    expect(short?.end).toEqual([20.5, 60.5]);
    // Straight towards it from the side, a block short: the stretch reaches it.
    const straight = city.editor.planStretch([25.5, 55.5], [25.5, 59.6], 'small');
    expect(straight?.end).toEqual([25.5, 60.5]);
  });

  it('leaves a curve\'s start as it is when a straight road is drawn back over it', () => {
    const first = city.editor.planStretch([10.5, 70.5], [20.5, 70.5], 'small');
    if (!first) throw new Error('a stretch');
    city.editor.buildRoad(first.plan);
    const curve = city.editor.planStretch(first.end, [26.5, 76.5], 'small');
    if (!curve) throw new Error('a curve');
    city.editor.buildRoad(curve.plan);
    const straight = city.editor.planStretch([12.5, 70.5], [28.5, 70.5], 'small');
    if (!straight) throw new Error('a straight');
    expect(city.editor.buildRoad(straight.plan)).toBeNull();
    // The curve's straight start still belongs to the curve alone: no grid road under it.
    for (const column of [19, 20]) expect(city.map.tile(indexAt(column, 70)).roadAxes).toEqual({});
  });

  it.each(['small', 'medium', 'large'] as const)('curves a %s through every turn of a chain: straight, 45°, straight, 90°', (tier) => {
    let from = CityEditor.snapToCentreLine([20.5, 40.5], tier);
    for (const [columnStep, rowStep] of [[6, 0], [5, -5], [6, 0], [0, 6]] as const) {
      const stretch = city.editor.planStretch(from, [from[0] + columnStep, from[1] + rowStep], tier);
      if (!stretch) throw new Error('a stretch');
      expect(city.editor.buildRoad(stretch.plan)).toBeNull();
      from = stretch.end;
    }
    // One road: the first straight stretch, then every later stretch joined into a single curving path.
    expect(city.map.paths.count).toBe(1);
    expect([...city.map.paths.all()][0]?.points.length).toBe(5);
  });
});

