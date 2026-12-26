/* One citizen's details, in a panel at the side of the graph, or from the bottom on a narrow screen.
   What matters is in view: name, age, health, wealth, traits, and a few of their family and friends.
   The rest opens in place of the traits when it is asked for: last month's money behind the wealth,
   everything else about them behind About, and all names behind the short lists.

   show() can be called every month while time plays: only what has changed is drawn again, and the
   names stay the same buttons, so a press or the keyboard focus is not lost. */

import type { CitizenView } from '../game/citizens/citizen-view';
import { fewOf, groupsOf, keepOneRow, namesGroup, namesRow, relationsGroup, updateNotes } from './citizen-names';
import { controlButton, element, lines } from './elements';
import { traitRows } from './trait-rows';

export interface PanelActions {
  /** A name was clicked. */
  goTo: (id: string) => void;
  close: () => void;
}

/** What can be opened. */
type Detail = 'about' | 'wealth' | 'family' | 'friends';
const DETAIL_TITLES: Readonly<Record<Detail, string>> = { about: 'About', wealth: 'Last month\u2019s money', family: 'Family', friends: 'Friends' };

export class CitizenPanel {
  readonly element = element('article', 'citizen');
  private readonly heading = element('div', 'citizen-heading');
  private readonly about = controlButton('About', () => { this.toggle('about'); });
  private readonly died = element('p', 'citizen-died');
  private readonly healthText = element('b', '');
  private readonly healthBar = element('i', 'health-left');
  private readonly wealthText = element('b', '');
  private readonly wealth = element('button', 'figure figure-button');
  private readonly main = element('div', 'citizen-main');
  private view: CitizenView | null = null;
  private detail: Detail | null = null;
  /** Whose names are shown in the full family list, such as "cousin". */
  private relation: string | null = null;
  /** What each part shows now, to draw it again only when that changes. */
  private readonly shown = new Map<HTMLElement, string>();

  constructor(private readonly actions: PanelActions) {
    this.element.hidden = true;
    // So that the focus can be moved here when it opens.
    this.element.tabIndex = -1;
    const top = element('div', 'citizen-top');
    top.append(this.heading, this.about, controlButton('Close', () => { this.actions.close(); }));

    const health = element('div', 'figure');
    const bar = element('span', 'health-bar');
    bar.append(this.healthBar);
    health.append(element('span', 'muted', 'Health'), this.healthText, bar);
    this.wealth.type = 'button';
    this.wealth.append(element('span', 'muted', 'Wealth'), this.wealthText, element('span', 'figure-more', 'Last month'));
    this.wealth.addEventListener('click', () => { this.toggle('wealth'); });
    const figures = element('div', 'figures');
    figures.append(health, this.wealth);
    this.element.append(top, this.died, figures, this.main);
    new ResizeObserver(() => { keepOneRow(this.main); }).observe(this.main);
  }

  /** `hasDied`: these are the last details there are. */
  show(view: CitizenView, hasDied: boolean): void {
    if (view.id !== this.view?.id) this.detail = this.relation = null;
    this.view = view;
    this.element.hidden = false;
    this.element.setAttribute('aria-label', view.name);
    this.died.hidden = !hasDied;
    this.died.textContent = `${view.name} has died. These are the last details.`;
    this.redraw(this.heading, [view.name, view.age, view.born, view.status, hasDied], () => {
      const line = element('div', 'citizen-line-two');
      line.append(
        element('span', 'citizen-age', view.age),
        ...view.born === null ? [] : [element('span', 'muted', view.born)],
        hasDied ? element('span', 'status-tag status-died', 'Died') : element('span', `status-tag status-${view.statusKey}`, view.status),
      );
      return [element('h2', 'citizen-name', view.name), line];
    });
    this.healthText.textContent = `${String(view.health)} of 100`;
    this.healthBar.style.width = `${String(view.health)}%`;
    this.wealthText.textContent = view.wealth;
    this.showMain(view);
  }

  hide(): void {
    this.element.hidden = true;
    this.detail = this.relation = null;
  }

  focus(): void {
    this.element.focus({ preventScroll: true });
  }

  private toggle(detail: Detail | null): void {
    this.detail = this.detail === detail ? null : detail;
    this.relation = null;
    if (this.view) this.showMain(this.view);
  }

