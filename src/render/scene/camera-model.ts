/* Camera maths as plain numbers (no Three.js), so it can be unit tested.
   CameraRig (camera-rig.ts) applies the results to the real camera.
   The ground is the x–z plane and y points up. */

import { HALF_GRID } from '../../config';

export interface Vector3Like {
  x: number;
  y: number;
  z: number;
}

/** A direction or offset across the ground. */
export interface GroundVector {
  x: number;
  z: number;
}

/** Keys that move or turn the camera, as KeyboardEvent.key in lower case. */
export const CAMERA_KEYS = ['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'] as const;
export type CameraKey = (typeof CAMERA_KEYS)[number];
export type HeldKeys = Partial<Record<CameraKey, boolean>>;

/** World units per second the camera slides while a move key is held, at the starting zoom. */
export const MOVE_SPEED = 14;
/** The camera's distance from its target at the start; moving speeds up in step with zoom from here. */
const STARTING_DISTANCE = 41;

/** Slide speed for a camera this far from its target: pulled back, a key press covers more ground. */
export function moveSpeedFor(cameraDistance: number): number {
  return MOVE_SPEED * Math.max(0.5, cameraDistance / STARTING_DISTANCE);
}
/** Radians per second the camera turns while Q or E is held. */
export const TURN_SPEED = 1.4;
/** The look-at point may wander this far from the centre on each axis: the region plus a margin. */
export const TARGET_LIMIT = HALF_GRID + 4;

export function isCameraKey(key: string): key is CameraKey {
  return (CAMERA_KEYS as readonly string[]).includes(key);
}

/**
 * Rotate an offset (camera position minus look-at point) around the vertical axis.
 * Positive angles turn counter-clockwise seen from above, matching Three.js applyAxisAngle on +y.
 */
export function rotateAroundVertical(offset: Vector3Like, angleRadians: number): Vector3Like {
  const cosine = Math.cos(angleRadians);
  const sine = Math.sin(angleRadians);
  return {
    x: offset.x * cosine + offset.z * sine,
    y: offset.y,
    z: -offset.x * sine + offset.z * cosine,
  };
}

/** Scale the camera's distance from its look-at point, kept inside the allowed range. */
export function dollyDistance(currentDistance: number, factor: number, minimumDistance: number, maximumDistance: number): number {
  return Math.max(minimumDistance, Math.min(maximumDistance, currentDistance * factor));
}

/**
 * The unit direction the held keys move the camera across the ground (zero when none apply).
 * @param forwardOnGround the camera's facing direction flattened onto the ground, unit length
 */
export function groundMoveDirection(heldKeys: HeldKeys, forwardOnGround: GroundVector): GroundVector {
  // "Right" of forward, looking down from +y.
  const rightOnGround: GroundVector = { x: -forwardOnGround.z, z: forwardOnGround.x };
  let x = 0;
  let z = 0;
  if (heldKeys.w || heldKeys.arrowup) { x += forwardOnGround.x; z += forwardOnGround.z; }
  if (heldKeys.s || heldKeys.arrowdown) { x -= forwardOnGround.x; z -= forwardOnGround.z; }
  if (heldKeys.d || heldKeys.arrowright) { x += rightOnGround.x; z += rightOnGround.z; }
  if (heldKeys.a || heldKeys.arrowleft) { x -= rightOnGround.x; z -= rightOnGround.z; }
  const length = Math.hypot(x, z);
  return length > 0 ? { x: x / length, z: z / length } : { x: 0, z: 0 };
}

/** The turn Q (left, positive) or E (right, negative) asks for this frame, in radians. */
export function keyTurnAngle(heldKeys: HeldKeys, secondsElapsed: number): number {
  if (heldKeys.q) return secondsElapsed * TURN_SPEED;
  if (heldKeys.e) return -secondsElapsed * TURN_SPEED;
  return 0;
}

/** Keep each coordinate of the look-at point within ±TARGET_LIMIT. */
export function clampTarget(target: Vector3Like): Vector3Like {
  const clamp = (value: number) => Math.max(-TARGET_LIMIT, Math.min(TARGET_LIMIT, value));
  return { x: clamp(target.x), y: clamp(target.y), z: clamp(target.z) };
}

/** The compass needle's rotation in degrees for an orbit-controls azimuth in radians. */
export function compassNeedleDegrees(azimuthRadians: number): number {
  return -azimuthRadians * 180 / Math.PI;
}
