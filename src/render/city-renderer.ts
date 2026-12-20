/* The renderer's front door. It reads what changed in the model and hands each block to the
   specialist that draws it; it also runs the per-frame animation of buildings, signals, cars and smoke.

   Static objects are not added to the scene one by one: they go to the ChunkBatcher, which merges
   each 8 × 8-block area into a few meshes. A new building animates on its own while it grows,
   then joins its area's batch. */

import * as THREE from 'three';
import type { CityModel } from '../model/city-model';
import { worldX, worldZ } from '../model/grid';
import type { Lot } from '../model/lot';
import type { RandomSource } from '../model/random';
import { BuildingFactory, type BuiltModel } from './building-factory';
import { ChunkBatcher } from './chunk-batcher';
import { ElevatedDecorator } from './elevated-decorator';
import { FreewayRenderer } from './freeway-renderer';
import { disposeOwnGeometry } from './geometry-helpers';
import { GroundRenderer } from './ground-renderer';
import { MapOverlays } from './map-overlays';
import { RoadDecorator } from './road-decorator';
import { SmokeRenderer } from './smoke-renderer';
import { TrafficRenderer } from './traffic-renderer';
import type { WorldScene } from './world-scene';

const SIGNAL_COLORS = { green: 0x5cd68a, amber: 0xf5b83d, red: 0xf2545b } as const;
/** New buildings rise into place at this rate (fraction of the remaining height per second). */
const GROW_RATE = 5;

/** The objects drawn for one block. */
interface BlockVisuals {
  roadDetails: THREE.Group | null;
  structure: THREE.Group | null;
  building: BuiltModel | null;
}

export class CityRenderer {
  readonly overlays: MapOverlays;
  private readonly batcher: ChunkBatcher;
  private readonly ground: GroundRenderer;
  private readonly roadDecorator: RoadDecorator;
  private readonly elevatedDecorator: ElevatedDecorator;
  private readonly buildings: BuildingFactory;
  private readonly freeways: FreewayRenderer;
  private readonly traffic: TrafficRenderer;
  private readonly smoke: SmokeRenderer;
  private readonly blockVisuals = new Map<number, BlockVisuals>();
  private readonly lotModels = new Map<Lot, BuiltModel>();
  private readonly growing: THREE.Group[] = [];
  private chimneyTops: THREE.Vector3[] = [];
  private chimneyTopsStale = true;

  constructor(
    private readonly world: WorldScene,
    private readonly model: CityModel,
    random: RandomSource,
    private readonly reducedMotion: boolean,
  ) {
    const { scene, materials, geometries, addTree } = world;
    this.batcher = new ChunkBatcher(scene);
    this.ground = new GroundRenderer(this.batcher, model.map, materials, geometries);
    this.roadDecorator = new RoadDecorator(model.map, model.roads, materials, geometries, addTree);
    this.elevatedDecorator = new ElevatedDecorator(model.map, materials, geometries);
    this.buildings = new BuildingFactory(materials, geometries, addTree, random);
    this.freeways = new FreewayRenderer(scene, model.map, materials, geometries);
    this.traffic = new TrafficRenderer(scene, model, materials, geometries, random);
    this.smoke = new SmokeRenderer(scene, random);
    this.overlays = new MapOverlays(scene);
  }

  /** Bring the scene up to date with the model. Cheap when little changed. */
  sync(): void {
    const changes = this.model.map.takeChanges();
    const freewayChanges = this.model.freeways.takeChanges();

    if (changes.fullRebuild) {
      this.clearCity();
      const everyBlock: number[] = [];
      this.model.map.forEachTile((_tile, index) => everyBlock.push(index));
      this.refreshBlocks(everyBlock, false);
      const lots = new Set<Lot>();
      this.model.map.forEachTile((tile) => { if (tile.lot) lots.add(tile.lot); });
      for (const lot of lots) this.refreshLot(lot, false);
      for (const route of this.model.freeways.allRoutes) this.freeways.rebuildRoute(route);
      this.traffic.syncFreewayCars();
      this.batcher.flush();
      return;
    }

    for (const lot of changes.removedLots) this.removeLotModel(lot);
    this.refreshBlocks([...changes.tiles], true);
    for (const lot of changes.lots) this.refreshLot(lot, true);
    for (const route of freewayChanges.removed) this.freeways.removeRoute(route);
    for (const route of freewayChanges.changed) this.freeways.rebuildRoute(route);
    if (freewayChanges.changed.size || freewayChanges.removed.size) this.traffic.syncFreewayCars();
    this.batcher.flush();
  }

  /** Redraw blocks: derived road features first (they read neighbours), then the visuals. */
  private refreshBlocks(indices: readonly number[], animate: boolean): void {
    for (const index of indices) this.model.roads.updateRoadFeatures(index);
    for (const index of indices) this.refreshBlock(index, animate);
  }

