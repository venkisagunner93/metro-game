/* The far ring: every distant chunk as one flat square tinted by what is built there, plus freeways
   as dark ribbons. Squares and ribbon pieces are instances of two meshes, so refreshing the layer
   (which happens whenever a nearer chunk lands or the camera crosses a chunk) only rewrites instance
   matrices and colours: well under a millisecond, with nothing to allocate. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import { FREEWAY_HALF_WIDTH } from '../../model/freeways/freeway-network';
import type { DevelopmentTotals } from '../../model/map/storage/city-totals';
import { CHUNK_SIZE, type ChunkBounds } from '../../model/map/storage/chunked-tile-store';
import type { ChunkRoutePart } from './chunk-builders';

const BLOCKS_PER_CHUNK = CHUNK_SIZE * CHUNK_SIZE;
/** Colours of the region plane and of each use, as seen from far away. */
const OPEN_COUNTRY = new THREE.Color(0x84ae6a);
const USE_COLORS = {
  homes: new THREE.Color(0xc9d6b0),
  shops: new THREE.Color(0xa9bdd6),
  industry: new THREE.Color(0xc8b48a),
  services: new THREE.Color(0xb7b0d8),
  roads: new THREE.Color(0x7a7f87),
};
/** Levels (or blocks) per chunk at which the chunk looks fully built up. */
const FULLY_BUILT = BLOCKS_PER_CHUNK * 0.9;
const RIBBON_COLOR = 0x5a5f66;
const RIBBON_HEIGHT = 0.6;
const STARTING_CAPACITY = 256;

/**
 * The colour a chunk shows from far away, or null when nothing is built (the region plane shows).
 * Each use contributes its colour in proportion to its share; the more is built, the further the
 * colour moves from open country.
 */
export function farChunkColor(totals: DevelopmentTotals, into = new THREE.Color()): THREE.Color | null {
  const weights: [THREE.Color, number][] = [
    [USE_COLORS.homes, totals.homeLevels],
    [USE_COLORS.shops, totals.commercialLevels],
    [USE_COLORS.industry, totals.industrialLevels],
    [USE_COLORS.services, totals.serviceBlocks * 2],
    // Streets are thin between buildings: from afar the buildings' colours dominate.
    [USE_COLORS.roads, totals.roadBlocks * 0.4],
  ];
  const total = weights.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0);
  if (total <= 0) return null;
  let red = 0;
  let green = 0;
  let blue = 0;
  for (const [color, weight] of weights) {
    const share = Math.max(0, weight) / total;
    red += color.r * share;
    green += color.g * share;
    blue += color.b * share;
  }
  const coverage = Math.min(1, total / FULLY_BUILT);
  const strength = 0.35 + 0.65 * coverage;
  return into.setRGB(
    OPEN_COUNTRY.r + (red - OPEN_COUNTRY.r) * strength,
    OPEN_COUNTRY.g + (green - OPEN_COUNTRY.g) * strength,
    OPEN_COUNTRY.b + (blue - OPEN_COUNTRY.b) * strength,
  );
}

export interface FarChunk {
  chunkColumn: number;
  chunkRow: number;
  totals: DevelopmentTotals;
  /** Where in the chunk anything is built; the square covers just that. Null for the whole chunk. */
  bounds: ChunkBounds | null;
  routeParts: readonly ChunkRoutePart[];
}

/** One instanced mesh whose capacity doubles when it runs out. */
class GrowingInstances {
  mesh: THREE.InstancedMesh;
  count = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly withColors: boolean,
  ) {
    this.mesh = this.create(STARTING_CAPACITY);
  }

  private create(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    if (this.withColors) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.count = 0;
    // The layer covers the whole view: culling it as one object would never skip it.
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  begin(): void {
    this.count = 0;
  }

  add(matrix: THREE.Matrix4, color?: THREE.Color): void {
    if (this.count >= this.mesh.instanceMatrix.count) {
      const larger = this.create(this.mesh.instanceMatrix.count * 2);
      for (let instance = 0; instance < this.count; instance++) {
        this.mesh.getMatrixAt(instance, scratchMatrix);
        larger.setMatrixAt(instance, scratchMatrix);
        if (this.withColors) {
          this.mesh.getColorAt(instance, scratchColor);
          larger.setColorAt(instance, scratchColor);
        }
      }
      this.scene.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = larger;
    }
    this.mesh.setMatrixAt(this.count, matrix);
    if (color) this.mesh.setColorAt(this.count, color);
    this.count++;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.dispose();
  }
}

const scratchMatrix = new THREE.Matrix4();
const scratchColor = new THREE.Color();
const scratchPosition = new THREE.Vector3();
const scratchRotation = new THREE.Quaternion();
const scratchScale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class FarLayer {
  private readonly squares: GrowingInstances;
  private readonly ribbons: GrowingInstances;

  constructor(scene: THREE.Scene) {
    // A unit square lying flat, its corner at the origin.
    const square = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0.5);
    // Shaded like the region plane underneath, so tinted squares sit in the same light.
    // Pulled towards the camera in depth so they never flicker against the plane a hair below.
    this.squares = new GrowingInstances(scene, square, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), true);
    // A unit strip along x, centred across.
    const strip = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    this.ribbons = new GrowingInstances(scene, strip, new THREE.MeshStandardMaterial({ color: RIBBON_COLOR, roughness: 0.85, metalness: 0.02 }), false);
  }

  /** Show exactly these chunks. */
  rebuild(chunks: Iterable<FarChunk>): void {
    this.squares.begin();
    this.ribbons.begin();
    for (const chunk of chunks) {
      const tint = farChunkColor(chunk.totals, scratchColor);
      if (tint) {
        const bounds = chunk.bounds ?? { minColumn: 0, minRow: 0, maxColumn: CHUNK_SIZE - 1, maxRow: CHUNK_SIZE - 1 };
        scratchMatrix
          .makeScale(bounds.maxColumn - bounds.minColumn + 1, 1, bounds.maxRow - bounds.minRow + 1)
          .setPosition(chunk.chunkColumn * CHUNK_SIZE + bounds.minColumn - HALF_GRID, 0.004, chunk.chunkRow * CHUNK_SIZE + bounds.minRow - HALF_GRID);
        this.squares.add(scratchMatrix, tint);
      }
      for (const { route, part } of chunk.routeParts) this.addRibbon(route, part.from, part.to);
    }
    this.squares.end();
    this.ribbons.end();
  }

  /** A route's stretch as straight pieces, one per four samples (two blocks): smooth enough from afar. */
  private addRibbon(route: ChunkRoutePart['route'], from: number, to: number): void {
    for (let start = from; start < to; start += 4) {
      const end = Math.min(to, start + 4);
      const near = route.frame(start);
      const far = route.frame(end);
      const deltaX = far.column - near.column;
      const deltaZ = far.row - near.row;
      const length = Math.hypot(deltaX, deltaZ);
      if (length < 1e-6) continue;
      scratchRotation.setFromAxisAngle(UP, Math.atan2(-deltaZ, deltaX));
      scratchPosition.set(near.column - HALF_GRID, RIBBON_HEIGHT, near.row - HALF_GRID);
      scratchScale.set(length, 1, FREEWAY_HALF_WIDTH * 2);
      this.ribbons.add(scratchMatrix.compose(scratchPosition, scratchRotation, scratchScale));
    }
  }

  get meshCount(): number {
    return (this.squares.count ? 1 : 0) + (this.ribbons.count ? 1 : 0);
  }

  clear(): void {
    this.squares.begin();
    this.squares.end();
    this.ribbons.begin();
    this.ribbons.end();
  }
}
