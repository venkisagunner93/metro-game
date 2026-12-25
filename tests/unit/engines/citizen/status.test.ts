import { describe, expect, it } from 'vitest';
import { desiresOf, type CitizenDesires } from '../../../../src/engines/citizen/desires';
import { statusFrom } from '../../../../src/engines/citizen/status';
import type { CitizenTraits } from '../../../../src/engines/citizen/traits';

/** Desires with these two values. The rule reads nothing else. */
function desires(study: number, work: number): CitizenDesires {
  return { study: { value: study, traits: [] }, work: { value: work, traits: [] } };
}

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

describe('status from desires', () => {
  it('is studying until middle school is finished, whatever the desires are', () => {
    expect(statusFrom(desires(-80, 90), false)).toBe('studying');
    expect(statusFrom(desires(-80, -90), false)).toBe('studying');
    expect(statusFrom(desires(50, 90), false)).toBe('studying');
  });

  it('is studying after middle school when study is 0 or more, even if work is higher', () => {
    expect(statusFrom(desires(10, 90), true)).toBe('studying');
    expect(statusFrom(desires(10, -90), true)).toBe('studying');
  });

  it('is studying when study is exactly 0', () => {
    expect(statusFrom(desires(0, 90), true)).toBe('studying');
  });

  it('is looking for work when study is below 0 and work is above 0', () => {
    expect(statusFrom(desires(-10, 5), true)).toBe('lookingForWork');
  });

  it('is idle when study is below 0 and work is 0 or less', () => {
    expect(statusFrom(desires(-10, -5), true)).toBe('idle');
    expect(statusFrom(desires(-10, 0), true)).toBe('idle');
  });

  it('Maya looks for work', () => {
    expect(statusFrom(desiresOf(MAYA), true)).toBe('lookingForWork');
  });

  it('Omar keeps studying', () => {
    expect(statusFrom(desiresOf(OMAR), true)).toBe('studying');
  });
});
