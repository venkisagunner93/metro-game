/* The Citizens page: the city's numbers, the date and the time controls on top, a list to search on
   the left, and the chosen citizen on the right with their facts, last month's money, traits, family
   and friends. On a computer screen only the list scrolls; on a phone it all stacks and scrolls.

   show() can be called as often as time passes or the citizens are read again. The buttons stay the
   same elements throughout, so a press or the keyboard focus is never lost while time is playing. */

import { citizenSummary, citizenView, type CitizenLink, type CitizenSummary, type CitizenView, type LabelledValue, type TraitView } from '../game/citizens/citizen-view';
import type { Citizens } from '../game/citizens/citizens';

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
  citizens: Citizens;
  dateText: string;
  isPlaying: boolean;
  /** Whether what happens here is saved with a city. */
  isSaved: boolean;
}

interface ListEntry {
  button: HTMLButtonElement;
  name: string;
  age: HTMLElement;
  status: HTMLElement;
}

export class CitizensScreen {
  private citizens: Citizens | null = null;
  private selectedId: string | null = null;
  private readonly count = element('span', 'citizens-summary');
  private readonly date = element('b', 'citizens-date');
  private readonly unsavedNote = element('p', 'citizens-unsaved', 'Not saved: there is no saved city yet. Open the map first.');
  private readonly playButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly search = element('input', 'citizens-search');
  private readonly list = element('nav', 'citizens-list');
  private readonly noMatch = element('p', 'citizens-empty', 'Nobody by that name.');
  private readonly listEntries = new Map<string, ListEntry>();
  private readonly article = element('article', 'citizen');
  private readonly heading = element('div', 'citizen-heading');
  private readonly columns = element('div', 'citizen-columns');
  private readonly related = card('Family and friends');
  /** What each part of the page shows now, to redraw it only when that changes. */
  private readonly shown = new Map<HTMLElement, string>();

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
    this.search.type = 'search';
    this.search.placeholder = 'Name';
    this.search.setAttribute('aria-label', 'Search by name');
    this.search.addEventListener('input', () => { this.showMatches(); });
    this.noMatch.hidden = true;
    const side = element('div', 'citizens-side');
    side.append(this.search, this.noMatch, this.list);
    this.related.classList.add('related-card');
    this.article.append(this.heading, this.columns, this.related);
    const body = element('div', 'citizens-body');
    body.append(side, this.article);
    root.replaceChildren(header, this.unsavedNote, body);
  }

  show(state: CitizensPageState): void {
    const { citizens } = state;
    this.citizens = citizens;
    if (this.selectedId === null || !citizens.find(this.selectedId)) this.selectedId = citizens.all[0]?.id ?? null;
    this.count.textContent = `${counted(citizens.count, 'citizen')} · ${counted(citizens.birthsLastYear, 'birth')} and ${counted(citizens.deathsLastYear, 'death')} in the last year`;
    this.date.textContent = state.dateText;
    this.playButton.setAttribute('aria-pressed', String(state.isPlaying));
    this.pauseButton.setAttribute('aria-pressed', String(!state.isPlaying));
    this.unsavedNote.hidden = state.isSaved;
    this.showList(citizens);
    this.showCitizen(citizens);
  }

  private select(id: string): void {
    this.selectedId = id;
    if (!this.citizens) return;
    this.showList(this.citizens);
    this.showCitizen(this.citizens);
  }

  /** Go to someone named on the page: they may be anywhere in the list, or not match the search. */
  private open(id: string): void {
    this.search.value = '';
    this.showMatches();
    this.select(id);
    const button = this.listEntries.get(id)?.button;
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    button?.focus();
  }

  private showList(citizens: Citizens): void {
    for (const [id, entry] of this.listEntries) {
      if (citizens.find(id)) continue;
      entry.button.remove();
      this.listEntries.delete(id);
    }
    for (const citizen of citizens.all) {
      const summary = citizenSummary(citizen);
      let entry = this.listEntries.get(summary.id);
      // After a new city, the same id can belong to someone else.
      if (entry?.name !== summary.name) {
        const fresh = this.listEntry(summary);
        if (entry) entry.button.replaceWith(fresh.button);
        else this.list.append(fresh.button);
        this.listEntries.set(summary.id, fresh);
        entry = fresh;
      }
      entry.age.textContent = summary.age;
      entry.status.className = statusClass(summary);
      entry.status.textContent = summary.status;
      if (summary.id === this.selectedId) entry.button.setAttribute('aria-current', 'true');
      else entry.button.removeAttribute('aria-current');
    }
    this.showMatches();
  }

  /** Only the names with the search text in them. */
  private showMatches(): void {
    const wanted = this.search.value.trim().toLowerCase();
    let matches = 0;
    for (const { button, name } of this.listEntries.values()) {
      button.hidden = !name.toLowerCase().includes(wanted);
      if (!button.hidden) matches++;
    }
    this.noMatch.hidden = matches > 0;
  }

  private listEntry(view: CitizenSummary): ListEntry {
    const button = element('button', 'citizens-list-button');
    button.type = 'button';
    button.dataset.citizen = view.id;
    const age = element('span', 'citizens-list-age');
    const status = element('span', '');
    const text = element('span', 'citizens-list-text');
    text.append(element('b', 'citizens-list-name', view.name), age);
    button.append(text, status);
    button.addEventListener('click', () => { this.select(view.id); });
    return { button, name: view.name, age, status };
  }

  private showCitizen(citizens: Citizens): void {
    const citizen = this.selectedId === null ? undefined : citizens.find(this.selectedId);
    this.article.hidden = !citizen;
    if (!citizen) return;
    const view = citizenView(citizen, citizens);
    this.article.setAttribute('aria-label', view.name);
    this.redraw(this.heading, [view.name, view.age, view.status], () => {
      const title = element('div', 'citizen-title');
      title.append(element('h2', 'citizen-name', view.name), element('span', 'citizen-age', view.age));
      return [title, element('span', statusClass(view), view.status)];
    });
    this.redraw(this.columns, [view.facts, view.desires, view.lastMonth, view.listening, view.traits], () => [
      card('About', lines([...view.facts, ...view.desires])),
      column(
        card('Last month', view.lastMonth.length ? lines(view.lastMonth) : element('p', 'citizens-empty', 'No month has passed yet.')),
        card('Listens to', shares(view.listening)),
      ),
      card('Traits', ...view.traits.map(traitRow)),
    ]);
    this.redraw(this.related, view.related, () => view.related.map((group) => this.relatedGroup(group)));
  }

  private redraw(part: HTMLElement, content: unknown, draw: () => HTMLElement[]): void {
    const key = JSON.stringify(content);
    if (this.shown.get(part) === key) return;
    this.shown.set(part, key);
    part.replaceChildren(...draw());
  }

  /** "Friends", with a button for each name. */
  private relatedGroup({ label, citizens }: CitizenView['related'][number]): HTMLElement {
    const group = element('div', `related-group related-${label.toLowerCase()}`);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const names = element('div', 'related-names');
    for (const link of citizens) names.append(this.relatedName(link));
    if (citizens.length === 0) names.append(element('span', 'citizens-empty', 'None'));
    const title = element('h3', 'citizen-card-title', label);
    if (citizens.some(({ together }) => together !== undefined)) title.append(element('span', 'related-note', ' time together'));
    group.append(title, names);
    return group;
  }

  /** A button to go to someone living, and plain text for someone who has died. */
  private relatedName({ id, name, relation, together, hasDied }: CitizenLink): HTMLElement {
    const notes = [relation, together, hasDied ? 'died' : undefined].filter((note) => note !== undefined);
    const note = element('span', 'related-note', notes.length > 0 ? ` ${notes.join(', ')}` : '');
    if (hasDied) {
      const text = element('span', 'related-name related-died', name);
      text.append(note);
      return text;
    }
    const button = element('button', 'related-name', name);
    button.append(note);
    button.type = 'button';
    button.addEventListener('click', () => { this.open(id); });
    return button;
  }
}

