import { describe, expect, it } from 'vitest';
import { HALF_GRID } from '../../../../src/config';
import { CityMap } from '../../../../src/model/map/city-map';
import { CityModel } from '../../../../src/model/city/city-model';
import { CORNER_RADIUS, FreewayDraft, cornerAt, smoothCorners, type LargeRoadLookup } from '../../../../src/model/freeways/freeway-draft';
import { CONSTRUCTION_RESERVE, FreewayRoute, resamplePolyline } from '../../../../src/model/freeways/freeway-network';
import { indexAt } from '../../../../src/model/map/grid';
import { SeededRandom } from '../../../../src/model/shared/random';

describe('FreewayDraft', () => {
  it('snaps the first point to the grid and later points to 45° steps', () => {
    const draft = new FreewayDraft(null);
    expect(draft.snap([10.4, 9.6])).toEqual([10, 10]);
    draft.addPointNear([10.4, 9.6]);
    expect(draft.snap([20.2, 11])).toEqual([20, 10]);  // nearly flat → straight along columns
    expect(draft.snap([17, 17.4])).toEqual([17, 17]);  // nearly diagonal → 45°
  });

  it('refuses turns sharper than 90°', () => {
    const draft = new FreewayDraft(null);
    draft.addPointNear([10, 10]);
    draft.addPointNear([40, 10]);
    expect(draft.problemWith([20, 2])).toBe('Turns sharper than 90° are not allowed.');
    expect(draft.problemWith([40, 40])).toBe('');
  });

  it('asks for a longer stretch when two corners would overlap', () => {
    const draft = new FreewayDraft(null);
    draft.addPointNear([10, 10]);
    draft.addPointNear([40, 10]);
    draft.addPointNear([40, 15]);
    expect(draft.problemWith([70, 15])).toBe('The last stretch is too short for this turn. Make it longer first.');
  });

  it('refuses to cross a large road at an angle', () => {
    const largeRoads: LargeRoadLookup = (column) => (column === 30 ? 'alongZ' : 'none');
    const draft = new FreewayDraft(largeRoads);
    draft.addPointNear([20, 20]);
    expect(draft.problemWith([40, 20])).toBe('');           // across the road at 90°
    expect(draft.problemWith([40, 40])).toBe('Cross boulevards straight on, at 90°.');
  });

  it('rounds corners with the fixed radius, keeping both ends', () => {
    const { turnAngle, tangentLength } = cornerAt([0, 0], [20, 0], [20, 20]);
    expect(turnAngle).toBeCloseTo(Math.PI / 2);
    expect(tangentLength).toBeCloseTo(CORNER_RADIUS);
    const path = smoothCorners([[0, 0], [20, 0], [20, 20]]);
    expect(path[0]).toEqual([0, 0]);
    expect(path[path.length - 1]).toEqual([20, 20]);
    expect(path).toHaveLength(2 + 13);
  });
});

