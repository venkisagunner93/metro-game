/* Applies the sky model to the scene each frame: background, fog, sun, sky light and night glow. */

import * as THREE from 'three';
import { STARTING_PHASE, advanceDayPhase, clockTimeAt, skyStateAt, type SkyMode } from './sky-model';
import { LEGACY_LIGHT_SCALE, type WorldScene } from './world-scene';

export class SkyCycle {
  private phase = STARTING_PHASE;
  private skyMode: SkyMode = 'auto';
  private readonly skyColor = new THREE.Color();

  /**
   * @param world         the scene to light
   * @param stageElement  the element behind the canvas; tinted to the sky so resizes never flash
   * @param reducedMotion the person asked for reduced motion: the sky only moves while the game clock runs
   */
  constructor(
    private readonly world: WorldScene,
    private readonly stageElement: HTMLElement,
    private readonly reducedMotion: boolean,
  ) {}

  get mode(): SkyMode {
    return this.skyMode;
  }

  set mode(newMode: SkyMode) {
    this.skyMode = newMode;
  }

  /** "HH:MM" for the status bar. */
  get clockTime(): string {
    return clockTimeAt(this.phase);
  }

  update(secondsElapsed: number, timeRunning: boolean): void {
    this.phase = advanceDayPhase(this.phase, this.skyMode, secondsElapsed, { reducedMotion: this.reducedMotion, timeRunning });
    const sky = skyStateAt(this.phase);
    const { scene, controls, sunLight, hemisphereLight, materials } = this.world;

    this.skyColor.setHex(sky.skyColorHex);
    scene.background = this.skyColor;
    if (scene.fog) scene.fog.color.copy(this.skyColor);
    this.stageElement.style.background = `#${this.skyColor.getHexString()}`;

    // The sun orbits the point the camera looks at, so shadows stay sharp wherever the player is.
    sunLight.position.set(
      controls.target.x + sky.sunOffset.x,
      sky.sunOffset.y,
      controls.target.z + sky.sunOffset.z,
    );
    sunLight.target.position.copy(controls.target);
    sunLight.intensity = sky.sunIntensity * LEGACY_LIGHT_SCALE;
    sunLight.color.setHex(sky.sunColorHex);
    hemisphereLight.intensity = sky.hemisphereIntensity * LEGACY_LIGHT_SCALE;

    materials.litWindow.emissiveIntensity = sky.windowGlow;
    materials.lampHead.emissiveIntensity = sky.lampGlow;
    materials.lampPool.opacity = sky.lampPoolOpacity;
    materials.lampPool.visible = sky.lampPoolsVisible;
    for (const carBody of materials.carBodies) carBody.emissiveIntensity = sky.headlightGlow;
  }
}
