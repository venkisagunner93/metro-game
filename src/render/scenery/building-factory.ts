/* 3D models for buildings: one per lot, plus services and parks. Variety comes from a generator
   seeded by the lot or block, so a model rebuilt later looks the same. Levels 1–3 grow from houses
   and shops to towers. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { Lot } from '../../model/buildings/lot';
import { SeededRandom, randomBetween, type RandomSource } from '../../model/shared/random';
import type { Tile } from '../../model/map/tile';
import { PartBuilder } from './geometry-helpers';
import type { AddTree, MaterialLibrary, SharedGeometries } from '../scene/world-scene';

/** A finished model and the world positions of its chimney tops (where smoke rises). */
export interface BuiltModel {
  group: THREE.Group;
  chimneyTops: THREE.Vector3[];
}

/** Base colours per material family; each building shifts hue, saturation and lightness a little. */
const PALETTES = {
  wall: [0xf1e7d6, 0xe9d3c4, 0xc96f53, 0xb5523b, 0xd8c27a, 0xa9c3a0, 0x9fb8cc, 0xe8b7a0, 0xd9d4cc, 0xf4f1ea, 0xc7a98b, 0x8fa9b8],
  roof: [0xb5523b, 0x8e4a3a, 0x6b6f78, 0x9a6a3e, 0x4f6d7a, 0x5d7a4a, 0x7a4f6d, 0x3f4650],
  glass: [0x7ea6cf, 0x9bb7c9, 0x6f8fb3, 0x5f7fa6, 0x6fa8a0, 0x8fb8a8, 0xa89f8f, 0x8c8fa6, 0x5a7a8c, 0x9a8fb8],
  shop: [0xf2efe8, 0xe8e2d6, 0xf3d9c4, 0xd9e6ef, 0xe4efd9, 0xf0e3b5, 0xe6d3e6],
  shed: [0xc9b48a, 0xb9a27a, 0xa8785a, 0x8f8f7a, 0x9aa0a6, 0xb8a890, 0x7d8a8c],
} as const;
type PaletteName = keyof typeof PALETTES;

const AWNING_COLORS = [0xd45d4c, 0x3d7be0, 0x2f9a68, 0xe0a83a];
const SERVICE_COLORS = { School: 0xa3533f, Clinic: 0xf4f4f2, Police: 0x3c5c94, Transit: 0x3d7be0 } as const;

const WINDOW_SPACING = 0.14;
const WINDOW_SIZE = { width: 0.065, height: 0.085, depth: 0.014 };

export class BuildingFactory {
  private readonly darkWindow = new THREE.MeshStandardMaterial({ color: 0x2a3442, roughness: 0.35, metalness: 0.4 });
  private readonly hsl = { h: 0, s: 0, l: 0 };
  private readonly scratchColor = new THREE.Color();

  constructor(
    private readonly materials: MaterialLibrary,
    private readonly geometries: SharedGeometries,
    private readonly addTree: AddTree,
  ) {}

  /** Variety for the model being built: seeded by the lot or block, so a rebuild looks the same. */
  private random: RandomSource = new SeededRandom(1);

  /** A seed from a block or lot identity and its 0–1 look seed. */
  private static seedFor(identity: number, lookSeed: number): number {
    return (Math.imul(identity, 2654435761) ^ Math.floor(lookSeed * 4294967296)) >>> 0;
  }

  private between(low: number, high: number): number {
    return randomBetween(this.random, low, high);
  }

  /** A colour from a palette, nudged so neighbouring buildings never match exactly. */
  private variedColor(palette: PaletteName, lightnessRange = 0.07): number {
    const choices = PALETTES[palette];
    this.scratchColor.setHex(choices[Math.floor(this.random.next() * choices.length)] ?? choices[0]);
    this.scratchColor.getHSL(this.hsl);
    this.scratchColor.setHSL(
      (this.hsl.h + this.between(-0.03, 0.03) + 1) % 1,
      Math.max(0, Math.min(1, this.hsl.s + this.between(-0.08, 0.08))),
      Math.max(0.12, Math.min(0.92, this.hsl.l + this.between(-lightnessRange, lightnessRange))),
    );
    // Quantise so near-identical colours share one cached material.
    const quantise = (channel: number) => Math.round(channel * 31) / 31;
    this.scratchColor.setRGB(quantise(this.scratchColor.r), quantise(this.scratchColor.g), quantise(this.scratchColor.b));
    return this.scratchColor.getHex();
  }

