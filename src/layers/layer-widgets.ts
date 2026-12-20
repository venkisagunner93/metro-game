/* Small DOM builders for the layer screens. Each returns an element styled by styles/layers.css. */

import { DISTRICTS } from './district-data';
import {
  GRAPH_HEIGHT,
  GRAPH_WIDTH,
  type BalanceMarker,
  type GraphLinkView,
  type GraphNodeView,
  type OutcomeBar,
  type PushCell,
  type StrengthBar,
} from './layer-view-model';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string): HTMLElementTagNameMap[Tag] {
  const created = document.createElement(tag);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

function svgElement<Tag extends keyof SVGElementTagNameMap>(tag: Tag, attributes: Record<string, string>): SVGElementTagNameMap[Tag] {
  const created = document.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  return created;
}

/** A pill-shaped link to another screen; "primary" is the filled blue one. */
export function navigationLink(label: string, href: string, primary: boolean): HTMLAnchorElement {
  const link = element('a', primary ? 'layer-link layer-link-primary' : 'layer-link', label);
  link.href = href;
  return link;
}

/** District tabs; calls `onPick` with the chosen district's index. */
export function districtTabs(selectedIndex: number, onPick: (index: number) => void): HTMLElement {
  const tabs = element('div', 'layer-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'District');
  DISTRICTS.forEach((district, index) => {
    const tab = element('button', 'layer-tab', district.name);
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(index === selectedIndex));
    tab.addEventListener('click', () => { onPick(index); });
    tabs.append(tab);
  });
  return tabs;
}

/** A card with a title; `children` fill it top to bottom. */
export function card(title: string, ...children: HTMLElement[]): HTMLElement {
  const section = element('section', 'layer-card');
  section.setAttribute('aria-label', title);
  section.append(element('b', 'layer-card-title', title), ...children);
  return section;
}

/** A labelled group inside a card. `pushToBottom` sends it to the card's foot. */
export function group(heading: string, children: HTMLElement[], options: { pushToBottom?: boolean; gap?: number } = {}): HTMLElement {
  const wrapper = element('div', options.pushToBottom ? 'layer-group layer-group-bottom' : 'layer-group');
  if (options.gap !== undefined) wrapper.style.gap = `${String(options.gap)}px`;
  if (heading) wrapper.append(element('b', 'layer-subheading', heading));
  wrapper.append(...children);
  return wrapper;
}

export function peopleCount(people: number): HTMLElement {
  const line = element('div', 'layer-people number-font');
  line.append(element('b', '', people.toLocaleString('en-US')), ' people');
  return line;
}

/** Three-segment bar: bad, middling, good. */
export function outcomeBarRow(bar: OutcomeBar): HTMLElement {
  const row = element('div', 'layer-row');
  row.append(element('span', 'layer-row-label', bar.name));
  const segments = element('div', 'split-bar');
  segments.setAttribute('role', 'img');
  segments.setAttribute('aria-label', bar.description);
  for (const [width, color] of [[bar.badShare, '#F2545B'], [bar.middleShare, '#6E7888'], [bar.goodShare, '#5CD68A']] as const) {
    const segment = element('i', '');
    segment.style.width = width;
    segment.style.background = color;
    segments.append(segment);
  }
  row.append(segments);
  return row;
}

/** A track with a centre tick and a dot showing which way supply leans. */
export function balanceRow(marker: BalanceMarker): HTMLElement {
  const row = element('div', 'layer-row');
  row.append(element('span', 'layer-row-label', marker.name));
  const track = element('div', 'balance-track');
  track.title = marker.text;
  track.setAttribute('role', 'img');
  track.setAttribute('aria-label', `${marker.name}: ${marker.text}`);
  const dot = element('i', 'balance-dot');
  dot.style.left = marker.position;
  dot.style.background = marker.color;
  track.append(element('i', 'balance-centre'), dot);
  row.append(track);
  return row;
}

/** Name and tag over a thin coloured bar. */
export function strengthBar(bar: StrengthBar): HTMLElement {
  const wrapper = element('div', 'strength-bar');
  const labels = element('div', 'strength-labels number-font');
  const tag = element('span', 'strength-tag', bar.tag);
  tag.style.color = bar.color;
  labels.append(element('span', '', bar.name), tag);
  const track = element('div', 'thin-track');
  const fill = element('i', '');
  fill.style.width = bar.width;
  fill.style.background = bar.color;
  track.append(fill);
  wrapper.append(labels, track);
  return wrapper;
}

/** A plain bar with a label, for professions. */
export function labelledBar(label: string, width: string): HTMLElement {
  const row = element('div', 'layer-row');
  row.append(element('span', 'layer-row-label layer-row-label-wide', label));
  const track = element('div', 'thin-track');
  const fill = element('i', '');
  fill.style.width = width;
  fill.style.background = '#AEB7C4';
  track.append(fill);
  row.append(track);
  return row;
}

export function actionRow(action: { name: string; share: string; color: string }): HTMLElement {
  const row = element('div', 'action-row number-font');
  const dot = element('span', 'action-dot');
  dot.style.background = action.color;
  row.append(dot, element('span', 'action-name', action.name), element('span', 'action-share', action.share));
  return row;
}

export function chips(labels: readonly string[]): HTMLElement {
  const wrapper = element('div', 'chip-list');
  for (const label of labels) wrapper.append(element('span', 'law-chip', label));
  return wrapper;
}

/** Group × outcome table of pushes: ▲ up, ▼ down, · none; big arrows push hard. */
export function pushTableElement(rows: readonly { name: string; spacedFromAbove: boolean; cells: readonly PushCell[] }[]): HTMLElement {
  const table = element('div', 'push-table');
  table.setAttribute('role', 'table');
  table.setAttribute('aria-label', 'Pushes by group');
  const header = element('div', 'push-header');
  header.setAttribute('role', 'row');
  header.append(element('span', 'push-name'));
  for (const outcome of ['Wealth', 'Mood', 'Health']) {
    const cell = element('span', 'push-cell', outcome);
    cell.setAttribute('role', 'columnheader');
    header.append(cell);
  }
  table.append(header);
  for (const row of rows) {
    const line = element('div', 'push-row');
    line.setAttribute('role', 'row');
    if (row.spacedFromAbove) line.style.marginTop = '14px';
    const name = element('span', 'push-name', row.name);
    name.setAttribute('role', 'rowheader');
    line.append(name);
    for (const cell of row.cells) {
      const symbol = element('span', 'push-cell', cell.symbol);
      symbol.setAttribute('role', 'cell');
      symbol.setAttribute('aria-label', cell.description);
      symbol.title = cell.description;
      symbol.style.color = cell.color;
      symbol.style.fontSize = cell.size;
      line.append(symbol);
    }
    table.append(line);
  }
  return table;
}

/** The column of arrows between panels: up (blue) above, back down (amber) below. */
export function flowArrows(): HTMLElement {
  const column = element('div', 'flow-arrows');
  column.setAttribute('aria-hidden', 'true');
  const up = element('span', 'flow-up', '▶');
  const down = element('span', 'flow-down', '◀');
  column.append(up, down);
  return column;
}

/** The AI-made graph: a legend and the node-and-link drawing. */
export function graphPanel(title: string, description: string, graph: { nodes: readonly GraphNodeView[]; links: readonly GraphLinkView[] }): HTMLElement {
  const section = element('section', 'graph-panel');
  section.setAttribute('aria-label', title);
  const header = element('div', 'graph-header');
  header.append(element('b', 'layer-card-title', title), element('span', 'graph-credit', 'created by the AI'));
  const legend = element('div', 'graph-legend');
  for (const [mark, color, text] of [['━', '#4DA3FF', ' up'], ['━', '#F5B83D', ' back down'], ['○', '#F2545B', ' trouble'], ['┄', '', ' new']] as const) {
    const entry = element('span', '');
    const symbol = element('span', '', mark);
    if (color) symbol.style.color = color;
    entry.append(symbol, text);
    legend.append(entry);
  }
  const drawing = svgElement('svg', { viewBox: `0 0 ${String(GRAPH_WIDTH)} ${String(GRAPH_HEIGHT)}`, preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': description, class: 'graph-drawing' });
  for (const link of graph.links) {
    drawing.append(svgElement('path', { d: link.path, fill: 'none', stroke: link.color, 'stroke-width': String(link.width), 'stroke-opacity': '0.75', 'stroke-linecap': 'round', 'stroke-dasharray': link.dash }));
  }
  for (const node of graph.nodes) {
    const nodeGroup = svgElement('g', {});
    nodeGroup.append(svgElement('circle', { cx: String(node.x), cy: String(node.y), r: '20', fill: '#1B2027', stroke: node.stroke, 'stroke-width': '3', 'stroke-dasharray': node.dash }));
    const label = svgElement('text', { x: String(node.x), y: String(node.labelY), 'text-anchor': 'middle', 'font-size': '13', 'font-weight': '700', fill: '#E8EBF0', 'font-family': 'Public Sans, sans-serif' });
    label.textContent = node.name;
    nodeGroup.append(label);
    drawing.append(nodeGroup);
  }
  section.append(header, legend, drawing);
  return section;
}

/** A ring gauge: share of a circle filled, with the number in the middle. */
export function approvalRing(percent: number, label: string): SVGSVGElement {
  const ring = svgElement('svg', { width: '72', height: '72', viewBox: '0 0 48 48', role: 'img', 'aria-label': `${label} ${String(percent)} percent` });
  ring.append(
    svgElement('circle', { cx: '24', cy: '24', r: '20', fill: 'none', stroke: '#262C35', 'stroke-width': '6' }),
    svgElement('circle', { cx: '24', cy: '24', r: '20', fill: 'none', stroke: '#E8EBF0', 'stroke-width': '6', 'stroke-linecap': 'round', 'stroke-dasharray': `${(percent / 100 * 125.7).toFixed(1)} 125.7`, transform: 'rotate(-90 24 24)' }),
  );
  const text = svgElement('text', { x: '24', y: '28', 'text-anchor': 'middle', 'font-size': '12', 'font-weight': '800', fill: '#fff', 'font-family': 'Public Sans, sans-serif' });
  text.textContent = `${String(percent)}%`;
  ring.append(text);
  return ring;
}
