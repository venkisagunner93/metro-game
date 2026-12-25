import { describe, expect, it } from 'vitest';
import { desiresOf, pullsTowards, TRAIT_FLAGS, type CitizenDesires, type Desire, type TraitFlags } from '../../../../src/engines/citizen/desires';
import traitFlagsFile from '../../../../src/engines/citizen/trait-flags.json';
import type { CitizenTraits } from '../../../../src/engines/citizen/traits';

/** Percentages in the order the settings are always listed. */
function citizen(
  drive: [number, number, number],
  moneyHabit: [number, number, number],
  lifestyle: [number, number, number],
  politics: [number, number, number],
  temperament: [number, number, number],
): CitizenTraits {
  return {
    drive: { content: drive[0], measured: drive[1], riskTaker: drive[2] },
    moneyHabit: { stingy: moneyHabit[0], balanced: moneyHabit[1], lavish: moneyHabit[2] },
    lifestyle: { lazy: lifestyle[0], social: lifestyle[1], partyAnimal: lifestyle[2] },
    politics: { left: politics[0], center: politics[1], right: politics[2] },
    temperament: { calm: temperament[0], anxious: temperament[1], hotHeaded: temperament[2] },
  };
}

const MAYA = citizen([10, 20, 70], [5, 25, 70], [10, 60, 30], [60, 30, 10], [20, 15, 65]);
const OMAR = citizen([70, 25, 5], [60, 35, 5], [30, 60, 10], [10, 85, 5], [50, 45, 5]);

function scores(desires: CitizenDesires, desire: Desire): number[] {
  return desires[desire].traits.map((traitScore) => traitScore.score);
}

describe('desires from traits', () => {
  it('Maya does not want to study and wants to work', () => {
    const desires = desiresOf(MAYA);
    expect(scores(desires, 'study')).toEqual([-60, -40, 20, -30]);
    expect(desires.study.value).toBe(-27.5);
    expect(scores(desires, 'work')).toEqual([80, 100, 20, -30]);
    expect(desires.work.value).toBe(42.5);
  });

  it('Omar wants to study and wants to work', () => {
    const desires = desiresOf(OMAR);
    expect(scores(desires, 'study')).toEqual([-50, 90, 20, 90]);
    expect(desires.study.value).toBe(37.5);
    expect(scores(desires, 'work')).toEqual([-40, 100, 20, 90]);
    expect(desires.work.value).toBe(42.5);
  });

  it('explains each trait: what helps, what hurts, and the score', () => {
    const [drive, moneyHabit, lifestyle, temperament] = desiresOf(MAYA).study.traits;
    expect(drive).toEqual({
      trait: 'drive',
      helpingSettings: ['measured'],
      helpsTotal: 20,
      hurtingSettings: ['content', 'riskTaker'],
      hurtsTotal: 80,
      score: -60,
    });
    expect(moneyHabit).toMatchObject({ trait: 'moneyHabit', helpsTotal: 30, hurtsTotal: 70, hurtingSettings: ['lavish'] });
    expect(lifestyle).toMatchObject({ trait: 'lifestyle', helpsTotal: 60, hurtsTotal: 40, helpingSettings: ['social'] });
    expect(temperament).toMatchObject({ trait: 'temperament', helpsTotal: 35, hurtsTotal: 65, hurtingSettings: ['hotHeaded'] });
  });

  it('uses four traits and leaves politics out', () => {
    const desires = desiresOf(MAYA);
    const used = ['drive', 'moneyHabit', 'lifestyle', 'temperament'];
    expect(desires.study.traits.map((traitScore) => traitScore.trait)).toEqual(used);
    expect(desires.work.traits.map((traitScore) => traitScore.trait)).toEqual(used);
  });

  it('works out an even mix', () => {
    const third = 100 / 3;
    const even: [number, number, number] = [third, third, third];
    const desires = desiresOf(citizen(even, even, even, even, even));
    const expectedStudy = [-third, third, -third, third];
    const expectedWork = [third, 100, -third, third];
    scores(desires, 'study').forEach((score, position) => {
      expect(score).toBeCloseTo(expectedStudy[position] ?? Number.NaN, 6);
    });
    scores(desires, 'work').forEach((score, position) => {
      expect(score).toBeCloseTo(expectedWork[position] ?? Number.NaN, 6);
    });
    expect(desires.study.value).toBeCloseTo(0, 6);
    expect(desires.work.value).toBeCloseTo(third, 6);
  });

  it('gives the same answer every time', () => {
    expect(desiresOf(MAYA)).toEqual(desiresOf(MAYA));
  });
});

