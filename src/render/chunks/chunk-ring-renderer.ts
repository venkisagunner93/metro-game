/* Draws the map around the camera in three rings:
   near chunks in full detail, mid chunks simplified, far chunks as tinted squares, with fog beyond.

   Edits only mark chunks out of date. Each frame the renderer works out which level each chunk
   should be at, queues builds (nearest first) and runs them for a few milliseconds. A chunk keeps
   showing its old meshes until the new ones are ready, so nothing blinks out while it rebuilds.

   A building that appears in a near chunk rises into place on its own, then the chunk is rebuilt
   with it included and the stand-alone copy is removed. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { CityMap } from '../../model/map/city-map';
import type { FreewayRoute } from '../../model/freeways/freeway-network';
import { indexAtPoint, worldX, worldZ } from '../../model/map/grid';
import type { Lot } from '../../model/buildings/lot';
import { CHUNK_SIZE } from '../../model/map/storage/chunked-tile-store';
import { partSignature, splitRouteByChunk } from '../../model/freeways/route-chunks';
import type { BuildingFactory, BuiltModel } from '../scenery/building-factory';
import { disposeOwnGeometry } from '../scenery/geometry-helpers';
import { BuildingOutlines, buildMidChunk, buildNearChunk, type ChunkContent, type ChunkContentSources, type ChunkRoutePart } from './chunk-builders';
import { FarLayer } from './far-layer';
import { FrameBudgetScheduler } from './frame-budget-scheduler';
import { chunksAround, desiredLevel, radiiFor, type DetailLevel, type RingRadii } from './ring-planner';
import { disposeMergedGroup, type SurfaceMaterials } from './triangle-soup';

/** New buildings rise into place at this rate (fraction of the remaining height per second). */
const GROW_RATE = 5;
/** City growth changes far colours; they're refreshed at most this often. */
const FAR_TOTALS_REFRESH_MS = 1000;

interface ChunkSlot {
  readonly key: number;
  readonly chunkColumn: number;
  readonly chunkRow: number;
  /** The level the chunk should be drawn at now, or null when out of range. */
  level: DetailLevel | null;
  /** What is on screen (near or mid); far chunks are part of the far layer instead. */
  visual: { level: DetailLevel; content: ChunkContent } | null;
  /** The level of the build in progress, if any. */
  building: DetailLevel | null;
  /** Something in the chunk changed since its visual was built (true until a rebuild lands). */
  stale: boolean;
  /** Stand-alone buildings the build in progress includes: removed when it lands. */
  covering: LooseBuilding[];
}

/** A building shown on its own while it rises into place. */
interface LooseBuilding {
  readonly key: string;
  readonly chunkKey: number;
  readonly built: BuiltModel;
  grown: boolean;
}

export interface ChunkRingSources extends Omit<ChunkContentSources, 'routePartsIn' | 'isGrowing' | 'materials'> {
  scene: THREE.Scene;
  materials: SurfaceMaterials;
  buildings: BuildingFactory;
}

export class ChunkRingRenderer {
  private readonly scene: THREE.Scene;
  private readonly map: CityMap;
  private readonly contentSources: ChunkContentSources;
  private readonly outlines: BuildingOutlines;
  private readonly scheduler = new FrameBudgetScheduler<number>();
  private readonly farLayer: FarLayer;
  private readonly slots = new Map<number, ChunkSlot>();
  private readonly loose = new Map<string, LooseBuilding>();
  private readonly routeParts = new Map<number, { route: FreewayRoute; parts: ChunkRoutePart[]; signatures: Map<number, string> }>();
  private partsByChunk = new Map<number, ChunkRoutePart[]>();
  private plannedFor: { chunkColumn: number; chunkRow: number; radii: RingRadii } | null = null;
  private planStale = true;
  private farStale = true;
  private farTotalsChangedAt: number | null = null;
  private chimneyTopsCache: THREE.Vector3[] | null = null;
  /** Chunk builds finished, by level: for the benchmark. */
  readonly buildsLanded: Record<DetailLevel, number> = { near: 0, mid: 0, far: 0 };