  /**
   * Window panes on all four faces, one per bay on every floor, each lit or dark at random.
   * Panes are instanced: one draw call for lit ones, one for dark ones.
   */
  private addWindows(group: THREE.Group, width: number, depth: number, height: number, firstFloor = 0.18, floorHeight = 0.28, centreX = 0, centreZ = 0): void {
    const lit: [number, number, number, boolean][] = [];
    const dark: [number, number, number, boolean][] = [];
    for (let floor = firstFloor; floor < height - 0.1; floor += floorHeight) {
      const litShare = 0.12 + this.random.next() * 0.7;
      const row = (length: number, place: (along: number) => [number, number, number, boolean]) => {
        const bays = Math.max(1, Math.floor((length - 0.06) / WINDOW_SPACING));
        const bayWidth = length / bays;
        for (let bay = 0; bay < bays; bay++) (this.random.next() < litShare ? lit : dark).push(place(-length / 2 + bayWidth * (bay + 0.5)));
      };
      row(width, (along) => [centreX + along, floor, centreZ + depth / 2 + 0.007, false]);
      row(width, (along) => [centreX + along, floor, centreZ - depth / 2 - 0.007, false]);
      row(depth, (along) => [centreX + width / 2 + 0.007, floor, centreZ + along, true]);
      row(depth, (along) => [centreX - width / 2 - 0.007, floor, centreZ + along, true]);
    }
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const noRotation = new THREE.Quaternion();
    for (const [panes, material] of [[lit, this.materials.litWindow], [dark, this.darkWindow]] as const) {
      if (!panes.length) continue;
      const instances = new THREE.InstancedMesh(this.geometries.box, material, panes.length);
      panes.forEach(([paneX, paneY, paneZ, onSideFace], paneNumber) => {
        position.set(paneX, paneY + 0.05, paneZ);
        scale.set(onSideFace ? WINDOW_SIZE.depth : WINDOW_SIZE.width, WINDOW_SIZE.height, onSideFace ? WINDOW_SIZE.width : WINDOW_SIZE.depth);
        matrix.compose(position, noRotation, scale);
        instances.setMatrixAt(paneNumber, matrix);
      });
      instances.instanceMatrix.needsUpdate = true;
      group.add(instances);
    }
  }

  private addChimney(group: THREE.Group, x: number, z: number, height: number, chimneyTops: THREE.Vector3[]): void {
    const chimney = new THREE.Mesh(this.geometries.cylinder, this.materials.solid(0x8a8178));
    chimney.scale.set(0.12, height, 0.12);
    chimney.position.set(x, height / 2, z);
    chimney.castShadow = true;
    group.add(chimney);
    chimneyTops.push(new THREE.Vector3(x, height, z));
  }

  private finish(group: THREE.Group, x: number, z: number, chimneyTops: THREE.Vector3[]): BuiltModel {
    group.position.set(x, 0, z);
    group.updateMatrixWorld(true);
    return { group, chimneyTops: chimneyTops.map((top) => group.localToWorld(top.clone())) };
  }

  /* ---------- services and parks (one block, or a multi-block service drawn from its anchor) ---------- */

