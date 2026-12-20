/* The District layer: how one district's citizens act, how they're pushed back,
   and what the district passes up to the city and gets back from it. */

import { CITY_LAWS, DISTRICT_GRAPH, type DistrictProfile } from './district-data';
import { LayerScreen, type LayerLayout } from './layer-screen';
import {
  balanceMarkers,
  cityEventBars,
  layOutGraph,
  localEventBars,
  moneyAndStaffBars,
  outcomeBars,
  professionBars,
  pushTable,
  topActions,
} from './layer-view-model';
import {
  actionRow,
  balanceRow,
  card,
  chips,
  graphPanel,
  group,
  labelledBar,
  outcomeBarRow,
  peopleCount,
  pushTableElement,
  strengthBar,
} from './layer-widgets';

export class DistrictLayerScreen extends LayerScreen {
  protected layout(district: DistrictProfile, districtIndex: number): LayerLayout {
    const graph = layOutGraph(DISTRICT_GRAPH);
    return {
      title: `${district.name}: district layer`,
      previous: { label: 'Back to the map', href: '/', primary: false },
      next: { label: 'Next layer: the city', href: '/city.html', primary: true },
      left: [
        card('From citizens',
          group('Outcomes', outcomeBars(district).map(outcomeBarRow), { gap: 12 }),
          group('Professions', professionBars(district).map((bar) => labelledBar(bar.name, bar.width)), { gap: 5 }),
          group('Top actions', topActions(district).map(actionRow), { gap: 10 })),
        card('Back to citizens', pushTableElement(pushTable(districtIndex))),
      ],
      centre: graphPanel('District graph', 'Sample district graph created by the AI, carrying effects both up and back down', graph),
      right: [
        card('To the city',
          peopleCount(district.people),
          group('', [...outcomeBars(district).map(outcomeBarRow), ...balanceMarkers(district).map(balanceRow)], { gap: 14 }),
          group('Local events', localEventBars(district).map(strengthBar), { pushToBottom: true, gap: 14 })),
        card('From the city',
          group('City events', cityEventBars(district).map(strengthBar), { gap: 14 }),
          group('Laws and taxes', [chips(CITY_LAWS)], { gap: 12 }),
          group('Money and staff', moneyAndStaffBars(district).map(strengthBar), { pushToBottom: true, gap: 14 })),
      ],
    };
  }
}
