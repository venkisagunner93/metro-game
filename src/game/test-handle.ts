/* A read-only window into the running game for end-to-end tests. Installed in development
   builds only (see main.ts), so production players never get it. */

import * as THREE from 'three';
import type { CityModel } from '../model/city-model';
import { indexAt, worldX, worldZ } from '../model/grid';
import type { GameSession } from './game-session';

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
  balance(): number;
  day(): number;
  selectedIndex(): number;
}

declare global {
  interface Window {
    metroTest?: MetroTestHandle;
  }
}

export function installTestHandle(model: CityModel, session: GameSession, camera: THREE.Camera, canvas: HTMLCanvasElement): void {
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
    balance: () => model.treasury.balance,
    day: () => model.simulation.day,
    selectedIndex: () => session.selectedIndex,
  };
}
