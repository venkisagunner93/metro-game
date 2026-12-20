/* Finds the block under the pointer (a ray from the camera onto the ground) and forwards
   pointer events, as block indices, to whoever handles tools. */

import * as THREE from 'three';
import { indexAtPoint } from '../../model/map/grid';
import { HALF_GRID } from '../../config';

/** A point on the ground in blocks: block (c, r) spans c…c+1 and r…r+1. */
export interface GroundPoint {
  column: number;
  row: number;
}

/** What MapPointer reports to; the game's ToolController implements it. */
export interface BlockPointerHandler {
  /** `point` is exactly where the press landed, for tools that care where inside the block. */
  /** `shiftHeld` says whether Shift was down, for tools with a second way of working. */
  pointerDown(index: number, button: number, point: GroundPoint | null, shiftHeld: boolean): void;
  /** `point` is exactly where the pointer is, for tools that follow it smoothly. */
  pointerMove(index: number, point: GroundPoint | null): void;
  pointerUp(): void;
  hideHover(): void;
}

export class MapPointer {
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hit = new THREE.Vector3();
  private readonly removeListeners: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.Camera,
    handler: BlockPointerHandler,
  ) {
    const down = (event: PointerEvent) => {
      if (event.button === 0) {
        try { canvas.setPointerCapture(event.pointerId); } catch { /* capture is best-effort */ }
      }
      const point = this.groundPointAt(event);
      handler.pointerDown(point ? indexAtPoint(point.column, point.row) : -1, event.button, point, event.shiftKey);
    };
    const move = (event: PointerEvent) => {
      const point = this.groundPointAt(event);
      handler.pointerMove(point ? indexAtPoint(point.column, point.row) : -1, point);
    };
    const up = () => { handler.pointerUp(); };
    const leave = () => { handler.hideHover(); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', leave);
    this.removeListeners = () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('pointerleave', leave);
    };
  }

  /** The block index under a pointer event, or -1 off the map. */
  blockAt(event: { clientX: number; clientY: number }): number {
    const point = this.groundPointAt(event);
    return point ? indexAtPoint(point.column, point.row) : -1;
  }

  /** The ground point under a pointer event, in blocks, or null where the ray misses the ground. */
  groundPointAt(event: { clientX: number; clientY: number }): GroundPoint | null {
    const bounds = this.canvas.getBoundingClientRect();
    this.pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.ground, this.hit)) return null;
    return { column: this.hit.x + HALF_GRID, row: this.hit.z + HALF_GRID };
  }

  dispose(): void {
    this.removeListeners();
  }
}
