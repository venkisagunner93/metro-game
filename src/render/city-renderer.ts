/* The renderer's front door. It reads what changed in the model and tells the world renderer which
   chunks to redraw; it also runs the per-frame work: building chunks around the camera, fog, signals,
   cars and smoke. */

import type * as THREE from 'three';
import type { CityModel } from '../model/city/city-model';
import { isUnderDeck } from '../model/freeways/deck-cover';
import type { RandomSource } from '../model/shared/random';
import { BuildingFactory } from './scenery/building-factory';
import { ElevatedDecorator } from './scenery/elevated-decorator';
import { FreewayRenderer } from './scenery/freeway-renderer';
import { MapOverlays } from './scene/map-overlays';
import { RoadDecorator } from './scenery/road-decorator';
import { RoadPathRenderer } from './scenery/road-path-renderer';
import { SmokeRenderer } from './animation/smoke-renderer';
import { TrafficRenderer } from './animation/traffic-renderer';
import { fogFor } from './chunks/ring-planner';
import { SurfaceMaterials } from './chunks/triangle-soup';
import { ChunkRingRenderer } from './chunks/chunk-ring-renderer';
import type { WorldScene } from './scene/world-scene';

const SIGNAL_COLORS = { green: 0x5cd68a, amber: 0xf5b83d, red: 0xf2545b } as const;
/** Time each frame may spend building chunks, so moving the camera never stalls a frame. */
const BUILD_BUDGET_MS = 4;
/** The camera's far plane sits this far past the fog's end. */
const CAMERA_FAR_MARGIN = 40;
/**
 * The near plane moves out with the camera's distance (never past anything it could be looking at):
 * depth precision far away depends on it, and ground layers a centimetre apart must not flicker.
 */
const CAMERA_NEAR_PER_DISTANCE = 0.02;
/** The most building done in one idle period, so a long idle estimate can't hold up input. */
const IDLE_BUILD_SLICE_MS = 10;

export class CityRenderer {
  readonly overlays: MapOverlays;
  private readonly freeways: FreewayRenderer;
  private readonly chunkRings: ChunkRingRenderer;
  private readonly traffic: TrafficRenderer;
  private readonly smoke: SmokeRenderer;
  private idleBuildRequested = false;

  constructor(
    private readonly world: WorldScene,
    private readonly model: CityModel,
    random: RandomSource,
    reducedMotion: boolean,
  ) {
    const { scene, materials, geometries, addTree } = world;
    this.freeways = new FreewayRenderer(scene, model.map, materials, geometries);
    this.chunkRings = new ChunkRingRenderer({
      scene,
      map: model.map,
      materials: new SurfaceMaterials(materials),
      roadDecorator: new RoadDecorator(model.map, model.roads, materials, geometries, addTree,
        (column, row, margin) => isUnderDeck(model.map, model.freeways, column, row, margin)),
      elevatedDecorator: new ElevatedDecorator(model.map, materials, geometries),
      buildings: new BuildingFactory(materials, geometries, addTree),
      freeways: this.freeways,
      addTree,
      isRoadBend: (index) => model.map.tile(index).isJunction && model.roads.junctionShapeAt(index)?.bend != null,
      isRoadCut: (index) => model.map.tile(index).isRoad && model.roads.gridCutAt(index) !== null,
      roadsideZonesOf: (index) => model.roads.roadsideZonesAt(index),
      zoneEdgeOf: (index) => {
        const reach = model.roads.zoneReachAt(index);
        return reach?.kind === 'path' ? reach : null;
      },
      roadPaths: new RoadPathRenderer(model.map, model.roads, materials),
    }, reducedMotion);
    this.traffic = new TrafficRenderer(scene, model, materials, geometries, random);
    this.smoke = new SmokeRenderer(scene, random);
    this.overlays = new MapOverlays(scene);
  }