  /** The traits and a few names, or what was opened in their place. */
  private showMain(view: CitizenView): void {
    const { detail } = this;
    this.about.setAttribute('aria-expanded', String(detail === 'about'));
    this.wealth.setAttribute('aria-expanded', String(detail === 'wealth'));
    const names = view.related.map(({ label, citizens }) => [label, citizens.map((link) => ({ ...link, together: undefined }))]);
    if (detail === null) this.redraw(this.main, [names, view.traits], () => [traitRows(view.traits), this.few(view, 'family'), this.few(view, 'friends')]);
    else if (detail === 'about') this.redraw(this.main, [detail, view.facts, view.desires, view.listening], () => this.opened(detail, lines([...view.facts, ...view.desires]), this.listening(view)));
    else if (detail === 'wealth') this.redraw(this.main, [detail, view.lastMonth], () => this.opened(detail, view.lastMonth.length > 0 ? lines(view.lastMonth) : element('p', 'muted', 'No month has passed yet.')));
    else this.redraw(this.main, [detail, this.relation, names], () => this.opened(detail, element('p', 'muted', 'The percentages are time together.'), ...this.allNames(view, detail)));
    updateNotes(this.main, view.related);
    keepOneRow(this.main);
  }

  /** "Family", a few names, and a button for all of them. */
  private few(view: CitizenView, who: 'family' | 'friends'): HTMLElement {
    const box = element('section', 'few');
    box.setAttribute('aria-label', DETAIL_TITLES[who]);
    const count = groupsOf(view.related, who).reduce((sum, { citizens }) => sum + citizens.length, 0);
    const title = element('div', 'few-title');
    title.append(element('h3', 'citizen-card-title', DETAIL_TITLES[who]));
    if (count > 0) title.append(this.linkButton(`See all ${String(count)}`, who));
    box.append(title, namesRow(fewOf(view.related, who), this.actions.goTo));
    return box;
  }

  private allNames(view: CitizenView, who: 'family' | 'friends'): HTMLElement[] {
    // Once the cousins are open, they have the room to themselves.
    const groups = groupsOf(view.related, who).filter(({ label }) => this.relation === null || label === 'Family');
    return groups.map((group) => group.label === 'Family'
      ? relationsGroup(group, this.relation, (relation) => { this.openRelation(relation); }, this.actions.goTo)
      : namesGroup(group, this.actions.goTo));
  }

  private openRelation(relation: string | null): void {
    this.relation = this.relation === relation ? null : relation;
    if (this.view) this.showMain(this.view);
  }

  private listening(view: CitizenView): HTMLElement {
    const box = element('section', 'listening');
    box.setAttribute('aria-label', 'Listens to');
    box.append(element('h4', 'names-title', 'Listens to'), lines(view.listening, 'lines-beside'));
    return box;
  }

  private opened(detail: Detail, ...content: HTMLElement[]): HTMLElement[] {
    const title = element('div', 'few-title');
    title.append(element('h3', 'citizen-card-title', DETAIL_TITLES[detail]), this.linkButton('Back', null));
    const box = element('section', `opened opened-${detail}`);
    box.setAttribute('aria-label', DETAIL_TITLES[detail]);
    box.append(title, ...content);
    return [box];
  }

  private linkButton(text: string, opens: Detail | null): HTMLButtonElement {
    const button = element('button', 'link-button', text);
    button.type = 'button';
    button.addEventListener('click', () => {
      // Back goes one step: from the cousins to all the family, and from there to the traits.
      if (opens === null && this.relation !== null) this.openRelation(null);
      else this.toggle(opens);
      // The button is gone now: the keyboard carries on from the panel.
      this.focus();
    });
    return button;
  }

  private redraw(part: HTMLElement, content: unknown, draw: () => HTMLElement[]): void {
    const key = JSON.stringify(content);
    if (this.shown.get(part) === key) return;
    this.shown.set(part, key);
    const focused = document.activeElement instanceof HTMLElement && part.contains(document.activeElement) ? document.activeElement : null;
    part.replaceChildren(...draw());
    if (!focused) return;
    const { citizen, relation } = focused.dataset;
    const same = citizen !== undefined ? part.querySelector<HTMLElement>(`[data-citizen="${CSS.escape(citizen)}"]`)
      : relation !== undefined ? part.querySelector<HTMLElement>(`[data-relation="${CSS.escape(relation)}"]`) : null;
    (same ?? this.element).focus({ preventScroll: true });
  }
}
