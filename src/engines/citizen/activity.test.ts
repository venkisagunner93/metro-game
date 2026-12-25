import { describe, expect, it } from 'vitest';
import { decideActivity } from './activity';
import { desiresOf } from './desires';
import type { CitizenTraits } from './traits';

const MAYA: CitizenTraits = {
  drive: { content: 10, measured: 20, riskTaker: 70 },
  moneyHabit: { stingy: 5, balanced: 25, lavish: 70 },
  lifestyle: { lazy: 10, social: 60, partyAnimal: 30 },
  politics: { left: 60, center: 30, right: 10 },
  temperament: { calm: 20, anxious: 15, hotHeaded: 65 },
};

const OMAR: CitizenTraits = {
  drive: { content: 70, measured: 25, riskTaker: 5 },
  moneyHabit: { stingy: 60, balanced: 35, lavish: 5 },
  lifestyle: { lazy: 30, social: 60, partyAnimal: 10 },
  politics: { left: 10, center: 85, right: 5 },
  temperament: { calm: 50, anxious: 45, hotHeaded: 5 },
};

const POLITICS = { left: 0, center: 100, right: 0 };

describe('what a citizen does', () => {
  it('before middle school is finished, both study', () => {
    expect(decideActivity(desiresOf(MAYA), false)).toBe('study');
    expect(decideActivity(desiresOf(OMAR), false)).toBe('study');
  });

  it('after middle school, Maya looks for a job: she does not want to study and wants to work', () => {
    const desires = desiresOf(MAYA);
    expect(desires.study.value).toBe(-27.5);
    expect(desires.work.value).toBe(42.5);
    expect(decideActivity(desires, true)).toBe('lookForJob');
  });

  it('after middle school, Omar studies, though he wants to work more', () => {
    const desires = desiresOf(OMAR);
    expect(desires.study.value).toBe(37.5);
    expect(desires.work.value).toBe(42.5);
    expect(decideActivity(desires, true)).toBe('study');
  });

  it('a desire to study of exactly 0 means study', () => {
    const evenOnStudy: CitizenTraits = {
      drive: { content: 50, measured: 50, riskTaker: 0 },
      moneyHabit: { stingy: 50, balanced: 0, lavish: 50 },
      lifestyle: { lazy: 50, social: 50, partyAnimal: 0 },
      politics: POLITICS,
      temperament: { calm: 50, anxious: 0, hotHeaded: 50 },
    };
    const desires = desiresOf(evenOnStudy);
    expect(desires.study.value).toBe(0);
    expect(desires.work.value).toBe(25);
    expect(decideActivity(desires, true)).toBe('study');
  });

  it('wanting neither means idle', () => {
    const wantsNeither: CitizenTraits = {
      drive: { content: 100, measured: 0, riskTaker: 0 },
      moneyHabit: { stingy: 0, balanced: 0, lavish: 100 },
      lifestyle: { lazy: 100, social: 0, partyAnimal: 0 },
      politics: POLITICS,
      temperament: { calm: 0, anxious: 0, hotHeaded: 100 },
    };
    const desires = desiresOf(wantsNeither);
    expect(desires.study.value).toBe(-100);
    expect(desires.work.value).toBe(-50);
    expect(decideActivity(desires, true)).toBe('idle');
    // Still at school until middle school is finished.
    expect(decideActivity(desires, false)).toBe('study');
  });

  it('a desire to work of exactly 0 is not enough to look for a job', () => {
    const evenOnWork: CitizenTraits = {
      drive: { content: 100, measured: 0, riskTaker: 0 },
      moneyHabit: { stingy: 0, balanced: 0, lavish: 100 },
      lifestyle: { lazy: 0, social: 100, partyAnimal: 0 },
      politics: POLITICS,
      temperament: { calm: 0, anxious: 0, hotHeaded: 100 },
    };
    const desires = desiresOf(evenOnWork);
    expect(desires.study.value).toBe(-50);
    expect(desires.work.value).toBe(0);
    expect(decideActivity(desires, true)).toBe('idle');
  });

  it('follows the traits as they change', () => {
    expect(decideActivity(desiresOf(MAYA), true)).toBe('lookForJob');
    const calmerMaya: CitizenTraits = { ...MAYA, temperament: { calm: 85, anxious: 15, hotHeaded: 0 } };
    expect(desiresOf(calmerMaya).study.value).toBe(5);
    expect(decideActivity(desiresOf(calmerMaya), true)).toBe('study');
  });
});
