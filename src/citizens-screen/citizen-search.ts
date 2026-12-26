/* The search box: type a part of a name, now or at birth, and pick one of the citizens it finds. */

import { fullName } from '../engines/citizen/citizen';
import { citizenSummary, isNamed } from '../game/citizens/citizen-view';
import type { Citizens } from '../game/citizens/citizens';
import { element } from './elements';

export class CitizenSearch {
  readonly element = element('div', 'citizens-find');
  private readonly input = element('input', 'citizens-search');
  private readonly results = element('div', 'citizens-results');
  private readonly ages = new Map<string, HTMLElement>();
  private citizens: Citizens | null = null;

  constructor(private readonly onPick: (id: string) => void) {
    this.input.type = 'search';
    this.input.placeholder = 'Name';
    this.input.setAttribute('aria-label', 'Search by name');
    this.input.addEventListener('input', () => { this.find(); });
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.results.querySelector('button')?.click();
    });
    this.results.setAttribute('role', 'group');
    this.results.setAttribute('aria-label', 'Citizens found');
    this.results.hidden = true;
    this.element.append(this.input, this.results);
  }

  /** The citizens as they are now: those found get older, and are gone when they die. */
  show(citizens: Citizens): void {
    this.citizens = citizens;
    for (const [id, age] of this.ages) {
      const citizen = citizens.find(id);
      if (citizen) age.textContent = citizenSummary(citizen).age;
      else {
        age.closest('button')?.remove();
        this.ages.delete(id);
      }
    }
  }

  /** Empty the box. False when it already was. */
  clear(): boolean {
    if (this.input.value === '') return false;
    this.input.value = '';
    this.find();
    return true;
  }

  private find(): void {
    const wanted = this.input.value.trim().toLowerCase();
    this.ages.clear();
    this.results.hidden = wanted === '';
    const found = wanted === '' ? [] : (this.citizens?.all ?? []).filter((citizen) => isNamed(citizen, wanted));
    this.results.replaceChildren(...found.map((citizen) => {
      const button = element('button', 'citizens-result');
      button.type = 'button';
      const age = element('span', 'citizens-result-age', citizenSummary(citizen).age);
      this.ages.set(citizen.id, age);
      button.append(element('b', '', fullName(citizen)), age);
      button.addEventListener('click', () => {
        this.clear();
        this.onPick(citizen.id);
      });
      return button;
    }));
    if (found.length === 0) this.results.append(element('p', 'citizens-empty', 'Nobody by that name.'));
  }
}
