/* The legend on the graph: the two kinds of line, each with its switch, and what the dots' colours mean. */

import { TRAIT_NAMES, type TraitName } from '../engines/citizen/traits';
import { LINK_KINDS, type LinkKind } from '../game/citizens/citizen-links';
import { TRAIT_LABELS } from '../game/citizens/citizen-view';
import { settingNames } from '../game/citizens/city-view';
import { element } from './elements';

const KIND_LABELS: Readonly<Record<LinkKind, string>> = { friends: 'Friends', family: 'Family' };

export interface LegendActions {
  showKind(kind: LinkKind, isShown: boolean): void;
  colourBy(trait: TraitName | null): void;
}

export function graphLegend(actions: LegendActions): HTMLElement {
  const legend = element('section', 'legend');
  legend.setAttribute('aria-label', 'Legend');
  const settings = element('div', 'legend-settings');
  settings.hidden = true;
  const label = element('label', 'legend-colour', 'Colour dots by');
  const choice = element('select', 'legend-choice');
  choice.append(option('', 'None'), ...TRAIT_NAMES.map((trait) => option(trait, TRAIT_LABELS[trait])));
  choice.addEventListener('change', () => {
    const trait = TRAIT_NAMES.find((name) => name === choice.value) ?? null;
    actions.colourBy(trait);
    settings.hidden = trait === null;
    settings.replaceChildren(...trait ? settingNames(trait).map(settingEntry) : []);
  });
  label.append(choice);
  legend.append(...LINK_KINDS.map((kind) => kindSwitch(kind, actions)), label, settings);
  return legend;
}

function kindSwitch(kind: LinkKind, actions: LegendActions): HTMLElement {
  const label = element('label', 'legend-kind');
  const box = element('input', 'legend-switch');
  box.type = 'checkbox';
  box.setAttribute('role', 'switch');
  box.checked = true;
  box.addEventListener('change', () => { actions.showKind(kind, box.checked); });
  label.append(box, element('i', `swatch-line link-${kind}`), KIND_LABELS[kind]);
  return label;
}

function settingEntry(name: string, position: number): HTMLElement {
  const entry = element('span', 'legend-setting');
  entry.append(element('i', `swatch-dot setting-${String(position + 1)}`), name);
  return entry;
}

function option(value: string, text: string): HTMLOptionElement {
  const created = element('option', '', text);
  created.value = value;
  return created;
}
