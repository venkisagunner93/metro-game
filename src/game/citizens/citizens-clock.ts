/* Time for the citizens: live a month or a year at a press, or play at a month a second.

   Every step starts from the citizens as they are saved now, and saves what it did, so another tab
   (the map starting a new city, say) is never overwritten with older citizens. With no saved city
   the citizens still live, but only on this page. */

import type { SaveBackend } from '../save-game';
import { Citizens } from './citizens';
import { CitizensHistory } from './citizens-history';

/** While playing, a month passes this often. */
export const PLAY_MILLISECONDS_PER_MONTH = 1_000;

export class CitizensClock {
  /** The citizens as last read or lived. */
  readonly citizens = new Citizens();
  /** The months seen since the page was opened. */
  readonly history = new CitizensHistory();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastStep: Promise<void> = Promise.resolve();
  private stepsWaiting = 0;
  private saved = false;

  constructor(
    private readonly backend: Pick<SaveBackend, 'loadCitizens' | 'updateCitizens'> | null,
    /** Called when the citizens, or whether time is playing, may have changed. */
    private readonly onChange: () => void,
  ) {}

  get isPlaying(): boolean {
    return this.timer !== null;
  }

  /** Whether there is a saved city that these citizens are saved with. */
  get isSaved(): boolean {
    return this.saved;
  }

  /** Read the saved citizens again. */
  refresh(): Promise<void> {
    return this.inTurn(async () => {
      const saved = await this.backend?.loadCitizens() ?? null;
      this.saved = saved !== null;
      if (saved) this.take(saved.citizens);
      this.history.remember(this.citizens);
    });
  }

  /** Everyone lives this many months. Resolves when that is saved. */
  live(months: number): Promise<void> {
    return this.inTurn(async () => {
      const wasSaved = await this.backend?.updateCitizens((saved) => {
        this.take(saved.citizens);
        this.pass(months);
        return this.citizens.snapshot();
      }) ?? false;
      this.saved = wasSaved;
      if (!wasSaved) this.pass(months);
    });
  }

  play(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      // If saving is slow, wait for it instead of piling up months.
      if (this.stepsWaiting > 0) return;
      this.live(1).catch((error: unknown) => {
        console.warn('The month could not be lived', error);
        this.pause();
      });
    }, PLAY_MILLISECONDS_PER_MONTH);
    this.onChange();
  }

  pause(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    this.onChange();
  }

  /** Stop, and resolve once nothing is still being saved. */
  async finish(): Promise<void> {
    this.pause();
    await this.lastStep;
  }

  private pass(months: number): void {
    this.history.remember(this.citizens);
    for (let month = 0; month < months; month++) {
      this.citizens.live(1);
      this.history.remember(this.citizens);
    }
  }

  private take(saved: unknown): void {
    if (saved === undefined) this.citizens.reset();
    else this.citizens.restore(saved);
  }

  /** One step at a time, in the order asked for. */
  private inTurn(step: () => Promise<void>): Promise<void> {
    this.stepsWaiting++;
    const done = this.lastStep.then(step).finally(() => { this.stepsWaiting--; });
    // A step that fails must not stop the ones after it.
    this.lastStep = done.catch(() => undefined);
    return done.then(() => { this.onChange(); });
  }
}
