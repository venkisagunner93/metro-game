/* Runs simulated days on a timer: one tick every quarter second, `speed` days per tick. */

import type { CityModel } from '../model/city/city-model';
import type { GameSession } from './game-session';

export const TICK_MILLISECONDS = 250;

/** Street cars roughly follow population: one per 5,000 people, between 8 and 70. */
export function streetCarsFor(population: number): number {
  return Math.max(8, Math.min(70, Math.round(population / 5000)));
}

export class SimulationClock {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly model: CityModel,
    private readonly session: GameSession,
    /** Called after each tick in which days passed. */
    private readonly onDaysPassed: () => void,
  ) {}

  tick(): void {
    const days = this.session.speed;
    for (let day = 0; day < days; day++) this.model.simulation.advanceDay();
    if (days > 0) this.onDaysPassed();
    // Panels redraw every tick anyway: the clock and alerts move on.
    this.session.notifyChanged();
  }

  start(): void {
    this.stop();
    this.timer = setInterval(() => { this.tick(); }, TICK_MILLISECONDS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
