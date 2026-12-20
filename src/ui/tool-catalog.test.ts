import { describe, expect, it } from 'vitest';
import { STARTING_OPTIONS, STARTING_TOOL, TOOLS, chosenOption, toolById, toolChip } from './tool-catalog';

describe('tool catalogue', () => {
  it('lists the eight rail tools in the design’s order', () => {
    expect(TOOLS.map((tool) => tool.id)).toEqual(['look', 'select', 'road', 'zone', 'service', 'park', 'bulldoze', 'laws']);
  });

  it('starts with a valid choice for every tool that has options', () => {
    for (const tool of TOOLS.filter((candidate) => candidate.options.length > 0)) {
      expect(chosenOption(tool.id, STARTING_OPTIONS), tool.id).toBeDefined();
    }
  });

  it('gives every option a unique id within its tool', () => {
    for (const tool of TOOLS) {
      const optionIds = tool.options.map((option) => option.id);
      expect(new Set(optionIds).size, tool.id).toBe(optionIds.length);
    }
  });

  it('rejects an unknown tool id', () => {
    // @ts-expect-error: deliberately not a ToolId
    expect(() => toolById('teleport')).toThrow('Unknown tool');
  });
});

describe('toolChip', () => {
  it('names the tool and its chosen option at the start of a game', () => {
    expect(toolChip(STARTING_TOOL, STARTING_OPTIONS)).toEqual({
      title: 'Zones: Homes',
      dotColor: '#6CBF6A',
      hint: 'Drag across land next to a road. Free.',
    });
  });

  it('follows a change of option', () => {
    expect(toolChip('road', { road: 'large' }).title).toBe('Roads: Large road');
  });

  it('shows just the name, with the plain dot, for tools without options', () => {
    const chip = toolChip('bulldoze', STARTING_OPTIONS);
    expect(chip.title).toBe('Bulldoze');
    expect(chip.dotColor).toBe('#8FB6F5');
  });
});
