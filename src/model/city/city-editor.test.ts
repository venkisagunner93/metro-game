import { beforeEach, describe, expect, it } from 'vitest';
import { CITY_ORIGIN } from '../../config';
import { PARK_COST } from './city-editor';
import { CityModel } from './city-model';
import { indexAt } from '../map/grid';
import { SeededRandom } from '../shared/random';
import { NOT_ENOUGH_MONEY, STARTING_BALANCE } from '../simulation/treasury';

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

  it('zones open land for free', () => {
    expect(city.editor.paint(open(), 'zone', options)).toBeNull();
    expect(city.map.tile(open()).kind).toBe('R');
    expect(city.treasury.balance).toBe(STARTING_BALANCE);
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
