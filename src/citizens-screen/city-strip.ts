/* The whole city under the graph: what changed last month, and its numbers, each with a year ago. */

import type { CitizensHistory } from '../game/citizens/citizens-history';
import { changeLines, numberRows, type NumberRow } from '../game/citizens/city-view';
import { element, lines } from './elements';

export class CityStrip {
  readonly element = element('footer', 'strip');
  private readonly changes = element('section', 'strip-changes');
  private readonly numbers = element('section', 'strip-numbers');

  constructor() {
    this.changes.setAttribute('aria-label', 'Last month');
    this.numbers.setAttribute('aria-label', 'Numbers');
    this.element.append(this.numbers, this.changes);
  }

  show({ now, aYearAgo, lastMonth }: Pick<CitizensHistory, 'now' | 'aYearAgo' | 'lastMonth'>): void {
    this.numbers.replaceChildren(...now ? numberRows(now, aYearAgo).map(numberTile) : []);
    this.changes.replaceChildren(
      element('b', '', 'Last month'),
      lastMonth ? lines(changeLines(lastMonth), 'lines-beside') : element('span', 'muted', 'No month has passed since you opened the page.'),
    );
  }
}

function numberTile({ label, now, aYearAgo, change }: NumberRow): HTMLElement {
  const tile = element('div', 'number');
  tile.setAttribute('role', 'group');
  tile.setAttribute('aria-label', label);
  const values = element('span', 'number-values');
  values.append(element('b', 'number-now', now), element('span', 'number-change', change));
  tile.append(element('span', 'muted', label), values, element('span', 'number-ago muted', aYearAgo === '' ? '' : `${aYearAgo} a year ago`));
  return tile;
}
