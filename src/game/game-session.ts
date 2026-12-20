/* The player's side of the game: chosen tool and options, selection, speed, and the last
   message to show. Panels subscribe and redraw when something changes. */

import { STARTING_SPEED, type GameSpeed } from './game-speed';
import { STARTING_OPTIONS, STARTING_TOOL, type ChosenOptions, type ToolId } from './tools/tool-catalog';

/** Messages from actions stay on screen this long. */
export const NOTE_DURATION_MS = 3500;

/** What a road or exit drag would build, for the chip in the corner. */
export type DrawSummary =
  | { kind: 'road'; buildCount: number; cost: number; blockedCount: number; junctions: { open: number; stop: number; signals: number } }
  | { kind: 'exit'; cost: number; error: string };

export class GameSession {
  private readonly listeners = new Set<() => void>();
  private currentSpeed: GameSpeed = STARTING_SPEED;
  private currentTool: ToolId = STARTING_TOOL;
  private readonly chosen: ChosenOptions = { ...STARTING_OPTIONS };
  private selection = -1;
  private draw: DrawSummary | null = null;
  private note: { text: string; shownAt: number } | null = null;

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Call `listener` after every change; returns a function that unsubscribes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Tell every panel to redraw. */
  notifyChanged(): void {
    for (const listener of this.listeners) listener();
  }

  get speed(): GameSpeed {
    return this.currentSpeed;
  }

  set speed(speed: GameSpeed) {
    this.currentSpeed = speed;
    this.notifyChanged();
  }

  get tool(): ToolId {
    return this.currentTool;
  }

  get options(): Readonly<ChosenOptions> {
    return this.chosen;
  }

  /** Switch tools; leaving Select clears the selection. */
  selectTool(tool: ToolId): void {
    this.currentTool = tool;
    if (tool !== 'select') this.selection = -1;
    this.notifyChanged();
  }

  /** Choose an option for a tool and switch to that tool. */
  chooseOption(tool: ToolId, optionId: string): void {
    this.chosen[tool] = optionId;
    this.selectTool(tool);
  }

  get selectedIndex(): number {
    return this.selection;
  }

  select(index: number): void {
    this.selection = index;
    this.notifyChanged();
  }

  clearSelection(): void {
    this.select(-1);
  }

  get drawSummary(): DrawSummary | null {
    return this.draw;
  }

  setDrawSummary(summary: DrawSummary | null): void {
    this.draw = summary;
    this.notifyChanged();
  }

  /** Show an action's message for a few seconds. */
  showNote(text: string): void {
    this.note = { text, shownAt: this.now() };
    this.notifyChanged();
  }

  /** The last message, while it's still fresh. */
  get recentNote(): string | null {
    if (!this.note || this.now() - this.note.shownAt >= NOTE_DURATION_MS) return null;
    return this.note.text;
  }
}