  /** The model for a non-lot block, or null for blocks that show no building. */
  buildBlock(tile: Tile, index: number, centreX: number, centreZ: number): BuiltModel | null {
    this.random = new SeededRandom(BuildingFactory.seedFor(index, tile.seed));
    const group = new THREE.Group();
    const parts = new PartBuilder(group, this.geometries);
    const chimneyTops: THREE.Vector3[] = [];
    const solid = (color: number) => this.materials.solid(color);
    const cast = true;

    if (tile.kind === 'park') {
      for (let tree = 0; tree < 3; tree++) this.addTree(group, (this.random.next() - 0.5) * 0.7, (this.random.next() - 0.5) * 0.7, 0.7 + this.random.next() * 0.4, this.random);
    } else if (tile.serviceRole === 'anchor') {
      // Multi-block services are offset from the anchor so they cover the whole footprint.
      switch (tile.kind) {
        case 'School':
          parts.box(solid(SERVICE_COLORS.School), 1.7, 0.55, 1.2, 0.5, 0.35, 0, cast);
          this.addWindows(group, 1.7, 1.2, 0.55, 0.2, 0.25, 0.5, 0.35);
          parts.box(solid(0xdddddd), 0.05, 0.9, 0.05, -0.2, -0.2, 0, cast);
          parts.box(solid(0x3d7be0), 0.3, 0.18, 0.02, -0.05, -0.2, 0.72);
          break;
        case 'Clinic':
          parts.box(solid(SERVICE_COLORS.Clinic), 1.6, 0.9, 1.6, 0.5, 0.5, 0, cast);
          this.addWindows(group, 1.6, 1.6, 0.9, 0.2, 0.25, 0.5, 0.5);
          parts.box(solid(0xd23b4a), 0.5, 0.04, 0.14, 0.5, 0.5, 0.92);
          parts.box(solid(0xd23b4a), 0.14, 0.04, 0.5, 0.5, 0.5, 0.92);
          break;
        case 'Police':
          parts.box(solid(SERVICE_COLORS.Police), 1.6, 0.6, 1.4, 0.5, 0.4, 0, cast);
          this.addWindows(group, 1.6, 1.4, 0.6, 0.2, 0.25, 0.5, 0.4);
          parts.box(this.materials.lampHead, 0.2, 0.1, 0.2, 0.5, 0.4, 0.6);
          break;
        case 'Transit':
          parts.box(solid(0xb7bcc4), 1.8, 0.08, 0.7, 0.5, 0, 0, cast);
          parts.box(solid(0x3d7be0), 1.8, 0.05, 0.8, 0.5, 0, 0.5, cast);
          for (const postX of [-0.3, 0.5, 1.3]) parts.box(solid(0x6b6f78), 0.05, 0.5, 0.05, postX, 0.3, 0, cast);
          break;
        case 'Coal': {
          parts.box(solid(0x5b5148), 2.2, 1.0, 1.6, 1, 0.6, 0, cast);
          this.addChimney(group, 0.2, 1.8, 2.6, chimneyTops);
          this.addChimney(group, 0.8, 1.8, 2.6, chimneyTops);
          const coolingTower = new THREE.Mesh(this.geometries.cylinder, solid(0x9a948c));
          coolingTower.scale.set(0.9, 1.4, 0.9);
          coolingTower.position.set(1.9, 0.7, 1.6);
          coolingTower.castShadow = true;
          group.add(coolingTower);
          break;
        }
        default:
          return null;
      }
    } else if (tile.serviceRole === 'single' && (tile.kind === 'School' || tile.kind === 'Clinic' || tile.kind === 'Police' || tile.kind === 'Transit')) {
      // A service the player placed: one block, a simple building in the service's colour.
      parts.box(solid(SERVICE_COLORS[tile.kind]), 0.78, 0.55, 0.78, 0, 0, 0, cast);
      this.addWindows(group, 0.78, 0.78, 0.55, 0.2, 0.25);
    } else {
      return null;
    }
    return this.finish(group, centreX, centreZ, chimneyTops);
  }

  /* ---------- lots ---------- */

