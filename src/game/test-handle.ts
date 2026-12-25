/* A window into the running game for end-to-end tests. Installed in development
   builds only (see pages/game.ts), so production players never get it. */

import * as THREE from 'three';
import { createCitizen, type Citizen } from '../engines/citizen/citizen';
import type { CityModel } from '../model/city/city-model';
import { indexAt, worldX, worldZ } from '../model/map/grid';
import type { GameSession } from './game-session';
import type { Citizens } from './citizens/citizens';

export interface BlockReport {
  kind: string;
  roadTier: string | null;
  level: number;
  hasBuilding: boolean;
}

export interface MetroTestHandle {
  /** Where a block's centre appears on screen, in client pixels. */
  screenPositionOf(column: number, row: number): { x: number; y: number };
  block(column: number, row: number): BlockReport;
  /** A block holding a building, for tests that need one. */
  firstBuildingBlock(): { column: number; row: number } | null;
  /** Point the camera from `position` at `target` (world units). */
  setCameraView(target: readonly [number, number, number], position: readonly [number, number, number]): void;
  balance(): number;
  day(): number;
  selectedIndex(): number;
  /** What the last frame cost to draw. */
  renderStats(): RenderStats;
  /** Save the city now; resolves to the number of chunks written. */
  saveNow(): Promise<number>;
  /** Draw a road as the Roads tool would, from one block to another; returns the editor's message, if any. */
  drawRoad(from: readonly [number, number], to: readonly [number, number], tier: 'small' | 'medium' | 'large'): string | null;
  /** Bring the 3D view fully up to date now: every change applied, every chunk in view built. */
  settleRendering(): void;
  /** Plan a freeway through these points (in blocks) and finish building it at once. */
  buildFreeway(points: readonly (readonly [number, number])[]): void;
  /** The city's citizens, as copies. */
  citizens(): Citizen[];
  /** Change some of a citizen's attributes, as a game rule would. Invalid data is refused. */
  changeCitizen(id: string, changes: Partial<Omit<Citizen, 'id'>>): void;
}

/** Numbers from the renderer, for budget checks. */
export interface RenderStats {
  /** Draw calls in the last frame, shadow pass included. */
  drawCalls: number;
  triangles: number;
  /** Chunk builds still queued. */
  pendingBuilds: number;
  /** Chunks at each level of detail. */
  levels: { near: number; mid: number; far: number };
  cars: number;
}

declare global {
  interface Window {
    metroTest?: MetroTestHandle;
  }
}

/** The camera and its orbit target, as the handle needs them. */
export interface CameraView {
  camera: THREE.Camera;
  target: THREE.Vector3;
}

/** What the handle reads besides the model and session. */
export interface TestHandleSources {
  view: CameraView;
  canvas: HTMLCanvasElement;
  renderStats: () => RenderStats;
  saveNow: () => Promise<number>;
  buildFreeway: (points: readonly (readonly [number, number])[]) => void;
  settleRendering: () => void;
}

export function installTestHandle(model: CityModel, session: GameSession, citizens: Citizens, sources: TestHandleSources): void {
  const { view, canvas, renderStats, saveNow, buildFreeway, settleRendering } = sources;
  const { camera } = view;
  const projected = new THREE.Vector3();
  window.metroTest = {
    screenPositionOf(column, row) {
      const index = indexAt(column, row);
      projected.set(worldX(index), 0, worldZ(index)).project(camera);
      const bounds = canvas.getBoundingClientRect();
      return { x: bounds.left + (projected.x + 1) / 2 * bounds.width, y: bounds.top + (1 - projected.y) / 2 * bounds.height };
    },
    block(column, row) {
      const tile = model.map.tile(indexAt(column, row));
      return { kind: tile.kind, roadTier: tile.mainRoadTier ?? null, level: tile.level, hasBuilding: tile.lot !== null };
    },
    firstBuildingBlock() {
      const index = model.map.findIndices((tile) => tile.lot !== null && tile.lot.level > 0)[0];
      return index === undefined ? null : { column: index % model.map.size, row: Math.floor(index / model.map.size) };
    },
    setCameraView(target, position) {
      view.target.set(...target);
      camera.position.set(...position);
    },
    balance: () => model.treasury.balance,
    day: () => model.simulation.day,
    selectedIndex: () => session.selectedIndex,
    renderStats,
    saveNow,
    buildFreeway,
    settleRendering,
    drawRoad(from, to, tier) {
      return model.editor.buildRoad(model.editor.planRoad(indexAt(from[0], from[1]), indexAt(to[0], to[1]), tier));
    },
    citizens: () => citizens.all.map(createCitizen),
    changeCitizen(id, changes) {
      const citizen = citizens.find(id);
      if (!citizen) throw new Error(`No citizen has the id ${id}`);
      Object.assign(citizen, createCitizen({ ...citizen, ...changes }));
      session.notifyChanged();
    },
  };
}

/** Apply ?target=x,y,z&camera=x,y,z from the address, for comparing views in tests. */
export function applyCameraViewFromAddress(handle: MetroTestHandle, address: URLSearchParams): void {
  const parse = (value: string | null) => value?.split(',').map(Number);
  const target = parse(address.get('target'));
  const position = parse(address.get('camera'));
  if (target?.length === 3 && position?.length === 3) {
    handle.setCameraView(target as [number, number, number], position as [number, number, number]);
  }
}
