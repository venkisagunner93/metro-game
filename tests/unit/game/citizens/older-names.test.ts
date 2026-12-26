import { describe, expect, it } from 'vitest';
import type { Citizen } from '../../../../src/engines/citizen/citizen';
import { takesPartnersName } from '../../../../src/engines/citizen/last-names';
import { Citizens, type CitizensSave } from '../../../../src/game/citizens/citizens';
import { oneName } from './one-name';

/** As it would have been saved when everyone had just one name. */
function withOneName(save: CitizensSave): unknown {
  return {
    ...save,
    citizens: save.citizens.map((citizen) => oneName(citizen)),
    births: Object.fromEntries(Object.entries(save.births).map(([id, birth]) => [id, oneName(birth)])),
  };
}

describe('a city saved before there were last names', () => {
  const city = new Citizens(() => 1);
  city.live(40 * 12);
  const older = JSON.stringify(withOneName(city.snapshot()));
  const load = () => {
    const citizens = new Citizens();
    citizens.restore(JSON.parse(older));
    return citizens;
  };
  const loaded = load();
  const { births } = loaded.snapshot();

  it('gets the same names every time it is loaded', () => {
    expect(load().snapshot()).toEqual(loaded.snapshot());
    expect(loaded.all.map(({ firstName }) => firstName)).toEqual(city.all.map(({ firstName }) => firstName));
    // Many different ones, and nobody without.
    expect(new Set(loaded.all.map(({ lastName }) => lastName)).size).toBeGreaterThan(50);
    for (const { firstName, lastName, birthLastName } of Object.values(births)) for (const name of [firstName, lastName, birthLastName]) expect(name).toMatch(/^[A-Z]/);
  });

  it('gives every child the last name of their father, living or not', () => {
    const children = Object.values(births).filter(({ parents }) => parents.length > 0);
    expect(children.length).toBeGreaterThan(50);
    for (const { parents, birthLastName } of children) expect(birthLastName).toBe(births[parents[1] ?? '']?.lastName);
  });

  it('applies the rule for couples once, to today\u2019s couples', () => {
    const partnerOf = (citizen: Citizen) => citizen.partner === null ? undefined : loaded.find(citizen.partner);
    let taken = 0;
    for (const citizen of loaded.all) {
      const partner = partnerOf(citizen);
      const takes = partner !== undefined && takesPartnersName(citizen, partner);
      if (takes) taken++;
      expect(citizen.lastName).toBe(takes ? partner.lastName : citizen.birthLastName);
      expect(births[citizen.id]).toMatchObject({ lastName: citizen.lastName, birthLastName: citizen.birthLastName });
    }
    expect(taken).toBeGreaterThan(0);
  });

  it('stays as it is once saved again', () => {
    const again = new Citizens();
    again.restore(JSON.parse(JSON.stringify(loaded.snapshot())));
    expect(again.snapshot()).toEqual(loaded.snapshot());
  });
});
