import { describe, expect, it } from 'vitest';
import { CLOSEST_DOTS, FIRST_LAYOUT_STEPS, GraphLayout } from '../../../src/citizens-screen/graph-layout';
import { linksBetween } from '../../../src/game/citizens/citizen-links';
import { Citizens } from '../../../src/game/citizens/citizens';
import { FIVE } from '../game/citizens/five-citizens';

/** The same city, some months later: living all its years again would take long. */
function laterCity(city: Citizens, months: number): Citizens {
  const citizens = new Citizens();
  citizens.restore(city.snapshot());
  citizens.live(months);
  return citizens;
}

function settledLayout({ all }: Pick<Citizens, 'all'>, layout = new GraphLayout()): GraphLayout {
  layout.update(all.map(({ id }) => id), linksBetween(all));
  settle(layout);
  return layout;
}

function settle(layout: GraphLayout): void {
  for (let step = 0; step <= FIRST_LAYOUT_STEPS; step++) layout.step();
  expect(layout.isSettled).toBe(true);
}

function distance(layout: GraphLayout, one: string, other: string): number {
  const [from, to] = [layout.placeOf(one), layout.placeOf(other)];
  return from && to ? Math.hypot(from.x - to.x, from.y - to.y) : Number.NaN;
}

const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

describe('the graph\u2019s layout', () => {
  const city = new Citizens(() => 1);
  city.live(10 * 12);
  const ids = city.all.map(({ id }) => id);
  const layout = settledLayout(city);

  it('is the same every time for the same city', () => {
    const again = settledLayout(laterCity(city, 0));
    for (const id of ids) expect(again.placeOf(id)).toEqual(layout.placeOf(id));
  });

  it('keeps every dot off the others, and nobody far from the rest', () => {
    let closest = Infinity;
    ids.forEach((one, position) => { for (const other of ids.slice(position + 1)) closest = Math.min(closest, distance(layout, one, other)); });
    expect(closest).toBeGreaterThan(CLOSEST_DOTS - 0.1);
    const fromMiddle = ids.map((id) => Math.hypot(layout.placeOf(id)?.x ?? 0, layout.placeOf(id)?.y ?? 0)).sort((one, other) => one - other);
    expect(fromMiddle.at(-1)).toBeLessThan(2.5 * (fromMiddle[Math.floor(ids.length / 2)] ?? 0));
  });

  it('puts linked citizens closer together than any two, and family closest', () => {
    const lengths = (kind: string) => linksBetween(city.all).filter((link) => link.kind === kind).map(({ one, other }) => distance(layout, one, other));
    const anyTwo = average(ids.flatMap((one, position) => ids.slice(position + 1).map((other) => distance(layout, one, other))));
    expect(average(lengths('friends'))).toBeLessThan(anyTwo * 0.9);
    expect(average(lengths('family'))).toBeLessThan(anyTwo * 0.25);
  });

  it('keeps the dots in place when time passes, shifts them gently, and starts newborns by a parent and newcomers at the edge', () => {
    const later = new GraphLayout();
    settledLayout(city, later);
    const before = new Map(ids.map((id) => [id, later.placeOf(id)]));
    const next = laterCity(city, 12);
    const parents = (child: string) => next.all.filter(({ children }) => children.includes(child)).map(({ id }) => id);
    later.update(next.all.map(({ id }) => id), linksBetween(next.all), parents);
    const added = next.all.filter(({ id }) => !before.has(id));
    const born = added.filter(({ arrivedMonth }) => arrivedMonth === null);
    const arrived = added.filter(({ arrivedMonth }) => arrivedMonth !== null);
    expect(Math.min(born.length, arrived.length)).toBeGreaterThan(0);
    const fromMiddle = (id: string) => Math.hypot(later.placeOf(id)?.x ?? 0, later.placeOf(id)?.y ?? 0);
    const furthest = Math.max(...next.all.filter(({ id }) => before.has(id)).map(({ id }) => fromMiddle(id)));
    for (const { id } of arrived) expect(fromMiddle(id)).toBeGreaterThan(furthest);
    for (const { id } of born) expect(Math.min(...parents(id).map((parent) => distance(later, id, parent)))).toBeLessThanOrEqual(CLOSEST_DOTS + 0.001);
    for (const { id } of next.all) if (before.has(id)) expect(later.placeOf(id)).toEqual(before.get(id));
    later.step();
    const moves = ids.flatMap((id) => {
      const [from, to] = [before.get(id), later.placeOf(id)];
      return from && to ? [Math.hypot(from.x - to.x, from.y - to.y)] : [];
    });
    expect(average(moves)).toBeLessThan(1.5);
    settle(later);
  });

  it('copes with nobody at all, and with someone who has no links', () => {
    const empty = settledLayout({ all: [] });
    expect(empty.placeOf('A')).toBeUndefined();
    const five = settledLayout({ all: FIVE });
    expect(distance(five, 'A', 'E')).toBeGreaterThan(distance(five, 'A', 'B'));
  });
});
