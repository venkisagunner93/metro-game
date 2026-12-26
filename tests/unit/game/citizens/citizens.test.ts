import { describe, expect, it } from 'vitest';
import { createCitizen, EDUCATION_LEVELS, type Citizen } from '../../../../src/engines/citizen/citizen';
import { desiresOf } from '../../../../src/engines/citizen/desires';
import names from '../../../../src/engines/citizen/names.json';
import { statusFrom } from '../../../../src/engines/citizen/status';
import { Citizens } from '../../../../src/game/citizens/citizens';
import startingCitizensFile from '../../../../src/game/citizens/starting-citizens.json';
import { educationAt } from '../../../../src/engines/citizen/random-citizen';
import { ageText, citizenView, isNamed, moneyText, signedText } from '../../../../src/game/citizens/citizen-view';
import { oneName } from './one-name';

describe('the starting citizens', () => {
  it('are 200 valid citizens with different ids, Maya and Omar first', () => {
    const citizens = new Citizens();
    expect(citizens.count).toBe(200);
    expect(new Set(citizens.all.map((citizen) => citizen.id)).size).toBe(200);
    expect(citizens.all.slice(0, 2).map((citizen) => citizen.firstName)).toEqual(['Maya', 'Omar']);
    for (const citizen of citizens.all) expect(() => createCitizen(citizen)).not.toThrow();
  });

  it('are the same for the same seed, and different for another', () => {
    expect(new Citizens(() => 5).snapshot()).toEqual(new Citizens(() => 5).snapshot());
    expect(new Citizens(() => 5).snapshot().citizens).not.toEqual(new Citizens(() => 6).snapshot().citizens);
  });

  it('the 190 made from the seed are 0 to 70, with the schooling of their age, health 80 and wealth 0', () => {
    const made = new Citizens(() => 5).all.slice(10);
    expect(made).toHaveLength(190);
    for (const citizen of made) {
      expect(citizen).toMatchObject({ health: 80, wealth: 0, birthTraits: citizen.traits, education: educationAt(citizen.ageMonths, citizen.traits) });
      expect(citizen.ageMonths).toBeLessThanOrEqual(70 * 12);
      if (citizen.ageMonths < 11 * 12) expect(citizen).toMatchObject({ education: 'none', status: 'studying' });
    }
    const [maya, omar] = new Citizens().all;
    if (!maya || !omar) throw new Error('expected Maya and Omar');
    expect(educationAt(40 * 12, maya.traits)).toBe('middle');
    expect(educationAt(20 * 12, omar.traits)).toBe('high');
    expect(educationAt(40 * 12, omar.traits)).toBe('university');
  });

  it('start each with their own home, no job, no experience and no links', () => {
    const { all } = new Citizens();
    expect(new Set(all.map((citizen) => citizen.address?.buildingId)).size).toBe(200);
    for (const citizen of all) {
      expect(citizen).toMatchObject({ friends: [], partner: null, children: [], siblings: [], family: [] });
      expect(citizen.job).toBeNull();
      expect(citizen.experience).toEqual({});
    }
  });

  it('Maya is female and Omar male, both 14, with middle school finished, wealth 0 and health 80', () => {
    for (const id of ['citizen-1', 'citizen-2']) {
      expect(new Citizens().find(id)).toMatchObject({ ageMonths: 168, education: 'middle', wealth: 0, health: 80 });
    }
    expect(new Citizens().find('citizen-1')?.sex).toBe('female');
    expect(new Citizens().find('citizen-2')?.sex).toBe('male');
  });

  it('have the status their desires give, or working if they have a job, or retired from 60', () => {
    for (const citizen of new Citizens(() => 5).all) {
      const finishedMiddleSchool = EDUCATION_LEVELS.indexOf(citizen.education) >= EDUCATION_LEVELS.indexOf('middle');
      const desires = desiresOf(citizen.traits);
      const afterUniversity = desires.work.value > 0 ? 'lookingForWork' : 'idle';
      const withoutJob = citizen.education === 'university' ? afterUniversity : statusFrom(desires, finishedMiddleSchool);
      const expected = citizen.job ? 'working' : withoutJob;
      expect(citizen.status, citizen.id).toBe(citizen.ageMonths >= 60 * 12 ? 'retired' : expected);
    }
  });

  it('are copied for saving, and come back from a save', () => {
    const citizens = new Citizens(() => 1);
    citizens.live(2);
    const alive = citizens.count;
    citizens.live(1);
    const saved = citizens.snapshot();
    expect(saved.monthsLived).toBe(3);
    expect(saved.citizens).toEqual(citizens.all);
    expect(saved.citizens[0]).not.toBe(citizens.all[0]);
    expect(saved.lastMonth).toHaveLength(alive);
    expect(saved.lastYear).toHaveLength(3);

    const restored = new Citizens();
    restored.restore(JSON.parse(JSON.stringify(saved)));
    expect(restored.snapshot()).toEqual(saved);
    // Living on from a save is the same as never having stopped.
    restored.live(5);
    citizens.live(5);
    expect(restored.snapshot()).toEqual(citizens.snapshot());
  });

  describe('from a city saved before there were families', () => {
    const shared = { districtId: 'placeholder', buildingId: 'placeholder' };
    const elsewhere = { districtId: 'old-town', buildingId: 'building-1' };
    const [maya, omar, ...others] = startingCitizensFile;
    if (!maya || !omar) throw new Error('expected Maya and Omar');
    const { name: firstName, ...mayasLife } = maya;
    const money = { citizenId: 'citizen-1', income: 2000, tax: 200, food: 600, rent: 900, extras: 258, unpaid: 0, wealthChange: 42 };
    const saved = {
      monthsLived: 12,
      citizens: [{ ...maya, ageMonths: 180, wealth: 504, address: shared }, { ...omar, address: elsewhere }, ...others.map((citizen) => ({ ...citizen, address: shared }))],
      lastMonth: [money],
    };

    it('its ten keep their lives and gain what was missing, and 190 join them', () => {
      const citizens = new Citizens();
      citizens.live(2);
      citizens.restore(saved);
      expect(citizens.monthsLived).toBe(12);
      expect(citizens.count).toBe(200);
      expect(citizens.birthsLastYear + citizens.deathsLastYear).toBe(0);
      const lastName = citizens.find('citizen-1')?.lastName;
      expect(names.last).toContain(lastName);
      expect(citizens.find('citizen-1')).toEqual({
        ...mayasLife, firstName, lastName, birthLastName: lastName, ageMonths: 180, wealth: 504, address: { districtId: 'placeholder', buildingId: 'home-1' },
        sex: 'female', birthTraits: maya.traits, arrivedMonth: null, friends: [], partner: null, children: [], siblings: [], family: [],
      });
      expect(citizens.find('citizen-2')).toMatchObject({ firstName: 'Omar', sex: 'male', address: elsewhere });
      expect(new Set(citizens.all.map((citizen) => citizen.address?.buildingId)).size).toBe(200);
      expect(citizens.lastMonthOf('citizen-1')).toEqual({ ...money, childCosts: 0, toParents: 0, fromChildren: 0, fromPartner: 0, inherited: 0 });
      expect(() => { citizens.live(12); }).not.toThrow();
    });

    it('becomes the same city every time it is read', () => {
      const [one, two] = [new Citizens(), new Citizens()];
      one.restore(saved);
      two.restore(structuredClone(saved));
      expect(one.snapshot()).toEqual(two.snapshot());
    });

    it('works for the oldest saves too: a plain list, and nobody with an address', () => {
      const citizens = new Citizens();
      citizens.restore(startingCitizensFile.map((citizen) => ({ ...citizen, address: null })));
      expect(citizens.monthsLived).toBe(0);
      expect(citizens.count).toBe(200);
      expect(citizens.find('citizen-1')?.address).toEqual({ districtId: 'placeholder', buildingId: 'home-1' });
    });
  });

  it('fill in an older birth record with what is still known', () => {
    const start = new Citizens(() => 1).snapshot();
    const [maya, omar] = start.citizens;
    if (!maya || !omar) throw new Error('expected Maya and Omar');
    // As it was: only parent ids, and just one name each. Omar was born to Maya and to someone who has died since.
    const saved = {
      ...start,
      citizens: [{ ...maya, children: [omar.id], family: [omar.id] }, { ...omar, family: [maya.id] }, ...start.citizens.slice(2)]
        .map(oneName),
      births: { [omar.id]: [maya.id, 'citizen-900'] },
    };
    const restored = new Citizens();
    restored.restore(saved);
    const { births } = restored.snapshot();
    expect(Object.keys(births)).toHaveLength(201);
    expect(births[maya.id]).toMatchObject({ firstName: 'Maya', sex: 'female', parents: [] });
    const fathersName = births['citizen-900']?.lastName;
    expect(names.last).toContain(fathersName);
    expect(births[omar.id]).toEqual({ firstName: 'Omar', lastName: fathersName, birthLastName: fathersName, sex: 'male', parents: [maya.id, 'citizen-900'] });
    expect(births['citizen-900']).toEqual({ firstName: null, lastName: fathersName, birthLastName: fathersName, sex: 'male', parents: [] });
    // Nothing is lost by saving it again.
    const again = new Citizens();
    again.restore(JSON.parse(JSON.stringify(restored.snapshot())));
    expect(again.snapshot()).toEqual(restored.snapshot());
  });

  it('refuse a save that is not valid, and stay as they were', () => {
    const citizens = new Citizens();
    citizens.live(1);
    const before = citizens.snapshot();
    const [maya] = before.citizens;
    if (!maya) throw new Error('expected Maya');
    expect(() => { citizens.restore({ ...before, citizens: [{ ...maya, friends: [], health: 400 }] }); }).toThrow(/^health:/);
    expect(() => { citizens.restore({ ...before, seed: 'x' }); }).toThrow(/^seed:/);
    expect(() => { citizens.restore({ ...before, births: { 'citizen-9': 'maya' } }); }).toThrow(/^births\.citizen-9:/);
    expect(() => { citizens.restore({ ...before, lastYear: [{ births: 1 }] }); }).toThrow(/^deaths:/);
    expect(() => { citizens.restore({ ...before, wealthWithoutHeir: null }); }).toThrow(/^wealthWithoutHeir:/);
    expect(() => { citizens.restore({ ...before, monthsLived: -1 }); }).toThrow(/^monthsLived:/);
    expect(() => { citizens.restore({ ...before, lastMonth: [{ citizenId: 'citizen-1' }] }); }).toThrow(/^lastMonth\.income:/);
    expect(() => { citizens.restore('nonsense'); }).toThrow();
    expect(citizens.snapshot()).toEqual(before);
  });

  it('live month by month, with last month\u2019s money kept beside them', () => {
    const citizens = new Citizens();
    expect(citizens.lastMonthOf('citizen-1')).toBeUndefined();
    citizens.live(1);
    expect(citizens.find('citizen-1')).toMatchObject({ firstName: 'Maya', ageMonths: 169, wealth: 42 });
    expect(citizens.lastMonthOf('citizen-1')).toMatchObject({ income: 2000, extras: 258, wealthChange: 42 });
    citizens.live(11);
    expect(citizens.monthsLived).toBe(12);
    expect(citizens.find('citizen-1')).toMatchObject({ ageMonths: 180, experience: { 'general work': 12 } });
  });

  it('from a save before there were newcomers have always been here', () => {
    const citizens = new Citizens(() => 1);
    citizens.live(3);
    const saved = citizens.snapshot();
    const older = {
      ...saved,
      citizens: saved.citizens.map((citizen) => Object.fromEntries(Object.entries(citizen).filter(([attribute]) => attribute !== 'arrivedMonth'))),
      lastYear: saved.lastYear.map(({ births, deaths }) => ({ births, deaths })),
    };
    const restored = new Citizens();
    restored.restore(older);
    expect(restored.all.every(({ arrivedMonth }) => arrivedMonth === null)).toBe(true);
    expect(restored.count).toBe(citizens.count);
    expect(restored.newcomersLastYear).toBe(0);
  });

  it('count the births, newcomers and deaths of the last twelve months only', () => {
    const citizens = new Citizens(() => 3);
    let alive = citizens.count;
    for (let year = 1; year <= 5; year++) {
      citizens.live(12);
      expect(citizens.count).toBe(alive + citizens.birthsLastYear + citizens.newcomersLastYear - citizens.deathsLastYear);
      alive = citizens.count;
    }
    expect(citizens.snapshot().lastYear).toHaveLength(12);
  });

  it('come back as they started on reset', () => {
    const citizens = new Citizens(() => 4);
    citizens.live(24);
    citizens.reset();
    expect(citizens.snapshot()).toEqual(new Citizens(() => 4).snapshot());
    expect(citizens.monthsLived).toBe(0);
    expect(citizens.lastMonthOf('citizen-1')).toBeUndefined();
  });
});

