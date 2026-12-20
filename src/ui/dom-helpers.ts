/* Small DOM helpers shared by the UI modules. */

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/**
 * Find an element by id and check its type, failing loudly if the page and the code disagree.
 * @example const canvas = requireElement('map-canvas', HTMLCanvasElement);
 */
export function requireElement<ElementType extends Element>(
  id: string,
  expectedType: abstract new () => ElementType,
): ElementType {
  const element = document.getElementById(id);
  if (!(element instanceof expectedType)) {
    throw new Error(`Expected #${id} to be a ${expectedType.name}, found ${element ? element.constructor.name : 'nothing'}`);
  }
  return element;
}

/** A decorative stroke icon on the design's 24 × 24 grid. */
export function strokeIcon(pathData: string, sizePixels: number, strokeWidth: number): SVGSVGElement {
  const icon = document.createElementNS(SVG_NAMESPACE, 'svg');
  icon.setAttribute('width', String(sizePixels));
  icon.setAttribute('height', String(sizePixels));
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', String(strokeWidth));
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  path.setAttribute('d', pathData);
  icon.append(path);
  return icon;
}

/** True when a key event comes from a text field, so game shortcuts should leave it alone. */
export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;
}
