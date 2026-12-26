/* Small helpers to make the Citizens page's elements. */

import type { LabelledValue } from '../game/citizens/citizen-view';

export function element<TagName extends keyof HTMLElementTagNameMap>(tagName: TagName, className: string, text?: string): HTMLElementTagNameMap[TagName] {
  const created = document.createElement(tagName);
  created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

export function controlButton(label: string, onPress: () => void): HTMLButtonElement {
  const button = element('button', 'citizens-control', label);
  button.type = 'button';
  button.addEventListener('click', onPress);
  return button;
}

/** Each name with what it is: one under another, or side by side, as the class says. */
export function lines(values: readonly LabelledValue[], className = 'lines'): HTMLElement {
  const box = element('dl', className);
  for (const { label, value } of values) {
    const line = element('div', 'line');
    const shown = element('dd', 'line-value', value);
    // All of it, when there is no room for it.
    shown.title = value;
    line.append(element('dt', 'muted', label), shown);
    box.append(line);
  }
  return box;
}
