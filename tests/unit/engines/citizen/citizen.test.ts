import { describe, expect, it } from 'vitest';
import { createCitizen, loadCitizens, saveCitizens, type Citizen } from '../../../../src/engines/citizen/citizen';
import { desiresOf } from '../../../../src/engines/citizen/desires';

const MAYA: Citizen = {
  id: 'citizen-1',
  firstName: 'Maya',
  lastName: 'Costa',
  birthLastName: 'Costa',
  sex: 'female',
  ageMonths: 14 * 12,
  arrivedMonth: null,
  address: { districtId: 'old-town', buildingId: 'building-1' },
  traits: {
    drive: { content: 10, measured: 20, riskTaker: 70 },
    moneyHabit: { stingy: 5, balanced: 25, lavish: 70 },
    lifestyle: { lazy: 10, social: 60, partyAnimal: 30 },
    politics: { left: 60, center: 30, right: 10 },
    temperament: { calm: 20, anxious: 15, hotHeaded: 65 },
  },
  birthTraits: {
    drive: { content: 10, measured: 20, riskTaker: 70 },
    moneyHabit: { stingy: 5, balanced: 25, lavish: 70 },
    lifestyle: { lazy: 10, social: 60, partyAnimal: 30 },
    politics: { left: 60, center: 30, right: 10 },
    temperament: { calm: 20, anxious: 15, hotHeaded: 65 },
  },
  education: 'middle',
  status: 'lookingForWork',
  job: null,
  experience: {},
  wealth: 0,
  health: 80,
  friends: [],
  partner: null,
  children: [],
  siblings: [],
  family: [],
};

const OMAR: Citizen = {
  id: 'citizen-2',
  firstName: 'Omar',
  lastName: 'Haddad',
  birthLastName: 'Haddad',
  sex: 'male',
  ageMonths: 14 * 12,
  arrivedMonth: null,
  address: { districtId: 'riverside', buildingId: 'building-2' },
  traits: {
    drive: { content: 70, measured: 25, riskTaker: 5 },
    moneyHabit: { stingy: 60, balanced: 35, lavish: 5 },
    lifestyle: { lazy: 30, social: 60, partyAnimal: 10 },
    politics: { left: 10, center: 85, right: 5 },
    temperament: { calm: 50, anxious: 45, hotHeaded: 5 },
  },
  birthTraits: {
    drive: { content: 70, measured: 25, riskTaker: 5 },
    moneyHabit: { stingy: 60, balanced: 35, lavish: 5 },
    lifestyle: { lazy: 30, social: 60, partyAnimal: 10 },
    politics: { left: 10, center: 85, right: 5 },
    temperament: { calm: 50, anxious: 45, hotHeaded: 5 },
  },
  education: 'middle',
  status: 'studying',
  job: null,
  experience: {},
  wealth: 0,
  health: 80,
  friends: [],
  partner: null,
  children: [],
  siblings: [],
  family: [],
};

/** Maya with some attributes swapped, typed loosely so that bad data can be tried. */
function mayaWith(changes: Record<string, unknown>): Citizen {
  return { ...MAYA, ...changes };
}

describe('creating a citizen', () => {
  it('creates Maya and Omar as given', () => {
    expect(createCitizen(MAYA)).toEqual(MAYA);
    expect(createCitizen(OMAR)).toEqual(OMAR);
  });

  it('gives the citizen its own copy of the data', () => {
    const maya = createCitizen(MAYA);
    maya.traits = { ...maya.traits, drive: { content: 100, measured: 0, riskTaker: 0 } };
    maya.experience.farming = 3;
    expect(MAYA.traits.drive.content).toBe(10);
    expect(MAYA.experience).toEqual({});
    expect(createCitizen(MAYA).traits).not.toBe(MAYA.traits);
  });

  it('allows a citizen with no address', () => {
    expect(createCitizen(mayaWith({ address: null })).address).toBeNull();
  });

  it('allows a working citizen with a job, wealth below 0, and experience', () => {
    const working = createCitizen(mayaWith({ status: 'working', job: { roleId: 'clerk', companyId: 'company-1' }, wealth: -250, experience: { clerk: 7 } }));
    expect(working.job).toEqual({ roleId: 'clerk', companyId: 'company-1' });
    expect(working.wealth).toBe(-250);
    expect(working.experience).toEqual({ clerk: 7 });
  });

  it('keeps no desires: they come from the traits each time', () => {
    const maya = createCitizen(MAYA);
    expect(Object.keys(maya)).toEqual([
      'id', 'firstName', 'lastName', 'birthLastName', 'sex', 'ageMonths', 'arrivedMonth', 'address', 'traits', 'birthTraits', 'education', 'status', 'job',
      'experience', 'wealth', 'health', 'friends', 'partner', 'children', 'siblings', 'family',
    ]);
    expect(desiresOf(maya.traits).study.value).toBe(-27.5);
    expect(desiresOf(maya.traits).work.value).toBe(42.5);
  });
});

