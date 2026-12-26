import { describe, expect, it } from 'vitest';
import { dotRadiusAt, inView, linkAt, namesAt } from '../../../src/citizens-screen/graph-detail';
import { DOT_RADIUS } from '../../../src/citizens-screen/graph-layout';
import { BIGGEST_SCALE, fitView, isInside, movedBy, toScreen, towards, zoomedAt } from '../../../src/citizens-screen/graph-view';
import { Ticks } from '../../../src/citizens-screen/ticks';

const AREA = { left: 0, top: 40, width: 600, height: 400 };
const PLACES = [{ x: -300, y: 0 }, { x: 500, y: 20 }, { x: 0, y: 900 }];

describe('the graph\u2019s view', () => {
  it('fits everything into the free area', () => {
    const view = fitView(PLACES, AREA);
    for (const place of PLACES) expect(isInside(toScreen(place, view, AREA), AREA)).toBe(true);
    expect(fitView([], AREA)).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it('zooms around a point, which stays where it is, and only so far', () => {
    const view = { x: 10, y: 20, scale: 1 };
    const place = { x: 100, y: -50 };
    const point = toScreen(place, view, AREA);
    const zoomed = zoomedAt(view, 2, point, AREA);
    expect(zoomed.scale).toBe(2);
    expect(toScreen(place, zoomed, AREA).x).toBeCloseTo(point.x, 8);
    expect(toScreen(place, zoomed, AREA).y).toBeCloseTo(point.y, 8);
    expect(zoomedAt(view, 1_000, point, AREA).scale).toBe(BIGGEST_SCALE);
  });

  it('moves along with the pointer', () => {
    const view = { x: 0, y: 0, scale: 2 };
    const before = toScreen({ x: 5, y: 5 }, view, AREA);
    const after = toScreen({ x: 5, y: 5 }, movedBy(view, 30, -10), AREA);
    expect([after.x - before.x, after.y - before.y]).toEqual([30, -10]);
  });

  it('glides to a goal, and arrives', () => {
    const goal = { x: 400, y: -200, scale: 2 };
    let view = { x: 0, y: 0, scale: 0.5 };
    for (let frame = 0; frame < 100 && view !== goal; frame++) view = towards(view, goal, 0.16);
    expect(view).toBe(goal);
  });
});

describe('zooming in', () => {
  it('brings out the friendships in view, and then the names', () => {
    const friends = [0.5, 1, 1.5].map((scale) => linkAt(scale, 'friends', 1, 1));
    expect(friends).toEqual([...friends].sort((one, other) => one - other));
    expect(friends[0]).toBeGreaterThan(0);
    expect(linkAt(0.5, 'family', 1, 1)).toBeGreaterThan(friends[0] ?? 1);
    expect([1, 2.5].map(namesAt)).toEqual([0, 1]);
  });

  it('leaves only a little of the lines that lead out of view, and nothing of those passing through', () => {
    const [far, edge, middle] = [{ x: -50, y: 100 }, { x: 20, y: 100 }, { x: 300, y: 200 }].map((place) => inView(place, 600, 400));
    expect([far, edge, middle]).toEqual([0, 0.5, 1]);
    expect(linkAt(2, 'friends', 1, 0)).toBeLessThan(linkAt(2, 'friends', 1, 1) / 4);
    expect(linkAt(2, 'friends', 0, 0)).toBe(0);
  });

  it('never makes a dot bigger than its place in the layout', () => {
    for (const scale of [0.3, 1, 1.2, 2, 5]) expect(dotRadiusAt(scale)).toBeLessThanOrEqual(DOT_RADIUS * scale + 1e-9);
  });
});

describe('ticks', () => {
  it('come sixty times a second, however often the screen is drawn', () => {
    for (const framesPerSecond of [30, 60, 120]) {
      const ticks = new Ticks();
      let total = 0;
      for (let frame = 0; frame <= framesPerSecond; frame++) total += ticks.since(frame * 1_000 / framesPerSecond).whole;
      expect(Math.abs(total - 61)).toBeLessThanOrEqual(1);
    }
  });

  it('do not pile up after a long wait', () => {
    const ticks = new Ticks();
    ticks.since(0);
    expect(ticks.since(60_000).whole).toBe(6);
  });
});
