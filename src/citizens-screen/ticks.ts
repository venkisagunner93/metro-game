/* An even pace, however often the screen is drawn: sixty ticks a second. */

const TICK_MS = 1_000 / 60;
/** A slow frame catches up on this many at most, rather than jumping. */
const MOST_TICKS = 6;

export class Ticks {
  private last: number | null = null;
  private unused = 0;

  /** The ticks since the last frame, and the whole ones among them. One, when it had stopped. */
  since(now: number): { passed: number; whole: number } {
    const passed = this.last === null ? 1 : Math.min(MOST_TICKS, (now - this.last) / TICK_MS);
    this.last = now;
    const whole = Math.floor(passed + this.unused);
    this.unused = passed + this.unused - whole;
    return { passed, whole };
  }

  stop(): void {
    this.last = null;
    this.unused = 0;
  }
}
