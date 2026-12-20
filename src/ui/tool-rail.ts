/* The left rail of build tools with their option menus, and the chip on the map that names
   the active tool (or sums up the road being drawn). */

import type { GameSession } from '../game/game-session';
import { TOOLS, chosenOption, toolChip, type ToolDefinition, type ToolId } from '../game/tools/tool-catalog';
import type { Treasury } from '../model/simulation/treasury';
import { strokeIcon } from './dom-helpers';

export interface ToolChipElements {
  dot: HTMLElement;
  title: HTMLElement;
  hint: HTMLElement;
}

interface ToolSlot {
  tool: ToolDefinition;
  button: HTMLButtonElement;
  optionDot: HTMLElement;
  menu: HTMLElement;
  optionButtons: { optionId: string; button: HTMLButtonElement }[];
  taxValue: HTMLElement | null;
}

export class ToolRail {
  private readonly slots: ToolSlot[] = [];
  private openMenuTool: ToolId | null = null;

  constructor(
    railContainer: HTMLElement,
    private readonly chip: ToolChipElements,
    private readonly session: GameSession,
    private readonly treasury: Treasury,
    private readonly openFreewayPlanner: () => void,
  ) {
    for (const tool of TOOLS) this.slots.push(this.createSlot(railContainer, tool));
    session.subscribe(() => { this.render(); });
    this.render();
  }

  private createSlot(railContainer: HTMLElement, tool: ToolDefinition): ToolSlot {
    const slot = document.createElement('div');
    slot.className = 'tool-slot';
    slot.addEventListener('pointerenter', () => { this.openMenu(tool.id); });
    slot.addEventListener('pointerleave', () => { this.closeMenu(tool.id); });

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tool-button';
    button.setAttribute('aria-haspopup', 'true');
    button.addEventListener('click', () => { this.session.selectTool(tool.id); });
    button.addEventListener('focus', () => { this.openMenu(tool.id); });

    const disc = document.createElement('span');
    disc.className = 'tool-disc';
    disc.append(strokeIcon(tool.iconPath, 21, 1.8));
    const optionDot = document.createElement('span');
    optionDot.className = 'tool-option-dot';
    disc.append(optionDot);
    button.append(disc, tool.name);

    const { menu, optionButtons, taxValue } = this.createMenu(tool);
    slot.append(button, menu);
    railContainer.append(slot);
    return { tool, button, optionDot, menu, optionButtons, taxValue };
  }

  private createMenu(tool: ToolDefinition): { menu: HTMLElement; optionButtons: ToolSlot['optionButtons']; taxValue: HTMLElement | null } {
    const menu = document.createElement('div');
    menu.className = 'tool-menu-anchor';
    menu.hidden = true;
    const panel = document.createElement('div');
    panel.className = 'tool-menu';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', `${tool.name} options`);
    const title = document.createElement('b');
    title.className = 'tool-menu-title';
    title.textContent = tool.name;
    panel.append(title);

    const optionButtons = tool.options.map((option) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tool-menu-option';
      button.setAttribute('role', 'menuitemradio');
      const dot = document.createElement('span');
      dot.className = 'tool-menu-dot';
      dot.style.background = option.dotColor;
      const label = document.createElement('span');
      label.className = 'tool-menu-label';
      label.textContent = option.label;
      const price = document.createElement('span');
      price.className = 'tool-menu-price';
      price.textContent = option.price;
      button.append(dot, label, price);
      button.addEventListener('click', () => { this.pickOption(tool.id, option.id); });
      panel.append(button);
      return { optionId: option.id, button };
    });

    let taxValue: HTMLElement | null = null;
    if (tool.id === 'laws') {
      const row = document.createElement('div');
      row.className = 'tax-row';
      const label = document.createElement('span');
      label.textContent = 'City tax rate';
      const controls = document.createElement('span');
      controls.className = 'tax-controls';
      const lower = this.taxButton('Lower tax', '−', -1);
      taxValue = document.createElement('b');
      taxValue.className = 'tax-value number-font';
      const raise = this.taxButton('Raise tax', '+', 1);
      controls.append(lower, taxValue, raise);
      row.append(label, controls);
      panel.append(row);
    }

    const hint = document.createElement('span');
    hint.className = 'tool-menu-hint';
    hint.textContent = tool.hint;
    panel.append(hint);
    menu.append(panel);
    return { menu, optionButtons, taxValue };
  }

  private taxButton(label: string, symbol: string, change: number): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tax-button';
    button.setAttribute('aria-label', label);
    button.textContent = symbol;
    button.addEventListener('click', () => {
      this.treasury.adjustTaxRate(change);
      this.session.notifyChanged();
    });
    return button;
  }

  private pickOption(tool: ToolId, optionId: string): void {
    this.openMenuTool = null;
    // Freeways are sketched in the planner, not drawn block by block.
    if (tool === 'road' && optionId === 'highway') {
      this.render();
      this.openFreewayPlanner();
      return;
    }
    this.session.chooseOption(tool, optionId);
  }

  private openMenu(tool: ToolId): void {
    if (this.openMenuTool === tool) return;
    this.openMenuTool = tool;
    this.render();
  }

  private closeMenu(tool: ToolId): void {
    if (this.openMenuTool !== tool) return;
    this.openMenuTool = null;
    this.render();
  }

  /** Close any open menu (Escape). */
  closeMenus(): void {
    this.openMenuTool = null;
    this.render();
  }

  private render(): void {
    const activeTool = this.session.tool;
    const options = this.session.options;
    for (const slot of this.slots) {
      const isActive = slot.tool.id === activeTool;
      slot.button.setAttribute('aria-pressed', String(isActive));
      slot.button.setAttribute('aria-expanded', String(this.openMenuTool === slot.tool.id));
      slot.menu.hidden = this.openMenuTool !== slot.tool.id;
      const chosen = chosenOption(slot.tool.id, options);
      slot.optionDot.hidden = !chosen;
      if (chosen) slot.optionDot.style.background = chosen.dotColor;
      for (const { optionId, button } of slot.optionButtons) {
        // An option shows as chosen only while its tool is the active one.
        button.setAttribute('aria-checked', String(isActive && options[slot.tool.id] === optionId));
      }
      if (slot.taxValue) slot.taxValue.textContent = `${String(this.treasury.taxRate)}%`;
    }
    const chipText = toolChip(activeTool, options, this.session.drawSummary, this.treasury.balance);
    this.chip.dot.style.background = chipText.dotColor;
    this.chip.title.textContent = chipText.title;
    this.chip.hint.textContent = chipText.hint;
  }
}
