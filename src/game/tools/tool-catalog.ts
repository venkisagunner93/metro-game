/* The build tools on the left rail: names, icons, options and hints, from the design.
   Pure data plus the chip text derived from it, so it can be tested without a DOM. */

import type { DrawSummary } from '../game-session';

export type ToolId = 'look' | 'select' | 'road' | 'zone' | 'service' | 'park' | 'bulldoze' | 'laws';

export interface ToolOption {
  id: string;
  label: string;
  /** Shown on the right of the option, e.g. "$0.6M". Empty when free. */
  price: string;
  /** Colour of the option's dot in menus, on the rail button and in the chip. */
  dotColor: string;
}

export interface ToolDefinition {
  id: ToolId;
  name: string;
  /** SVG path data for a 24 × 24 stroke icon. */
  iconPath: string;
  options: readonly ToolOption[];
  hint: string;
}

/** For tools with options, which option is chosen. Tools without options have no entry. */
export type ChosenOptions = Partial<Record<ToolId, string>>;

export const TOOLS: readonly ToolDefinition[] = [
  {
    id: 'look', name: 'Camera', iconPath: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 100 6 3 3 0 000-6z',
    options: [], hint: 'Drag with the left button to orbit the camera.',
  },
  {
    id: 'select', name: 'Select', iconPath: 'M5 3l14 8-6 2-2 6z',
    options: [], hint: 'Click any block to see what shapes it.',
  },
  {
    id: 'road', name: 'Roads', iconPath: 'M4 20L9 4M20 20L15 4M12 6v2M12 11v2M12 16v2',
    options: [
      { id: 'small', label: 'Road', price: '$0.1M', dotColor: '#9AA1AB' },
      { id: 'medium', label: 'Avenue', price: '$0.3M', dotColor: '#6E7888' },
      { id: 'large', label: 'Boulevard', price: '$0.6M', dotColor: '#5CD68A' },
      { id: 'highway', label: 'Freeway', price: 'Plan', dotColor: '#F5B83D' },
      { id: 'exit', label: 'Exit', price: '$1.2M', dotColor: '#B48CF2' },
    ],
    hint: 'Click to start, then click to lay each straight stretch; turn corners at right angles. Click the same spot twice, or press Esc, to finish. Junctions sort themselves out. Freeway opens the planner; for an exit, click a boulevard under a freeway.',
  },
  {
    id: 'zone', name: 'Zones', iconPath: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    options: [
      { id: 'R', label: 'Homes', price: '', dotColor: '#6CBF6A' },
      { id: 'C', label: 'Shops and offices', price: '', dotColor: '#5A95DC' },
      { id: 'I', label: 'Industry', price: '', dotColor: '#E0A83A' },
    ],
    hint: 'Drag across land next to a road, or Shift-click to fill the whole area. Free.',
  },
  {
    id: 'service', name: 'Services', iconPath: 'M12 3l8 4v2H4V7zM6 10v8M10 10v8M14 10v8M18 10v8M4 20h16',
    options: [
      { id: 'School', label: 'School', price: '$6M', dotColor: '#A3533F' },
      { id: 'Clinic', label: 'Clinic', price: '$8M', dotColor: '#E3C3CB' },
      { id: 'Police', label: 'Police station', price: '$5M', dotColor: '#3C5C94' },
      { id: 'Transit', label: 'Transit station', price: '$10M', dotColor: '#3D7BE0' },
    ],
    hint: 'Click empty land. Raises land value nearby.',
  },
  {
    id: 'park', name: 'Parks', iconPath: 'M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5',
    options: [], hint: 'Click or drag to plant parks. $0.5M per block.',
  },
  {
    id: 'bulldoze', name: 'Bulldoze', iconPath: 'M3 17h11v3H3zM5 17V9h6l3 8M14 13h3l4 4M17 9l4 4',
    options: [], hint: 'Drag to clear. $0.2M per block.',
  },
  {
    id: 'laws', name: 'Laws', iconPath: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
    options: [], hint: 'Higher taxes fill the treasury but cool demand and anger business. Changes apply from next month.',
  },
];

/** A new game starts zoning homes, with small roads and schools ready on the other tools. */
export const STARTING_TOOL: ToolId = 'zone';
export const STARTING_OPTIONS: ChosenOptions = { road: 'small', zone: 'R', service: 'School' };

/** The chip's dot when the active tool has no options. */
const PLAIN_TOOL_DOT = '#8FB6F5';

export function toolById(toolId: ToolId): ToolDefinition {
  const tool = TOOLS.find((candidate) => candidate.id === toolId);
  if (!tool) throw new Error(`Unknown tool "${toolId}"`);
  return tool;
}

/** The option chosen for a tool, or undefined for tools without options. */
export function chosenOption(toolId: ToolId, chosenOptions: ChosenOptions): ToolOption | undefined {
  const chosenId = chosenOptions[toolId];
  return toolById(toolId).options.find((option) => option.id === chosenId);
}

/**
 * What the chip in the map's top-left corner says about the active tool. While a road or exit is
 * being drawn, the hint becomes a running summary of what would be built.
 */
export function toolChip(
  toolId: ToolId,
  chosenOptions: ChosenOptions,
  draw: DrawSummary | null = null,
  balance = Infinity,
): { title: string; dotColor: string; hint: string } {
  const tool = toolById(toolId);
  const option = chosenOption(toolId, chosenOptions);
  return {
    title: option ? `${tool.name}: ${option.label}` : tool.name,
    dotColor: option ? option.dotColor : PLAIN_TOOL_DOT,
    hint: draw ? drawHint(draw, balance) : tool.hint,
  };
}

function drawHint(draw: DrawSummary, balance: number): string {
  const shortOfMoney = draw.cost > balance ? ', not enough money' : '';
  if (draw.kind === 'exit') return draw.error || `Exit, 4 ramps, $1.2M${shortOfMoney}`;
  const built = draw.buildCount
    ? `${String(draw.buildCount)} ${draw.buildCount === 1 ? 'block' : 'blocks'}, $${draw.cost.toFixed(1)}M`
    : 'Nothing new to build';
  const blocked = draw.blockedCount ? `, ${String(draw.blockedCount)} blocked` : '';
  return built + blocked + shortOfMoney + junctionSummary(draw.junctions);
}

/** " · 1 junction with lights, 2 with stop signs" — what the drawn road's junctions will be. */
function junctionSummary(junctions: { open: number; stop: number; signals: number }): string {
  const parts: string[] = [];
  if (junctions.signals) parts.push(`${String(junctions.signals)} with lights`);
  if (junctions.stop) parts.push(`${String(junctions.stop)} with stop signs`);
  if (junctions.open) parts.push(`${String(junctions.open)} open`);
  if (!parts.length) return '';
  const total = junctions.signals + junctions.stop + junctions.open;
  return ` · ${String(total)} ${total === 1 ? 'junction' : 'junctions'}: ${parts.join(', ')}`;
}
