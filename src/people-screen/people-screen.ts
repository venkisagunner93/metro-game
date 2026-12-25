/* The People page: everyone in the city on the left, and the chosen person on the right with
   their facts, their two desires (and why), and their traits.

   show() can be called as often as the citizens are read again: the page is only redrawn when
   something on it changed, and the chosen person stays chosen. */

import type { Citizen } from '../engines/citizen/citizen';
import { personView, type DesireView, type PersonView, type TraitView } from '../game/people/person-view';

function element<TagName extends keyof HTMLElementTagNameMap>(tagName: TagName, className: string, text?: string): HTMLElementTagNameMap[TagName] {
  const created = document.createElement(tagName);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

export class PeopleScreen {
  private views: PersonView[] = [];
  private dateText = '';
  private selectedId: string | null = null;
  /** What is on the page now, to tell when it needs redrawing. */
  private shown = '';

  constructor(private readonly root: HTMLElement) {}

  show(citizens: readonly Citizen[], dateText: string): void {
    this.views = citizens.map(personView);
    this.dateText = dateText;
    if (!this.views.some((view) => view.id === this.selectedId)) this.selectedId = this.views[0]?.id ?? null;
    this.render(false);
  }

  private select(id: string): void {
    this.selectedId = id;
    this.render(true);
  }

  private render(keepFocus: boolean): void {
    const shown = JSON.stringify([this.views, this.dateText, this.selectedId]);
    if (shown === this.shown) return;
    this.shown = shown;

    const header = element('header', 'people-header');
    const backLink = element('a', 'people-back', 'Back to the map');
    backLink.href = '/';
    const count = this.views.length;
    header.append(backLink, element('h1', 'people-page-title', 'People'), element('span', 'people-summary', `${String(count)} ${count === 1 ? 'person' : 'people'} · ${this.dateText}`));

    const list = element('nav', 'people-list');
    list.setAttribute('aria-label', 'Everyone in the city');
    for (const view of this.views) list.append(this.listButton(view));

    const body = element('div', 'people-body');
    const selected = this.views.find((view) => view.id === this.selectedId);
    body.append(list, selected ? this.person(selected) : element('p', 'people-empty', 'Nobody lives here yet.'));

    this.root.replaceChildren(header, body);
    if (keepFocus) this.root.querySelector<HTMLButtonElement>('.people-list-button[aria-current="true"]')?.focus();
  }

  private listButton(view: PersonView): HTMLButtonElement {
    const button = element('button', 'people-list-button');
    button.type = 'button';
    button.dataset.citizen = view.id;
    if (view.id === this.selectedId) button.setAttribute('aria-current', 'true');
    const text = element('span', 'people-list-text');
    text.append(element('b', 'people-list-name', view.name), element('span', 'people-list-age', view.age));
    button.append(text, statusTag(view));
    button.addEventListener('click', () => { this.select(view.id); });
    return button;
  }

  private person(view: PersonView): HTMLElement {
    const article = element('article', 'person');
    article.setAttribute('aria-label', view.name);

    const heading = element('div', 'person-heading');
    const title = element('div', 'person-title');
    title.append(element('h2', 'person-name', view.name), element('span', 'person-age', view.age));
    heading.append(title, statusTag(view));

    const facts = element('dl', 'person-facts');
    for (const fact of view.facts) {
      const cell = element('div', 'person-fact');
      cell.append(element('dt', 'person-fact-label', fact.label), element('dd', 'person-fact-value', fact.value));
      facts.append(cell);
    }

    const desires = element('div', 'person-desires');
    for (const desire of view.desires) desires.append(desireCard(desire));

    const traits = section('Traits', 'How much of each setting this person has. Each trait adds up to 100%.');
    for (const trait of view.traits) traits.append(traitRow(trait));

    article.append(heading, card(section('About'), facts), desires, card(traits));
    return article;
  }
}

function statusTag(view: PersonView): HTMLElement {
  return element('span', `status-tag status-${view.statusKey}`, view.status);
}

function card(...children: HTMLElement[]): HTMLElement {
  const box = element('section', 'person-card');
  box.append(...children);
  return box;
}

function section(title: string, note?: string): HTMLElement {
  const box = element('div', 'person-section');
  box.append(element('h3', 'person-section-title', title));
  if (note) box.append(element('p', 'person-section-note', note));
  return box;
}

/** A desire: the number, where it sits from −100 to +100, and each trait's part in it. */
function desireCard(desire: DesireView): HTMLElement {
  const box = element('section', 'person-card desire-card');
  box.setAttribute('aria-label', `Desire to ${desire.label.toLowerCase()}`);

  const top = element('div', 'desire-top');
  top.append(element('h3', 'person-section-title', `Desire to ${desire.label.toLowerCase()}`), element('b', `desire-value sign-${desire.sign}`, desire.value));

  const scale = element('div', 'desire-scale');
  const track = element('div', 'desire-track');
  const marker = element('i', `desire-marker sign-${desire.sign}`);
  marker.style.left = `${String(desire.position)}%`;
  track.append(element('i', 'desire-centre'), marker);
  const ends = element('div', 'desire-ends');
  ends.append(element('span', '', '−100'), element('span', '', '0'), element('span', '', '+100'));
  scale.append(track, ends);

  const table = element('table', 'reason-table');
  const head = element('tr', '');
  for (const heading of ['Trait', 'Helps', 'Hurts', 'Score']) {
    const cell = element('th', '', heading);
    cell.scope = 'col';
    head.append(cell);
  }
  const tableHead = element('thead', '');
  tableHead.append(head);
  const tableBody = element('tbody', '');
  for (const reason of desire.reasons) {
    const row = element('tr', '');
    const trait = element('th', 'reason-trait', reason.trait);
    trait.scope = 'row';
    row.append(trait, sideCell(reason.helpsTotal, reason.helps), sideCell(reason.hurtsTotal, reason.hurts), element('td', `reason-score sign-${reason.sign}`, reason.score));
    tableBody.append(row);
  }
  table.append(tableHead, tableBody);

  box.append(top, scale, table);
  return box;
}

/** A total, with the settings behind it underneath. */
function sideCell(total: string, settings: string): HTMLElement {
  const cell = element('td', 'reason-side');
  cell.append(element('b', 'reason-total', total), element('span', 'reason-settings', settings || 'none'));
  return cell;
}

/** A trait: one bar split three ways, with each setting named under it. */
function traitRow(trait: TraitView): HTMLElement {
  const row = element('div', 'trait-row');
  const bar = element('div', 'trait-bar');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', `${trait.label}: ${trait.settings.map((setting) => `${setting.label} ${setting.text}`).join(', ')}`);
  const legend = element('div', 'trait-legend');
  trait.settings.forEach((setting, position) => {
    const segment = element('i', `trait-segment trait-segment-${String(position + 1)}`);
    segment.style.flexGrow = String(setting.percentage);
    if (setting.percentage > 0) bar.append(segment);
    const entry = element('span', 'trait-setting');
    entry.append(element('i', `trait-dot trait-segment-${String(position + 1)}`), `${setting.label} `, element('b', '', setting.text));
    legend.append(entry);
  });
  row.append(element('span', 'trait-label', trait.label), bar, legend);
  return row;
}
