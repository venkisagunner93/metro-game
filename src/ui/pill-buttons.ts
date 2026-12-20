/* A row of round toggle buttons inside a pill, one of them pressed:
   used for the time of day and the game speed. */

import { strokeIcon } from './dom-helpers';

export interface PillButtonOption<Value> {
  value: Value;
  /** Accessible name, also shown as the tooltip. */
  ariaLabel: string;
  /** Visible text, e.g. "2×". */
  text?: string;
  /** Icon drawn on the 24 × 24 grid, for buttons without text. */
  iconPath?: string;
}

export class PillButtonGroup<Value> {
  private readonly buttons: { value: Value; element: HTMLButtonElement }[];

  constructor(
    container: HTMLElement,
    options: readonly PillButtonOption<Value>[],
    selectedValue: Value,
    onPick: (value: Value) => void,
  ) {
    this.buttons = options.map((option) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pill-button';
      button.setAttribute('aria-label', option.ariaLabel);
      button.title = option.ariaLabel;
      if (option.iconPath) button.append(strokeIcon(option.iconPath, 18, 1.9));
      if (option.text) button.append(option.text);
      button.addEventListener('click', () => {
        this.select(option.value);
        onPick(option.value);
      });
      container.append(button);
      return { value: option.value, element: button };
    });
    this.select(selectedValue);
  }

  select(value: Value): void {
    for (const button of this.buttons) {
      button.element.setAttribute('aria-pressed', String(button.value === value));
    }
  }
}
