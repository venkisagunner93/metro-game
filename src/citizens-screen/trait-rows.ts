/* A citizen's five traits, the biggest part of their panel: for each a bar split three ways, with
   every setting under it: how much now, and the change since birth. */

import type { TraitView } from '../game/citizens/citizen-view';
import { element } from './elements';

export function traitRows(traits: readonly TraitView[]): HTMLElement {
  const box = element('section', 'traits');
  box.setAttribute('aria-label', 'Traits');
  box.append(...traits.map(traitRow));
  return box;
}

function traitRow(trait: TraitView): HTMLElement {
  const row = element('div', 'trait-row');
  const bar = element('div', 'trait-bar');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', `${trait.label}: ${trait.settings.map((setting) => `${setting.label} ${setting.text}`).join(', ')}`);
  const legend = element('div', 'trait-legend');
  trait.settings.forEach((setting, position) => {
    const segment = element('i', `trait-segment setting-${String(position + 1)}`);
    segment.style.flexGrow = String(setting.percentage);
    if (setting.percentage > 0) bar.append(segment);
    const entry = element('span', 'trait-setting');
    entry.append(element('i', `swatch-dot setting-${String(position + 1)}`), `${setting.label} `, element('b', '', setting.text), element('span', 'muted', ` ${setting.change}`));
    legend.append(entry);
  });
  row.append(element('span', 'trait-label', trait.label), bar, legend);
  return row;
}
