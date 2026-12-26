/* The names in a citizen's panel: their closest family and a few friends, and the full lists. */

import type { CitizenLink, CitizenView } from '../game/citizens/citizen-view';
import { element } from './elements';

/** How many are shown before all are asked for: at most one row of them (see keepOneRow). */
const FEW = { family: 3, friends: 4 } as const;

type Related = CitizenView['related'];
type GoTo = (id: string) => void;

/** Closest first, with what each is to the citizen. */
const CLOSEST_FAMILY = [['Partner', 'partner'], ['Children', 'child'], ['Parents', 'parent'], ['Siblings', 'sibling'], ['Family', undefined]] as const;

/** Which of the lists are family, and which are friends. */
export function groupsOf(related: Related, who: 'family' | 'friends'): Related {
  return related.filter(({ label }) => (label === 'Friends') === (who === 'friends'));
}

/** A few of the living: the closest family first, or the friends. */
export function fewOf(related: Related, who: 'family' | 'friends'): CitizenLink[] {
  const living = (label: string) => (related.find((group) => group.label === label)?.citizens ?? []).filter(({ hasDied }) => !hasDied);
  const links = who === 'friends'
    ? living('Friends').map(({ id, name }) => ({ id, name }))
    : CLOSEST_FAMILY.flatMap(([label, relation]) => living(label).map((link) => ({ id: link.id, name: link.name, relation: relation ?? link.relation })));
  return links.slice(0, FEW[who]);
}

/** Names in a row, each with its relation after it. */
export function namesRow(links: readonly CitizenLink[], goTo: GoTo): HTMLElement {
  const row = element('div', 'names');
  row.append(...links.map((link) => nameOf(link, link.relation ?? '', goTo)));
  if (links.length === 0) row.append(element('span', 'muted', 'None'));
  return row;
}

/** Hide the names that do not fit on the first row of each short list: all of them are a press away. */
export function keepOneRow(box: HTMLElement): void {
  for (const row of box.querySelectorAll('.few .names')) {
    const names = [...row.children].filter((name) => name instanceof HTMLElement);
    for (const name of names) name.hidden = false;
    const tops = names.map((name) => name.offsetTop);
    names.forEach((name, position) => { name.hidden = (tops[position] ?? 0) > (tops[0] ?? 0); });
  }
}

/** A whole list, such as "Children", with the time together or "died" after each name. */
export function namesGroup({ label, citizens }: Related[number], goTo: GoTo): HTMLElement {
  const names = element('div', 'names');
  names.append(...citizens.map((link) => nameOf(link, noteOf(link), goTo)));
  if (citizens.length === 0) names.append(element('span', 'muted', 'None'));
  return groupOf(label, names);
}

/** Everyone else in the family, who can be dozens: "cousins 24", and their names once that is pressed. */
export function relationsGroup({ label, citizens }: Related[number], open: string | null, press: (relation: string) => void, goTo: GoTo): HTMLElement {
  const relations = element('div', 'names');
  for (const relation of new Set(citizens.map((link) => link.relation ?? ''))) {
    const count = citizens.filter((link) => link.relation === relation).length;
    const button = element('button', 'name', count === 1 ? relation : plural(relation));
    button.type = 'button';
    button.dataset.relation = relation;
    button.setAttribute('aria-expanded', String(relation === open));
    button.append(element('span', 'muted', ` ${String(count)}`));
    button.addEventListener('click', () => { press(relation); });
    relations.append(button);
  }
  if (citizens.length === 0) relations.append(element('span', 'muted', 'None'));
  const group = groupOf(label, relations);
  const opened = citizens.filter((link) => link.relation === open);
  if (opened.length > 0) {
    const names = element('div', 'names names-opened');
    names.append(...opened.map((link) => nameOf(link, noteOf(link), goTo)));
    group.append(names);
  }
  return group;
}

function groupOf(label: string, names: HTMLElement): HTMLElement {
  const group = element('div', 'names-group');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  group.append(element('h4', 'names-title', label === 'Family' ? 'Others' : label), names);
  return group;
}

/** Bring the notes up to date without making the buttons again: the time together changes nearly every month. */
export function updateNotes(box: HTMLElement, related: Related): void {
  const links = new Map(related.flatMap(({ citizens }) => citizens).map((link) => [link.id, link]));
  for (const note of box.querySelectorAll<HTMLElement>('.names-group [data-note]')) {
    const link = links.get(note.dataset.note ?? '');
    if (link) note.textContent = spaced(noteOf(link));
  }
}

/** A button to go to someone living, and plain text for someone who has died. */
function nameOf({ id, name, hasDied }: CitizenLink, text: string, goTo: GoTo): HTMLElement {
  const note = element('span', 'muted', spaced(text));
  note.dataset.note = id;
  if (hasDied) {
    const plain = element('span', 'name name-died', name);
    plain.append(note);
    return plain;
  }
  const button = element('button', 'name', name);
  button.append(note);
  button.type = 'button';
  button.dataset.citizen = id;
  button.addEventListener('click', () => { goTo(id); });
  return button;
}

/** A space before it, if there is any text. */
function spaced(text: string): string {
  return text === '' ? '' : ` ${text}`;
}

/** "60%", or "died" for someone who has. */
function noteOf({ together, hasDied }: CitizenLink): string {
  return hasDied ? 'died' : together ?? '';
}

/** "cousins", "grandchildren" or "aunts or uncles". */
function plural(relation: string): string {
  return relation.split(' or ').map((word) => word.endsWith('child') ? `${word}ren` : `${word}s`).join(' or ');
}
