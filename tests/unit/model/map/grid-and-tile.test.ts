import { describe, expect, it } from 'vitest';
import { GRID_SIZE } from '../../../../src/config';
import { columnOf, indexAt, indexAtPoint, indexIfInside, rowOf, worldX, worldZ } from '../../../../src/model/map/grid';
import { laneOffsets } from '../../../../src/model/roads/road-tiers';
import { TileRecord } from '../../../../src/model/map/tile';

describe('grid coordinates', () => {
  it('converts between index and column/row', () => {
    const index = indexAt(5, 7);
    expect(index).toBe(7 * GRID_SIZE + 5);
    expect(columnOf(index)).toBe(5);
    expect(rowOf(index)).toBe(7);
  });

  it('returns -1 off the map', () => {
    expect(indexIfInside(-1, 0)).toBe(-1);
    expect(indexIfInside(0, GRID_SIZE)).toBe(-1);
    expect(indexAtPoint(3.9, 4.2)).toBe(indexAt(3, 4));
  });

  it('centres the region on the world origin', () => {
    expect(worldX(indexAt(0, 0))).toBe(-GRID_SIZE / 2 + 0.5);
    expect(worldZ(indexAt(0, GRID_SIZE - 1))).toBe(GRID_SIZE / 2 - 0.5);
  });
});

describe('road lanes', () => {
  it('spreads wide roads across the drawn line', () => {
    expect(laneOffsets('small')).toEqual([0]);
    expect(laneOffsets('medium')).toEqual([0, 1]);
    expect(laneOffsets('large')).toEqual([-1, 0, 1]);
  });
});

describe('Tile', () => {
  it('starts zones empty and built things at level 1', () => {
    expect(new TileRecord('R', 0.5).level).toBe(0);
    expect(new TileRecord('park', 0.5).level).toBe(1);
  });

  it('knows its biggest road, and when it is a junction', () => {
    const road = new TileRecord('road', 0.5);
    road.roadAxes = { x: { tier: 'small', lane: 0, width: 1 }, z: { tier: 'large', lane: 1, width: 3 } };
    expect(road.isJunction).toBe(true);
    expect(road.mainRoadTier).toBe('large');
    expect(road.hasLargeRoadAlong('z')).toBe(true);
    expect(road.hasLargeRoadAlong('x')).toBe(false);
  });

  it('keeps the freeway above when converted', () => {
    const ground = new TileRecord('elevated', 0.3);
    ground.elevated = { type: 'deck', axis: 'x', lane: 0, droppedForExit: null, dropOpen: false };
    ground.freewayRouteId = 4;
    const road = ground.convertTo('road');
    expect(road.kind).toBe('road');
    expect(road.deck).toBe(ground.elevated);
    expect(road.freewayRouteId).toBe(4);
  });
});
