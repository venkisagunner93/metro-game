/* The day/night cycle as plain numbers, with no Three.js, so it can be unit tested.
   SkyCycle (sky-cycle.ts) applies these numbers to the scene every frame.

   The "day phase" runs 0 → 1 over one day. The sun's elevation is sin(phase × 2π),
   so phase 0.25 is noon and 0.75 is midnight. The clock on screen reads phase 0 as 06:00. */

export type SkyMode = 'auto' | 'day' | 'night';

/** A colour with 0–1 channels, the same convention as Three.js colours. */
export interface Rgb {
  red: number;
  green: number;
  blue: number;
}

export interface SkyState {
  /** 0 in daylight, 1 in full night. */
  nightAmount: number;
  /** 1 when the sun sits on the horizon, 0 well away from it. */
  duskAmount: number;
  skyColorHex: number;
  /** Sun position relative to the point the camera looks at. */
  sunOffset: { x: number; y: number; z: number };
  sunIntensity: number;
  sunColorHex: number;
  hemisphereIntensity: number;
  /** Emissive intensity of lit windows. */
  windowGlow: number;
  /** Emissive intensity of street-lamp heads. */
  lampGlow: number;
  /** Opacity of the light pools under street lamps. */
  lampPoolOpacity: number;
  lampPoolsVisible: boolean;
  /** Emissive intensity of car bodies, standing in for headlights. */
  headlightGlow: number;
}

/** Seconds of real time for one full day while the sky runs by itself. */
export const SECONDS_PER_DAY = 120;

/** Phases the fixed "Day" and "Night" buttons ease towards. */
export const FIXED_DAY_PHASE = 0.3;
export const FIXED_NIGHT_PHASE = 0.8;

/** The phase a new game starts at (late morning). */
export const STARTING_PHASE = 0.3;

const DAY_SKY = hexToRgb(0xa9cbe8);
const DUSK_SKY = hexToRgb(0xe8a57e);
const NIGHT_SKY = hexToRgb(0x0d1626);
const WARM_DUSK_SUN = 0xffc59a;
const WHITE_SUN = 0xffffff;

/**
 * Move the day phase forward by one frame.
 * In "auto" the phase runs on and wraps at 1; with reduced motion on it only moves
 * while the game clock runs. "day" and "night" ease towards a fixed phase.
 */
export function advanceDayPhase(
  phase: number,
  mode: SkyMode,
  secondsElapsed: number,
  conditions: { reducedMotion: boolean; timeRunning: boolean },
): number {
  if (mode === 'auto') {
    if (conditions.reducedMotion && !conditions.timeRunning) return phase;
    return (phase + secondsElapsed / SECONDS_PER_DAY) % 1;
  }
  const targetPhase = mode === 'day' ? FIXED_DAY_PHASE : FIXED_NIGHT_PHASE;
  const easing = Math.min(1, secondsElapsed * 3);
  return phase + (targetPhase - phase) * easing;
}

/** Everything the renderer needs to light the scene at one moment of the day. */
export function skyStateAt(phase: number): SkyState {
  const sunAngle = phase * Math.PI * 2;
  const sunElevation = Math.sin(sunAngle);

  // Night starts to fall while the sun is still just above the horizon.
  const nightAmount = clampToUnit((0.15 - sunElevation) / 0.35);
  const duskAmount = Math.max(0, 1 - Math.abs(sunElevation - 0.05) / 0.25);
  const daylight = 1 - nightAmount;

  const skyColor = lerpRgb(lerpRgb(DAY_SKY, DUSK_SKY, duskAmount * 0.6), NIGHT_SKY, nightAmount);

  return {
    nightAmount,
    duskAmount,
    skyColorHex: rgbToHex(skyColor),
    sunOffset: {
      x: Math.cos(sunAngle) * 30,
      // Never below 6, so shadows stay a sensible length even at night.
      y: Math.max(6, sunElevation * 40),
      z: Math.sin(sunAngle * 0.5 + 1) * 18 + 8,
    },
    sunIntensity: 0.12 + 0.8 * daylight,
    sunColorHex: duskAmount > 0.4 ? WARM_DUSK_SUN : WHITE_SUN,
    hemisphereIntensity: 0.18 + 0.38 * daylight,
    windowGlow: nightAmount * 1.3,
    lampGlow: nightAmount * 2.2,
    lampPoolOpacity: nightAmount * 0.6,
    lampPoolsVisible: nightAmount > 0.02,
    headlightGlow: nightAmount * 0.5,
  };
}

/** The on-screen clock for a phase, as "HH:MM". */
export function clockTimeAt(phase: number): string {
  const hoursSinceMidnight = (phase * 24 + 6) % 24;
  const hours = Math.floor(hoursSinceMidnight);
  const minutes = Math.floor((hoursSinceMidnight % 1) * 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function hexToRgb(hex: number): Rgb {
  return { red: ((hex >> 16) & 255) / 255, green: ((hex >> 8) & 255) / 255, blue: (hex & 255) / 255 };
}

export function rgbToHex(color: Rgb): number {
  const toByte = (channel: number) => Math.max(0, Math.min(255, Math.round(channel * 255)));
  return (toByte(color.red) << 16) | (toByte(color.green) << 8) | toByte(color.blue);
}

export function lerpRgb(from: Rgb, to: Rgb, amount: number): Rgb {
  return {
    red: from.red + (to.red - from.red) * amount,
    green: from.green + (to.green - from.green) * amount,
    blue: from.blue + (to.blue - from.blue) * amount,
  };
}

function clampToUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}
