/* The Citizens page: the date and the time controls on top; the search box, the legend, last month's
   changes and the city's numbers at the side; and the graph of who is linked to whom. A citizen's
   details open in a panel over the graph. On a computer the page is as tall as the window.

   show() can be called as often as time passes or the citizens are read again. */

import { TRAIT_NAMES, type TraitName } from '../engines/citizen/traits';
import { LINK_KINDS, type LinkKind } from '../game/citizens/citizen-links';
import { citizenView, TRAIT_LABELS, type CitizenView } from '../game/citizens/citizen-view';
import type { Citizens } from '../game/citizens/citizens';
import type { CitizensHistory } from '../game/citizens/citizens-history';
import { changeLines, numberRows, settingNames } from '../game/citizens/city-view';
import { CitizenPanel, lines } from './citizen-panel';
import { CitizenSearch } from './citizen-search';
import { CitizensGraph } from './citizens-graph';
import { card, controlButton, element } from './elements';

const KIND_LABELS: Readonly<Record<LinkKind, string>> = { friends: 'Friends', family: 'Family' };
/** As in styles/citizens.css: the panel comes up from the bottom. */
const NARROW_SCREEN = '(max-width: 760px)';

/** What the time controls do. */
export interface TimeControls {
  play(): void;
  pause(): void;
  live(months: number): void;
}

/** Everything the page shows. */
export interface CitizensPageState {
  citizens: Citizens;
  history: CitizensHistory;
  dateText: string;
  isPlaying: boolean;
  /** Whether what happens here is saved with a city. */
  isSaved: boolean;
}

export class CitizensScreen {
  readonly graph: CitizensGraph;
  private citizens: Citizens | null = null;
  private seed: number | null = null;
  private monthsLived = 0;
  /** Whose details are open, and the last that was known of them. */
  private open: { id: string; view: CitizenView } | null = null;
  private readonly date = element('b', 'citizens-date');
  private readonly unsavedNote = element('p', 'citizens-unsaved', 'Not saved: there is no saved city yet. Open the map first.');
  private readonly playButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly search = new CitizenSearch((id) => { this.goTo(id); });
  private readonly settings = element('div', 'legend-settings');
  private readonly changes = element('div', 'last-month');
  private readonly numbers = element('tbody', '');
  private readonly stage = element('div', 'graph-stage');
  private readonly panel = new CitizenPanel({ goTo: (id) => { this.goTo(id); }, close: () => { this.close(); } });

