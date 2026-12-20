/* Traffic lights. Every signal in the city shares one 12-second cycle:
   traffic along x goes first, then traffic along z, with an amber second between. */

import type { Axis } from '../map/grid';

export type SignalColor = 'green' | 'amber' | 'red';

export const SIGNAL_CYCLE_SECONDS = 12;

export class TrafficSignals {
  private secondsIntoCycle = 0;

  /** Advance the cycle; returns true when either direction changed colour. */
  advance(secondsElapsed: number): boolean {
    const before = `${this.colorFor('x')}/${this.colorFor('z')}`;
    this.secondsIntoCycle = (this.secondsIntoCycle + secondsElapsed) % SIGNAL_CYCLE_SECONDS;
    return before !== `${this.colorFor('x')}/${this.colorFor('z')}`;
  }

  colorFor(axis: Axis): SignalColor {
    const seconds = this.secondsIntoCycle;
    if (axis === 'x') return seconds < 5 ? 'green' : seconds < 6 ? 'amber' : 'red';
    return seconds < 6 ? 'red' : seconds < 11 ? 'green' : 'amber';
  }

  isGreen(axis: Axis): boolean {
    return this.colorFor(axis) === 'green';
  }
}