  /** Bring the scene up to date with the model. Cheap when little changed. */
  sync(): void {
    const changes = this.model.map.takeChanges();
    const freewayChanges = this.model.freeways.takeChanges();

    if (changes.fullRebuild) {
      this.model.map.forEachTile((_tile, index) => { this.model.roads.updateRoadFeatures(index); });
      this.chunkRings.reset();
      this.chunkRings.syncRoutes(this.model.freeways.allRoutes);
      this.traffic.clear();
      this.traffic.syncFreewayCars();
      const { target, distance } = this.view();
      this.chunkRings.finishPendingWork(target.x, target.z, distance);
      this.traffic.setNearChunks(this.chunkRings.nearChunkKeys());
      return;
    }

    for (const lot of changes.removedLots) this.chunkRings.lotRemoved(lot);
    // Derived road features first: they read neighbours, and the chunks read them.
    for (const index of changes.tiles) this.model.roads.updateRoadFeatures(index);
    for (const index of changes.tiles) this.chunkRings.blockChanged(index, true);
    for (const lot of changes.lots) this.chunkRings.lotChanged(lot, true);
    if (changes.tiles.size) this.traffic.roadsChanged();
    if (freewayChanges.changed.size || freewayChanges.removed.size) {
      this.chunkRings.syncRoutes(this.model.freeways.allRoutes);
      this.traffic.syncFreewayCars();
    }
  }

  /** Use idle time between frames to finish queued chunk builds sooner (where the browser offers it). */
  private requestIdleBuilding(): void {
    if (this.idleBuildRequested || this.chunkRings.pendingBuilds === 0 || typeof requestIdleCallback !== 'function') return;
    this.idleBuildRequested = true;
    requestIdleCallback((deadline) => {
      this.idleBuildRequested = false;
      const slice = Math.min(IDLE_BUILD_SLICE_MS, deadline.timeRemaining() - 1);
      if (slice > 0) this.chunkRings.buildInIdleTime(slice);
    });
  }

  private view(): { target: THREE.Vector3; distance: number } {
    const { camera, controls } = this.world;
    return { target: controls.target, distance: camera.position.distanceTo(controls.target) };
  }

  /** Keep the number of street cars in step with the population (the near ring gets its share). */
  syncTraffic(carCount: number): void {
    this.traffic.syncStreetCars(carCount);
  }

  showFreewayPlans(...args: Parameters<FreewayRenderer['showPlans']>): void {
    this.freeways.showPlans(...args);
  }

  /** Per-frame work. */
  update(secondsElapsed: number, gameSpeed: number): void {
    const { target, distance } = this.view();
    this.applyFog(distance);
    this.chunkRings.update(target.x, target.z, distance, secondsElapsed, BUILD_BUDGET_MS);
    this.requestIdleBuilding();
    this.traffic.setNearChunks(this.chunkRings.nearChunkKeys());
    if (this.model.signals.advance(secondsElapsed)) this.recolorSignals();
    this.traffic.update(secondsElapsed, gameSpeed);
    this.smoke.update(secondsElapsed, gameSpeed > 0, this.chunkRings.chimneyTops);
  }

  /** True while something needs every frame: buildings rising, chunks still to build. */
  get isAnimating(): boolean {
    return this.chunkRings.isBusy;
  }

  /** Meshes for static scenery: roughly its draw calls per frame, before shadows. */
  get staticMeshCount(): number {
    return this.chunkRings.meshCount;
  }

  /** Apply every model change and build every chunk the current view wants, right now (tests). */
  settle(): void {
    this.sync();
    const { target, distance } = this.view();
    this.chunkRings.finishPendingWork(target.x, target.z, distance);
  }

  /** Cars driving in the near ring. */
  get carCount(): number {
    return this.traffic.carCount;
  }

  /** The world renderer, for tests and the benchmark. */
  get chunks(): ChunkRingRenderer {
    return this.chunkRings;
  }

  /** Fog closes in near the ground and recedes as the camera pulls back; nothing past it is drawn. */
  private applyFog(cameraDistance: number): void {
    const { scene, camera } = this.world;
    const fog = fogFor(cameraDistance);
    if (scene.fog && 'near' in scene.fog) {
      scene.fog.near = fog.near;
      scene.fog.far = fog.far;
    }
    const cameraFar = fog.far + CAMERA_FAR_MARGIN;
    const cameraNear = Math.max(0.1, cameraDistance * CAMERA_NEAR_PER_DISTANCE);
    if (Math.abs(camera.far - cameraFar) > 1 || Math.abs(camera.near - cameraNear) > 0.05) {
      camera.far = cameraFar;
      camera.near = cameraNear;
      camera.updateProjectionMatrix();
    }
  }

  private recolorSignals(): void {
    const { signalAlongX, signalAlongZ } = this.world.materials;
    for (const [material, axis] of [[signalAlongX, 'x'], [signalAlongZ, 'z']] as const) {
      const hex = SIGNAL_COLORS[this.model.signals.colorFor(axis)];
      material.color.setHex(hex);
      material.emissive.setHex(hex);
    }
  }
}