  constructor(sources: ChunkRingSources, private readonly reducedMotion: boolean) {
    this.scene = sources.scene;
    this.map = sources.map;
    this.outlines = new BuildingOutlines(sources.buildings);
    this.farLayer = new FarLayer(sources.scene);
    this.contentSources = {
      ...sources,
      routePartsIn: (chunkKey) => this.partsByChunk.get(chunkKey) ?? [],
      isGrowing: (item) => {
        const loose = this.loose.get('lot' in item ? ChunkRingRenderer.lotKey(item.lot) : ChunkRingRenderer.blockKey(item.blockIndex));
        return loose !== undefined && !loose.grown;
      },
    };
  }

  private static lotKey(lot: Lot): string {
    return `lot:${String(lot.id)}`;
  }

  private static blockKey(index: number): string {
    return `block:${String(index)}`;
  }

  /* ---------- telling the renderer what changed ---------- */

  /** Forget everything drawn (a new city replaced the map). */
  reset(): void {
    for (const slot of this.slots.values()) this.dropSlot(slot);
    this.slots.clear();
    for (const loose of [...this.loose.values()]) this.removeLoose(loose);
    this.routeParts.clear();
    this.partsByChunk.clear();
    this.outlines.clear();
    this.farLayer.clear();
    this.plannedFor = null;
    this.planStale = true;
    this.farStale = true;
  }

  /** A block changed: its chunk is redrawn. A new stand-alone building on it rises into place. */
  blockChanged(index: number, animate: boolean): void {
    const chunkKey = this.map.chunkKeyOf(index);
    this.invalidateChunk(chunkKey);
    const key = ChunkRingRenderer.blockKey(index);
    const previous = this.loose.get(key);
    if (previous) this.removeLoose(previous);
    const tile = this.map.tile(index);
    if (!animate || tile.lot || tile.isRoad || tile.kind === 'grass' || !this.isNear(chunkKey)) return;
    const built = this.contentSources.buildings.buildBlock(tile, index, worldX(index), worldZ(index));
    if (built) this.addLoose(key, chunkKey, built);
  }

  /** A lot was built, grew or changed its look. */
  lotChanged(lot: Lot, animate: boolean): void {
    const chunkKey = this.map.chunkKeyOf(lot.anchorIndex);
    this.invalidateChunk(chunkKey);
    const key = ChunkRingRenderer.lotKey(lot);
    const previous = this.loose.get(key);
    if (previous) this.removeLoose(previous);
    if (!animate || lot.level <= 0 || !this.isNear(chunkKey)) return;
    this.addLoose(key, chunkKey, this.contentSources.buildings.buildLot(lot));
  }

  lotRemoved(lot: Lot): void {
    this.invalidateChunk(this.map.chunkKeyOf(lot.anchorIndex));
    const loose = this.loose.get(ChunkRingRenderer.lotKey(lot));
    if (loose) this.removeLoose(loose);
  }

  /** Bring freeway pieces up to date; only chunks whose piece of a route changed are redrawn. */
  syncRoutes(routes: readonly FreewayRoute[]): void {
    const chunkKeyAtPoint = (column: number, row: number) => {
      const index = indexAtPoint(column, row);
      return index < 0 ? -1 : this.map.chunkKeyOf(index);
    };
    const present = new Set<number>();
    for (const route of routes) {
      present.add(route.id);
      const deckPieces = this.contentSources.freeways.deckPiecesOf(route);
      const parts = splitRouteByChunk(route, chunkKeyAtPoint).map((part) => ({ route, part, deckPieces }));
      const signatures = new Map<number, string>();
      for (const routePart of parts) {
        const signature = ChunkRingRenderer.signatureOf(routePart);
        signatures.set(routePart.part.chunkKey, `${signatures.get(routePart.part.chunkKey) ?? ''}|${signature}`);
      }
      const previous = this.routeParts.get(route.id);
      for (const chunkKey of new Set([...signatures.keys(), ...(previous?.signatures.keys() ?? [])])) {
        if (signatures.get(chunkKey) !== previous?.signatures.get(chunkKey)) this.invalidateChunk(chunkKey);
      }
      this.routeParts.set(route.id, { route, parts, signatures });
    }
    for (const [routeId, previous] of this.routeParts) {
      if (present.has(routeId)) continue;
      for (const chunkKey of previous.signatures.keys()) this.invalidateChunk(chunkKey);
      this.routeParts.delete(routeId);
    }
    this.partsByChunk = new Map();
    for (const { parts } of this.routeParts.values()) {
      for (const routePart of parts) {
        const list = this.partsByChunk.get(routePart.part.chunkKey) ?? [];
        list.push(routePart);
        this.partsByChunk.set(routePart.part.chunkKey, list);
      }
    }
    this.farStale = true;
  }

