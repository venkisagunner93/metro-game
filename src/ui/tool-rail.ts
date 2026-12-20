/* The left rail of build tools, and the chip on the map that names the active tool.
   Option menus (flyouts) arrive with the tools themselves. */

import { strokeIcon } from './dom';
import { TOOLS, chosenOption, toolChip, type ChosenOptions, type ToolId } from './tool-catalog';

export interface ToolChipElements {
  dot: HTMLElement;
  title: HTMLElement;
  hint: HTMLElement;
}

export class ToolRail {
  private activeTool: ToolId;
  private readonly chosenOptions: ChosenOptions;
  private readonly toolButtons = new Map<ToolId, { button: HTMLButtonElement; optionDot: HTMLElement }>();

  constructor(
    railContainer: HTMLElement,
    private readonly chip: ToolChipElements,
    startingTool: ToolId,
    startingOptions: ChosenOptions,
    private readonly onToolChange: (toolId: ToolId) => void,
  ) {
    this.activeTool = startingTool;
    this.chosenOptions = { ...startingOptions };

    for (const tool of TOOLS) {
      const slot = document.createElement('div');
      slot.className = 'tool-slot';

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tool-button';
      button.addEventListener('click', () => { this.selectTool(tool.id); });

      const disc = document.createElement('span');
      disc.className = 'tool-disc';
      disc.append(strokeIcon(tool.iconPath, 21, 1.8));
      const optionDot = document.createElement('span');
      optionDot.className = 'tool-option-dot';
      disc.append(optionDot);

      button.append(disc, tool.name);
      slot.append(button);
      railContainer.append(slot);
      this.toolButtons.set(tool.id, { button, optionDot });
    }
    this.render();
  }

  get currentTool(): ToolId {
    return this.activeTool;
  }

  selectTool(toolId: ToolId): void {
    if (toolId === this.activeTool) return;
    this.activeTool = toolId;
    this.render();
    this.onToolChange(toolId);
  }

  private render(): void {
    for (const [toolId, { button, optionDot }] of this.toolButtons) {
      button.setAttribute('aria-pressed', String(toolId === this.activeTool));
      // The small dot shows which option a tool will use, e.g. the zone colour.
      const option = chosenOption(toolId, this.chosenOptions);
      optionDot.hidden = !option;
      if (option) optionDot.style.background = option.dotColor;
    }
    const chipText = toolChip(this.activeTool, this.chosenOptions);
    this.chip.dot.style.background = chipText.dotColor;
    this.chip.title.textContent = chipText.title;
    this.chip.hint.textContent = chipText.hint;
  }
}