  buildLot(lot: Lot): BuiltModel {
    this.random = new SeededRandom(BuildingFactory.seedFor(lot.id, lot.seed));
    const group = new THREE.Group();
    const chimneyTops: THREE.Vector3[] = [];
    if (lot.zone === 'R') this.buildHomes(group, lot);
    else if (lot.zone === 'C') this.buildCommercial(group, lot);
    else this.buildIndustry(group, lot, chimneyTops);
    // Beside a road off the grid the building turns to face it, moved clear of it.
    const facing = lot.facing;
    if (facing) group.rotation.y = facing.angle;
    return this.finish(group, lot.column + lot.width / 2 + (facing?.shiftColumn ?? 0) - HALF_GRID, lot.row + lot.height / 2 + (facing?.shiftRow ?? 0) - HALF_GRID, chimneyTops);
  }

  /** Unit vector towards the lot's street. */
  private static frontDirection(lot: Lot): { frontX: number; frontZ: number } {
    return {
      frontX: lot.frontage === 'W' ? -1 : lot.frontage === 'E' ? 1 : 0,
      frontZ: lot.frontage === 'N' ? -1 : lot.frontage === 'S' ? 1 : 0,
    };
  }

  private buildHomes(group: THREE.Group, lot: Lot): void {
    const parts = new PartBuilder(group, this.geometries);
    const { width, height: depth } = lot;
    const narrowSide = Math.min(width, depth);
    const { frontX, frontZ } = BuildingFactory.frontDirection(lot);
    const cast = true;

    if (lot.level === 1) {
      // A house per block, set towards the street, with a hip roof and maybe a tree behind.
      for (let rowOffset = 0; rowOffset < depth; rowOffset++) {
        for (let columnOffset = 0; columnOffset < width; columnOffset++) {
          const blockX = columnOffset - width / 2 + 0.5;
          const blockZ = rowOffset - depth / 2 + 0.5;
          const size = this.between(0.42, 0.56);
          const wallHeight = this.between(0.24, 0.4);
          const houseX = blockX + frontX * 0.12 + this.between(-0.06, 0.06);
          const houseZ = blockZ + frontZ * 0.12 + this.between(-0.06, 0.06);
          parts.box(this.materials.solid(this.variedColor('wall')), size, wallHeight, size, houseX, houseZ, 0, cast);
          const roof = new THREE.Mesh(this.geometries.pyramid, this.materials.solid(this.variedColor('roof')));
          roof.scale.set(size * 1.45, this.between(0.18, 0.3), size * 1.45);
          roof.rotation.y = Math.PI / 4;
          roof.position.set(houseX, wallHeight + roof.scale.y / 2, houseZ);
          roof.castShadow = true;
          group.add(roof);
          parts.box(this.materials.litWindow, 0.1, 0.1, 0.02, houseX + frontX * (size / 2 + 0.01), houseZ + frontZ * (size / 2 + 0.01), 0.08);
          if (this.random.next() < 0.5) this.addTree(group, blockX - frontX * 0.3 + this.between(-0.1, 0.1), blockZ - frontZ * 0.3 + this.between(-0.1, 0.1), this.between(0.6, 0.9), this.random);
        }
      }
      return;
    }

    const wall = this.materials.solid(this.variedColor('wall'));
    if (lot.level === 2) {
      // An apartment block filling the lot.
      const height = this.between(0.55, 1.1) + 0.12 * (lot.area - 1);
      const buildingWidth = width - this.between(0.2, 0.32);
      const buildingDepth = depth - this.between(0.2, 0.32);
      parts.box(wall, buildingWidth, height, buildingDepth, 0, 0, 0, cast);
      this.addWindows(group, buildingWidth, buildingDepth, height);
      parts.box(this.materials.solid(this.variedColor('roof')), buildingWidth + 0.04, 0.05, buildingDepth + 0.04, 0, 0, height, cast);
      if (lot.area >= 4) parts.box(this.materials.solid(0x6b6f78), buildingWidth * 0.3, 0.16, buildingDepth * 0.3, buildingWidth * 0.2, -buildingDepth * 0.2, height, cast);
      return;
    }

    // Level 3: a tower, on a podium when the lot is big enough.
    const height = this.between(1.4, 2.8) + 0.7 * (narrowSide - 1) + this.between(0, 0.6) * (lot.area > 4 ? 1 : 0);
    const podiumHeight = narrowSide >= 2 ? 0.36 : 0;
    if (podiumHeight) {
      parts.box(wall, width - 0.2, podiumHeight, depth - 0.2, 0, 0, 0, cast);
      this.addWindows(group, width - 0.2, depth - 0.2, podiumHeight);
    }
    const towerWidth = narrowSide >= 2 ? narrowSide * this.between(0.45, 0.6) : width - 0.32;
    const towerDepth = narrowSide >= 2 ? narrowSide * this.between(0.45, 0.6) : depth - 0.32;
    parts.box(wall, towerWidth, height, towerDepth, 0, 0, podiumHeight, cast);
    this.addWindows(group, towerWidth, towerDepth, height + podiumHeight, podiumHeight + 0.18);
    parts.box(this.materials.solid(0x6b6f78), towerWidth * 0.6, 0.16, towerDepth * 0.6, 0, 0, podiumHeight + height, cast);
  }

