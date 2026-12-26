/* The Citizens page: the date and the time controls on top, everyone in the city on the left, and
   the chosen citizen on the right with their facts, last month's money and their traits. On a
   computer screen it all fits without scrolling; on a phone it stacks and scrolls.

   show() can be called as often as time passes or the citizens are read again. The buttons stay the
   same elements throughout, so a press or the keyboard focus is never lost while time is playing. */

import type { Citizen } from '../engines/citizen/citizen';
import type { MoneyRecord } from '../engines/citizen/month';
import { citizenView, type CitizenView, type LabelledValue, type TraitView } from '../game/citizens/citizen-view';

function element<TagName extends keyof HTMLElementTagNameMap>(tagName: TagName, className: string, text?: string): HTMLElementTagNameMap[TagName] {
  const created = document.createElement(tagName);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

/** What the time controls do. */
export interface TimeControls {
  play(): void;
  pause(): void;
  live(months: number): void;
}

/** Everything the page shows. */
export interface CitizensPageState {
  citizens: readonly Citizen[];
  lastMonthOf: (id: string) => MoneyRecord | undefined;
  dateText: string;
  isPlaying: boolean;
  /** Whether what happens here is saved with a city. */
  isSaved: boolean;
}

interface ListEntry {
  button: HTMLButtonElement;
  age: HTMLElement;
  status: HTMLElement;
}

export class CitizensScreen {
  private views: CitizenView[] = [];
  private selectedId: string | null = null;
  private readonly count = element('span', 'citizens-summary');
  private readonly date = element('b', 'citizens-date');
  private readonly unsavedNote = element('p', 'citizens-unsaved', 'Not saved: there is no saved city yet. Open the map first.');
  private readonly playButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly list = element('nav', 'citizens-list');
  private readonly listEntries = new Map<string, ListEntry>();
  private readonly article = element('article', 'citizen');
  /** The citizen on the page now, to tell when it needs redrawing. */
  private shownCitizen = '';

  constructor(root: HTMLElement, controls: TimeControls) {
    this.playButton = controlButton('Play', () => { controls.play(); });
    this.pauseButton = controlButton('Pause', () => { controls.pause(); });

    const header = element('header', 'citizens-header');
    const backLink = element('a', 'citizens-back', 'Back to the map');
    backLink.href = '/';
    const time = element('div', 'citizens-time');
    time.setAttribute('role', 'group');
    time.setAttribute('aria-label', 'Time');
    time.append(
      this.date,
      this.playButton,
      this.pauseButton,
      controlButton('+1 month', () => { controls.live(1); }),
      controlButton('+1 year', () => { controls.live(12); }),
    );
    header.append(backLink, element('h1', 'citizens-page-title', 'Citizens'), this.count, time);

    this.list.setAttribute('aria-label', 'Everyone in the city');
    const body = element('div', 'citizens-body');
    body.append(this.list, this.article);
    root.replaceChildren(header, this.unsavedNote, body);
  }

  show(state: CitizensPageState): void {
    this.views = state.citizens.map((citizen) => citizenView(citizen, state.lastMonthOf(citizen.id)));
    if (!this.views.some((view) => view.id === this.selectedId)) this.selectedId = this.views[0]?.id ?? null;
    this.count.textContent = `${String(this.views.length)} ${this.views.length === 1 ? 'citizen' : 'citizens'}`;
    this.date.textContent = state.dateText;
    this.playButton.setAttribute('aria-pressed', String(state.isPlaying));
    this.pauseButton.setAttribute('aria-pressed', String(!state.isPlaying));
    this.unsavedNote.hidden = state.isSaved;
    this.showList();
    this.showCitizen();
  }

  private select(id: string): void {
    this.selectedId = id;
    this.showList();
    this.showCitizen();
  }

  private showList(): void {
    const ids = new Set(this.views.map((view) => view.id));
    for (const [id, entry] of this.listEntries) {
      if (ids.has(id)) continue;
      entry.button.remove();
      this.listEntries.delete(id);
    }
    for (const view of this.views) {
      let entry = this.listEntries.get(view.id);
      if (!entry) {
        entry = this.listEntry(view);
        this.listEntries.set(view.id, entry);
        this.list.append(entry.button);
      }
      entry.age.textContent = view.age;
      entry.status.className = statusClass(view);
      entry.status.textContent = view.status;
      if (view.id === this.selectedId) entry.button.setAttribute('aria-current', 'true');
      else entry.button.removeAttribute('aria-current');
    }
  }

  private listEntry(view: CitizenView): ListEntry {
    const button = element('button', 'citizens-list-button');
    button.type = 'button';
    button.dataset.citizen = view.id;
    const age = element('span', 'citizens-list-age');
    const status = element('span', '');
    const text = element('span', 'citizens-list-text');
    text.append(element('b', 'citizens-list-name', view.name), age);
    button.append(text, status);
    button.addEventListener('click', () => { this.select(view.id); });
    return { button, age, status };
  }

  private showCitizen(): void {
    const view = this.views.find((candidate) => candidate.id === this.selectedId);
    const shown = JSON.stringify(view ?? null);
    if (shown === this.shownCitizen) return;
    this.shownCitizen = shown;
    if (!view) {
      this.article.removeAttribute('aria-label');
      this.article.replaceChildren(element('p', 'citizens-empty', 'Nobody lives here yet.'));
      return;
    }
    this.article.setAttribute('aria-label', view.name);

    const heading = element('div', 'citizen-heading');
    const title = element('div', 'citizen-title');
    title.append(element('h2', 'citizen-name', view.name), element('span', 'citizen-age', view.age));
    heading.append(title, element('span', statusClass(view), view.status));

    const columns = element('div', 'citizen-columns');
    columns.append(
      card('About', lines([...view.facts, ...view.desires])),
      card('Last month', view.lastMonth.length ? lines(view.lastMonth) : element('p', 'citizens-empty', 'No month has passed yet.')),
      card('Traits', ...view.traits.map(traitRow)),
    );
    this.article.replaceChildren(heading, columns);
  }
}

function controlButton(label: string, onPress: () => void): HTMLButtonElement {
  const button = element('button', 'citizens-control', label);
  button.type = 'button';
  button.addEventListener('click', onPress);
  return button;
}

function statusClass(view: CitizenView): string {
  return `status-tag status-${view.statusKey}`;
}

function card(title: string, ...children: HTMLElement[]): HTMLElement {
  const box = element('section', 'citizen-card');
  box.setAttribute('aria-label', title);
  box.append(element('h3', 'citizen-card-title', title), ...children);
  return box;
}

/** One line for each: the name on the left, what it is on the right. */
function lines(values: readonly LabelledValue[]): HTMLElement {
  const box = element('dl', 'citizen-lines');
  for (const { label, value } of values) {
    const line = element('div', 'citizen-line');
    line.append(element('dt', 'citizen-line-label', label), element('dd', 'citizen-line-value', value));
    box.append(line);
  }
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
