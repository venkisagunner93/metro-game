import { describe, expect, it } from 'vitest';
import { createCitizen } from '../../engines/citizen/citizen';
import { People } from './people';
import { ageText, personView, signedText } from './person-view';

describe('the starting people', () => {
  it('are ten valid citizens with different ids, Maya and Omar first', () => {
    const people = new People();
    expect(people.count).toBe(10);
    expect(new Set(people.citizens.map((citizen) => citizen.id)).size).toBe(10);
    expect(people.citizens.slice(0, 2).map((citizen) => citizen.name)).toEqual(['Maya', 'Omar']);
    for (const citizen of people.citizens) expect(() => createCitizen(citizen)).not.toThrow();
  });

  it('start with no home, since nothing is built, and no job', () => {
    for (const citizen of new People().citizens) {
      expect(citizen.address).toBeNull();
      expect(citizen.job).toBeNull();
      expect(citizen.experience).toEqual({});
    }
  });

  it('come back as they started on reset', () => {
    const people = new People();
    const maya = people.find('citizen-1');
    if (!maya) throw new Error('expected Maya');
    maya.health = 10;
    people.reset();
    expect(people.find('citizen-1')?.health).toBe(80);
    expect(people.count).toBe(10);
  });
});

describe('what the panel shows for a person', () => {
  const maya = new People().find('citizen-1');
  if (!maya) throw new Error('expected Maya');

  it('names, age, status and facts in plain words', () => {
    const view = personView(maya);
    expect(view).toMatchObject({ id: 'citizen-1', name: 'Maya', age: '14 years', status: 'Looking for work', statusKey: 'lookingForWork' });
    expect(view.facts).toEqual([
      { label: 'Education', value: 'Middle school' },
      { label: 'Home', value: 'No home' },
      { label: 'Job', value: 'None' },
      { label: 'Wealth', value: '$0' },
      { label: 'Health', value: '80' },
      { label: 'Experience', value: 'None' },
    ]);
  });

  it('the five traits with their percentages', () => {
    expect(personView(maya).traits).toEqual([
      { label: 'Drive', mix: 'content 10 · measured 20 · risk taker 70' },
      { label: 'Money habit', mix: 'stingy 5 · balanced 25 · lavish 70' },
      { label: 'Lifestyle', mix: 'lazy 10 · social 60 · party-animal 30' },
      { label: 'Politics', mix: 'left 60 · center 30 · right 10' },
      { label: 'Temperament', mix: 'calm 20 · anxious 15 · hot-headed 65' },
    ]);
  });

  it('both desires, with the reason trait by trait', () => {
    const [study, work] = personView(maya).desires;
    expect(study).toEqual({
      label: 'Study',
      value: '−27.5',
      isPositive: false,
      reasons: [
        'Drive −60: measured helps (20); content, risk taker hurt (80)',
        'Money habit −40: stingy, balanced help (30); lavish hurts (70)',
        'Lifestyle +20: social helps (60); lazy, party-animal hurt (40)',
        'Temperament −30: calm, anxious help (35); hot-headed hurts (65)',
      ],
    });
    expect(work).toMatchObject({ label: 'Work', value: '+42.5', isPositive: true });
    expect(work?.reasons[1]).toBe('Money habit +100: stingy, balanced, lavish help (100)');
  });

  it('follows the citizen as it changes: nothing is remembered', () => {
    const changing = createCitizen(maya);
    expect(personView(changing).desires[0]?.value).toBe('−27.5');
    changing.traits = { ...changing.traits, temperament: { calm: 85, anxious: 15, hotHeaded: 0 } };
    changing.health = 55;
    changing.ageMonths = 171;
    changing.address = { districtId: 'old-town', buildingId: 'building-1' };
    const view = personView(changing);
    expect(view.desires[0]?.value).toBe('+5');
    expect(view.age).toBe('14 years, 3 months');
    expect(view.facts[1]).toEqual({ label: 'Home', value: 'building-1, old-town' });
    expect(view.facts[4]).toEqual({ label: 'Health', value: '55' });
  });

  it('writes ages and signed numbers plainly', () => {
    expect(ageText(0)).toBe('0 years');
    expect(ageText(12)).toBe('1 year');
    expect(ageText(13)).toBe('1 year, 1 month');
    expect(signedText(0)).toBe('0');
    expect(signedText(37.5)).toBe('+37.5');
    expect(signedText(-100)).toBe('−100');
  });
});
