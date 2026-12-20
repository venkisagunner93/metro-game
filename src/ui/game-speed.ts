/* Game speed: how many simulated days pass per tick of the clock. 0 is paused. */

import type { PillButtonOption } from './pill-buttons';

export type GameSpeed = 0 | 1 | 2 | 4;

/** A new game starts paused, so the player can look around first. */
export const STARTING_SPEED: GameSpeed = 0;

const PAUSE_ICON = 'M8 5v14M16 5v14';

export const SPEED_OPTIONS: readonly PillButtonOption<GameSpeed>[] = [
  { value: 0, ariaLabel: 'Pause', iconPath: PAUSE_ICON },
  { value: 1, ariaLabel: 'Normal speed', text: '1×' },
  { value: 2, ariaLabel: 'Fast', text: '2×' },
  { value: 4, ariaLabel: 'Fastest', text: '4×' },
];
