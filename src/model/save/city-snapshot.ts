/* A saved city: everything needed to carry on where the player left off.

   Most of the city lives in chunks, and each chunk is saved with the lots anchored in it and the
   freeway structures over it, so saving again only rewrites chunks whose save version moved. Land
   nobody touched has no chunk and costs nothing. The rest (money, the calendar, freeway routes) is
   one small record. */

import type { CityModel } from '../city/city-model';
import type { FreewayFoot } from '../map/city-map';
import type { FreewayExit } from '../freeways/freeway-network';
import { RoadPath } from '../roads/road-path';
import { Lot, type BuildingProperties, type Frontage, type LotSite } from '../buildings/lot';
import type { ElevatedStructure, ZoneKind } from '../map/tile';
import type { TileChunk } from '../map/storage/chunked-tile-store';

/** Bumped when the saved shape changes; older saves are then ignored rather than misread. */
export const SAVE_FORMAT = 1;

export interface SavedLot {
  id: number;
  column: number;
  row: number;
  width: number;
  height: number;
  zone: ZoneKind;
  level: number;
  seed: number;
  frontage: Frontage;
  /** For a lot on zoning cells beside a road off the grid. */
  site?: LotSite | null;
  properties: BuildingProperties | null;
}

/** One chunk: its packed block arrays, its lots and the structures over it. */
export interface SavedChunk {
  key: number;
  chunkColumn: number;
  chunkRow: number;
  blocks: Uint8Array;
  lots: SavedLot[];
  structures: [number, ElevatedStructure][];
}

export interface SavedRoute {
  id: number;
  points: (readonly [number, number])[];
  build: boolean;
  builtSamples: number;
  claimedTiles: number[];
  exits: FreewayExit[];
}

/** Everything outside the chunks. */
export interface SavedCityState {
  format: number;
  gridSize: number;
  day: number;
  /** `fromCitizens` is missing in older saves. */
  treasury: { balance: number; taxRate: number; monthlyFlow: number; fromCitizens?: number };
  nextLotId: number;
  nextBuildingNumber: number;
  freewayFeet: FreewayFoot[];
  routes: SavedRoute[];
  /** Per chunk, the last day it was simulated. */
  simulatedDays: [number, number][];
  /** Roads off the grid (diagonals): their size and centre line. Missing in older saves. */
  /** Roads off the grid; `cells` are their zoning cells as [place number, backing block] (missing in older saves). */
  roadPaths?: { id: number; tier: RoadPath['tier']; points: [number, number][]; cells?: [number, number][] }[];
}

export interface CitySnapshot {
  state: SavedCityState;
  chunks: SavedChunk[];
}

function saveLot(lot: Lot): SavedLot {
  return {
    id: lot.id, column: lot.column, row: lot.row, width: lot.width, height: lot.height,
    zone: lot.zone, level: lot.level, seed: lot.seed, frontage: lot.frontage, site: lot.site ? { ...lot.site, tiles: [...lot.site.tiles] } : null,
    properties: lot.properties ? structuredClone(lot.properties) : null,
  };
}

function loadLot(saved: SavedLot): Lot {
  const lot = new Lot(saved.column, saved.row, saved.width, saved.height, saved.zone, saved.level, saved.seed, saved.site ? { ...saved.site, tiles: [...saved.site.tiles] } : null);
  lot.id = saved.id;
  lot.frontage = saved.frontage;
  lot.properties = saved.properties ? structuredClone(saved.properties) : null;
  return lot;
}

/** One chunk as saved. */
export function captureChunk(model: CityModel, chunk: TileChunk): SavedChunk {
  const map = model.map;
  const key = chunk.chunkRow * map.chunksPerSide + chunk.chunkColumn;
  return {
    key,
    chunkColumn: chunk.chunkColumn,
    chunkRow: chunk.chunkRow,
    blocks: chunk.pack(),
    lots: [...map.lots.inChunk(key)].map(saveLot),
    structures: [...map.structures.blocksInChunk(key)].flatMap((index) => {
      const structure = map.structures.get(index);
      return structure ? [[index, structuredClone(structure)] as [number, ElevatedStructure]] : [];
    }),
  };
}

export function captureState(model: CityModel, gridSize: number): SavedCityState {
  return {
    format: SAVE_FORMAT,
    gridSize,
    day: model.simulation.day,
    treasury: { balance: model.treasury.balance, taxRate: model.treasury.taxRate, monthlyFlow: model.treasury.monthlyFlow, fromCitizens: model.treasury.fromCitizens },
    nextLotId: model.map.lots.nextLotId,
    nextBuildingNumber: model.namer.nextNumber,
    freewayFeet: structuredClone(model.map.freewayFeet),
    routes: model.freeways.allRoutes.map((route) => ({
      id: route.id,
      points: route.points.map(([column, row]) => [column, row] as const),
      build: route.wantsBuilding,
      builtSamples: route.builtSamples,
      claimedTiles: [...route.claimedTiles],
      exits: structuredClone(route.exits),
    })),
    simulatedDays: model.simulation.activity.simulatedDays(),
    roadPaths: [...model.map.paths.all()].map((path) => ({
      id: path.id, tier: path.tier, points: path.points.map(([column, row]) => [column, row] as [number, number]),
      cells: model.map.frontage.cellsOf(path.id).map((cell) => [cell.number, cell.tile] as [number, number]),
    })),
  };
}

/** The whole city. */
export function captureCity(model: CityModel, gridSize: number): CitySnapshot {
  return {
    state: captureState(model, gridSize),
    chunks: [...model.map.builtChunks()].map((chunk) => captureChunk(model, chunk)),
  };
}

function gridSizeOf(model: CityModel): number {
  return model.map.size;
}

/** Whether a saved city can be loaded into a map of this size. */
export function isLoadable(snapshot: CitySnapshot, gridSize: number): boolean {
  return snapshot.state.format === SAVE_FORMAT && snapshot.state.gridSize === gridSize;
}

/** Replace the model's city with a saved one. The renderer redraws everything on its next sync. */
export function restoreCity(model: CityModel, snapshot: CitySnapshot): void {
  const { state, chunks } = snapshot;
  model.map.restore({
    chunks: chunks.map((chunk) => ({ chunkColumn: chunk.chunkColumn, chunkRow: chunk.chunkRow, data: chunk.blocks })),
    lots: chunks.flatMap((chunk) => chunk.lots.map(loadLot)),
    nextLotId: state.nextLotId,
    structures: chunks.flatMap((chunk) => chunk.structures),
    freewayFeet: structuredClone(state.freewayFeet),
    paths: (state.roadPaths ?? []).map((saved) => new RoadPath(saved.id, saved.tier, saved.points, gridSizeOf(model))),
  });
  // Zoning cells beside roads off the grid: as saved, or laid out afresh for a save from before they existed.
  for (const saved of state.roadPaths ?? []) {
    const path = model.map.paths.get(saved.id);
    if (!path) continue;
    if (saved.cells) model.frontage.restore(path, saved.cells);
    else model.frontage.pathAdded(path);
  }
  model.treasury.restore(state.treasury);
  model.namer.nextNumber = state.nextBuildingNumber;
  model.simulation.activity.reset();
  model.simulation.restoreDay(state.day);
  model.simulation.activity.restoreSimulatedDays(state.simulatedDays);
  model.freeways.clearRoutes();
  for (const route of state.routes) model.freeways.restoreRoute(structuredClone(route));
}
