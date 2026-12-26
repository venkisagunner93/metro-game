/* Small helpers to make the Citizens page's elements. */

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

export function card(title: string, ...children: HTMLElement[]): HTMLElement {
  const box = element('section', 'citizen-card');
  box.setAttribute('aria-label', title);
  box.append(element('h3', 'citizen-card-title', title), ...children);
  return box;
}
