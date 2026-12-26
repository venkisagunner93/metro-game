import { describe, expect, it, vi } from 'vitest';
import { CHANGE_SHOWS_MS, GraphCity } from '../../../src/citizens-screen/graph-city';
import type { GraphColours, GraphFrame } from '../../../src/citizens-screen/graph-drawing';
import { LinksPainter } from '../../../src/citizens-screen/links-painter';
import { citizenLike, MAYA } from '../engines/citizen/test-citizens';
import { FIVE, FIVE_WITH_A_DOUBLE } from '../game/citizens/five-citizens';

describe('what the graph shows', () => {
  it('has nothing new in a city seen for the first time', () => {
    const city = new GraphCity();
    expect(city.show({ seed: 1, monthsLived: 5, all: FIVE }, 0)).toBe(true);
    expect(city.isChanging).toBe(false);
    expect(city.places()).toHaveLength(5);
  });

  it('lights up what is new and keeps what is gone, for a moment', () => {
    const city = new GraphCity();
    city.show({ seed: 1, monthsLived: 5, all: FIVE }, 0);
    // E dies, F is born, and C and D become friends.
    const later = [...FIVE_WITH_A_DOUBLE.filter(({ id }) => id !== 'E').map((citizen) => citizenLike(citizen, { siblings: [] })), citizenLike(MAYA, { id: 'F', firstName: 'F' })];
    expect(city.show({ seed: 1, monthsLived: 6, all: later }, 1_000)).toBe(false);
    expect([...city.appeared.keys()]).toEqual(['F', 'friends C D']);
    expect([...city.died.keys()]).toEqual(['E']);
    // The friendship ends, before the lights are out.
    city.show({ seed: 1, monthsLived: 7, all: FIVE.filter(({ id }) => id !== 'E') }, 2_000);
    expect([...city.ended.keys()]).toEqual(['friends C D']);
    city.forgetOldChanges(1_000 + CHANGE_SHOWS_MS + 1);
    expect([city.appeared.size, city.ended.size, city.died.size]).toEqual([0, 1, 1]);
    city.forgetOldChanges(2_000 + CHANGE_SHOWS_MS + 1);
    expect(city.isChanging).toBe(false);
  });

  it('leaves the dots at rest when nothing has changed', () => {
    const city = new GraphCity();
    city.show({ seed: 1, monthsLived: 5, all: FIVE }, 0);
    while (!city.layout.isSettled) city.layout.step();
    city.show({ seed: 1, monthsLived: 6, all: FIVE }, 1);
    expect(city.layout.isSettled).toBe(true);
  });

  it('starts over for another city', () => {
    const city = new GraphCity();
    city.show({ seed: 1, monthsLived: 5, all: FIVE }, 0);
    expect(city.show({ seed: 1, monthsLived: 0, all: FIVE_WITH_A_DOUBLE }, 1)).toBe(true);
    expect(city.show({ seed: 2, monthsLived: 0, all: [] }, 2)).toBe(true);
    expect(city.isChanging).toBe(false);
  });
});

describe('the lines', () => {
  /** What is drawn, on a canvas that only remembers it: the colour and both ends of each line. */
  function drawn(hiddenKinds: GraphFrame['choices']['hiddenKinds'] = new Set()): { colour: string; line: number[] }[] {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const lines: { colour: string; line: number[] }[] = [];
    let start: number[] = [];
    const pen = {
      canvas: { clientWidth: 1_000, clientHeight: 1_000, width: 0, height: 0 }, strokeStyle: '',
      setTransform: () => undefined, clearRect: () => undefined, beginPath: () => undefined, stroke: () => undefined,
      moveTo: (x: number, y: number) => { start = [x, y]; },
      lineTo: (x: number, y: number) => { lines.push({ colour: pen.strokeStyle, line: [...start, x, y] }); },
    };
    const city = new GraphCity();
    city.show({ seed: 1, monthsLived: 0, all: FIVE_WITH_A_DOUBLE }, 0);
    const dots = new Map(['A', 'B', 'C', 'D', 'E'].map((id, position) => [id, { x: 200 + position * 100, y: 300 }]));
    const canvas = { getContext: () => pen } as unknown as HTMLCanvasElement;
    new LinksPainter(canvas, { links: { friends: 'blue', family: 'orange' } } as GraphColours)
      .paint({ city, choices: { hiddenKinds, colourBy: null, selectedId: null }, dots, scale: 1, now: 0 }, false);
    vi.unstubAllGlobals();
    return lines;
  }
  const betweenCAndD = (lines: ReturnType<typeof drawn>) => lines.filter(({ line }) => line[0] === 400 && line[2] === 500);

  it('are two, side by side, for two who are both friends and family', () => {
    expect(drawn()).toHaveLength(6);
    const both = betweenCAndD(drawn());
    expect(both.map(({ colour }) => colour)).toEqual(['blue', 'orange']);
    expect(both[0]?.line[1]).toBeGreaterThan(301);
    expect(both[1]?.line[1]).toBeLessThan(299);
  });

  it('are only those of the kinds switched on', () => {
    expect(betweenCAndD(drawn(new Set(['family'])))).toEqual([{ colour: 'blue', line: [400, 300, 500, 300] }]);
    expect(drawn(new Set(['friends', 'family']))).toEqual([]);
  });
});
