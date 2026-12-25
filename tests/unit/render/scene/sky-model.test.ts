import { describe, expect, it } from 'vitest';
import {
  FIXED_DAY_PHASE,
  FIXED_NIGHT_PHASE,
  SECONDS_PER_DAY,
  advanceDayPhase,
  clockTimeAt,
  hexToRgb,
  lerpRgb,
  rgbToHex,
  skyStateAt,
} from '../../../../src/render/scene/sky-model';

const NOON = 0.25;
const MIDNIGHT = 0.75;
const SUNSET = 0.5;

describe('advanceDayPhase', () => {
  const running = { reducedMotion: false, timeRunning: true };

  it('runs one full day in SECONDS_PER_DAY seconds in auto mode', () => {
    expect(advanceDayPhase(0.3, 'auto', SECONDS_PER_DAY / 10, running)).toBeCloseTo(0.4);
  });

  it('wraps past the end of the day back to the start', () => {
    expect(advanceDayPhase(0.95, 'auto', SECONDS_PER_DAY / 10, running)).toBeCloseTo(0.05);
  });

  it('holds the sky still under reduced motion while the game is paused', () => {
    expect(advanceDayPhase(0.3, 'auto', 5, { reducedMotion: true, timeRunning: false })).toBe(0.3);
  });

  it('still moves under reduced motion while the game clock runs', () => {
    expect(advanceDayPhase(0.3, 'auto', 12, { reducedMotion: true, timeRunning: true })).toBeCloseTo(0.4);
  });

  it('eases towards the fixed day phase rather than jumping', () => {
    const next = advanceDayPhase(FIXED_NIGHT_PHASE, 'day', 0.1, running);
    // A tenth of a second covers 30 % of the remaining distance.
    expect(next).toBeCloseTo(FIXED_NIGHT_PHASE + (FIXED_DAY_PHASE - FIXED_NIGHT_PHASE) * 0.3);
  });

  it('lands exactly on the fixed phase after a long frame', () => {
    expect(advanceDayPhase(FIXED_DAY_PHASE, 'night', 1, running)).toBe(FIXED_NIGHT_PHASE);
  });
});

describe('skyStateAt', () => {
  it('is full daylight at noon', () => {
    const noon = skyStateAt(NOON);
    expect(noon.nightAmount).toBe(0);
    expect(noon.duskAmount).toBe(0);
    expect(noon.skyColorHex).toBe(0xa9cbe8);
    expect(noon.sunIntensity).toBeCloseTo(0.92);
    expect(noon.hemisphereIntensity).toBeCloseTo(0.56);
    expect(noon.sunOffset.y).toBeCloseTo(40);
    expect(noon.sunColorHex).toBe(0xffffff);
    expect(noon.windowGlow).toBe(0);
    expect(noon.lampPoolsVisible).toBe(false);
  });

  it('is full night at midnight, with every light on', () => {
    const midnight = skyStateAt(MIDNIGHT);
    expect(midnight.nightAmount).toBe(1);
    expect(midnight.skyColorHex).toBe(0x0d1626);
    expect(midnight.sunIntensity).toBeCloseTo(0.12);
    expect(midnight.windowGlow).toBeCloseTo(1.3);
    expect(midnight.lampGlow).toBeCloseTo(2.2);
    expect(midnight.lampPoolOpacity).toBeCloseTo(0.6);
    expect(midnight.lampPoolsVisible).toBe(true);
    expect(midnight.headlightGlow).toBeCloseTo(0.5);
  });

  it('keeps the sun at least 6 units up so night shadows stay sane', () => {
    expect(skyStateAt(MIDNIGHT).sunOffset.y).toBe(6);
  });

  it('warms the sun and starts the night at sunset', () => {
    const sunset = skyStateAt(SUNSET);
    expect(sunset.duskAmount).toBeCloseTo(0.8);
    expect(sunset.nightAmount).toBeCloseTo(0.15 / 0.35);
    expect(sunset.sunColorHex).toBe(0xffc59a);
  });
});

describe('clockTimeAt', () => {
  it.each([
    [0, '06:00'],
    [0.0625, '07:30'],
    [NOON, '12:00'],
    [SUNSET, '18:00'],
    [MIDNIGHT, '00:00'],
  ])('shows phase %s as %s', (phase, expected) => {
    expect(clockTimeAt(phase)).toBe(expected);
  });
});

describe('colour helpers', () => {
  it('round-trips a hex colour through RGB', () => {
    expect(rgbToHex(hexToRgb(0x123456))).toBe(0x123456);
  });

  it('blends halfway between black and white to mid grey', () => {
    expect(rgbToHex(lerpRgb(hexToRgb(0x000000), hexToRgb(0xffffff), 0.5))).toBe(0x808080);
  });
});