/** "1 birth", "200 citizens". */
function counted(count: number, what: string): string {
  return `${count.toLocaleString('en-US')} ${what}${count === 1 ? '' : 's'}`;
}

function controlButton(label: string, onPress: () => void): HTMLButtonElement {
  const button = element('button', 'citizens-control', label);
  button.type = 'button';
  button.addEventListener('click', onPress);
  return button;
}

function statusClass(view: CitizenSummary): string {
  return `status-tag status-${view.statusKey}`;
}

function card(title: string, ...children: HTMLElement[]): HTMLElement {
  const box = element('section', 'citizen-card');
  box.setAttribute('aria-label', title);
  box.append(element('h3', 'citizen-card-title', title), ...children);
  return box;
}

function column(...cards: HTMLElement[]): HTMLElement {
  const box = element('div', 'citizen-column');
  box.append(...cards);
  return box;
}

/** Side by side: each name with its share under it. */
function shares(values: readonly LabelledValue[]): HTMLElement {
  const box = element('dl', 'citizen-shares');
  for (const { label, value } of values) {
    const share = element('div', 'citizen-share');
    share.append(element('dt', 'citizen-share-label', label), element('dd', 'citizen-line-value', value));
    box.append(share);
  }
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

/** A trait: one bar split three ways, with each setting under it: how much now, and the change since birth. */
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
    entry.append(`${setting.label} `, element('b', `trait-share-${String(position + 1)}`, setting.text), element('span', 'trait-change', ` ${setting.change}`));
    legend.append(entry);
  });
  row.append(element('span', 'trait-label', trait.label), bar, legend);
  return row;
}
