/* The city's people, stored compactly: one slot per person in a few flat arrays, so a quarter of a
   million of them stay cheap to keep and to walk through. A person is their slot number. */

/** Where a person works. 'none' is no job. */
export const JOBS = ['none', 'water', 'care', 'safety', 'food', 'factory'] as const;
export type Job = (typeof JOBS)[number];

const STARTING_ROOM = 256;

export class Citizens {
  private healthOf = new Uint8Array(STARTING_ROOM);
  private moneyOf = new Int32Array(STARTING_ROOM);
  private jobOf = new Uint8Array(STARTING_ROOM);
  private size = 0;

  get count(): number {
    return this.size;
  }

  health(person: number): number {
    return this.healthOf[person] ?? 0;
  }

  money(person: number): number {
    return this.moneyOf[person] ?? 0;
  }

  job(person: number): Job {
    return JOBS[this.jobOf[person] ?? 0] ?? 'none';
  }

  setHealth(person: number, health: number): void {
    this.healthOf[person] = Math.max(0, Math.min(100, Math.round(health)));
  }

  setMoney(person: number, money: number): void {
    this.moneyOf[person] = Math.max(0, Math.round(money));
  }

  setJob(person: number, job: Job): void {
    this.jobOf[person] = JOBS.indexOf(job);
  }

  /** A newcomer; returns their slot. */
  add(health: number, money: number): number {
    if (this.size === this.healthOf.length) this.grow();
    const person = this.size++;
    this.setHealth(person, health);
    this.setMoney(person, money);
    this.jobOf[person] = 0;
    return person;
  }

  /** A person leaves. The last person takes their slot, so slots stay packed. */
  remove(person: number): void {
    const last = this.size - 1;
    if (person < 0 || person > last) return;
    this.healthOf[person] = this.healthOf[last] ?? 0;
    this.moneyOf[person] = this.moneyOf[last] ?? 0;
    this.jobOf[person] = this.jobOf[last] ?? 0;
    this.size = last;
  }

  private grow(): void {
    const room = this.healthOf.length * 2;
    const health = new Uint8Array(room);
    const money = new Int32Array(room);
    const job = new Uint8Array(room);
    health.set(this.healthOf);
    money.set(this.moneyOf);
    job.set(this.jobOf);
    this.healthOf = health;
    this.moneyOf = money;
    this.jobOf = job;
  }
}
