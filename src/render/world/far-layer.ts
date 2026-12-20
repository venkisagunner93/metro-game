/* The far ring: every distant chunk as one flat square tinted by what is built there, plus freeways
   as dark ribbons, all in a single mesh. It is rebuilt only when the set of far chunks changes or
   the city has grown, and building it takes about a millisecond. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { DevelopmentTotals } from '../../model/world/city-totals';
import { CHUNK_SIZE } from '../../model/world/chunked-tile-store';
import { addDeckRibbon, type ChunkRoutePart } from './chunk-content';
import { disposeMergedGroup, TriangleSoup, type SurfaceMaterials } from './triangle-soup';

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
    [USE_COLORS.roads, totals.roadBlocks * 1.5],
  ];
  const total = weights.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0);
  if (total <= 0) return null;
  into.setRGB(0, 0, 0);
  for (const [color, weight] of weights) {
    const share = Math.max(0, weight) / total;
    into.r += color.r * share;
    into.g += color.g * share;
    into.b += color.b * share;
  }
  const coverage = Math.min(1, total / FULLY_BUILT);
  return into.lerpColors(OPEN_COUNTRY, into.clone(), 0.35 + 0.65 * coverage);
}

export interface FarChunk {
  chunkColumn: number;
  chunkRow: number;
  totals: DevelopmentTotals;
  routeParts: readonly ChunkRoutePart[];
}

export class FarLayer {
  private group: THREE.Group | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly materials: SurfaceMaterials,
  ) {}

  /** Replace the layer with these chunks. */
  rebuild(chunks: Iterable<FarChunk>): void {
    const soup = new TriangleSoup(this.materials);
    const color = new THREE.Color();
    for (const chunk of chunks) {
      const tint = farChunkColor(chunk.totals, color);
      if (tint) {
        const west = chunk.chunkColumn * CHUNK_SIZE - HALF_GRID;
        const north = chunk.chunkRow * CHUNK_SIZE - HALF_GRID;
        const east = west + CHUNK_SIZE;
        const south = north + CHUNK_SIZE;
        soup.addFlatQuad('matte', tint, [[west, 0.004, north], [west, 0.004, south], [east, 0.004, south], [east, 0.004, north]]);
      }
      for (const { route, part } of chunk.routeParts) addDeckRibbon(soup, route, part.from, part.to, 0.6, false);
    }
    this.clear();
    if (soup.isEmpty) return;
    this.group = soup.toGroup({ onlyClass: 'matte', castShadows: false });
    for (const mesh of this.group.children) mesh.receiveShadow = false;
    this.scene.add(this.group);
  }

  get meshCount(): number {
    return this.group?.children.length ?? 0;
  }

  clear(): void {
    if (!this.group) return;
    this.scene.remove(this.group);
    disposeMergedGroup(this.group);
    this.group = null;
  }
}
