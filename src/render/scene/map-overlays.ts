/* Visual feedback on the map: the block under the pointer, the selected building, a smooth
   preview of a road being drawn (a band along its centre line, like the freeway planner's), and a
   ghost preview of an exit's ramps. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { Lot } from '../../model/buildings/lot';
import type { FrontageStore } from '../../model/map/storage/frontage-store';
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

/** A road being drawn: its centre line (in blocks), width in blocks, and whether it can be built. */
export interface RoadPreview {
  centreLine: readonly (readonly [number, number])[];
  width: number;
  buildable: boolean;
}

const PREVIEW_COLORS = { buildable: 0x4da3ff, blocked: 0xf2545b } as const;
const PREVIEW_HEIGHT = 0.07;
const ZONING_GRID_HEIGHT = 0.035;
const PREVIEW_DASH = 0.3;

export class MapOverlays {
  private readonly hover: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  private readonly selection: THREE.LineSegments;
  private readonly ghost: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  private readonly cursor: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private roadPreview: THREE.Group | null = null;
  private zoningGrid: THREE.LineSegments | null = null;
  private zoningGridVersion = -1;
  private readonly previewBand = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
  private readonly previewLine = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });

  constructor(private readonly scene: THREE.Scene) {
    this.cursor = new THREE.Mesh(new THREE.CircleGeometry(0.28, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }));
    this.cursor.visible = false;
    this.cursor.renderOrder = 4;
    scene.add(this.cursor);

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
  showHover(index: number, colorHex: number, cell?: { column: number; row: number; tangentColumn: number; tangentRow: number }): void {
    this.hover.visible = index >= 0 || cell !== undefined;
    if (!this.hover.visible) return;
    // A zoning cell beside a road off the grid is highlighted where it lies, turned with its road.
    if (cell) {
      this.hover.position.set(cell.column - HALF_GRID, 0.04, cell.row - HALF_GRID);
      this.hover.rotation.y = Math.atan2(-cell.tangentRow, cell.tangentColumn);
    } else {
      this.hover.position.set(worldX(index), 0.04, worldZ(index));
      this.hover.rotation.y = 0;
    }
    this.hover.material.color.setHex(colorHex);
  }

  /**
   * Outline the zoning cells along roads off the grid (while zoning), or hide them with null. The
   * lines are rebuilt only when the cells have changed.
   */
  showZoningGrid(frontage: FrontageStore | null): void {
    if (!frontage) {
      if (this.zoningGrid) this.zoningGrid.visible = false;
      return;
    }
    if (!this.zoningGrid || this.zoningGridVersion !== frontage.version) {
      const positions: number[] = [];
      for (const cell of frontage.all()) {
        const corner = (along: number, across: number) => [
          cell.column + cell.tangentColumn * along - cell.tangentRow * across - HALF_GRID,
          ZONING_GRID_HEIGHT,
          cell.row + cell.tangentRow * along + cell.tangentColumn * across - HALF_GRID,
        ] as const;
        const corners = [corner(-0.5, -0.5), corner(-0.5, 0.5), corner(0.5, 0.5), corner(0.5, -0.5)];
        for (let side = 0; side < 4; side++) positions.push(...(corners[side] as readonly number[]), ...(corners[(side + 1) % 4] as readonly number[]));
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      if (this.zoningGrid) {
        this.zoningGrid.geometry.dispose();
        this.zoningGrid.geometry = geometry;
      } else {
        this.zoningGrid = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
        this.zoningGrid.frustumCulled = false;
        this.zoningGrid.renderOrder = 3;
        this.scene.add(this.zoningGrid);
      }
      this.zoningGridVersion = frontage.version;
    }
    this.zoningGrid.visible = true;
  }

  /** A round marker where a road would start, at a point in blocks; null hides it. */
  showCursor(point: readonly [number, number] | null, colorHex = 0xffffff): void {
    this.cursor.visible = point !== null;
    if (!point) return;
    this.cursor.position.set(point[0] - HALF_GRID, PREVIEW_HEIGHT + 0.01, point[1] - HALF_GRID);
    this.cursor.material.color.setHex(colorHex);
  }

  /** Show the road being drawn as a smooth band with a dashed centre line, or hide it with null. */
  showRoadPreview(preview: RoadPreview | null): void {
    if (this.roadPreview) {
      this.scene.remove(this.roadPreview);
      this.roadPreview.traverse((child) => { if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose(); });
      this.roadPreview = null;
    }
    if (!preview || preview.centreLine.length < 2) return;
    this.previewBand.color.setHex(preview.buildable ? PREVIEW_COLORS.buildable : PREVIEW_COLORS.blocked);
    const group = new THREE.Group();
    group.add(this.strip(preview.centreLine, preview.width / 2, false, this.previewBand));
    group.add(this.strip(preview.centreLine, 0.04, true, this.previewLine));
    // A dot at each end.
    for (const end of [preview.centreLine[0], preview.centreLine[preview.centreLine.length - 1]]) {
      if (!end) continue;
      const dot = new THREE.Mesh(new THREE.CircleGeometry(Math.min(0.4, preview.width / 2), 20).rotateX(-Math.PI / 2), this.previewLine);
      dot.position.set(end[0] - HALF_GRID, PREVIEW_HEIGHT + 0.005, end[1] - HALF_GRID);
      group.add(dot);
    }
    for (const child of group.children) child.renderOrder = 3;
    this.scene.add(group);
    this.roadPreview = group;
  }

  /**
   * A flat strip `halfWidth` either side of a line, solid or dashed. Each point's sideways offset is
   * shared by the pieces either side of it (mitred at corners), so the strip stays whole on curves.
   */
  private strip(line: readonly (readonly [number, number])[], halfWidth: number, dashed: boolean, material: THREE.Material): THREE.Mesh {
    const points = line.filter((point, pointNumber) => {
      const previous = line[pointNumber - 1];
      return !previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) > 1e-6;
    });
    // Sideways offsets at each point: the average of the neighbouring segments' normals.
    const across = points.map((_point, pointNumber) => {
      const before = points[Math.max(0, pointNumber - 1)] as readonly [number, number];
      const after = points[Math.min(points.length - 1, pointNumber + 1)] as readonly [number, number];
      const here = points[pointNumber] as readonly [number, number];
      const normalOf = (from: readonly [number, number], to: readonly [number, number]): [number, number] => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
        return [-(to[1] - from[1]) / length, (to[0] - from[0]) / length];
      };
      const incoming = pointNumber > 0 ? normalOf(before, here) : normalOf(here, after);
      const outgoing = pointNumber < points.length - 1 ? normalOf(here, after) : incoming;
      const sumX = incoming[0] + outgoing[0];
      const sumZ = incoming[1] + outgoing[1];
      const sumLength = Math.hypot(sumX, sumZ) || 1;
      // Lengthen the offset at a corner so the strip keeps its width (capped for very sharp turns).
      const cosine = Math.max(0.5, (incoming[0] * outgoing[0] + incoming[1] * outgoing[1] + 1) / 2);
      const scale = halfWidth / Math.sqrt(cosine);
      return [sumX / sumLength * scale, sumZ / sumLength * scale] as const;
    });

    const positions: number[] = [];
    let travelled = 0;
    for (let pointNumber = 1; pointNumber < points.length; pointNumber++) {
      const from = points[pointNumber - 1] as readonly [number, number];
      const to = points[pointNumber] as readonly [number, number];
      const fromAcross = across[pointNumber - 1] as readonly [number, number];
      const toAcross = across[pointNumber] as readonly [number, number];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const pieces = dashed ? Math.max(1, Math.ceil(length / (PREVIEW_DASH / 2))) : 1;
      for (let piece = 0; piece < pieces; piece++) {
        const start = piece / pieces;
        const end = (piece + 1) / pieces;
        if (dashed && Math.floor((travelled + length * (start + end) / 2) / PREVIEW_DASH) % 2 === 1) continue;
        const corner = (amount: number, side: number) => {
          const x = from[0] + (to[0] - from[0]) * amount + side * (fromAcross[0] + (toAcross[0] - fromAcross[0]) * amount);
          const z = from[1] + (to[1] - from[1]) * amount + side * (fromAcross[1] + (toAcross[1] - fromAcross[1]) * amount);
          return [x - HALF_GRID, PREVIEW_HEIGHT, z - HALF_GRID];
        };
        positions.push(...corner(start, 1), ...corner(start, -1), ...corner(end, -1), ...corner(start, 1), ...corner(end, -1), ...corner(end, 1));
      }
      travelled += length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return new THREE.Mesh(geometry, material);
  }

  /** Outline a building's lot, or a single block. Pass null to hide. */
  showSelection(selection: { lot: Lot | null; index: number } | null): void {
    this.selection.visible = selection !== null;
    if (!selection) return;
    const lot = selection.lot;
    if (lot) {
      this.selection.scale.set(lot.width, 1, lot.height);
      this.selection.position.set(lot.centreColumn - HALF_GRID, 0.25, lot.centreRow - HALF_GRID);
      this.selection.rotation.y = lot.site?.angle ?? 0;
    } else {
      this.selection.scale.set(1, 1, 1);
      this.selection.position.set(worldX(selection.index), 0.25, worldZ(selection.index));
      this.selection.rotation.y = 0;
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
