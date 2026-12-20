/* Whether a freeway deck is overhead at a point: the starting city's block-by-block deck, or a
   planned route's. Signals at exits hang from the deck, so they need to know where it is. */

import type { CityMap } from '../map/city-map';
import type { FreewayNetwork } from './freeway-network';

/**
 * Whether a deck is overhead at a point (in blocks: block (c, r) spans c…c+1, r…r+1), at least
 * `margin` in from its edge.
 */
export function isUnderDeck(map: CityMap, freeways: FreewayNetwork, column: number, row: number, margin = 0): boolean {
  const tile = map.tileAt(Math.floor(column), Math.floor(row));
  const deck = tile?.deck;
  if (deck) {
    // An outer lane an exit has taken keeps only its inner half, towards lane 1.
    if (deck.lane === 1 || deck.droppedForExit === null) return true;
    const across = deck.axis === 'x' ? row - Math.floor(row) : column - Math.floor(column);
    return deck.lane === 0 ? across >= 0.5 + margin : across <= 0.5 - margin;
  }
  return freeways.isUnderRouteDeck(column, row, margin);
}