  constructor(root: HTMLElement, controls: TimeControls) {
    this.playButton = controlButton('Play', () => { controls.play(); });
    this.pauseButton = controlButton('Pause', () => { controls.pause(); });
    this.graph = new CitizensGraph({ open: (id) => { this.openDetails(id); }, clickEmpty: () => { this.close(); } }, this.panel.element);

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
    header.append(backLink, element('h1', 'citizens-page-title', 'Citizens'), time);

    const side = element('div', 'citizens-side');
    side.append(this.legend(), card('Last month', this.changes), card('Numbers', this.table()));
    const fit = controlButton('Fit everything', () => { this.graph.fit(); });
    fit.classList.add('graph-fit');
    this.stage.append(this.graph.linesCanvas, this.graph.canvas, this.graph.tooltip, fit, this.panel.element);
    const body = element('div', 'citizens-layout');
    body.append(this.search.element, side, this.stage);
    root.replaceChildren(header, this.unsavedNote, body);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.search.clear()) this.close();
    });
  }

  show(state: CitizensPageState): void {
    const { citizens, history } = state;
    this.citizens = citizens;
    this.date.textContent = state.dateText;
    this.playButton.setAttribute('aria-pressed', String(state.isPlaying));
    this.pauseButton.setAttribute('aria-pressed', String(!state.isPlaying));
    this.unsavedNote.hidden = state.isSaved;

    // In another city the same id belongs to someone else.
    if (citizens.seed !== this.seed || citizens.monthsLived < this.monthsLived) this.close();
    this.seed = citizens.seed;
    this.monthsLived = citizens.monthsLived;

    const { now, aYearAgo, lastMonth } = history;
    this.changes.replaceChildren(lastMonth ? lines(changeLines(lastMonth)) : element('p', 'citizens-empty', 'No month has passed since you opened the page.'));
    this.numbers.replaceChildren(...now ? numberRows(now, aYearAgo).map((row) => {
      const line = element('tr', '');
      const label = element('th', '', row.label);
      label.scope = 'row';
      line.append(label, element('td', 'number-now', row.now), element('td', '', row.aYearAgo), element('td', '', row.change));
      return line;
    }) : []);
    this.search.show(citizens);
    this.graph.show(citizens);
    this.showOpen();
  }

  /** Open someone's details, and move the graph to them. */
  private goTo(id: string): void {
    this.openDetails(id);
    this.graph.goTo(id);
  }

  private openDetails(id: string): void {
    const citizen = this.citizens?.find(id);
    if (!this.citizens || !citizen) return;
    this.open = { id, view: citizenView(citizen, this.citizens) };
    this.showOpen();
    this.graph.select(id);
    this.panel.focus();
    // The panel covers the bottom of the window, so the graph has to be at the top of it.
    if (window.matchMedia(NARROW_SCREEN).matches) this.stage.scrollIntoView({ block: 'start' });
  }

  /** The open details as they are now. Of someone who has died, the last there were. */
  private showOpen(): void {
    const { citizens, open } = this;
    if (!citizens || !open) return;
    const citizen = citizens.find(open.id);
    if (citizen) open.view = citizenView(citizen, citizens);
    else open.view = { ...open.view, related: open.view.related.map((group) => ({ ...group, citizens: group.citizens.map((link) => citizens.find(link.id) ? link : { ...link, together: undefined, hasDied: true }) })) };
    this.panel.show(open.view, !citizen);
  }

  private close(): void {
    if (!this.open) return;
    this.open = null;
    const hadFocus = this.panel.element.contains(document.activeElement);
    this.panel.hide();
    this.graph.select(null);
    if (hadFocus) this.graph.canvas.focus({ preventScroll: true });
  }

  /** The two kinds of line, each with its switch, and what the dots' colours mean. */
  private legend(): HTMLElement {
    const kinds = element('div', 'legend-kinds');
    for (const kind of LINK_KINDS) {
      const label = element('label', 'legend-kind');
      const box = element('input', 'legend-switch');
      box.type = 'checkbox';
      box.setAttribute('role', 'switch');
      box.checked = true;
      box.addEventListener('change', () => { this.graph.setKindShown(kind, box.checked); });
      label.append(box, element('i', `swatch-line link-${kind}`), KIND_LABELS[kind]);
      kinds.append(label);
    }
    const label = element('label', 'legend-colour', 'Colour dots by');
    const choice = element('select', 'legend-choice');
    const option = (value: string, text: string) => {
      const created = element('option', '', text);
      created.value = value;
      return created;
    };
    choice.append(option('', 'None'), ...TRAIT_NAMES.map((trait) => option(trait, TRAIT_LABELS[trait])));
    choice.addEventListener('change', () => { this.colourBy(TRAIT_NAMES.find((trait) => trait === choice.value) ?? null); });
    label.append(choice);
    this.settings.hidden = true;
    return card('Legend', kinds, label, this.settings);
  }

  private colourBy(trait: TraitName | null): void {
    this.graph.setColourBy(trait);
    this.settings.hidden = trait === null;
    this.settings.replaceChildren(...trait ? settingNames(trait).map((name, position) => {
      const entry = element('span', 'legend-setting');
      entry.append(element('i', `swatch-dot setting-${String(position + 1)}`), name);
      return entry;
    }) : []);
  }

  private table(): HTMLElement {
    const table = element('table', 'numbers');
    const head = element('thead', '');
    const line = element('tr', '');
    line.append(element('td', ''), ...['Now', 'A year ago', 'Change'].map((title) => {
      const cell = element('th', '', title);
      cell.scope = 'col';
      return cell;
    }));
    head.append(line);
    table.append(head, this.numbers);
    return table;
  }
}