  private refreshBlock(index: number, animate: boolean): void {
    const tile = this.model.map.tile(index);
    this.ground.refresh(index);

    const previous = this.blockVisuals.get(index);
    if (previous) this.removeBlockVisuals(previous);

    const visuals: BlockVisuals = {
      roadDetails: tile.isRoad ? this.roadDecorator.decorate(index) : null,
      structure: tile.elevated ? this.elevatedDecorator.decorate(index) : null,
      building: tile.lot ? null : this.buildings.buildBlock(tile, worldX(index), worldZ(index)),
    };
    if (visuals.roadDetails) this.batcher.add(visuals.roadDetails);
    if (visuals.structure) this.batcher.add(visuals.structure);
    if (visuals.building) {
      this.place(visuals.building.group, animate);
      this.chimneyTopsStale = true;
    }
    this.blockVisuals.set(index, visuals);
  }

  private removeBlockVisuals(visuals: BlockVisuals): void {
    for (const group of [visuals.roadDetails, visuals.structure, visuals.building?.group]) {
      if (group) this.unplace(group);
    }
    if (visuals.building?.chimneyTops.length) this.chimneyTopsStale = true;
  }

  private refreshLot(lot: Lot, animate: boolean): void {
    this.removeLotModel(lot);
    if (lot.level <= 0) return;
    const built = this.buildings.buildLot(lot);
    this.lotModels.set(lot, built);
    this.place(built.group, animate);
    if (built.chimneyTops.length) this.chimneyTopsStale = true;
  }

  private removeLotModel(lot: Lot): void {
    const built = this.lotModels.get(lot);
    if (!built) return;
    this.unplace(built.group);
    this.lotModels.delete(lot);
    if (built.chimneyTops.length) this.chimneyTopsStale = true;
  }

  /** Show a static object: straight into its area's batch, or first on its own while it grows in. */
  private place(group: THREE.Group, animate: boolean): void {
    if (!animate || this.reducedMotion) {
      this.batcher.add(group);
      return;
    }
    group.scale.y = 0.01;
    this.world.scene.add(group);
    this.growing.push(group);
  }

  /** Take a static object away, wherever it is, and free its own geometry. */
  private unplace(group: THREE.Group): void {
    const growingPosition = this.growing.indexOf(group);
    if (growingPosition >= 0) {
      this.growing.splice(growingPosition, 1);
      this.world.scene.remove(group);
    } else {
      this.batcher.remove(group);
    }
    disposeOwnGeometry(group);
  }

  private clearCity(): void {
    for (const visuals of this.blockVisuals.values()) this.removeBlockVisuals(visuals);
    this.blockVisuals.clear();
    for (const lot of [...this.lotModels.keys()]) this.removeLotModel(lot);
    this.ground.clear();
    this.batcher.clear();
    this.freeways.clear();
    this.traffic.clear();
    this.growing.length = 0;
    this.chimneyTopsStale = true;
  }

  /** Keep the number of street cars in step with the population. */
  syncTraffic(carCount: number): void {
    this.traffic.syncStreetCars(carCount);
  }

  showFreewayPlans(...args: Parameters<FreewayRenderer['showPlans']>): void {
    this.freeways.showPlans(...args);
  }

  /** Per-frame animation. */
  update(secondsElapsed: number, gameSpeed: number): void {
    for (let position = this.growing.length - 1; position >= 0; position--) {
      const group = this.growing[position];
      if (!group) continue;
      group.scale.y += (1 - group.scale.y) * Math.min(1, secondsElapsed * GROW_RATE);
      if (group.scale.y > 0.995) {
        // Fully grown: hand it to its area's batch.
        group.scale.y = 1;
        this.growing.splice(position, 1);
        this.world.scene.remove(group);
        this.batcher.add(group);
      }
    }
    this.batcher.flush();
    if (this.model.signals.advance(secondsElapsed)) this.recolorSignals();
    this.traffic.update(secondsElapsed, gameSpeed);
    this.smoke.update(secondsElapsed, gameSpeed > 0, this.currentChimneyTops());
  }

  /** True while something is animating that needs every frame (buildings growing in). */
  get isAnimating(): boolean {
    return this.growing.length > 0;
  }

  /** Merged and instanced meshes for static scenery: roughly its draw calls per frame. */
  get staticMeshCount(): number {
    return this.batcher.mergedMeshCount;
  }

  private recolorSignals(): void {
    const { signalAlongX, signalAlongZ } = this.world.materials;
    for (const [material, axis] of [[signalAlongX, 'x'], [signalAlongZ, 'z']] as const) {
      const hex = SIGNAL_COLORS[this.model.signals.colorFor(axis)];
      material.color.setHex(hex);
      material.emissive.setHex(hex);
    }
  }

  private currentChimneyTops(): readonly THREE.Vector3[] {
    if (this.chimneyTopsStale) {
      this.chimneyTops = [];
      for (const visuals of this.blockVisuals.values()) if (visuals.building) this.chimneyTops.push(...visuals.building.chimneyTops);
      for (const built of this.lotModels.values()) this.chimneyTops.push(...built.chimneyTops);
      this.chimneyTopsStale = false;
    }
    return this.chimneyTops;
  }
}
