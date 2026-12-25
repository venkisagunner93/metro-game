import { describe, expect, it } from 'vitest';
import { createCitizen, EDUCATION_LEVELS } from '../../../../src/engines/citizen/citizen';
import { desiresOf } from '../../../../src/engines/citizen/desires';
import { statusFrom } from '../../../../src/engines/citizen/status';
import { Citizens } from '../../../../src/game/citizens/citizens';
import { ageText, citizenView, signedText } from '../../../../src/game/citizens/citizen-view';

describe('the starting citizens', () => {
  it('are ten valid citizens with different ids, Maya and Omar first', () => {
    const citizens = new Citizens();
    expect(citizens.count).toBe(10);
    expect(new Set(citizens.all.map((citizen) => citizen.id)).size).toBe(10);
    expect(citizens.all.slice(0, 2).map((citizen) => citizen.name)).toEqual(['Maya', 'Omar']);
    for (const citizen of citizens.all) expect(() => createCitizen(citizen)).not.toThrow();
  });

  it('start with no home, since nothing is built, and no job', () => {
    for (const citizen of new Citizens().all) {
      expect(citizen.address).toBeNull();
      expect(citizen.job).toBeNull();
      expect(citizen.experience).toEqual({});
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
    const saved = citizens.snapshot();
    expect(saved).toEqual(citizens.all);
    expect(saved[0]).not.toBe(citizens.all[0]);
    const first = saved[0];
    if (!first) throw new Error('expected a citizen');
    first.health = 12;
    citizens.restore(saved);
    expect(citizens.find('citizen-1')?.health).toBe(12);
    expect(() => { citizens.restore([{ ...first, health: 400 }]); }).toThrow(/^health:/);
  });

  it('come back as they started on reset', () => {
    const citizens = new Citizens();
    const maya = citizens.find('citizen-1');
    if (!maya) throw new Error('expected Maya');
    maya.health = 10;
    citizens.reset();
    expect(citizens.find('citizen-1')?.health).toBe(80);
    expect(citizens.count).toBe(10);
  });
});

describe('what the Citizens page shows for a citizen', () => {
  const maya = new Citizens().find('citizen-1');
  if (!maya) throw new Error('expected Maya');

  it('name, age, status and facts in plain words', () => {
    const view = citizenView(maya);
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

  it('both desires, with where they sit on the scale and the reason trait by trait', () => {
    const [study, work] = citizenView(maya).desires;
    expect(study).toMatchObject({ label: 'Study', value: '−27.5', sign: 'negative', position: 36.25 });
    expect(study?.reasons).toEqual([
      { trait: 'Drive', helps: 'measured', helpsTotal: '20', helpsShare: 20, hurts: 'content, risk taker', hurtsTotal: '80', score: '−60', sign: 'negative' },
      { trait: 'Money habit', helps: 'stingy, balanced', helpsTotal: '30', helpsShare: 30, hurts: 'lavish', hurtsTotal: '70', score: '−40', sign: 'negative' },
      { trait: 'Lifestyle', helps: 'social', helpsTotal: '60', helpsShare: 60, hurts: 'lazy, party-animal', hurtsTotal: '40', score: '+20', sign: 'positive' },
      { trait: 'Temperament', helps: 'calm, anxious', helpsTotal: '35', helpsShare: 35, hurts: 'hot-headed', hurtsTotal: '65', score: '−30', sign: 'negative' },
    ]);
    expect(work).toMatchObject({ label: 'Work', value: '+42.5', sign: 'positive', position: 71.25 });
    expect(work?.reasons[1]).toEqual({ trait: 'Money habit', helps: 'stingy, balanced, lavish', helpsTotal: '100', helpsShare: 100, hurts: '', hurtsTotal: '0', score: '+100', sign: 'positive' });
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
