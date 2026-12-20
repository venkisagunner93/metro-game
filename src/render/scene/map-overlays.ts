/* Visual feedback on the map: the block under the pointer, the selected building,
   and a ghost preview of a road or exit being drawn. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { Lot } from '../../model/buildings/lot';
import { worldX, worldZ } from '../../model/map/grid';
import { RAMP_BLOCKS, rampHeight } from '../../model/freeways/ramp-geometry';

/** Ghost colours by what building would do to a block. */
const GHOST_COLORS = { new: 0x4da3ff, change: 0xf5b83d, same: 0x9aa1ab, blocked: 0xf2545b } as const;
export type GhostStatus = keyof typeof GHOST_COLORS;

export interface GhostCell {
  index: number;
  status: GhostStatus;
  /** For ramp previews: block number along the ramp, to lift the ghost to the ramp's height. */
  rampStep?: number;
}

const MAXIMUM_GHOST_CELLS = 320;

export class MapOverlays {
  private readonly hover: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  private readonly selection: THREE.LineSegments;
  private readonly ghost: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.hover = new THREE.Mesh(new THREE.BoxGeometry(1, 0.06, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
    this.hover.visible = false;
    scene.add(this.hover);

    this.selection = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 0.5, 1.04)), new THREE.LineBasicMaterial({ color: 0x3d7be0 }));
    this.selection.visible = false;
    scene.add(this.selection);

    this.ghost = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 0.08, 0.96), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }), MAXIMUM_GHOST_CELLS);
    for (let cell = 0; cell < MAXIMUM_GHOST_CELLS; cell++) this.ghost.setColorAt(cell, this.color.setHex(0xffffff));
    this.ghost.count = 0;
    this.ghost.frustumCulled = false;
    scene.add(this.ghost);
  }

  /** Highlight a block in a colour, or hide the highlight with index -1. */
  showHover(index: number, colorHex: number): void {
    this.hover.visible = index >= 0;
    if (index < 0) return;
    this.hover.position.set(worldX(index), 0.04, worldZ(index));
    this.hover.material.color.setHex(colorHex);
  }

  /** Outline a building's lot, or a single block. Pass null to hide. */
  showSelection(selection: { lot: Lot | null; index: number } | null): void {
    this.selection.visible = selection !== null;
    if (!selection) return;
    const lot = selection.lot;
    if (lot) {
      this.selection.scale.set(lot.width, 1, lot.height);
      this.selection.position.set(lot.column + lot.width / 2 - HALF_GRID, 0.25, lot.row + lot.height / 2 - HALF_GRID);
    } else {
      this.selection.scale.set(1, 1, 1);
      this.selection.position.set(worldX(selection.index), 0.25, worldZ(selection.index));
    }
  }

  /** Show a drawing preview; freeway-level previews float at deck height. */
  showGhost(cells: readonly GhostCell[]): void {
    const shown = cells.slice(0, MAXIMUM_GHOST_CELLS);
    this.ghost.count = shown.length;
    shown.forEach((cell, cellNumber) => {
      const height = cell.rampStep !== undefined && cell.rampStep < RAMP_BLOCKS ? rampHeight(cell.rampStep + 0.5) + 0.05 : 0.05;
      this.matrix.makeTranslation(worldX(cell.index), height, worldZ(cell.index));
      this.ghost.setMatrixAt(cellNumber, this.matrix);
      this.ghost.setColorAt(cellNumber, this.color.setHex(GHOST_COLORS[cell.status]));
    });
    this.ghost.instanceMatrix.needsUpdate = true;
    if (this.ghost.instanceColor) this.ghost.instanceColor.needsUpdate = true;
  }

  clearGhost(): void {
    this.ghost.count = 0;
  }
}
