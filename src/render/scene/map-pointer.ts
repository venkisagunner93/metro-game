/* Finds the block under the pointer (a ray from the camera onto the ground) and forwards
   pointer events, as block indices, to whoever handles tools. */

import * as THREE from 'three';
import { indexAtPoint } from '../../model/map/grid';
import { HALF_GRID } from '../../config';

/** What MapPointer reports to; the game's ToolController implements it. */
export interface BlockPointerHandler {
  pointerDown(index: number, button: number): void;
  pointerMove(index: number): void;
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
      handler.pointerDown(this.blockAt(event), event.button);
    };
    const move = (event: PointerEvent) => { handler.pointerMove(this.blockAt(event)); };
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
    const bounds = this.canvas.getBoundingClientRect();
    this.pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.ground, this.hit)) return -1;
    return indexAtPoint(this.hit.x + HALF_GRID, this.hit.z + HALF_GRID);
  }

  dispose(): void {
    this.removeListeners();
  }
}
