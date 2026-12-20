/* The City layer: what each district passes up, the city-wide graph, the city's outcomes
   and what city hall sends back down. */

import { CITY_APPROVAL, CITY_GRAPH, CITY_LAWS, CITY_OUTCOMES, DEPARTMENT_BUDGETS, type DistrictProfile } from './district-data';
import { LayerScreen, type LayerLayout } from './layer-screen';
import {
  LAYER_COLORS,
  balanceMarkers,
  cityEventBars,
  layOutGraph,
  localEventBars,
  moneyAndStaffBars,
  outcomeBars,
  shareBars,
} from './layer-view-model';
import { approvalRing, balanceRow, card, chips, element, graphPanel, group, outcomeBarRow, peopleCount, strengthBar } from './layer-widgets';

/** The city's approval gauge, with its trend. */
function approvalSummary(): HTMLElement {
  const row = element('div', 'approval-summary');
  const words = element('div', '');
  words.append(element('b', 'approval-word', 'Approval'));
  const trend = element('span', 'approval-trend', 'falling ▼');
  trend.style.color = LAYER_COLORS.bad;
  words.append(trend);
  row.append(approvalRing(CITY_APPROVAL, 'Approval'), words);
  return row;
}

function outcomeList(): HTMLElement {
  const list = element('div', 'outcome-list');
  for (const [name, value, trend, isGood] of CITY_OUTCOMES) {
    const row = element('div', 'outcome-row number-font');
    const figure = element('span', '');
    const arrow = element('span', '', trend === 'up' ? '▲' : '▼');
    arrow.style.color = isGood ? LAYER_COLORS.good : LAYER_COLORS.bad;
    figure.append(element('b', 'outcome-value', value), ' ', arrow);
    row.append(element('span', '', name), figure);
    list.append(row);
  }
  return list;
}

export class CityLayerScreen extends LayerScreen {
  protected layout(district: DistrictProfile): LayerLayout {
    return {
      title: 'Port Ashford: city layer',
      previous: { label: 'Back to the map', href: '/', primary: false },
      next: { label: 'Previous layer: districts', href: '/district.html', primary: true },
      left: [
        card(`From ${district.name}`,
          peopleCount(district.people),
          group('', [...outcomeBars(district).map(outcomeBarRow), ...balanceMarkers(district).map(balanceRow)], { gap: 14 }),
          group('Local events', localEventBars(district).map(strengthBar), { pushToBottom: true, gap: 14 })),
        card(`Back to ${district.name}`,
          group('City events', cityEventBars(district).map(strengthBar), { gap: 14 }),
          group('Laws and taxes', [chips(CITY_LAWS)], { gap: 12 }),
          group('Money and staff', moneyAndStaffBars(district).map(strengthBar), { pushToBottom: true, gap: 14 })),
      ],
      centre: graphPanel('City graph', 'Sample city graph created by the AI, carrying effects both up and back down', layOutGraph(CITY_GRAPH)),
      right: [
        card('City outcomes', approvalSummary(), outcomeList()),
        card('From city hall',
          group('Laws and taxes', [chips(CITY_LAWS)], { gap: 12 }),
          group('Department budgets', shareBars(DEPARTMENT_BUDGETS).map(strengthBar), { pushToBottom: true, gap: 14 })),
      ],
    };
  }
}