describe('FreewayNetwork', () => {
  const plan = { id: 1, points: [[2, 10], [30, 10]] as const, build: true };

  it('samples a route every half block', () => {
    expect(resamplePolyline([[0, 0], [3, 0]], 0.5)).toHaveLength(7);
  });

  it('builds a planned route a little each day, raising the ground under it', () => {
    const city = new CityModel(new SeededRandom(9));
    city.freeways.syncPlans([plan]);
    const route = city.freeways.route(1);
    city.freeways.buildForOneDay();
    expect(route?.builtSamples).toBe(4);
    expect(city.map.tile(indexAt(3, 10)).kind).toBe('elevated');
    expect(city.map.tile(indexAt(3, 10)).freewayRouteId).toBe(1);
  });

  it('stops building while the treasury is below the reserve', () => {
    const city = new CityModel(new SeededRandom(10));
    city.treasury.spend(city.treasury.balance - CONSTRUCTION_RESERVE);
    city.freeways.syncPlans([plan]);
    expect(city.freeways.buildForOneDay()).toBe(false);
  });

  it('gives the ground back when a route is deleted', () => {
    const city = new CityModel(new SeededRandom(11));
    city.freeways.syncPlans([plan]);
    for (let day = 0; day < 5; day++) city.freeways.buildForOneDay();
    city.freeways.syncPlans([]);
    expect(city.map.tile(indexAt(3, 10)).kind).toBe('grass');
    expect(city.freeways.takeChanges().removed.size).toBe(1);
  });

  it('adds exits where a long straight route crosses a large road at 90°', () => {
    const city = new CityModel(new SeededRandom(12));
    // A large road running along z at column 40.
    for (let row = 0; row < 96; row++) {
      for (const [lane, column] of [[0, 39], [1, 40], [2, 41]] as const) {
        const tile = city.map.tile(indexAt(column, row)).convertTo('road');
        tile.roadAxes.z = { tier: 'large', lane, width: 3 };
        city.map.setTile(indexAt(column, row), tile);
      }
    }
    city.freeways.syncPlans([{ id: 7, points: [[5, 50], [80, 50]], build: true }]);
    for (let day = 0; day < 80; day++) city.freeways.buildForOneDay();
    const route = city.freeways.route(7);
    expect(route?.isFinished).toBe(true);
    expect(route?.exits).toHaveLength(4);
    expect(route?.exits.filter((exit) => exit.kind === 'off')).toHaveLength(2);
    expect(city.map.freewayFeet).toHaveLength(4);
    // Regression: ramps past the road used to stop on a half-block sample, half a block onto the road.
    // The road covers columns 39–41, so its edges are at world x = 39 − HALF_GRID and 42 − HALF_GRID.
    const footEdges = city.map.freewayFeet.map((foot) => Math.round((foot.x + HALF_GRID) * 100) / 100).sort((first, second) => first - second);
    expect(footEdges).toEqual([39, 39, 42, 42]);
    // Exits land two lanes wide, entries one.
    const widthsByKind = new Set(city.map.freewayFeet.map((foot) => `${foot.isOffRamp ? 'off' : 'on'} ${foot.width.toFixed(3)}`));
    expect(widthsByKind).toEqual(new Set(['off 1.000', 'on 0.500']));
  });

  it('refuses blocks off the map', () => {
    expect(() => CityMap.empty().tile(-1)).toThrow();
  });
});

describe('FreewayRoute deck pieces', () => {
  /** A street three blocks wide, columns 44–46, under a route along row 24. */
  const isOverStreet = (frame: { column: number }) => frame.column >= 44 && frame.column < 47;

  // Regression: walls used to start and stop on half-block sample positions, leaving a strip of
  // open deck over grass beside the street (whichever side the sample grid happened to miss).
  it.each([[8, 'samples on block edges'], [8.3, 'samples off block edges']])('opens the deck exactly over the street, with %s', (startColumn) => {
    const route = new FreewayRoute(1, [[startColumn, 24.5], [startColumn + 80, 24.5]]);
    route.builtSamples = route.lastSample;
    const open = route.deckPieces(isOverStreet).filter((piece) => piece.overStreet);
    const firstOpen = open[0];
    const lastOpen = open[open.length - 1];
    if (!firstOpen || !lastOpen) throw new Error('the route crosses the street');
    expect(route.frameAt(firstOpen.from).column).toBeCloseTo(44, 2);
    expect(route.frameAt(lastOpen.to).column).toBeCloseTo(47, 2);
  });

  it('covers the built stretch without gaps or overlaps', () => {
    const route = new FreewayRoute(1, [[8.3, 24.5], [88.3, 24.5]]);
    route.builtSamples = 100;
    const pieces = route.deckPieces(isOverStreet);
    expect(pieces[0]?.from).toBe(0);
    expect(pieces[pieces.length - 1]?.to).toBe(100);
    pieces.slice(1).forEach((piece, position) => { expect(piece.from).toBe(pieces[position]?.to); });
  });
});

