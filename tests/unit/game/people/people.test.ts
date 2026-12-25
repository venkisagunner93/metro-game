import { describe, expect, it } from 'vitest';
import { createCitizen } from '../../../../src/engines/citizen/citizen';
import { People } from '../../../../src/game/people/people';
import { ageText, personView, signedText } from '../../../../src/game/people/person-view';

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

  it('are copied for saving, and come back from a save', () => {
    const people = new People();
    const saved = people.snapshot();
    expect(saved).toEqual(people.citizens);
    expect(saved[0]).not.toBe(people.citizens[0]);
    const first = saved[0];
    if (!first) throw new Error('expected a citizen');
    first.health = 12;
    people.restore(saved);
    expect(people.find('citizen-1')?.health).toBe(12);
    expect(() => { people.restore([{ ...first, health: 400 }]); }).toThrow(/^health:/);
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

describe('what the People page shows for a person', () => {
  const maya = new People().find('citizen-1');
  if (!maya) throw new Error('expected Maya');

  it('name, age, status and facts in plain words', () => {
    const view = personView(maya);
    expect(view).toMatchObject({ id: 'citizen-1', name: 'Maya', age: '14 years', status: 'Looking for work', statusKey: 'lookingForWork' });
    expect(view.facts).toEqual([
      { label: 'Education', value: 'Middle school' },
      { label: 'Home', value: 'No home' },
      { label: 'Job', value: 'None' },
      { label: 'Wealth', value: '$0' },
      { label: 'Health', value: '80 of 100' },
      { label: 'Experience', value: 'None' },
    ]);
  });

  it('the five traits, each as three shares', () => {
    const traits = personView(maya).traits;
    expect(traits.map((trait) => trait.label)).toEqual(['Drive', 'Money habit', 'Lifestyle', 'Politics', 'Temperament']);
    expect(traits[0]?.settings).toEqual([
      { label: 'content', percentage: 10, text: '10%' },
      { label: 'measured', percentage: 20, text: '20%' },
      { label: 'risk taker', percentage: 70, text: '70%' },
    ]);
    expect(traits[2]?.settings.map((setting) => setting.label)).toEqual(['lazy', 'social', 'party-animal']);
    expect(traits[4]?.settings.map((setting) => setting.label)).toEqual(['calm', 'anxious', 'hot-headed']);
  });

  it('both desires, with where they sit on the scale and the reason trait by trait', () => {
    const [study, work] = personView(maya).desires;
    expect(study).toMatchObject({ label: 'Study', value: '−27.5', sign: 'negative', position: 36.25 });
    expect(study?.reasons).toEqual([
      { trait: 'Drive', helps: 'measured', helpsTotal: '20', hurts: 'content, risk taker', hurtsTotal: '80', score: '−60', sign: 'negative' },
      { trait: 'Money habit', helps: 'stingy, balanced', helpsTotal: '30', hurts: 'lavish', hurtsTotal: '70', score: '−40', sign: 'negative' },
      { trait: 'Lifestyle', helps: 'social', helpsTotal: '60', hurts: 'lazy, party-animal', hurtsTotal: '40', score: '+20', sign: 'positive' },
      { trait: 'Temperament', helps: 'calm, anxious', helpsTotal: '35', hurts: 'hot-headed', hurtsTotal: '65', score: '−30', sign: 'negative' },
    ]);
    expect(work).toMatchObject({ label: 'Work', value: '+42.5', sign: 'positive', position: 71.25 });
    expect(work?.reasons[1]).toEqual({ trait: 'Money habit', helps: 'stingy, balanced, lavish', helpsTotal: '100', hurts: '', hurtsTotal: '0', score: '+100', sign: 'positive' });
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
    expect(view.facts[4]).toEqual({ label: 'Health', value: '55 of 100' });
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