  /** Everything that decides how a route's piece in a chunk looks. */
  private static signatureOf({ route, part, deckPieces }: ChunkRoutePart): string {
    const pieces = deckPieces
      .filter((piece) => piece.to > part.from && piece.from < part.to)
      .map((piece) => `${piece.from.toFixed(3)}${piece.overStreet ? 'o' : 's'}`)
      .join(',');
    const drops = route.exits
      .filter((exit) => exit.dropTo >= part.from && exit.dropFrom <= part.to)
      .map((exit) => `${String(exit.side)}:${String(exit.dropFrom)}-${String(exit.dropTo)}`)
      .join(',');
    const ends = `${part.to === route.builtSamples ? 'end' : ''}${part.exits.map((exit) => exit.footPosition.toFixed(3)).join(',')}`;
    return `${partSignature(part)}#${pieces}#${drops}#${ends}`;
  }

  private invalidateChunk(chunkKey: number): void {
    if (chunkKey < 0) return;
    this.farTotalsChangedAt ??= performance.now();
    const slot = this.slots.get(chunkKey);
    if (!slot) return;
    slot.stale = true;
    if (slot.building) {
      this.scheduler.cancel(chunkKey);
      slot.building = null;
      slot.covering = [];
    }
    this.planStale = true;
  }

  private isNear(chunkKey: number): boolean {
    return !this.reducedMotion && this.slots.get(chunkKey)?.level === 'near';
  }

  /* ---------- buildings rising into place ---------- */

  private addLoose(key: string, chunkKey: number, built: BuiltModel): void {
    built.group.scale.y = 0.01;
    this.scene.add(built.group);
    this.loose.set(key, { key, chunkKey, built, grown: false });
    this.chimneyTopsCache = null;
  }

  private removeLoose(loose: LooseBuilding): void {
    this.scene.remove(loose.built.group);
    disposeOwnGeometry(loose.built.group);
    this.loose.delete(loose.key);
    this.chimneyTopsCache = null;
  }

  private growLoose(secondsElapsed: number): void {
    for (const loose of this.loose.values()) {
      if (loose.grown) continue;
      const group = loose.built.group;
      group.scale.y += (1 - group.scale.y) * Math.min(1, secondsElapsed * GROW_RATE);
      if (group.scale.y > 0.995) {
        // Fully grown: the chunk is rebuilt with it, and this copy goes when that lands.
        group.scale.y = 1;
        loose.grown = true;
        this.invalidateChunk(loose.chunkKey);
      }
    }
  }

  /* ---------- each frame ---------- */

  /**
   * Plan around the point the camera looks at, then build for up to `budgetMilliseconds`.
   * @param focusX, focusZ   the orbit target, in world units
   * @param cameraDistance   how far the camera is from it
   */
  update(focusX: number, focusZ: number, cameraDistance: number, secondsElapsed: number, budgetMilliseconds: number): void {
    this.growLoose(secondsElapsed);
    this.plan(focusX, focusZ, cameraDistance);
    this.scheduler.run(budgetMilliseconds);
    this.refreshFarLayer(false);
  }

  /**
   * Keep building in time the browser says is idle (between frames, while the GPU draws). Only
   * builds already planned for the current view run here; planning stays with update().
   */
  buildInIdleTime(milliseconds: number): void {
    if (this.plannedFor && this.scheduler.pendingCount) this.scheduler.run(milliseconds);
  }

  /** Build everything the current view wants, right now (start-up, a new city, tests). */
  finishPendingWork(focusX: number, focusZ: number, cameraDistance: number): void {
    this.plan(focusX, focusZ, cameraDistance);
    this.scheduler.run(Number.POSITIVE_INFINITY);
    this.refreshFarLayer(true);
  }