describe('saving and loading', () => {
  it('Maya and Omar survive a save and load unchanged', () => {
    const saved = saveCitizens([createCitizen(MAYA), createCitizen(OMAR)]);
    expect(typeof saved).toBe('string');
    expect(loadCitizens(saved)).toEqual([MAYA, OMAR]);
    // And again: saving what was loaded gives the same text.
    expect(saveCitizens(loadCitizens(saved))).toBe(saved);
  });

  it('checks every citizen it loads', () => {
    expect(() => loadCitizens(JSON.stringify([MAYA, { ...OMAR, health: 140 }]))).toThrow(/^health:/);
  });

  it('refuses two citizens with the same id', () => {
    expect(() => loadCitizens(JSON.stringify([MAYA, { ...OMAR, id: MAYA.id }]))).toThrow(/^id: "citizen-1" is used by more than one citizen/);
  });
});

describe('links between citizens', () => {
  const load = (maya: Partial<Citizen>, omar: Partial<Citizen>) => () => loadCitizens(JSON.stringify([{ ...MAYA, ...maya }, { ...OMAR, ...omar }]));

  it('are kept when they go both ways', () => {
    expect(load({ friends: ['citizen-2'] }, { friends: ['citizen-1'] })()[0]?.friends).toEqual(['citizen-2']);
    expect(load({ partner: 'citizen-2' }, { partner: 'citizen-1' })()[1]?.partner).toBe('citizen-1');
    expect(load({ children: ['citizen-2'], family: ['citizen-2'] }, { family: ['citizen-1'] })()[0]?.children).toEqual(['citizen-2']);
  });

  it('are refused when they go one way, or to nobody', () => {
    expect(load({ friends: ['citizen-2'] }, {})).toThrow(/^friends: citizen-1 has citizen-2, but not the other way round/);
    expect(load({ siblings: ['citizen-2'] }, {})).toThrow(/^siblings:/);
    expect(load({ family: ['citizen-2'] }, {})).toThrow(/^family:/);
    expect(load({ partner: 'citizen-2' }, {})).toThrow(/^partner:/);
    expect(load({ children: ['citizen-2'] }, {})).toThrow(/^children:/);
    expect(load({ friends: ['citizen-9'] }, {})).toThrow(/^friends: citizen-1 has "citizen-9", who is not another citizen/);
    expect(load({ partner: 'citizen-1' }, {})).toThrow(/^partner:/);
  });
});