  private buildCommercial(group: THREE.Group, lot: Lot): void {
    const parts = new PartBuilder(group, this.geometries);
    const { width, height: depth } = lot;
    const narrowSide = Math.min(width, depth);
    const { frontX, frontZ } = BuildingFactory.frontDirection(lot);
    const cast = true;

    if (lot.level === 1) {
      // A row of shops with an awning and lit shop windows on the street side.
      const height = this.between(0.3, 0.5);
      const buildingWidth = width - 0.16;
      const buildingDepth = depth - 0.16;
      parts.box(this.materials.solid(this.variedColor('shop')), buildingWidth, height, buildingDepth, 0, 0, 0, cast);
      const awning = this.materials.solid(AWNING_COLORS[Math.floor(this.random.next() * AWNING_COLORS.length)] ?? 0xd45d4c);
      const shopWindow = () => (this.random.next() < 0.8 ? this.materials.litWindow : this.darkWindow);
      const frontEdgeX = frontX * (width / 2 - 0.08);
      const frontEdgeZ = frontZ * (depth / 2 - 0.08);
      if (frontZ) {
        parts.box(awning, buildingWidth + 0.02, 0.05, 0.22, 0, frontEdgeZ + frontZ * 0.06, height - 0.06, cast);
        const bays = Math.max(2, Math.floor(buildingWidth / 0.2));
        for (let bay = 0; bay < bays; bay++) parts.box(shopWindow(), 0.11, 0.12, 0.02, -buildingWidth / 2 + buildingWidth / bays * (bay + 0.5), frontEdgeZ + frontZ * 0.01, 0.07);
      } else {
        parts.box(awning, 0.22, 0.05, buildingDepth + 0.02, frontEdgeX + frontX * 0.06, 0, height - 0.06, cast);
        const bays = Math.max(2, Math.floor(buildingDepth / 0.2));
        for (let bay = 0; bay < bays; bay++) parts.box(shopWindow(), 0.02, 0.12, 0.11, frontEdgeX + frontX * 0.01, -buildingDepth / 2 + buildingDepth / bays * (bay + 0.5), 0.07);
      }
      return;
    }

    if (lot.level === 2) {
      // A glass office, sometimes with a smaller storey on top.
      const height = this.between(0.9, 1.9) + 0.35 * (narrowSide - 1);
      const buildingWidth = width - 0.22;
      const buildingDepth = depth - 0.22;
      const glass = this.materials.solid(this.variedColor('glass'), { metalness: 0.3, roughness: 0.4 });
      parts.box(glass, buildingWidth, height, buildingDepth, 0, 0, 0, cast);
      this.addWindows(group, buildingWidth, buildingDepth, height, 0.15, 0.22);
      if (this.random.next() < 0.5) {
        const upperHeight = this.between(0.3, 0.7);
        parts.box(glass, buildingWidth * 0.6, upperHeight, buildingDepth * 0.6, 0, 0, height, cast);
        this.addWindows(group, buildingWidth * 0.6, buildingDepth * 0.6, height + upperHeight, height + 0.15, 0.22);
      }
      return;
    }

    // Level 3: a skyscraper with a crown and an antenna.
    const glass = this.materials.solid(this.variedColor('glass'), { metalness: 0.45, roughness: 0.3 });
    const height = this.between(2.4, 4.6) + 1.2 * (narrowSide - 1);
    const podiumHeight = narrowSide >= 2 ? 0.42 : 0;
    if (podiumHeight) {
      parts.box(this.materials.solid(this.variedColor('shop', 0.04)), width - 0.18, podiumHeight, depth - 0.18, 0, 0, 0, cast);
      this.addWindows(group, width - 0.18, depth - 0.18, podiumHeight, 0.15, 0.22);
    }
    const towerWidth = narrowSide >= 2 ? narrowSide * this.between(0.48, 0.62) : width - 0.3;
    const towerDepth = narrowSide >= 2 ? narrowSide * this.between(0.48, 0.62) : depth - 0.3;
    parts.box(glass, towerWidth, height, towerDepth, 0, 0, podiumHeight, cast);
    this.addWindows(group, towerWidth, towerDepth, height + podiumHeight, podiumHeight + 0.15, 0.22);
    const crownWidth = towerWidth * this.between(0.5, 0.7);
    const crownDepth = towerDepth * this.between(0.5, 0.7);
    const crownHeight = this.between(0.25, 0.8);
    parts.box(glass, crownWidth, crownHeight, crownDepth, 0, 0, podiumHeight + height, cast);
    this.addWindows(group, crownWidth, crownDepth, podiumHeight + height + crownHeight, podiumHeight + height + 0.15, 0.22);
    const antenna = new THREE.Mesh(this.geometries.cylinder, this.materials.lampHead);
    antenna.scale.set(0.03, 0.5, 0.03);
    antenna.position.set(0, podiumHeight + height + crownHeight + 0.25, 0);
    group.add(antenna);
  }