  private plan(focusX: number, focusZ: number, cameraDistance: number): void {
    const chunksPerSide = this.map.chunksPerSide;
    const clampChunk = (value: number) => Math.max(0, Math.min(chunksPerSide - 1, Math.floor((value + HALF_GRID) / CHUNK_SIZE)));
    const centre = { chunkColumn: clampChunk(focusX), chunkRow: clampChunk(focusZ) };
    const radii = radiiFor(cameraDistance, CHUNK_SIZE);
    const previous = this.plannedFor;
    const moved = !previous || previous.chunkColumn !== centre.chunkColumn || previous.chunkRow !== centre.chunkRow
      || previous.radii.near !== radii.near || previous.radii.mid !== radii.mid || previous.radii.far !== radii.far;
    if (!moved && !this.planStale) return;
    this.plannedFor = { ...centre, radii };
    this.planStale = false;

    // Chunks well out of range are forgotten.
    for (const slot of this.slots.values()) {
      const distance = Math.max(Math.abs(slot.chunkColumn - centre.chunkColumn), Math.abs(slot.chunkRow - centre.chunkRow));
      if (distance > radii.far + 1) {
        if (slot.visual) this.farStale = true;
        this.dropSlot(slot);
        this.slots.delete(slot.key);
      }
    }

    for (const { chunkColumn, chunkRow, distance } of chunksAround(centre, radii.far + 1, chunksPerSide)) {
      const key = chunkRow * chunksPerSide + chunkColumn;
      let slot = this.slots.get(key);
      if (!slot) {
        slot = { key, chunkColumn, chunkRow, level: null, visual: null, building: null, stale: false, covering: [] };
        this.slots.set(key, slot);
      }
      const level = desiredLevel(distance, slot.level, radii);
      if (level !== slot.level) this.farStale = true;
      slot.level = level;

      if (level === 'near' || level === 'mid') {
        const upToDate = slot.visual?.level === level && !slot.stale;
        if (upToDate) {
          if (slot.building) this.cancelBuild(slot);
        } else if (slot.building !== level) {
          this.startBuild(slot, level, distance);
        } else {
          this.scheduler.reprioritise(key, ChunkRingRenderer.priorityOf(level, distance));
        }
      } else {
        if (slot.building) this.cancelBuild(slot);
        if (slot.visual) {
          this.removeVisual(slot);
          this.farStale = true;
        }
      }
      if (level !== 'near') this.removeLooseIn(key);
    }
  }

  /** Near chunks first, then by distance. */
  private static priorityOf(level: DetailLevel, distance: number): number {
    return distance * 2 + (level === 'near' ? 0 : 1);
  }

  private startBuild(slot: ChunkSlot, level: DetailLevel, distance: number): void {
    slot.building = level;
    // The chunk stays marked out of date until the new meshes land: otherwise a plan made before then
    // (the camera moved) would see an up-to-date chunk and cancel this build, losing the edit.
    slot.covering = [...this.loose.values()].filter((loose) => loose.chunkKey === slot.key && loose.grown);
    const land = (content: ChunkContent) => { this.landBuild(slot, level, content); };
    const steps = level === 'near'
      ? buildNearChunk(this.contentSources, slot.chunkColumn, slot.chunkRow, land)
      : buildMidChunk(this.contentSources, this.outlines, slot.chunkColumn, slot.chunkRow, land);
    this.scheduler.schedule(slot.key, ChunkRingRenderer.priorityOf(level, distance), steps);
  }

  private landBuild(slot: ChunkSlot, level: DetailLevel, content: ChunkContent): void {
    if (this.slots.get(slot.key) !== slot) {
      disposeMergedGroup(content.group);
      return;
    }
    const hadVisual = slot.visual !== null;
    this.removeVisual(slot);
    this.scene.add(content.group);
    slot.visual = { level, content };
    slot.building = null;
    // Any change since this build started cancelled it, so what landed is current.
    slot.stale = false;
    this.buildsLanded[level]++;
    for (const loose of slot.covering) if (this.loose.get(loose.key) === loose) this.removeLoose(loose);
    slot.covering = [];
    this.chimneyTopsCache = null;
    if (!hadVisual) this.farStale = true;
  }

