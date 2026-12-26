import { describe, expect, it } from 'vitest';
import { createCitizen, EDUCATION_LEVELS } from '../../../../src/engines/citizen/citizen';
import { desiresOf } from '../../../../src/engines/citizen/desires';
import { statusFrom } from '../../../../src/engines/citizen/status';
import { Citizens, PLACEHOLDER_ADDRESS } from '../../../../src/game/citizens/citizens';
import { ageText, citizenView, moneyText, signedText } from '../../../../src/game/citizens/citizen-view';

describe('the starting citizens', () => {
  it('are ten valid citizens with different ids, Maya and Omar first', () => {
    const citizens = new Citizens();
    expect(citizens.count).toBe(10);
    expect(new Set(citizens.all.map((citizen) => citizen.id)).size).toBe(10);
    expect(citizens.all.slice(0, 2).map((citizen) => citizen.name)).toEqual(['Maya', 'Omar']);
    for (const citizen of citizens.all) expect(() => createCitizen(citizen)).not.toThrow();
  });

  it('start with the placeholder address, no job and no experience', () => {
    for (const citizen of new Citizens().all) {
      expect(citizen.address).toEqual(PLACEHOLDER_ADDRESS);
      expect(citizen.job).toBeNull();
      expect(citizen.experience).toEqual({});
    }
  });

  it('Maya and Omar are 14, with middle school finished, wealth 0 and health 80', () => {
    for (const id of ['citizen-1', 'citizen-2']) {
      expect(new Citizens().find(id)).toMatchObject({ ageMonths: 168, education: 'middle', wealth: 0, health: 80 });
    }
  });

  it('have the status their desires give, or working if they have a job', () => {
    for (const citizen of new Citizens().all) {
      const finishedMiddleSchool = EDUCATION_LEVELS.indexOf(citizen.education) >= EDUCATION_LEVELS.indexOf('middle');
      const expected = citizen.job ? 'working' : statusFrom(desiresOf(citizen.traits), finishedMiddleSchool);
      expect(citizen.status, citizen.name).toBe(expected);
    }
  });

  it('are copied for saving, and come back from a save', () => {
    const citizens = new Citizens();
    citizens.live(3);
    const saved = citizens.snapshot();
    expect(saved.monthsLived).toBe(3);
    expect(saved.citizens).toEqual(citizens.all);
    expect(saved.citizens[0]).not.toBe(citizens.all[0]);
    expect(saved.lastMonth).toHaveLength(10);

    const restored = new Citizens();
    restored.restore(JSON.parse(JSON.stringify(saved)));
    expect(restored.snapshot()).toEqual(saved);
    // Living on from a save is the same as never having stopped.
    restored.live(5);
    citizens.live(5);
    expect(restored.snapshot()).toEqual(citizens.snapshot());
  });

  it('come back from a city saved before time passed, with the placeholder address where there was none', () => {
    const [maya, omar] = new Citizens().all;
    if (!maya || !omar) throw new Error('expected Maya and Omar');
    const elsewhere = { districtId: 'old-town', buildingId: 'building-1' };
    const citizens = new Citizens();
    citizens.live(2);
    citizens.restore([{ ...maya, address: null, health: 55 }, { ...omar, address: elsewhere }]);
    expect(citizens.monthsLived).toBe(0);
    expect(citizens.lastMonthOf('citizen-1')).toBeUndefined();
    expect(citizens.all).toEqual([{ ...maya, address: PLACEHOLDER_ADDRESS, health: 55 }, { ...omar, address: elsewhere }]);
  });

  it('refuse a save that is not valid, and stay as they were', () => {
    const citizens = new Citizens();
    citizens.live(1);
    const before = citizens.snapshot();
    const [maya] = before.citizens;
    if (!maya) throw new Error('expected Maya');
    expect(() => { citizens.restore([{ ...maya, health: 400 }]); }).toThrow(/^health:/);
    expect(() => { citizens.restore({ ...before, monthsLived: -1 }); }).toThrow(/^monthsLived:/);
    expect(() => { citizens.restore({ ...before, lastMonth: [{ citizenId: 'citizen-1' }] }); }).toThrow(/^lastMonth\.income:/);
    expect(() => { citizens.restore('nonsense'); }).toThrow();
    expect(citizens.snapshot()).toEqual(before);
  });

  it('live month by month, with last month\u2019s money kept beside them', () => {
    const citizens = new Citizens();
    expect(citizens.lastMonthOf('citizen-1')).toBeUndefined();
    citizens.live(12);
    expect(citizens.monthsLived).toBe(12);
    expect(citizens.find('citizen-1')).toMatchObject({ name: 'Maya', ageMonths: 180, wealth: 504 });
    expect(citizens.lastMonthOf('citizen-1')).toMatchObject({ income: 2000, extras: 258, wealthChange: 42 });
    citizens.live(108);
    expect(citizens.find('citizen-1')).toMatchObject({ wealth: 5040 });
    expect(citizens.find('citizen-2')).toMatchObject({ name: 'Omar', wealth: 4464, education: 'university' });
  });

  it('come back as they started on reset', () => {
    const citizens = new Citizens();
    citizens.live(24);
    citizens.reset();
    expect(citizens.snapshot()).toEqual(new Citizens().snapshot());
    expect(citizens.monthsLived).toBe(0);
    expect(citizens.lastMonthOf('citizen-1')).toBeUndefined();
  });
});

