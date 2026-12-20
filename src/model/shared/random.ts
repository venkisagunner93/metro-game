/* Randomness is injected wherever the model needs it, so tests can replay an exact sequence. */

export interface RandomSource {
  /** A number in [0, 1), like Math.random(). */
  next(): number;
}

/** The browser's own generator: what the game uses. */
export class SystemRandom implements RandomSource {
  next(): number {
    return Math.random();
  }
}

/** A small, fast, repeatable generator (mulberry32): what tests use. */
export class SeededRandom implements RandomSource {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let mixed = this.state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  }
}

/** A value between low and high. */
export function randomBetween(random: RandomSource, low: number, high: number): number {
  return low + random.next() * (high - low);
}

/** One item, chosen evenly. The list must not be empty. */
export function pickOne<Item>(random: RandomSource, items: readonly Item[]): Item {
  const item = items[Math.floor(random.next() * items.length)];
  if (item === undefined) throw new Error('pickOne needs at least one item');
  return item;
}

/** A shuffled copy (Fisher–Yates). */
export function shuffled<Item>(random: RandomSource, items: readonly Item[]): Item[] {
  const copy = items.slice();
  for (let position = copy.length - 1; position > 0; position--) {
    const swapWith = Math.floor(random.next() * (position + 1));
    const held = copy[position] as Item;
    copy[position] = copy[swapWith] as Item;
    copy[swapWith] = held;
  }
  return copy;
}
