/* Money is counted in whole cents, so it is always exact. Citizens and records hold dollars. */

export function cents(dollarAmount: number): number {
  return Math.round(dollarAmount * 100);
}

export function dollars(centAmount: number): number {
  // Adding 0 turns -0 into plain 0.
  return centAmount / 100 + 0;
}

/** An amount in cents split evenly, to the cent: the first parts take any cents left over. */
export function splitEvenly(amount: number, parts: number): number[] {
  const each = Math.floor(amount / parts);
  const spare = amount - each * parts;
  return Array.from({ length: parts }, (_, position) => each + (position < spare ? 1 : 0));
}