describe('what the Citizens page shows for a citizen', () => {
  const maya = new Citizens().find('citizen-1');
  if (!maya) throw new Error('expected Maya');

  it('name, age, status and facts in plain words', () => {
    const view = citizenView(maya);
    expect(view).toMatchObject({ id: 'citizen-1', name: 'Maya', age: '14 years', status: 'Looking for work', statusKey: 'lookingForWork' });
    expect(view.facts).toEqual([
      { label: 'Address', value: 'Placeholder' },
      { label: 'Profession', value: 'None' },
      { label: 'Education', value: 'Middle school' },
      { label: 'Experience', value: 'None' },
      { label: 'Wealth', value: '$0' },
      { label: 'Health', value: '80 of 100' },
    ]);
    expect(view.lastMonth).toEqual([]);
  });

  it('their work and last month\u2019s money once time has passed', () => {
    const citizens = new Citizens();
    citizens.live(12);
    const later = citizens.find('citizen-1');
    if (!later) throw new Error('expected Maya');
    const view = citizenView(later, citizens.lastMonthOf('citizen-1'));
    expect(view).toMatchObject({ age: '15 years', status: 'Working' });
    // Health is 79.76, shown rounded.
    expect(view.facts.map((fact) => fact.value)).toEqual(['Placeholder', 'General work', 'Middle school', 'General work, 12 months', '$504', '80 of 100']);
    expect(view.lastMonth).toEqual([
      { label: 'Income', value: '$2,000' },
      { label: 'Tax', value: '−$200' },
      { label: 'Food', value: '−$600' },
      { label: 'Rent', value: '−$900' },
      { label: 'Extras', value: '−$258' },
      { label: 'Added to wealth', value: '$42' },
    ]);
  });

  it('the five traits, each as three shares', () => {
    const traits = citizenView(maya).traits;
    expect(traits.map((trait) => trait.label)).toEqual(['Drive', 'Money habit', 'Lifestyle', 'Politics', 'Temperament']);
    expect(traits[0]?.settings).toEqual([
      { label: 'content', percentage: 10, text: '10%' },
      { label: 'measured', percentage: 20, text: '20%' },
      { label: 'risk taker', percentage: 70, text: '70%' },
    ]);
    expect(traits[2]?.settings.map((setting) => setting.label)).toEqual(['lazy', 'social', 'party-animal']);
    expect(traits[4]?.settings.map((setting) => setting.label)).toEqual(['calm', 'anxious', 'hot-headed']);
  });

  it('both desires as plain numbers', () => {
    expect(citizenView(maya).desires).toEqual([
      { label: 'Desire to study', value: '−27.5' },
      { label: 'Desire to work', value: '+42.5' },
    ]);
  });

  it('follows the citizen as it changes: nothing is remembered', () => {
    const changing = createCitizen(maya);
    expect(citizenView(changing).desires[0]?.value).toBe('−27.5');
    changing.traits = { ...changing.traits, temperament: { calm: 85, anxious: 15, hotHeaded: 0 } };
    changing.health = 55;
    changing.ageMonths = 171;
    changing.address = { districtId: 'old-town', buildingId: 'building-1' };
    const view = citizenView(changing);
    expect(view.desires[0]?.value).toBe('+5');
    expect(view.age).toBe('14 years, 3 months');
    expect(view.facts[0]).toEqual({ label: 'Address', value: 'building-1, old-town' });
    expect(view.facts[5]).toEqual({ label: 'Health', value: '55 of 100' });
  });

  it('writes ages, signed numbers and money plainly', () => {
    expect(ageText(0)).toBe('0 years');
    expect(ageText(12)).toBe('1 year');
    expect(ageText(13)).toBe('1 year, 1 month');
    expect(signedText(0)).toBe('0');
    expect(signedText(37.5)).toBe('+37.5');
    expect(signedText(-100)).toBe('−100');
    expect(moneyText(1234.5)).toBe('$1,234.50');
    expect(moneyText(-0)).toBe('$0');
    expect(moneyText(-900)).toBe('−$900');
  });
});
