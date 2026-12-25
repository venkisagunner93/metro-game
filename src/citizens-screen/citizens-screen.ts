/* The Citizens page: everyone in the city on the left, and the chosen citizen on the right with
   their facts, their two desires (and why), and their traits. On a computer screen it all fits
   without scrolling; on a phone it stacks and scrolls.

   show() can be called as often as the citizens are read again: the page is only redrawn when
   something on it changed, and the chosen citizen stays chosen. */

import type { Citizen } from '../engines/citizen/citizen';
import { citizenView, type DesireView, type CitizenView, type ReasonView, type TraitView } from '../game/citizens/citizen-view';

function element<TagName extends keyof HTMLElementTagNameMap>(tagName: TagName, className: string, text?: string): HTMLElementTagNameMap[TagName] {
  const created = document.createElement(tagName);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

export class CitizensScreen {
  private views: CitizenView[] = [];
  private dateText = '';
  private selectedId: string | null = null;
  /** What is on the page now, to tell when it needs redrawing. */
  private shown = '';

  constructor(private readonly root: HTMLElement) {}

  show(citizens: readonly Citizen[], dateText: string): void {
    this.views = citizens.map(citizenView);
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

    const header = element('header', 'citizens-header');
    const backLink = element('a', 'citizens-back', 'Back to the map');
    backLink.href = '/';
    const count = this.views.length;
    header.append(backLink, element('h1', 'citizens-page-title', 'Citizens'), element('span', 'citizens-summary', `${String(count)} ${count === 1 ? 'citizen' : 'citizens'} · ${this.dateText}`));

    const list = element('nav', 'citizens-list');
    list.setAttribute('aria-label', 'Everyone in the city');
    for (const view of this.views) list.append(this.listButton(view));

    const body = element('div', 'citizens-body');
    const selected = this.views.find((view) => view.id === this.selectedId);
    body.append(list, selected ? this.citizen(selected) : element('p', 'citizens-empty', 'Nobody lives here yet.'));

    this.root.replaceChildren(header, body);
    if (keepFocus) this.root.querySelector<HTMLButtonElement>('.citizens-list-button[aria-current="true"]')?.focus();
  }

  private listButton(view: CitizenView): HTMLButtonElement {
    const button = element('button', 'citizens-list-button');
    button.type = 'button';
    button.dataset.citizen = view.id;
    if (view.id === this.selectedId) button.setAttribute('aria-current', 'true');
    const text = element('span', 'citizens-list-text');
    text.append(element('b', 'citizens-list-name', view.name), element('span', 'citizens-list-age', view.age));
    button.append(text, statusTag(view));
    button.addEventListener('click', () => { this.select(view.id); });
    return button;
  }

  private citizen(view: CitizenView): HTMLElement {
    const article = element('article', 'citizen');
    article.setAttribute('aria-label', view.name);

    const heading = element('div', 'citizen-heading');
    const title = element('div', 'citizen-title');
    title.append(element('h2', 'citizen-name', view.name), element('span', 'citizen-age', view.age));
    heading.append(title, statusTag(view));

    const facts = element('dl', 'citizen-facts');
    for (const fact of view.facts) {
      const cell = element('div', 'citizen-fact');
      cell.append(element('dt', 'citizen-fact-label', fact.label), element('dd', 'citizen-fact-value', fact.value));
      facts.append(cell);
    }

    const about = card(section('About'), facts);
    about.classList.add('about-card');

    // Study, work and traits sit side by side, so the whole citizen fits on one screen.
    const columns = element('div', 'citizen-columns');
    for (const desire of view.desires) columns.append(desireCard(desire));
    const traits = section('Traits');
    for (const trait of view.traits) traits.append(traitRow(trait));
    const traitsCard = card(traits);
    traitsCard.setAttribute('aria-label', 'Traits');
    columns.append(traitsCard);

    article.append(heading, about, columns);
    return article;
  }
}

function statusTag(view: CitizenView): HTMLElement {
  return element('span', `status-tag status-${view.statusKey}`, view.status);
}

function card(...children: HTMLElement[]): HTMLElement {
  const box = element('section', 'citizen-card');
  box.append(...children);
  return box;
}

function section(title: string, note?: string): HTMLElement {
  const box = element('div', 'citizen-section');
  box.append(element('h3', 'citizen-section-title', title));
  if (note) box.append(element('p', 'citizen-section-note', note));
  return box;
}

/** A desire: the number, where it sits from −100 to +100, and each trait's part in it. */
function desireCard(desire: DesireView): HTMLElement {
  const box = element('section', 'citizen-card desire-card');
  box.setAttribute('aria-label', `Desire to ${desire.label.toLowerCase()}`);

  const top = element('div', 'desire-top');
  top.append(element('h3', 'citizen-section-title', `Desire to ${desire.label.toLowerCase()}`), element('b', `desire-value sign-${desire.sign}`, desire.value));

  const scale = element('div', 'desire-scale');
  const track = element('div', 'desire-track');
  const marker = element('i', `desire-marker sign-${desire.sign}`);
  marker.style.left = `${String(desire.position)}%`;
  track.append(element('i', 'desire-centre'), marker);
  const ends = element('div', 'desire-ends');
  ends.append(element('span', '', '−100'), element('span', '', '0'), element('span', '', '+100'));
  scale.append(track, ends);

  const reasons = element('div', 'reasons');
  for (const reason of desire.reasons) reasons.append(reasonRow(reason));

  box.append(top, scale, reasons);
  return box;
}

/** One trait's part in a desire: its score, and a bar split between what helps and what hurts. */
function reasonRow(reason: ReasonView): HTMLElement {
  const row = element('div', 'reason');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', reason.trait);

  const top = element('div', 'reason-top');
  top.append(element('span', 'reason-trait', reason.trait), element('b', `reason-score sign-${reason.sign}`, reason.score));

  const bar = element('div', 'reason-bar');
  bar.setAttribute('aria-hidden', 'true');
  const helps = element('i', 'reason-helps');
  helps.style.flexGrow = String(reason.helpsShare);
  const hurts = element('i', 'reason-hurts');
  hurts.style.flexGrow = String(100 - reason.helpsShare);
  if (reason.helpsShare > 0) bar.append(helps);
  if (reason.helpsShare < 100) bar.append(hurts);

  const sides = element('div', 'reason-sides');
  sides.append(side('Helps', reason.helpsTotal, reason.helps, 'sign-positive'), side('Hurts', reason.hurtsTotal, reason.hurts, 'sign-negative'));

  row.append(top, bar, sides);
  return row;
}

/** "Helps 20" with the settings behind it underneath. */
function side(label: string, total: string, settings: string, signClass: string): HTMLElement {
  const box = element('span', 'reason-side');
  const heading = element('span', 'reason-side-heading', `${label} `);
  heading.append(element('b', signClass, total));
  box.append(heading, element('span', 'reason-settings', settings || 'nothing'));
  return box;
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
    entry.append(`${setting.label} `, element('b', `trait-share-${String(position + 1)}`, setting.text));
    legend.append(entry);
  });
  row.append(element('span', 'trait-label', trait.label), bar, legend);
  return row;
}