describe('invalid data is rejected, naming the attribute', () => {
  it('a trait that does not sum to 100 (0.01 is allowed)', () => {
    expect(() => createCitizen(mayaWith({ traits: { ...MAYA.traits, drive: { content: 10, measured: 20, riskTaker: 60 } } }))).toThrow(/^traits\.drive: its percentages add up to 90, not 100/);
    expect(() => createCitizen(mayaWith({ traits: { ...MAYA.traits, drive: { content: 10, measured: 20, riskTaker: 69.995 } } }))).not.toThrow();
    expect(() => createCitizen(mayaWith({ traits: { ...MAYA.traits, drive: { content: 10, measured: 20, riskTaker: 69.9 } } }))).toThrow(/^traits\.drive:/);
  });

  it('a negative percentage', () => {
    expect(() => createCitizen(mayaWith({ traits: { ...MAYA.traits, politics: { left: -10, center: 60, right: 50 } } }))).toThrow(/^traits\.politics: left is -10, and a percentage cannot be negative/);
  });

  it('a missing trait', () => {
    const { temperament, ...fourTraits } = MAYA.traits;
    expect(temperament).toBeDefined();
    expect(() => createCitizen(mayaWith({ traits: fourTraits }))).toThrow(/^traits\.temperament:/);
  });

  it('health outside 0 to 100', () => {
    expect(() => createCitizen(mayaWith({ health: 101 }))).toThrow(/^health: is 101, and must be from 0 to 100/);
    expect(() => createCitizen(mayaWith({ health: -1 }))).toThrow(/^health:/);
    expect(createCitizen(mayaWith({ health: 0 })).health).toBe(0);
    expect(createCitizen(mayaWith({ health: 100 })).health).toBe(100);
  });

  it('a negative age, or one that is not a whole number', () => {
    expect(() => createCitizen(mayaWith({ ageMonths: -1 }))).toThrow(/^ageMonths: is -1, and must be a whole number, 0 or more/);
    expect(() => createCitizen(mayaWith({ ageMonths: 12.5 }))).toThrow(/^ageMonths:/);
    expect(createCitizen(mayaWith({ ageMonths: 0 })).ageMonths).toBe(0);
    expect(() => createCitizen(mayaWith({ arrivedMonth: -1 }))).toThrow(/^arrivedMonth: is -1/);
    expect(createCitizen(mayaWith({ arrivedMonth: 30 })).arrivedMonth).toBe(30);
  });

  it('a job without the status working', () => {
    expect(() => createCitizen(mayaWith({ job: { roleId: 'clerk', companyId: 'company-1' } }))).toThrow(/^job: is set, but the status is lookingForWork, not working/);
  });

  it('the status working without a job', () => {
    expect(() => createCitizen(mayaWith({ status: 'working' }))).toThrow(/^job: is missing, but the status is working/);
  });

  it('an education or status that is not on the list', () => {
    expect(() => createCitizen(mayaWith({ education: 'college' }))).toThrow(/^education: is "college"/);
    expect(() => createCitizen(mayaWith({ status: 'sleeping' }))).toThrow(/^status: is "sleeping"/);
  });

  it('a missing id or name, a broken address, bad experience, or wealth that is not a number', () => {
    expect(() => createCitizen(mayaWith({ id: '' }))).toThrow(/^id:/);
    for (const attribute of ['firstName', 'lastName', 'birthLastName']) expect(() => createCitizen(mayaWith({ [attribute]: '' }))).toThrow(new RegExp(`^${attribute}:`));
    expect(() => createCitizen(mayaWith({ address: { districtId: 'old-town' } }))).toThrow(/^address\.buildingId:/);
    expect(() => createCitizen(mayaWith({ experience: { clerk: -2 } }))).toThrow(/^experience\.clerk:/);
    expect(() => createCitizen(mayaWith({ wealth: Number.NaN }))).toThrow(/^wealth:/);
  });

  it('a missing sex, broken birth traits, or a list that is not one', () => {
    expect(() => createCitizen(mayaWith({ sex: undefined }))).toThrow(/^sex: is missing, and must be one of female, male/);
    expect(() => createCitizen(mayaWith({ birthTraits: { ...MAYA.traits, drive: { content: 10, measured: 20, riskTaker: 60 } } }))).toThrow(/^birthTraits\.drive:/);
    expect(() => createCitizen(mayaWith({ friends: undefined }))).toThrow(/^friends:/);
    expect(() => createCitizen(mayaWith({ children: ['citizen-2', 'citizen-2'] }))).toThrow(/^children: has "citizen-2" twice/);
    expect(() => createCitizen(mayaWith({ partner: 3 }))).toThrow(/^partner:/);
  });

  it('anything a citizen does not keep, such as desires or a district of its own', () => {
    expect(() => createCitizen(mayaWith({ desires: { study: -27.5, work: 42.5 } }))).toThrow(/^desires: is not something a citizen keeps/);
    expect(() => createCitizen(mayaWith({ districtId: 'old-town' }))).toThrow(/^districtId: is not something a citizen keeps/);
  });
});
