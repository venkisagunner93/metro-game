/* Turns district data into what the layer screens draw: bar widths, colours, labels and graph paths.
   Pure functions, so every rule here is unit tested. */

import {
  BEHAVIOUR_ROWS,
  OLD_TOWN_PUSHES,
  OUTCOME_NAMES,
  PROFESSIONS,
  PUSH_GROUPS,
  type DistrictProfile,
  type GraphLinkSpec,
  type GraphNodeSpec,
} from './district-data';

export const LAYER_COLORS = {
  good: '#5CD68A',
  bad: '#F2545B',
  neutral: '#8A93A3',
  downward: '#F5B83D',
  upward: '#4DA3FF',
  quietPush: '#5C6676',
  healthyNode: '#C9D0DA',
} as const;

const percent = (value: number) => `${String(value)}%`;

export interface OutcomeBar {
  name: string;
  badShare: string;
  middleShare: string;
  goodShare: string;
  description: string;
}

export function outcomeBars(district: DistrictProfile): OutcomeBar[] {
  return district.outcomes.map(([bad, middle, good], position) => {
    const labels = OUTCOME_NAMES[position] ?? OUTCOME_NAMES[0];
    return {
      name: labels.name,
      badShare: percent(bad),
      middleShare: percent(middle),
      goodShare: percent(good),
      description: `${labels.name}: ${String(bad)}% ${labels.low}, ${String(good)}% ${labels.high}`,
    };
  });
}

export interface BalanceMarker {
  name: string;
  /** Marker position along the track. */
  position: string;
  color: string;
  text: string;
}

/** A supply balance from −1 (too few) to +1 (spare); within ±0.25 counts as balanced. */
export function balanceMarker(name: string, balance: number, shortageText: string, surplusText: string): BalanceMarker {
  const balanced = Math.abs(balance) < 0.25;
  return {
    name,
    position: percent(Math.round(50 + balance * 46)),
    color: balanced ? LAYER_COLORS.neutral : balance < 0 ? LAYER_COLORS.bad : LAYER_COLORS.good,
    text: balanced ? 'in balance' : balance < 0 ? shortageText : surplusText,
  };
}

export function balanceMarkers(district: DistrictProfile): BalanceMarker[] {
  return [
    balanceMarker('Jobs', district.jobsBalance, 'too few jobs', 'spare jobs'),
    balanceMarker('Homes', district.homesBalance, 'too few homes', 'spare homes'),
  ];
}

export interface StrengthBar {
  name: string;
  width: string;
  color: string;
  tag: string;
}

/** Local events: a full-strength event takes the fast lane; others pass the bar or stay local. */
export function localEventBars(district: DistrictProfile): StrengthBar[] {
  return district.localEvents.map(([name, strength, passes]) => ({
    name,
    width: percent(strength),
    color: passes ? (strength === 100 ? LAYER_COLORS.bad : LAYER_COLORS.upward) : LAYER_COLORS.neutral,
    tag: strength === 100 ? 'fast lane' : passes ? 'passes the bar' : 'stays local',
  }));
}

export function strengthWord(strength: number): string {
  return strength >= 50 ? 'strong' : strength >= 25 ? 'medium' : 'weak';
}

export function cityEventBars(district: DistrictProfile): StrengthBar[] {
  return district.cityEvents.map(([name, strength]) => ({ name, width: percent(strength), color: LAYER_COLORS.downward, tag: strengthWord(strength) }));
}

export function shareBars(entries: readonly (readonly [string, number])[]): StrengthBar[] {
  return entries.map(([name, share]) => ({ name, width: percent(share), color: LAYER_COLORS.downward, tag: percent(share) }));
}

export function moneyAndStaffBars(district: DistrictProfile): StrengthBar[] {
  return shareBars([['Budget', district.budgetShare], ['Police', district.policeShare], ['Clinic staff', district.clinicShare]]);
}

/** Professions as bars scaled so the largest group fills its track. */
export function professionBars(district: DistrictProfile): { name: string; width: string }[] {
  const largest = Math.max(...district.professions);
  return district.professions.map((share, position) => ({ name: PROFESSIONS[position] ?? '', width: percent(Math.round(share / largest * 100)) }));
}

/** The three most common actions across every behaviour row; red when harmful, green when helpful. */
export function topActions(district: DistrictProfile, count = 3): { name: string; share: string; color: string }[] {
  return BEHAVIOUR_ROWS
    .flatMap((row) => {
      const shares: readonly number[] = district[row.key];
      return row.actions.map((action, position) => ({
        name: action,
        value: shares[position] ?? 0,
        color: position < row.actions.length / 2 ? LAYER_COLORS.bad : LAYER_COLORS.good,
      }));
    })
    .sort((first, second) => second.value - first.value)
    .slice(0, count)
    .map((action) => ({ name: action.name, share: percent(action.value), color: action.color }));
}