  private cancelBuild(slot: ChunkSlot): void {
    this.scheduler.cancel(slot.key);
    slot.building = null;
    slot.covering = [];
  }

  private removeVisual(slot: ChunkSlot): void {
    if (!slot.visual) return;
    this.scene.remove(slot.visual.content.group);
    disposeMergedGroup(slot.visual.content.group);
    slot.visual = null;
    this.chimneyTopsCache = null;
  }

  private removeLooseIn(chunkKey: number): void {
    for (const loose of [...this.loose.values()]) if (loose.chunkKey === chunkKey) this.removeLoose(loose);
  }

  private dropSlot(slot: ChunkSlot): void {
    if (slot.building) this.cancelBuild(slot);
    this.removeVisual(slot);
    this.removeLooseIn(slot.key);
  }

  /**
   * The far layer covers every chunk in range that has no detailed visual on screen, including
   * near and mid chunks still waiting for theirs, so there is never a hole in the ground.
   */
  private refreshFarLayer(force: boolean): void {
    const totalsDue = this.farTotalsChangedAt !== null && performance.now() - this.farTotalsChangedAt >= FAR_TOTALS_REFRESH_MS;
    if (!force && !this.farStale && !totalsDue) return;
    this.farStale = false;
    this.farTotalsChangedAt = null;
    const farChunks = [];
    for (const slot of this.slots.values()) {
      if (!slot.level || slot.visual) continue;
      farChunks.push({
        chunkColumn: slot.chunkColumn,
        chunkRow: slot.chunkRow,
        totals: this.map.chunkTotals(slot.key),
        bounds: this.map.chunkAt(slot.chunkColumn, slot.chunkRow)?.developedBounds() ?? null,
        routeParts: this.partsByChunk.get(slot.key) ?? [],
      });
    }
    this.farLayer.rebuild(farChunks);
  }

  /* ---------- what other parts of the renderer read ---------- */

  /** Smoke rises from chimneys in near chunks and on rising buildings. */
  get chimneyTops(): readonly THREE.Vector3[] {
    if (!this.chimneyTopsCache) {
      const tops: THREE.Vector3[] = [];
      for (const slot of this.slots.values()) if (slot.visual?.level === 'near') tops.push(...slot.visual.content.chimneyTops);
      for (const loose of this.loose.values()) tops.push(...loose.built.chimneyTops);
      this.chimneyTopsCache = tops;
    }
    return this.chimneyTopsCache;
  }

  /** Chunks the camera is close to: cars are only simulated on their roads. */
  nearChunkKeys(): number[] {
    const keys: number[] = [];
    for (const slot of this.slots.values()) if (slot.level === 'near') keys.push(slot.key);
    return keys;
  }

  /** True while buildings are rising or chunks are waiting to be built: frames shouldn't be skipped. */
  get isBusy(): boolean {
    return this.scheduler.pendingCount > 0 || [...this.loose.values()].some((loose) => !loose.grown);
  }

  get pendingBuilds(): number {
    return this.scheduler.pendingCount;
  }

  /** Meshes drawn for static scenery: roughly its draw calls per frame (before shadows). */
  get meshCount(): number {
    let count = this.farLayer.meshCount;
    for (const slot of this.slots.values()) if (slot.visual) count += slot.visual.content.group.children.length;
    for (const loose of this.loose.values()) loose.built.group.traverse((child) => { if (child instanceof THREE.Mesh) count++; });
    return count;
  }

  /** What a chunk shows now, for tests: its level and triangle count, or null when nothing. */
  chunkVisual(chunkKey: number): { level: DetailLevel; triangleCount: number } | null {
    const visual = this.slots.get(chunkKey)?.visual;
    return visual ? { level: visual.level, triangleCount: visual.content.triangleCount } : null;
  }

  /** Detail level per chunk on screen, for tests and the benchmark. */
  levelCounts(): Record<DetailLevel, number> {
    const counts: Record<DetailLevel, number> = { near: 0, mid: 0, far: 0 };
    for (const slot of this.slots.values()) if (slot.level) counts[slot.level]++;
    return counts;
  }
}
