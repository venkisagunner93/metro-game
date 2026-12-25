import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN } from '../../../../src/config';
import { CityModel } from '../../../../src/model/city/city-model';
import { SeededRandom } from '../../../../src/model/shared/random';
import { isUnderDeck } from '../../../../src/model/freeways/deck-cover';

describe('isUnderDeck', () => {
  const city = new CityModel(new SeededRandom(3));
  city.newCity();
  const routeRow = CITY_ORIGIN + 5.5;
  city.freeways.syncPlans([{ id: 1, points: [[CITY_ORIGIN - 12, routeRow], [CITY_ORIGIN + 40, routeRow]], build: true }]);
  city.freeways.completeRoute(1);
  const under = (column: number, row: number) => isUnderDeck(city.map, city.freeways, column, row);

  it('covers a planned route three blocks wide, and nothing beyond', () => {
    const column = CITY_ORIGIN - 5;
    expect(under(column, routeRow)).toBe(true);
    expect(under(column, routeRow + 1.4)).toBe(true);
    expect(under(column, routeRow - 1.4)).toBe(true);
    expect(under(column, routeRow + 1.6)).toBe(false);
  });

  it('covers less where an exit has taken the outer lane', () => {
    const route = city.freeways.route(1);
    const exit = route?.exits[0];
    if (!route || !exit) throw new Error('the route crosses the boulevard, so it has exits');
    const frame = route.frameAt((exit.dropFrom + exit.dropTo) / 2);
    const at = (offset: number) => under(frame.column + frame.normalColumn * offset, frame.row + frame.normalRow * offset);
    expect(at(exit.side * 0.9)).toBe(true);
    expect(at(exit.side * 1.2)).toBe(false);
  });

  it('covers the starting freeway, and only the inner half of a lane an exit has taken', () => {
    // The starting freeway's lanes are rows +27…+29; its exits leave at the boulevard (columns +12…+14).
    const freewayRow = CITY_ORIGIN + 27;
    expect(under(CITY_ORIGIN + 2.5, freewayRow + 0.2)).toBe(true);
    const tile = city.map.tile(freewayRow * city.map.size + CITY_ORIGIN + 13);
    expect(tile.deck?.droppedForExit).not.toBeNull();
    expect(under(CITY_ORIGIN + 13.5, freewayRow + 0.2)).toBe(false);
    expect(under(CITY_ORIGIN + 13.5, freewayRow + 0.8)).toBe(true);
    expect(under(CITY_ORIGIN + 13.5, CITY_ORIGIN + 31.5)).toBe(false);
  });
});