/** How hard each group is pushed on each outcome: −2 … +2. Old Town is the design's own; others are a stable pseudo-random spread. */
export function pushStrength(districtIndex: number, groupIndex: number, outcomeIndex: number): number {
  if (districtIndex === 0) return OLD_TOWN_PUSHES[groupIndex]?.[outcomeIndex] ?? 0;
  const spread = [-2, -1, 0, 0, 1, 2, 0, -1, 1];
  const hash = Math.abs(Math.sin((districtIndex + 1) * 12.9 + groupIndex * 78.2 + outcomeIndex * 37.7) * 43758.5);
  return spread[Math.floor(hash % 9)] ?? 0;
}

export interface PushCell {
  symbol: string;
  color: string;
  size: string;
  description: string;
}

const PUSH_OUTCOMES = ['wealth', 'happiness', 'health'] as const;

export function pushTable(districtIndex: number): { name: string; spacedFromAbove: boolean; cells: PushCell[] }[] {
  return PUSH_GROUPS.map((name, groupIndex) => ({
    name,
    // The three wealth groups sit apart from the six professions.
    spacedFromAbove: groupIndex === 6,
    cells: PUSH_OUTCOMES.map((outcome, outcomeIndex) => {
      const push = pushStrength(districtIndex, groupIndex, outcomeIndex);
      const strength = Math.abs(push) === 2 ? 'hard' : 'light';
      return {
        symbol: push > 0 ? '▲' : push < 0 ? '▼' : '·',
        color: push > 0 ? LAYER_COLORS.good : push < 0 ? LAYER_COLORS.bad : LAYER_COLORS.quietPush,
        size: Math.abs(push) === 2 ? '22px' : '14px',
        description: `${name}, ${outcome}: ${push === 0 ? 'no push' : `${strength} push ${push > 0 ? 'up' : 'down'}`}`,
      };
    }),
  }));
}

/* ---------- graphs ---------- */

export const GRAPH_WIDTH = 500;
export const GRAPH_HEIGHT = 800;
const NODE_RADIUS = 20;

export interface GraphNodeView {
  name: string;
  x: number;
  y: number;
  labelY: number;
  stroke: string;
  dash: string;
}

export interface GraphLinkView {
  path: string;
  color: string;
  width: number;
  dash: string;
}

/**
 * Lay out a graph: links are S-curves, blue when they carry effects up (left to right),
 * amber when they carry them back down; fading links are dashed.
 */
export function layOutGraph(graph: { nodes: readonly GraphNodeSpec[]; links: readonly GraphLinkSpec[] }): { nodes: GraphNodeView[]; links: GraphLinkView[] } {
  const nodesById = new Map(graph.nodes.map((node) => [node[0], node]));
  const isPort = (end: string) => end.length > 1;
  const xOf = (end: string) => (end.startsWith('L') && isPort(end) ? 0 : end.startsWith('R') && isPort(end) ? GRAPH_WIDTH : nodesById.get(end)?.[2] ?? 0);
  const yOf = (end: string) => (isPort(end) ? Number(end.slice(1)) : nodesById.get(end)?.[3] ?? 0);

  return {
    nodes: graph.nodes.map(([, name, x, y, healthy, isNew]) => ({
      name, x, y, labelY: y + 38, stroke: healthy ? LAYER_COLORS.healthyNode : LAYER_COLORS.bad, dash: isNew ? '4 4' : 'none',
    })),
    links: graph.links.map(([from, to, width, fading]) => {
      const goesRight = xOf(to) > xOf(from);
      const direction = goesRight ? 1 : -1;
      const startX = xOf(from) + (isPort(from) ? 0 : direction * NODE_RADIUS);
      const endX = xOf(to) - (isPort(to) ? 0 : direction * NODE_RADIUS);
      const startY = yOf(from);
      const endY = yOf(to);
      const middleX = (startX + endX) / 2;
      return {
        path: `M ${String(startX)} ${String(startY)} C ${String(middleX)} ${String(startY)} ${String(middleX)} ${String(endY)} ${String(endX)} ${String(endY)}`,
        color: goesRight ? LAYER_COLORS.upward : LAYER_COLORS.downward,
        width,
        dash: fading ? '5 5' : 'none',
      };
    }),
  };
}
