/* What the Select tool shows: a building's editable properties, or a summary of any other block. */

import type { GameSession } from '../game/game-session';
import { isUseKind } from '../model/buildings/building-namer';
import type { CityModel } from '../model/city/city-model';
import type { BuildingDetails } from '../model/city/inspector';
import type { UseKind } from '../model/buildings/lot';

const KIND_CHOICES: readonly (readonly [UseKind, string])[] = [['home', 'Home'], ['work', 'Workplace'], ['mixed', 'Mixed']];

function occupancyColor(percent: number): string {
  if (percent < 40) return '#F19A8F';
  if (percent < 70) return '#F5C46B';
  return '#7FD6A4';
}

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string): HTMLElementTagNameMap[Tag] {
  const created = document.createElement(tag);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

/** "set by you", shown beside a field the player changed. */
function editedTag(): HTMLElement {
  return element('span', 'edited-tag', 'set by you');
}

export class SelectionPanel {
  private readonly buildingCard: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  private readonly nameEdited: HTMLElement;
  private readonly where: HTMLElement;
  private readonly kindEdited: HTMLElement;
  private readonly kindButtons: { kind: UseKind; button: HTMLButtonElement }[];
  private readonly useSelect: HTMLSelectElement;
  private readonly useEdited: HTMLElement;
  private readonly spaces: HTMLElement;
  private readonly sizeNote: HTMLElement;
  private readonly occupancy: HTMLElement;
  private readonly occupancyBar: HTMLElement;
  private readonly resetButton: HTMLButtonElement;
  private readonly blockCard: HTMLElement;
  private readonly blockTitle: HTMLElement;
  private readonly blockSubtitle: HTMLElement;
  private shownUses = '';

  constructor(
    container: HTMLElement,
    private readonly model: CityModel,
    private readonly session: GameSession,
  ) {
    this.buildingCard = element('section', 'building-panel');
    this.buildingCard.setAttribute('aria-label', 'Building properties');

    const header = element('div', 'panel-header');
    this.heading = element('span', 'panel-kicker');
    const close = element('button', 'panel-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => { session.clearSelection(); });
    header.append(this.heading, close);

    // Name
    const nameField = element('div', 'panel-field');
    const nameLabel = element('label', 'panel-label', 'Name ');
    nameLabel.htmlFor = 'building-name';
    this.nameEdited = editedTag();
    nameLabel.append(this.nameEdited);
    this.nameInput = element('input', 'panel-input');
    this.nameInput.id = 'building-name';
    this.nameInput.type = 'text';
    this.nameInput.addEventListener('change', () => { this.edit('name', this.nameInput.value); });
    this.where = element('span', 'panel-note');
    nameField.append(nameLabel, this.nameInput, this.where);

    // Kind
    const kindField = element('div', 'panel-field');
    const kindLabel = element('span', 'panel-label', 'Kind ');
    this.kindEdited = editedTag();
    kindLabel.append(this.kindEdited);
    const kindGroup = element('div', 'kind-group');
    kindGroup.setAttribute('role', 'radiogroup');
    kindGroup.setAttribute('aria-label', 'Kind');
    this.kindButtons = KIND_CHOICES.map(([kind, label]) => {
      const button = element('button', 'kind-button', label);
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.addEventListener('click', () => { this.edit('kind', kind); });
      kindGroup.append(button);
      return { kind, button };
    });
    kindField.append(kindLabel, kindGroup);

    // Use
    const useField = element('div', 'panel-field');
    const useLabel = element('label', 'panel-label', 'Use ');
    useLabel.htmlFor = 'building-use';
    this.useEdited = editedTag();
    useLabel.append(this.useEdited);
    this.useSelect = element('select', 'panel-input');
    this.useSelect.id = 'building-use';
    this.useSelect.addEventListener('change', () => { this.edit('use', this.useSelect.value); });
    useField.append(useLabel, this.useSelect);

    // Size and occupancy
    const facts = element('div', 'panel-facts number-font');
    const sizeFact = element('div', 'panel-fact');
    sizeFact.append(element('span', 'fact-label', 'Size'));
    this.spaces = element('b', 'fact-value');
    this.sizeNote = element('span', 'fact-label');
    sizeFact.append(this.spaces, this.sizeNote);
    const occupancyFact = element('div', 'panel-fact');
    occupancyFact.append(element('span', 'fact-label', 'Occupancy'));
    this.occupancy = element('b', 'fact-value');
    const track = element('div', 'fact-track');
    this.occupancyBar = element('i', 'fact-fill');
    track.append(this.occupancyBar);
    occupancyFact.append(this.occupancy, track);
    facts.append(sizeFact, occupancyFact);
    const explanation = element('span', 'panel-footnote', 'Size comes from the lot and its level. Occupancy is worked out by the city.');

    this.resetButton = element('button', 'panel-secondary-button', 'Reset to the city’s choice');
    this.resetButton.type = 'button';
    this.resetButton.addEventListener('click', () => {
      const lot = this.selectedLot();
      if (lot) {
        model.namer.resetToCityChoice(lot);
        model.map.noteLotEdited(lot);
      }
      session.notifyChanged();
    });

    this.buildingCard.append(header, nameField, kindField, useField, facts, explanation, this.resetButton);

    this.blockCard = element('div', 'block-card');
    this.blockCard.append(element('span', 'panel-kicker', 'Selected block'));
    this.blockTitle = element('b', 'block-title');
    this.blockSubtitle = element('span', 'block-subtitle');
    this.blockCard.append(this.blockTitle, this.blockSubtitle);

    container.append(this.buildingCard, this.blockCard);
    session.subscribe(() => { this.render(); });
    this.render();
  }

  private selectedLot() {
    const index = this.session.selectedIndex;
    return index >= 0 ? this.model.map.tile(index).lot : null;
  }

  private edit(field: 'name' | 'kind' | 'use', value: string): void {
    const lot = this.selectedLot();
    const properties = lot?.properties;
    if (!lot || !properties) return;
    if (field === 'kind' && !isUseKind(value)) return;
    this.model.namer.edit(properties, field, value);
    this.model.map.noteLotEdited(lot);
    this.session.notifyChanged();
  }

  private render(): void {
    const index = this.session.selectedIndex;
    const visible = this.session.tool === 'select' && index >= 0;
    const building = visible ? this.model.inspector.buildingAt(index) : null;
    this.buildingCard.hidden = !building;
    this.blockCard.hidden = !visible || building !== null;
    if (building) this.showBuilding(building);
    else if (visible) {
      const summary = this.model.inspector.summaryAt(index);
      this.blockTitle.textContent = summary.title;
      this.blockSubtitle.textContent = summary.subtitle;
    }
  }

  private showBuilding(building: BuildingDetails): void {
    this.heading.textContent = `Building ${building.id}`;
    // Don't overwrite what the player is typing.
    if (document.activeElement !== this.nameInput) this.nameInput.value = building.name;
    this.nameEdited.hidden = !building.edited.name;
    this.where.textContent = building.where;
    this.kindEdited.hidden = !building.edited.kind;
    for (const { kind, button } of this.kindButtons) button.setAttribute('aria-checked', String(kind === building.kind));

    const usesKey = building.availableUses.join('|');
    if (usesKey !== this.shownUses) {
      this.shownUses = usesKey;
      this.useSelect.replaceChildren(...building.availableUses.map((use) => {
        const option = document.createElement('option');
        option.value = option.textContent = use;
        return option;
      }));
    }
    this.useSelect.value = building.use;
    this.useEdited.hidden = !building.edited.use;

    this.spaces.textContent = building.spaces;
    this.sizeNote.textContent = building.sizeNote;
    this.occupancy.textContent = `${String(building.occupancyPercent)}%`;
    this.occupancyBar.style.width = `${String(building.occupancyPercent)}%`;
    this.occupancyBar.style.background = occupancyColor(building.occupancyPercent);
    this.resetButton.hidden = !(building.edited.name || building.edited.kind || building.edited.use);
  }
}