describe('what the Citizens page shows for a citizen', () => {
  const city = new Citizens(() => 1);
  const maya = city.find('citizen-1');
  if (!maya) throw new Error('expected Maya');

  it('name, age, status and facts in plain words', () => {
    const view = citizenView(maya, city);
    expect(view).toMatchObject({ id: 'citizen-1', name: `Maya ${maya.lastName}`, born: null, age: '14 years', status: 'Looking for work', statusKey: 'lookingForWork', wealth: '$0', health: 80 });
    expect(view.facts).toEqual([
      { label: 'Sex', value: 'Female' },
      { label: 'Address', value: 'Home 1' },
      { label: 'Profession', value: 'None' },
      { label: 'Education', value: 'Middle school' },
      { label: 'Experience', value: 'None' },
    ]);
    expect(view.lastMonth).toEqual([]);
  });

  it('the last name they were born with, once it has changed', () => {
    expect(citizenView({ ...maya, lastName: 'Haddad', birthLastName: 'Costa' }, city)).toMatchObject({ name: 'Maya Haddad', born: 'born Costa' });
  });

  it('is found by first name, last name and last name at birth', () => {
    const married = { ...maya, lastName: 'Haddad', birthLastName: 'Costa' };
    for (const text of ['may', 'hadd', 'cost', 'maya haddad', 'maya costa']) expect(isNamed(married, text), text).toBe(true);
    for (const text of ['omar', 'haddad costa']) expect(isNamed(married, text), text).toBe(false);
  });

  it('the year they arrived, for a newcomer', () => {
    const arrivedIn = (arrivedMonth: number | null) => citizenView({ ...maya, arrivedMonth }, city).facts.find(({ label }) => label === 'Arrived')?.value;
    expect(arrivedIn(null)).toBeUndefined();
    // The city starts in March of year 1.
    expect([1, 9, 10, 130].map(arrivedIn)).toEqual(['Year 1', 'Year 1', 'Year 2', 'Year 12']);
  });

  it('their work and last month\u2019s money once time has passed', () => {
    const citizens = new Citizens();
    citizens.live(1);
    const later = citizens.find('citizen-1');
    if (!later) throw new Error('expected Maya');
    const view = citizenView(later, citizens);
    // Health is 79.98, shown rounded.
    expect(view).toMatchObject({ age: '14 years, 1 month', status: 'Working', wealth: '$42', health: 80 });
    expect(view.facts.map((fact) => fact.value)).toEqual(['Female', 'Home 1', 'General work', 'Middle school', 'General work, 1 month']);
    expect(view.lastMonth).toEqual([
      { label: 'Income', value: '$2,000' },
      { label: 'Tax', value: '−$200' },
      { label: 'Food', value: '−$600' },
      { label: 'Rent', value: '−$900' },
      { label: 'Extras', value: '−$258' },
      { label: 'Added to wealth', value: '$42' },
    ]);
  });

  it('Retired, and the money between retired parents and their children in a month when there was some', () => {
    const money = { citizenId: maya.id, income: 0, tax: 0, food: 600, rent: 900, childCosts: 0, extras: 0, toParents: 0, fromChildren: 1400, fromPartner: 0, inherited: 0, unpaid: 0, wealthChange: -100 };
    const linesOf = (record: typeof money) => citizenView({ ...maya, status: 'retired' }, { find: () => undefined, relativesOf: () => [], lastMonthOf: () => record });
    expect(linesOf(money)).toMatchObject({ status: 'Retired', statusKey: 'retired' });
    expect(linesOf(money).lastMonth).toContainEqual({ label: 'From children', value: '$1,400' });
    expect(linesOf(money).lastMonth.map(({ label }) => label)).not.toContain('To parents');
    expect(linesOf({ ...money, toParents: 300, fromChildren: 0 }).lastMonth).toContainEqual({ label: 'To parents', value: '−$300' });
  });

  it('the five traits, each as three shares', () => {
    const traits = citizenView(maya, city).traits;
    expect(traits.map((trait) => trait.label)).toEqual(['Drive', 'Money habit', 'Lifestyle', 'Politics', 'Temperament']);
    expect(traits[0]?.settings).toEqual([
      { label: 'content', percentage: 10, text: '10%', change: '+0' },
      { label: 'measured', percentage: 20, text: '20%', change: '+0' },
      { label: 'risk taker', percentage: 70, text: '70%', change: '+0' },
    ]);
    expect(traits[2]?.settings.map((setting) => setting.label)).toEqual(['lazy', 'social', 'party-animal']);
    expect(traits[4]?.settings.map((setting) => setting.label)).toEqual(['calm', 'anxious', 'hot-headed']);
  });

  it('how each trait has changed since birth, and who they listen to', () => {
    const view = citizenView({ ...maya, traits: { ...maya.traits, drive: { content: 14, measured: 20.4, riskTaker: 65.6 } } }, city);
    expect(view.traits[0]?.settings.map(({ change }) => change)).toEqual(['+4', '+0', '−4']);
    expect(citizenView(maya, city).listening).toEqual([
      { label: 'Partner', value: '15%' }, { label: 'Family', value: '12%' }, { label: 'Friends', value: '54%' }, { label: 'City', value: '19%' },
    ]);
  });

  it('both desires as plain numbers', () => {
    expect(citizenView(maya, city).desires).toEqual([
      { label: 'Desire to study', value: '−27.5' },
      { label: 'Desire to work', value: '+42.5' },
    ]);
  });

  it('partner, parents, children, friends and the rest of the family, each to go to', () => {
    const plain = { wealth: 0, siblings: [], friends: [], children: [], partner: null };
    const of = (id: string, changes: Partial<Citizen>) => ({ ...maya, ...plain, id, firstName: `Name of ${id}`, family: [], address: null, ...changes });
    const birth = (parents: string[], sex: 'female' | 'male' = 'female') => ({ firstName: 'As', lastName: 'Recorded', birthLastName: 'Recorded', sex, parents });
    const grown = new Citizens();
    grown.restore({
      ...grown.snapshot(),
      births: {
        grandma: { firstName: 'Rosa', lastName: 'Silva', birthLastName: 'Costa', sex: 'female', parents: [] },
        father: { firstName: 'Leo', lastName: 'Silva', birthLastName: 'Silva', sex: 'male', parents: [] },
        mother: birth(['grandma', 'grandpa']), uncle: birth(['grandma', 'grandpa'], 'male'), me: birth(['mother', 'father']), brother: birth(['mother', 'father'], 'male'), cousin: birth(['uncle', 'elsewhere']),
      },
      citizens: [
        of('mother', { children: ['me', 'brother'], siblings: ['uncle'], family: ['me', 'brother', 'cousin'] }),
        of('uncle', { sex: 'male', children: ['cousin'], siblings: ['mother'], family: ['me', 'brother', 'cousin'] }),
        of('me', { partner: 'love', friends: ['friend'], siblings: ['brother'], family: ['cousin', 'mother', 'uncle'] }),
        of('brother', { sex: 'male', siblings: ['me'], family: ['mother', 'uncle', 'cousin'] }),
        of('cousin', { family: ['mother', 'uncle', 'me', 'brother'] }),
        of('love', { partner: 'me' }),
        of('friend', { friends: ['me'] }),
      ],
    });
    const relatedTo = (id: string) => {
      const citizen = grown.find(id);
      if (!citizen) throw new Error(`expected ${id}`);
      return Object.fromEntries(citizenView(citizen, grown).related.map(({ label, citizens }) => [label, citizens.map(({ id: other, relation, together, hasDied }) => [other, relation, together, hasDied ? 'died' : undefined].filter(Boolean).join(', '))]));
    };
    // Everyone here goes out 90% of the time, and lives apart: 81% together.
    expect(relatedTo('me')).toEqual({
      Partner: ['love, 81%'],
      Parents: ['father, died', 'mother, 81%'],
      Children: [],
      Friends: ['friend, 81%'],
      Siblings: ['brother'],
      Family: ['grandma, grandmother, died', 'grandpa, grandfather, died', 'uncle, uncle', 'cousin, cousin'],
    });
    expect(relatedTo('mother')).toEqual({ Partner: [], Parents: ['grandma, died', 'grandpa, died'], Children: ['me, 81%', 'brother, 81%'], Friends: [], Siblings: ['uncle'], Family: ['cousin, niece'] });
    const me = grown.find('me');
    if (!me) throw new Error('expected me');
    // Her name is known. His is not: he is only in the record as somebody's father.
    expect(citizenView(me, grown).related.find(({ label }) => label === 'Family')?.citizens.slice(0, 2).map(({ name }) => name)).toEqual(['Rosa Silva', 'Name not known']);
  });

  it('follows the citizen as it changes: nothing is remembered', () => {
    const changing = createCitizen(maya);
    expect(citizenView(changing, city).desires[0]?.value).toBe('−27.5');
    changing.traits = { ...changing.traits, temperament: { calm: 85, anxious: 15, hotHeaded: 0 } };
    changing.health = 55;
    changing.ageMonths = 171;
    changing.address = { districtId: 'old-town', buildingId: 'building-1' };
    const view = citizenView(changing, city);
    expect(view.desires[0]?.value).toBe('+5');
    expect(view.age).toBe('14 years, 3 months');
    expect(view.facts[1]).toEqual({ label: 'Address', value: 'Building 1, old-town' });
    expect(view.health).toBe(55);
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
