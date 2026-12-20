/* The shared frame of both layer screens: header with navigation and district tabs, then
   a left column, the graph, and a right column, with flow arrows between them. Subclasses
   say what goes in each column; switching tabs redraws the page. */

import { DISTRICTS, type DistrictProfile } from './district-data';
import { districtTabs, element, flowArrows, navigationLink } from './layer-widgets';

export interface LayerLayout {
  title: string;
  previous: { label: string; href: string; primary: boolean };
  next: { label: string; href: string; primary: boolean };
  left: HTMLElement[];
  centre: HTMLElement;
  right: HTMLElement[];
}

export abstract class LayerScreen {
  private selectedDistrict = 0;

  constructor(private readonly root: HTMLElement) {}

  /** What to show for one district. */
  protected abstract layout(district: DistrictProfile, districtIndex: number): LayerLayout;

  render(): void {
    const district = DISTRICTS[this.selectedDistrict] ?? DISTRICTS[0];
    if (!district) return;
    const layout = this.layout(district, this.selectedDistrict);

    const header = element('header', 'layer-header');
    const backLink = navigationLink(layout.previous.label, layout.previous.href, layout.previous.primary);
    const title = element('h1', 'layer-title', layout.title);
    const tabs = districtTabs(this.selectedDistrict, (index) => { this.selectDistrict(index); });
    header.append(backLink, title, tabs, navigationLink(layout.next.label, layout.next.href, layout.next.primary));

    const body = element('div', 'layer-body');
    const leftColumn = element('div', 'layer-column layer-column-left');
    leftColumn.append(...layout.left);
    const rightColumn = element('div', 'layer-column layer-column-right');
    rightColumn.append(...layout.right);
    body.append(leftColumn, flowArrows(), layout.centre, flowArrows(), rightColumn);

    this.root.replaceChildren(header, body);
    document.title = layout.title;
  }

  private selectDistrict(index: number): void {
    this.selectedDistrict = index;
    this.render();
    // Keep keyboard focus on the tab that was chosen.
    this.root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  }
}
