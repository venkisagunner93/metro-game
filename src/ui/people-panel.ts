/* The People panel, under the tool chip: one row per citizen. A row opens to show the facts, the
   traits, and both desires with the reason for each.

   Every redraw reads the citizens afresh, so a citizen that changes shows at once; a row that
   changed is rebuilt and flashes, and the others are left alone (they stay open or closed). */

import type { GameSession } from '../game/game-session';
import type { People } from '../game/people/people';
import { personView, type PersonView } from '../game/people/person-view';

/** A changed row stays highlighted this long. */
const FLASH_MILLISECONDS = 1600;

function element<TagName extends keyof HTMLElementTagNameMap>(tagName: TagName, className: string, text?: string): HTMLElementTagNameMap[TagName] {
  const created = document.createElement(tagName);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

interface PersonRow {
  details: HTMLDetailsElement;
  summary: HTMLElement;
  body: HTMLElement;
  /** What the row shows now, to tell when the citizen has changed. */
  shown: string;
}

export class PeoplePanel {
  private readonly count: HTMLElement;
  private readonly list: HTMLElement;
  private readonly rows = new Map<string, PersonRow>();

  constructor(container: HTMLElement, private readonly people: People, session: GameSession) {
    const panel = element('details', 'people-panel');
    panel.open = true;
    const heading = element('summary', 'people-heading');
    this.count = element('span', 'people-count');
    heading.append(element('b', 'people-title', 'People'), this.count);
    this.list = element('div', 'people-list');
    panel.append(heading, this.list);
    container.append(panel);
    session.subscribe(() => { this.render(); });
    this.render();
  }

  render(): void {
    const citizens = this.people.citizens;
    this.count.textContent = String(citizens.length);

    const present = new Set<string>();
    let previous: Element | null = null;
    for (const citizen of citizens) {
      present.add(citizen.id);
      const view = personView(citizen);
      const shown = JSON.stringify(view);
      let row = this.rows.get(citizen.id);
      if (!row) {
        row = this.createRow(view.id);
        this.rows.set(citizen.id, row);
        this.fill(row, view);
      } else if (row.shown !== shown) {
        this.fill(row, view);
        this.flash(row);
      }
      row.shown = shown;
      // Keep the rows in the citizens' order.
      const expectedNext: Element | null = previous ? previous.nextElementSibling : this.list.firstElementChild;
      if (expectedNext !== row.details) this.list.insertBefore(row.details, expectedNext);
      previous = row.details;
    }
    for (const [id, row] of this.rows) {
      if (present.has(id)) continue;
      row.details.remove();
      this.rows.delete(id);
    }
  }

  private createRow(id: string): PersonRow {
    const details = element('details', 'person');
    details.dataset.citizen = id;
    const summary = element('summary', 'person-summary');
    const body = element('div', 'person-body');
    details.append(summary, body);
    return { details, summary, body, shown: '' };
  }

  private fill(row: PersonRow, view: PersonView): void {
    const top = element('span', 'person-top');
    top.append(element('b', 'person-name', view.name), element('span', 'person-age', view.age), element('span', `person-status person-status-${view.statusKey}`, view.status));
    const desires = element('span', 'person-desires');
    for (const desire of view.desires) {
      const chip = element('span', 'person-desire');
      chip.append(`${desire.label} `, element('b', desire.isPositive ? 'desire-positive' : 'desire-negative', desire.value));
      desires.append(chip);
    }
    row.summary.replaceChildren(top, desires);

    const facts = element('div', 'person-facts');
    for (const fact of view.facts) {
      const cell = element('div', 'person-fact');
      cell.append(element('span', 'fact-label', fact.label), element('span', 'person-fact-value', fact.value));
      facts.append(cell);
    }

    const traits = element('div', 'person-section');
    traits.append(element('b', 'person-section-title', 'Traits'));
    for (const trait of view.traits) {
      const line = element('div', 'person-line');
      line.append(element('span', 'person-line-label', trait.label), element('span', 'person-line-text', trait.mix));
      traits.append(line);
    }

    const sections: HTMLElement[] = [facts, traits];
    for (const desire of view.desires) {
      const section = element('div', 'person-section');
      const title = element('b', 'person-section-title', `Desire to ${desire.label.toLowerCase()} `);
      title.append(element('span', desire.isPositive ? 'desire-positive' : 'desire-negative', desire.value));
      section.append(title);
      for (const reason of desire.reasons) section.append(element('div', 'person-reason', reason));
      sections.push(section);
    }
    row.body.replaceChildren(...sections);
  }

  private flash(row: PersonRow): void {
    row.details.classList.remove('person-changed');
    // Measuring the row restarts the animation when a row changes twice in a row.
    row.details.getBoundingClientRect();
    row.details.classList.add('person-changed');
    setTimeout(() => { row.details.classList.remove('person-changed'); }, FLASH_MILLISECONDS);
  }
}