  private buildIndustry(group: THREE.Group, lot: Lot, chimneyTops: THREE.Vector3[]): void {
    const parts = new PartBuilder(group, this.geometries);
    const { width, height: depth } = lot;
    const shed = this.materials.solid(this.variedColor('shed'));
    const cast = true;

    if (lot.level === 1) {
      parts.box(shed, width - 0.14, this.between(0.28, 0.42), depth - 0.2, 0, 0, 0, cast);
      return;
    }
    if (lot.level === 2) {
      const height = this.between(0.45, 0.65);
      parts.box(shed, width - 0.12, height, depth - 0.16, 0, 0, 0, cast);
      parts.box(this.materials.solid(0x8c7b5c), width - 0.12, 0.06, depth - 0.16, 0, 0, height, cast);
      for (let chimney = 0; chimney < Math.ceil(lot.area / 3); chimney++) {
        this.addChimney(group, this.between(-width / 2 + 0.25, width / 2 - 0.25), this.between(-depth / 2 + 0.25, depth / 2 - 0.25), this.between(0.9, 1.4), chimneyTops);
      }
      return;
    }
    // Level 3: a factory hall, a row of tanks and several chimneys.
    parts.box(shed, width - 0.12, this.between(0.6, 0.9), depth * 0.55, 0, -depth * 0.2, 0, cast);
    for (let tankNumber = 0; tankNumber < Math.min(4, Math.ceil(lot.area / 2)); tankNumber++) {
      const tank = new THREE.Mesh(this.geometries.cylinder, this.materials.solid(0xd8d4cc));
      const radius = this.between(0.26, 0.36);
      tank.scale.set(radius, this.between(0.45, 0.8), radius);
      tank.position.set(-width / 2 + 0.35 + tankNumber * 0.5, tank.scale.y / 2, depth / 2 - 0.3);
      tank.castShadow = true;
      group.add(tank);
    }
    for (let chimney = 0; chimney < Math.ceil(lot.area / 3) + 1; chimney++) {
      this.addChimney(group, this.between(-width / 2 + 0.2, width / 2 - 0.2), this.between(-depth / 2 + 0.2, 0), this.between(1.1, 1.9), chimneyTops);
    }
  }
}

