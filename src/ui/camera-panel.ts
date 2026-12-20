/* The camera panel in the map's top-right corner: turn buttons around a compass,
   zoom and reset buttons, and the time-of-day toggle. */

import type { CameraRig } from '../render/scene/camera-rig';
import type { SkyCycle } from '../render/scene/sky-cycle';
import type { SkyMode } from '../render/scene/sky-model';
import { requireElement } from './dom-helpers';
import { PillButtonGroup } from './pill-buttons';

/** Each turn button swings the camera an eighth of a circle. */
const TURN_STEP_RADIANS = Math.PI / 4;
/** Zoom buttons and the +/- keys move the camera 20 % closer, or 25 % further. */
export const ZOOM_IN_FACTOR = 0.8;
export const ZOOM_OUT_FACTOR = 1.25;

const TIME_OF_DAY_OPTIONS = [
  { value: 'auto', ariaLabel: 'Day cycle', iconPath: 'M12 3a9 9 0 1 0 9 9M12 7v5l3 2' },
  { value: 'day', ariaLabel: 'Day', iconPath: 'M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5' },
  { value: 'night', ariaLabel: 'Night', iconPath: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z' },
] as const satisfies readonly { value: SkyMode; ariaLabel: string; iconPath: string }[];

export class CameraPanel {
  private readonly compassNeedle: SVGGElement;
  private shownNeedleDegrees = Number.NaN;

  constructor(cameraRig: CameraRig, skyCycle: SkyCycle) {
    this.compassNeedle = requireElement('compass-needle', SVGGElement);

    requireElement('turn-left-button', HTMLButtonElement).addEventListener('click', () => { cameraRig.turn(TURN_STEP_RADIANS); });
    requireElement('turn-right-button', HTMLButtonElement).addEventListener('click', () => { cameraRig.turn(-TURN_STEP_RADIANS); });
    requireElement('zoom-in-button', HTMLButtonElement).addEventListener('click', () => { cameraRig.zoom(ZOOM_IN_FACTOR); });
    requireElement('zoom-out-button', HTMLButtonElement).addEventListener('click', () => { cameraRig.zoom(ZOOM_OUT_FACTOR); });
    requireElement('reset-view-button', HTMLButtonElement).addEventListener('click', () => { cameraRig.resetView(); });

    new PillButtonGroup<SkyMode>(
      requireElement('time-of-day-buttons', HTMLElement),
      TIME_OF_DAY_OPTIONS,
      skyCycle.mode,
      (mode) => { skyCycle.mode = mode; },
    );
  }

  /** Point the compass needle; skips the DOM write when nothing visible changed. */
  showCompass(needleDegrees: number): void {
    const rounded = Math.round(needleDegrees * 10) / 10;
    if (rounded === this.shownNeedleDegrees) return;
    this.shownNeedleDegrees = rounded;
    this.compassNeedle.setAttribute('transform', `rotate(${String(rounded)} 36 36)`);
  }
}
