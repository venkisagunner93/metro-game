/* The flat ground of each block, coloured by what's on it. Grass blocks show the region plane instead.
   Slabs are batched by area, so a thousand blocks cost a handful of draw calls. */

import * as THREE from 'three';
import { GRID_SIZE } from '../config';
import type { CityMap } from '../model/city-map';
import { worldX, worldZ } from '../model/grid';
import { ROAD_TIERS } from '../model/road-tiers';
import type { Tile, TileKind } from '../model/tile';
import type { ChunkBatcher } from './chunk-batcher';
import type { MaterialLibrary, SharedGeometries } from './world-scene';

/** Ground colours per kind; kinds with two colours alternate in a light checker. */
const GROUND_COLORS: Readonly<Record<Exclude<TileKind, 'grass' | 'road'>, readonly number[]>> = {
  park: [0x7fbf68],
  R: [0xa9cf98],
  C: [0x9fbddf],
  I: [0xd6bf8a],
  School: [0xb7b0d8],
  Clinic: [0xe3c3cb],
  Police: [0xb4c2d9],
  Transit: [0x9aa1ab],
  Coal: [0x8d8478],
  elevated: [0x7d9466, 0x78905f],
};

export class GroundRenderer {
  private readonly slabs = new Map<number, THREE.Mesh>();

  constructor(
    private readonly batcher: ChunkBatcher,
    private readonly map: CityMap,
    private readonly materials: MaterialLibrary,
    private readonly geometries: SharedGeometries,
  ) {}

  refresh(index: number): void {
    const previous = this.slabs.get(index);
    if (previous) {
      this.batcher.remove(previous);
      this.slabs.delete(index);
    }
    const tile = this.map.tile(index);
    const color = GroundRenderer.colorFor(tile, index);
    if (color === null) return;
    const slab = new THREE.Mesh(this.geometries.box, this.materials.solid(color));
    slab.receiveShadow = true;
    slab.scale.set(1, 0.2, 1);
    // Roads sit flush with the region plane; everything else a hair above, so edges read.
    const topHeight = tile.isRoad ? 0 : 0.01;
    slab.position.set(worldX(index), topHeight - 0.1, worldZ(index));
    this.batcher.add(slab);
    this.slabs.set(index, slab);
  }

  /** The block's ground colour, or null for grass. */
  static colorFor(tile: Tile, index: number): number | null {
    if (tile.kind === 'grass') return null;
    if (tile.kind === 'road') return ROAD_TIERS[tile.mainRoadTier ?? 'small'].colorHex;
    const choices = GROUND_COLORS[tile.kind];
    return choices[(index * 7 + Math.floor(index / GRID_SIZE)) % choices.length] ?? null;
  }

  /** Forget every slab; the batcher is cleared by its owner. */
  clear(): void {
    this.slabs.clear();
  }
}
