/* One citizen's details, in a panel at the side of the graph, or from the bottom on a narrow screen:
   facts, last month's money, who they listen to, traits, family and friends.

   show() can be called every month while time plays: only what has changed is drawn again, and the
   names stay the same buttons, so a press or the keyboard focus is not lost. */

import type { CitizenLink, CitizenSummary, CitizenView, LabelledValue, TraitView } from '../game/citizens/citizen-view';
import { card, controlButton, element } from './elements';

export interface PanelActions {
  /** A name was clicked. */
  goTo(id: string): void;
  close(): void;
}

export class CitizenPanel {
  readonly element = element('article', 'citizen');
  private readonly heading = element('div', 'citizen-heading');
  private readonly died = element('p', 'citizen-died');
  private readonly details = element('div', 'citizen-details');
  private readonly related = card('Family and friends');
  /** What each part shows now, to draw it again only when that changes. */
  private readonly shown = new Map<HTMLElement, string>();

  constructor(private readonly actions: PanelActions) {
    this.element.hidden = true;
    // So that the focus can be moved here when it opens.
    this.element.tabIndex = -1;
    this.related.classList.add('related-card');
    const top = element('div', 'citizen-top');
    top.append(this.heading, controlButton('Close', () => { this.actions.close(); }));
    const body = element('div', 'citizen-body');
    body.append(this.died, this.details, this.related);
    this.element.append(top, body);
  }

  /** `hasDied`: these are the last details there are. */
  show(view: CitizenView, hasDied: boolean): void {
    this.element.hidden = false;
    this.element.setAttribute('aria-label', view.name);
    this.died.hidden = !hasDied;
    this.died.textContent = `${view.name} has died. These are the last details.`;
    this.redraw(this.heading, [view.name, view.age, view.status, hasDied], () => [
      element('h2', 'citizen-name', view.name),
      element('span', 'citizen-age', view.age),
      hasDied ? element('span', 'status-tag status-died', 'Died') : element('span', statusClass(view), view.status),
    ]);
    this.redraw(this.details, [view.facts, view.desires, view.lastMonth, view.listening, view.traits], () => [
      card('About', lines([...view.facts, ...view.desires])),
      card('Last month', view.lastMonth.length ? lines(view.lastMonth) : element('p', 'citizens-empty', 'No month has passed yet.')),
      card('Listens to', shares(view.listening)),
      card('Traits', ...view.traits.map(traitRow)),
    ]);
    // The time together changes nearly every month, so it is not a reason to make the buttons again.
    this.redraw(this.related, view.related.map(({ label, citizens }) => [label, citizens.map((link) => ({ ...link, together: undefined }))]), () => view.related.map((group) => this.relatedGroup(group)));
    const notes = this.related.querySelectorAll('.related-name > .related-note');
    view.related.flatMap(({ citizens }) => citizens).forEach((link, position) => {
      const note = notes[position];
      if (note) note.textContent = noteOf(link);
    });
  }

  hide(): void {
    this.element.hidden = true;
  }

  /** Bring the start of the details into view, for the keyboard too. */
  focus(): void {
    this.element.querySelector('.citizen-body')?.scrollTo({ top: 0 });
    this.element.focus({ preventScroll: true });
  }

  private redraw(part: HTMLElement, content: unknown, draw: () => HTMLElement[]): void {
    const key = JSON.stringify(content);
    if (this.shown.get(part) === key) return;
    this.shown.set(part, key);
    const focused = document.activeElement instanceof HTMLElement && part.contains(document.activeElement) ? document.activeElement.dataset.citizen : undefined;
    part.replaceChildren(...draw());
    if (focused !== undefined) (part.querySelector<HTMLElement>(`[data-citizen="${CSS.escape(focused)}"]`) ?? this.element).focus({ preventScroll: true });
  }

  /** "Friends", with a button for each name. */
  private relatedGroup({ label, citizens }: CitizenView['related'][number]): HTMLElement {
    const group = element('div', 'related-group');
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
  private relatedName(link: CitizenLink): HTMLElement {
    const note = element('span', 'related-note', noteOf(link));
    if (link.hasDied) {
      const text = element('span', 'related-name related-died', link.name);
      text.append(note);
      return text;
    }
    const button = element('button', 'related-name', link.name);
    button.append(note);
    button.type = 'button';
    button.dataset.citizen = link.id;
    button.addEventListener('click', () => { this.actions.goTo(link.id); });
    return button;
  }
}

/** " 60%", " aunt" or " grandfather, died". */
function noteOf({ relation, together, hasDied }: CitizenLink): string {
  const notes = [relation, together, hasDied ? 'died' : undefined].filter((note) => note !== undefined);
  return notes.length > 0 ? ` ${notes.join(', ')}` : '';
}

function statusClass(view: CitizenSummary): string {
  return `status-tag status-${view.statusKey}`;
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
export function lines(values: readonly LabelledValue[]): HTMLElement {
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
    const segment = element('i', `trait-segment setting-${String(position + 1)}`);
    segment.style.flexGrow = String(setting.percentage);
    if (setting.percentage > 0) bar.append(segment);
    const entry = element('span', 'trait-setting');
    entry.append(element('i', `swatch-dot setting-${String(position + 1)}`), `${setting.label} `, element('b', '', setting.text), element('span', 'trait-change', ` ${setting.change}`));
    legend.append(entry);
  });
  row.append(element('span', 'trait-label', trait.label), bar, legend);
  return row;
}
