import { describe, expect, it } from 'vitest';
import { CITY_GRAPH, DISTRICTS, DISTRICT_GRAPH } from '../../../src/layer-screens/district-data';
import {
  LAYER_COLORS,
  balanceMarker,
  layOutGraph,
  localEventBars,
  outcomeBars,
  professionBars,
  pushStrength,
  pushTable,
  strengthWord,
  topActions,
} from '../../../src/layer-screens/layer-view-model';

const oldTown = DISTRICTS[0];
const docklands = DISTRICTS[3];
if (!oldTown || !docklands) throw new Error('sample districts missing');

describe('district bars', () => {
  it('splits each outcome into bad, middling and good shares', () => {
    const [wealth] = outcomeBars(oldTown);
    expect(wealth).toEqual({ name: 'Wealth', badShare: '34%', middleShare: '46%', goodShare: '20%', description: 'Wealth: 34% poor, 20% comfortable' });
  });

  it('scales professions so the largest group fills the track', () => {
    const bars = professionBars(oldTown);
    expect(bars.find((bar) => bar.name === 'Services')?.width).toBe('100%');
    expect(bars.find((bar) => bar.name === 'Unemployed')?.width).toBe('24%');
  });

  it('lists the three most common actions, harmful ones in red', () => {
    expect(topActions(oldTown)).toEqual([
      { name: 'Demand a fix', share: '22%', color: LAYER_COLORS.bad },
      { name: 'Shop steadily', share: '18%', color: LAYER_COLORS.good },
      { name: 'Cut back', share: '16%', color: LAYER_COLORS.bad },
    ]);
  });
});

describe('balanceMarker', () => {
  it('calls small imbalances balanced', () => {
    expect(balanceMarker('Jobs', -0.15, 'too few jobs', 'spare jobs')).toMatchObject({ text: 'in balance', color: LAYER_COLORS.neutral, position: '43%' });
  });

  it('flags shortages and surpluses', () => {
    expect(balanceMarker('Homes', -0.55, 'too few homes', 'spare homes')).toMatchObject({ text: 'too few homes', color: LAYER_COLORS.bad });
    expect(balanceMarker('Jobs', 0.6, 'too few jobs', 'spare jobs')).toMatchObject({ text: 'spare jobs', color: LAYER_COLORS.good, position: '78%' });
  });
});

describe('events', () => {
  it('sends full-strength events up the fast lane', () => {
    expect(localEventBars(docklands)[0]).toEqual({ name: 'Plant closing', width: '100%', color: LAYER_COLORS.bad, tag: 'fast lane' });
  });

  it('tells events that pass the bar from those that stay local', () => {
    const [rentProtest, pettyCrime] = localEventBars(oldTown);
    expect(rentProtest?.tag).toBe('passes the bar');
    expect(pettyCrime?.tag).toBe('stays local');
  });

  it.each([[70, 'strong'], [30, 'medium'], [10, 'weak']])('calls strength %s %s', (strength, word) => {
    expect(strengthWord(strength)).toBe(word);
  });
});

describe('push table', () => {
  it('uses the design’s own pushes for Old Town', () => {
    const table = pushTable(0);
    expect(table[0]?.cells.map((cell) => cell.symbol)).toEqual(['▼', '▼', '▼']);
    expect(table[0]?.cells[1]?.description).toBe('Unemployed, happiness: hard push down');
    expect(table[6]?.spacedFromAbove).toBe(true);
  });

  it('gives other districts a stable spread within −2 … +2', () => {
    for (let group = 0; group < 9; group++) {
      for (let outcome = 0; outcome < 3; outcome++) {
        const push = pushStrength(2, group, outcome);
        expect(push).toBeGreaterThanOrEqual(-2);
        expect(push).toBeLessThanOrEqual(2);
        expect(pushStrength(2, group, outcome)).toBe(push);
      }
    }
  });
});

describe('layOutGraph', () => {
  it('draws one node and link per spec', () => {
    const graph = layOutGraph(DISTRICT_GRAPH);
    expect(graph.nodes).toHaveLength(DISTRICT_GRAPH.nodes.length);
    expect(graph.links).toHaveLength(DISTRICT_GRAPH.links.length);
  });

  it('runs upward links left to right in blue, starting at the left edge port', () => {
    const graph = layOutGraph(CITY_GRAPH);
    expect(graph.links[0]).toEqual({ path: 'M 0 50 C 50 50 50 100 100 100', color: LAYER_COLORS.upward, width: 3, dash: 'none' });
  });

  it('draws links back down in amber, dashed when fading', () => {
    const fading = layOutGraph(CITY_GRAPH).links.find((link) => link.dash === '5 5');
    expect(fading?.color).toBe(LAYER_COLORS.downward);
  });

  it('marks troubled nodes red and new ones dashed', () => {
    const nodes = layOutGraph(CITY_GRAPH).nodes;
    expect(nodes.find((node) => node.name === 'Housing cost')?.stroke).toBe(LAYER_COLORS.bad);
    expect(nodes.find((node) => node.name === 'Housing programme')?.dash).toBe('4 4');
  });
});
