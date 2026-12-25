import { describe, expect, it } from 'vitest';
import {
  MOVE_SPEED,
  TARGET_LIMIT,
  clampTarget,
  compassNeedleDegrees,
  dollyDistance,
  groundMoveDirection,
  isCameraKey,
  keyTurnAngle,
  moveSpeedFor,
  rotateAroundVertical,
} from '../../../../src/render/scene/camera-model';

describe('rotateAroundVertical', () => {
  it('turns +x a quarter turn counter-clockwise onto -z, keeping height', () => {
    const turned = rotateAroundVertical({ x: 1, y: 2, z: 0 }, Math.PI / 2);
    expect(turned.x).toBeCloseTo(0);
    expect(turned.y).toBe(2);
    expect(turned.z).toBeCloseTo(-1);
  });

  it('returns to the start after a full turn', () => {
    const turned = rotateAroundVertical({ x: 22, y: 26, z: 24 }, Math.PI * 2);
    expect(turned.x).toBeCloseTo(22);
    expect(turned.z).toBeCloseTo(24);
  });
});

describe('dollyDistance', () => {
  it('scales the distance', () => {
    expect(dollyDistance(40, 0.8, 6, 150)).toBeCloseTo(32);
  });

  it('never goes closer than the minimum or further than the maximum', () => {
    expect(dollyDistance(7, 0.5, 6, 150)).toBe(6);
    expect(dollyDistance(140, 1.25, 6, 150)).toBe(150);
  });
});

describe('groundMoveDirection', () => {
  const facingNorth = { x: 0, z: -1 };

  it('moves forward with W', () => {
    expect(groundMoveDirection({ w: true }, facingNorth)).toEqual({ x: 0, z: -1 });
  });

  it('moves to the camera’s right with D', () => {
    expect(groundMoveDirection({ d: true }, facingNorth)).toEqual({ x: 1, z: 0 });
  });

  it('moves diagonally at the same speed when two keys combine', () => {
    const direction = groundMoveDirection({ w: true, arrowright: true }, facingNorth);
    expect(direction.x).toBeCloseTo(Math.SQRT1_2);
    expect(direction.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('stands still when opposite keys cancel out', () => {
    expect(groundMoveDirection({ w: true, s: true }, facingNorth)).toEqual({ x: 0, z: 0 });
  });
});

describe('keyTurnAngle', () => {
  it('turns left with Q and right with E', () => {
    expect(keyTurnAngle({ q: true }, 0.5)).toBeCloseTo(0.7);
    expect(keyTurnAngle({ e: true }, 0.5)).toBeCloseTo(-0.7);
  });

  it('does not turn when neither is held', () => {
    expect(keyTurnAngle({ w: true }, 0.5)).toBe(0);
  });
});

describe('clampTarget', () => {
  it('keeps the look-at point near the region', () => {
    expect(clampTarget({ x: TARGET_LIMIT + 100, y: 0, z: -TARGET_LIMIT - 100 })).toEqual({ x: TARGET_LIMIT, y: 0, z: -TARGET_LIMIT });
  });

  it('leaves points inside the limit alone', () => {
    expect(clampTarget({ x: 3, y: 0, z: -7 })).toEqual({ x: 3, y: 0, z: -7 });
  });
});

describe('compassNeedleDegrees', () => {
  it('turns the needle against the camera', () => {
    expect(compassNeedleDegrees(Math.PI / 2)).toBeCloseTo(-90);
  });
});

describe('isCameraKey', () => {
  it('recognises movement keys and ignores others', () => {
    expect(isCameraKey('arrowleft')).toBe(true);
    expect(isCameraKey('x')).toBe(false);
  });
});

describe('moveSpeedFor', () => {
  it('moves at the base speed at the starting zoom, faster pulled back, never slower than half', () => {
    expect(moveSpeedFor(41)).toBeCloseTo(MOVE_SPEED);
    expect(moveSpeedFor(300)).toBeGreaterThan(MOVE_SPEED * 5);
    expect(moveSpeedFor(6)).toBe(MOVE_SPEED / 2);
  });
});
