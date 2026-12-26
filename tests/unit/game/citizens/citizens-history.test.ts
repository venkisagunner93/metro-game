import { describe, expect, it } from 'vitest';
import { linkNumbers } from '../../../../src/game/citizens/citizen-links';
import { Citizens } from '../../../../src/game/citizens/citizens';
import { changesBetween, CitizensHistory } from '../../../../src/game/citizens/citizens-history';
import { citizenLike, MAYA } from '../../engines/citizen/test-citizens';
import { FIVE } from './five-citizens';

describe('the months a page has seen', () => {
  it('have no month or year ago until they have passed', () => {
    const citizens = new Citizens(() => 1);
    citizens.live(24);
    const history = new CitizensHistory();
    expect(history.now).toBeNull();
    history.remember(citizens);
    expect(history.now).toEqual(linkNumbers(citizens.all));
    expect(history.lastMonth).toBeNull();
    const then = linkNumbers(citizens.all);
    for (let month = 1; month <= 12; month++) {
      expect(history.aYearAgo).toBeNull();
      citizens.live(1);
      history.remember(citizens);
      expect(history.lastMonth).not.toBeNull();
    }
    expect(history.aYearAgo).toEqual(then);
    expect(history.now).toEqual(linkNumbers(citizens.all));
  });

  it('are forgotten when another city starts, or the same one starts again', () => {
    const history = new CitizensHistory();
    for (let month = 0; month <= 12; month++) history.remember({ seed: 1, monthsLived: month, all: FIVE });
    expect(history.aYearAgo).not.toBeNull();
    history.remember({ seed: 2, monthsLived: 13, all: FIVE });
    expect([history.aYearAgo, history.lastMonth]).toEqual([null, null]);
    history.remember({ seed: 2, monthsLived: 0, all: [] });
    expect([history.now?.citizens, history.lastMonth]).toEqual([0, null]);
  });

  it('leave the last month out when it passed somewhere else', () => {
    const history = new CitizensHistory();
    history.remember({ seed: 1, monthsLived: 3, all: FIVE });
    history.remember({ seed: 1, monthsLived: 5, all: FIVE });
    expect(history.lastMonth).toBeNull();
  });
});

describe('what changed in a month', () => {
  it('is who was born, moved here and died, which friendships began and ended, and who became a couple', () => {
    const [a, b, c, d, e] = FIVE;
    if (!a || !b || !c || !d || !e) throw new Error('expected five');
    // C has died, D and E are a couple now, A and D fell out, A and E became friends, F was born to D, and G moved here.
    const after = [
      citizenLike(a, { children: [], family: [], friends: ['E'] }),
      citizenLike(b, { children: [], family: [] }),
      citizenLike(d, { friends: [], partner: 'E', children: ['F'], family: ['F'] }),
      citizenLike(e, { friends: ['A'], partner: 'D' }),
      citizenLike(MAYA, { id: 'F', firstName: 'Fay', family: ['D'] }),
      citizenLike(MAYA, { id: 'G', firstName: 'Gus', arrivedMonth: 6 }),
    ];
    expect(changesBetween(FIVE, after)).toEqual({ born: ['Fay Costa'], arrived: ['Gus Costa'], died: ['C Costa'], newFriendships: 1, endedFriendships: 1, newCouples: [['D Costa', 'E Costa']] });
    expect(changesBetween(after, after)).toEqual({ born: [], arrived: [], died: [], newFriendships: 0, endedFriendships: 0, newCouples: [] });
  });
});
