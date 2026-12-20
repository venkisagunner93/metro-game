/* Runs build jobs a little each frame, so no frame stalls. A job is a generator: it does a small
   piece of work between each `yield`. Each frame the scheduler resumes the most urgent jobs until
   its time budget is spent. */

export type BuildSteps = Generator<undefined, void, undefined>;

interface Job {
  priority: number;
  steps: BuildSteps;
}

export class FrameBudgetScheduler<Key> {
  private readonly jobs = new Map<Key, Job>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Add a job, replacing any unfinished job with the same key. Lower priority runs first. */
  schedule(key: Key, priority: number, steps: BuildSteps): void {
    this.cancel(key);
    this.jobs.set(key, { priority, steps });
  }

  /** Change how urgent a waiting job is. */
  reprioritise(key: Key, priority: number): void {
    const job = this.jobs.get(key);
    if (job) job.priority = priority;
  }

  cancel(key: Key): void {
    const job = this.jobs.get(key);
    if (!job) return;
    job.steps.return(undefined);
    this.jobs.delete(key);
  }

  has(key: Key): boolean {
    return this.jobs.has(key);
  }

  get pendingCount(): number {
    return this.jobs.size;
  }

  /**
   * Work through jobs, most urgent first, until `budgetMilliseconds` have passed.
   * Always takes at least one step, so work can't starve on a slow machine.
   * Returns the number of steps taken.
   */
  run(budgetMilliseconds: number): number {
    const deadline = this.now() + budgetMilliseconds;
    let stepsTaken = 0;
    while (this.jobs.size) {
      let mostUrgent: [Key, Job] | null = null;
      for (const entry of this.jobs) if (!mostUrgent || entry[1].priority < mostUrgent[1].priority) mostUrgent = entry;
      if (!mostUrgent) break;
      const [key, job] = mostUrgent;
      for (;;) {
        const result = job.steps.next();
        stepsTaken++;
        if (result.done) {
          this.jobs.delete(key);
          break;
        }
        if (this.now() >= deadline) return stepsTaken;
      }
      if (this.now() >= deadline) return stepsTaken;
    }
    return stepsTaken;
  }
}
