import { describe, expect, it } from 'vitest';
import { traitsFrom } from '../../../../src/engines/citizen/traits';
import { linkNumbers } from '../../../../src/game/citizens/citizen-links';
import { biggestSettingOf, changeLines, numberRows, settingNames } from '../../../../src/game/citizens/city-view';
import { citizenLike, MAYA } from '../../engines/citizen/test-citizens';
import { FIVE, FIVE_WITH_A_DOUBLE } from './five-citizens';

describe('the table of numbers', () => {
  it('leaves a year ago empty until it is known', () => {
    expect(numberRows(linkNumbers(FIVE), null).map(({ label, now, aYearAgo, change }) => [label, now, aYearAgo, change])).toEqual([
      ['Citizens', '5', '', ''],
      ['Friend links', '1', '', ''],
      ['Family links', '3', '', ''],
      ['Friends each', '0.4', '', ''],
      ['In the biggest group', '80%', '', ''],
      ['Alone', '1', '', ''],
      ['Steps between two citizens', '1.33', '', ''],
    ]);
  });

  it('shows the change since then, of the numbers as shown', () => {
    const rows = numberRows(linkNumbers(FIVE_WITH_A_DOUBLE), linkNumbers(FIVE));
    expect(rows.map(({ now, aYearAgo, change }) => [now, aYearAgo, change])).toEqual([
      ['5', '5', '0'], ['2', '1', '+1'], ['4', '3', '+1'], ['0.8', '0.4', '+0.4'], ['80%', '80%', '0%'], ['1', '1', '0'], ['1.17', '1.33', '−0.16'],
    ]);
  });
});

describe('last month in words', () => {
  it('names who it was about, and counts the friendships', () => {
    const lines = changeLines({ born: ['Lina', 'Zain'], arrived: ['Hugo'], died: [], newFriendships: 12, endedFriendships: 0, newCouples: [['Maya', 'Omar']] });
    expect(lines.map(({ label, value }) => `${label}: ${value}`)).toEqual(['Births: Lina, Zain', 'Newcomers: Hugo', 'Deaths: None', 'New couples: Maya and Omar', 'New friendships: 12', 'Ended friendships: 0']);
  });
});

describe('a dot\u2019s colour', () => {
  it('goes by the biggest of the trait\u2019s settings, the first when two are equal', () => {
    const mostly = (setting: string) => citizenLike(MAYA, { traits: traitsFrom((_, name) => name === setting ? 3 : 1) });
    expect(settingNames('drive')).toEqual(['Content', 'Measured', 'Risk taker']);
    expect(['content', 'measured', 'riskTaker', 'calm'].map((setting) => biggestSettingOf(mostly(setting), 'drive'))).toEqual([0, 1, 2, 0]);
  });
});