describe('signs from the flags', () => {
  it('work is + with effort; study is + with effort and patience', () => {
    for (const effort of [true, false]) {
      for (const patience of [true, false]) {
        expect(pullsTowards('work', { effort, patience })).toBe(effort);
        expect(pullsTowards('study', { effort, patience })).toBe(effort && patience);
      }
    }
  });

  it('puts every setting on the side its flags say', () => {
    const everySetting = citizen([40, 30, 30], [40, 30, 30], [40, 30, 30], [40, 30, 30], [40, 30, 30]);
    const desires = desiresOf(everySetting);
    const helping = (desire: Desire): string[] => desires[desire].traits.flatMap((traitScore) => traitScore.helpingSettings);
    const hurting = (desire: Desire): string[] => desires[desire].traits.flatMap((traitScore) => traitScore.hurtingSettings);
    expect(helping('work')).toEqual(['measured', 'riskTaker', 'stingy', 'balanced', 'lavish', 'social', 'calm', 'anxious']);
    expect(hurting('work')).toEqual(['content', 'lazy', 'partyAnimal', 'hotHeaded']);
    expect(helping('study')).toEqual(['measured', 'stingy', 'balanced', 'social', 'calm', 'anxious']);
    expect(hurting('study')).toEqual(['content', 'riskTaker', 'lavish', 'lazy', 'partyAnimal', 'hotHeaded']);
  });

  it('the game reads its flags from the data file', () => {
    expect(TRAIT_FLAGS).toEqual(traitFlagsFile);
    expect(desiresOf(MAYA, traitFlagsFile)).toEqual(desiresOf(MAYA));
  });

  it('changing a flag in the data changes the result', () => {
    const changed = structuredClone(traitFlagsFile);
    changed.temperament.hotHeaded.effort = true;
    const desires = desiresOf(MAYA, changed);
    // Hot-headed now pulls towards work, so all of Maya's temperament does.
    expect(scores(desires, 'work')).toEqual([80, 100, 20, 100]);
    expect(desires.work.value).toBe(75);
    // It still lacks patience, so study is untouched.
    expect(desires.study.value).toBe(-27.5);
  });

  it('a trait with no flags plays no part', () => {
    const onlyDrive: TraitFlags = { drive: traitFlagsFile.drive };
    const desires = desiresOf(MAYA, onlyDrive);
    expect(scores(desires, 'work')).toEqual([80]);
    expect(desires.work.value).toBe(80);
  });
});

describe('politics', () => {
  it('never changes either desire', () => {
    const baseline = desiresOf(MAYA);
    for (const politics of [[100, 0, 0], [0, 100, 0], [0, 0, 100], [20, 30, 50]] as [number, number, number][]) {
      const sameButPolitics: CitizenTraits = { ...MAYA, politics: { left: politics[0], center: politics[1], right: politics[2] } };
      expect(desiresOf(sameButPolitics)).toEqual(baseline);
    }
  });

  it('stays on the citizen', () => {
    expect(MAYA.politics).toEqual({ left: 60, center: 30, right: 10 });
  });
});

describe('traits that change', () => {
  it('a desire follows the traits as they are now', () => {
    const before = desiresOf(MAYA);
    const calmer: CitizenTraits = { ...MAYA, temperament: { calm: 70, anxious: 15, hotHeaded: 15 } };
    const after = desiresOf(calmer);
    expect(before.study.value).toBe(-27.5);
    expect(after.study.value).toBe(-2.5);
    expect(desiresOf(MAYA).study.value).toBe(-27.5);
  });
});

describe('invalid percentages', () => {
  it('rejects a trait that does not add up to 100', () => {
    expect(() => desiresOf({ ...MAYA, drive: { content: 10, measured: 20, riskTaker: 60 } })).toThrow(/drive.*90, not 100/);
    expect(() => desiresOf({ ...MAYA, lifestyle: { lazy: 50, social: 50, partyAnimal: 50 } })).toThrow(/lifestyle.*150, not 100/);
  });

  it('rejects a negative percentage, even when the trait adds up to 100', () => {
    expect(() => desiresOf({ ...MAYA, moneyHabit: { stingy: -10, balanced: 40, lavish: 70 } })).toThrow(/moneyHabit: stingy.*negative/);
  });

  it('rejects a bad politics mix too, though no desire uses it', () => {
    expect(() => desiresOf({ ...MAYA, politics: { left: 60, center: 30, right: 30 } })).toThrow(/politics/);
  });

  it('allows 0.01 for rounding and no more', () => {
    expect(() => desiresOf({ ...MAYA, drive: { content: 10, measured: 20, riskTaker: 69.995 } })).not.toThrow();
    expect(() => desiresOf({ ...MAYA, drive: { content: 10, measured: 20, riskTaker: 69.9 } })).toThrow(/drive/);
  });

  it('rejects a missing or not-a-number percentage', () => {
    const missing = { ...MAYA, temperament: { calm: 50, anxious: 50 } } as unknown as CitizenTraits;
    expect(() => desiresOf(missing)).toThrow(/temperament: hotHeaded needs a percentage/);
    expect(() => desiresOf({ ...MAYA, drive: { content: Number.NaN, measured: 50, riskTaker: 50 } })).toThrow(/drive: content/);
  });
});
