import { describe, expect, it } from 'vitest';
import { STARTING_OPTIONS, STARTING_TOOL, TOOLS, chosenOption, toolById, toolChip } from '../../../../src/game/tools/tool-catalog';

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
      hint: 'Drag across land next to a road, or Shift-click to fill the whole area. Free.',
    });
  });

  it('follows a change of option', () => {
    expect(toolChip('road', { road: 'large' }).title).toBe('Roads: Boulevard');
  });

  it('shows just the name, with the plain dot, for tools without options', () => {
    const chip = toolChip('bulldoze', STARTING_OPTIONS);
    expect(chip.title).toBe('Bulldoze');
    expect(chip.dotColor).toBe('#8FB6F5');
  });
});

const NO_JUNCTIONS = { open: 0, stop: 0, signals: 0 };

describe('toolChip while drawing', () => {
  it('sums up a road drag', () => {
    expect(toolChip('road', { road: 'small' }, { kind: 'road', buildCount: 12, cost: 1.2, blockedCount: 2, junctions: NO_JUNCTIONS }, 100).hint).toBe('12 blocks, $1.2M, 2 blocked');
    expect(toolChip('road', { road: 'small' }, { kind: 'road', buildCount: 1, cost: 0.1, blockedCount: 0, junctions: NO_JUNCTIONS }, 100).hint).toBe('1 block, $0.1M');
    expect(toolChip('road', { road: 'small' }, { kind: 'road', buildCount: 0, cost: 0, blockedCount: 0, junctions: NO_JUNCTIONS }, 100).hint).toBe('Nothing new to build');
  });

  it('says what the junctions on the drawn road will be', () => {
    const junctions = { open: 1, stop: 2, signals: 1 };
    expect(toolChip('road', { road: 'medium' }, { kind: 'road', buildCount: 8, cost: 1.2, blockedCount: 0, junctions }, 100).hint)
      .toBe('8 blocks, $1.2M · 4 junctions: 1 with lights, 2 with stop signs, 1 open');
  });

  it('warns when the treasury cannot pay', () => {
    expect(toolChip('road', { road: 'large' }, { kind: 'road', buildCount: 30, cost: 6, blockedCount: 0, junctions: NO_JUNCTIONS }, 5).hint).toBe('30 blocks, $6.0M, not enough money');
  });

  it('explains why an exit does not fit, or what it costs', () => {
    expect(toolChip('road', { road: 'exit' }, { kind: 'exit', cost: 1.2, error: 'No room.' }).hint).toBe('No room.');
    expect(toolChip('road', { road: 'exit' }, { kind: 'exit', cost: 1.2, error: '' }, 100).hint).toBe('Exit, 4 ramps, $1.2M');
  });
});
