/* Moves the camera for keyboard input and the on-screen camera buttons.
   The maths lives in camera-model.ts; this class reads and writes the Three.js objects. */

import * as THREE from 'three';
import { CAMERA_START_POSITION } from '../../config';
import {
  moveSpeedFor,
  clampTarget,
  compassNeedleDegrees,
  dollyDistance,
  groundMoveDirection,
  keyTurnAngle,
  rotateAroundVertical,
  type CameraKey,
  type HeldKeys,
} from './camera-model';
import type { WorldScene } from './world-scene';

export class CameraRig {
  private heldKeys: HeldKeys = {};
  private readonly facing = new THREE.Vector3();

  constructor(private readonly world: WorldScene) {}

  setKeyHeld(key: CameraKey, isHeld: boolean): void {
    this.heldKeys[key] = isHeld;
  }

  /** Forget every held key, e.g. when the map loses focus and key-up events would be missed. */
  releaseAllKeys(): void {
    this.heldKeys = {};
  }

  /** Apply held keys for one frame. */
  update(secondsElapsed: number): void {
    const { camera, controls } = this.world;

    camera.getWorldDirection(this.facing);
    const forwardLength = Math.hypot(this.facing.x, this.facing.z) || 1;
    const direction = groundMoveDirection(this.heldKeys, { x: this.facing.x / forwardLength, z: this.facing.z / forwardLength });
    if (direction.x !== 0 || direction.z !== 0) {
      const step = secondsElapsed * moveSpeedFor(camera.position.distanceTo(controls.target));
      controls.target.x += direction.x * step;
      controls.target.z += direction.z * step;
      camera.position.x += direction.x * step;
      camera.position.z += direction.z * step;
      const clamped = clampTarget(controls.target);
      controls.target.set(clamped.x, clamped.y, clamped.z);
    }

    const turn = keyTurnAngle(this.heldKeys, secondsElapsed);
    if (turn !== 0) this.turn(turn);
  }

  /** Orbit around the look-at point; positive turns left. */
  turn(angleRadians: number): void {
    const { camera, controls } = this.world;
    const offset = rotateAroundVertical(camera.position.clone().sub(controls.target), angleRadians);
    camera.position.set(controls.target.x + offset.x, controls.target.y + offset.y, controls.target.z + offset.z);
  }

  /** Move closer (factor below 1) or further away (above 1), within the controls' limits. */
  zoom(factor: number): void {
    const { camera, controls } = this.world;
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(dollyDistance(offset.length(), factor, controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(offset);
  }

  resetView(): void {
    const { camera, controls } = this.world;
    controls.target.set(0, 0, 0);
    camera.position.set(CAMERA_START_POSITION.x, CAMERA_START_POSITION.y, CAMERA_START_POSITION.z);
  }

  get compassDegrees(): number {
    return compassNeedleDegrees(this.world.controls.getAzimuthalAngle());
  }
}
