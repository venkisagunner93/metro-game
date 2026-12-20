/* Builds what one chunk shows at each level of detail, a little at a time.

   - Near: everything, as the game always drew it (ground, curbs and markings, decks and ramps,
     buildings with windows, trees, freeway pieces), merged into about nine meshes.
   - Mid: the same city as coloured ground, one box per building and flat freeway decks, all in a
     single matte mesh that casts no shadow.

   Builders are generators: they yield every few blocks so the frame-budget scheduler can stop them
   when a frame's time is used up. */

import * as THREE from 'three';
import { GRID_SIZE, HALF_GRID } from '../../config';
import type { CityMap } from '../../model/city-map';
import { FREEWAY_HALF_WIDTH, type DeckPiece, type FreewayRoute } from '../../model/freeway-network';
import { columnOf, rowOf, worldX, worldZ } from '../../model/grid';
import type { Lot } from '../../model/lot';
import { SeededRandom } from '../../model/random';
import { ROAD_TIERS } from '../../model/road-tiers';
import type { Tile, TileKind } from '../../model/tile';
import { CHUNK_SIZE } from '../../model/world/chunked-tile-store';
import { DECK_HEIGHT } from '../../model/ramp-geometry';
import type { RouteChunkPart } from '../../model/world/route-chunks';
import type { BuildingFactory } from '../building-factory';
import type { ElevatedDecorator } from '../elevated-decorator';
import type { FreewayRenderer } from '../freeway-renderer';
import { disposeOwnGeometry } from '../geometry-helpers';
import type { RoadDecorator } from '../road-decorator';
import type { AddTree } from '../world-scene';
import type { BuildSteps } from './frame-budget-scheduler';
import { TriangleSoup, type SurfaceMaterials } from './triangle-soup';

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

/** The block's ground colour, or null for grass (the region plane shows through). */
export function groundColorFor(tile: Tile, index: number): number | null {
  if (tile.kind === 'grass') return null;
  if (tile.kind === 'road') return ROAD_TIERS[tile.mainRoadTier ?? 'small'].colorHex;
  const choices = GROUND_COLORS[tile.kind];
  return choices[(index * 7 + Math.floor(index / GRID_SIZE)) % choices.length] ?? null;
}

/** Share of open-country blocks with a tree. */
const GROVE_DENSITY = 0.05;
/** Blocks handled between yields. */
const BLOCKS_PER_STEP = 64;
const MID_DECK_COLOR = new THREE.Color(0x8a8f96);
const MID_DECK_TOP_COLOR = new THREE.Color(0x5a5f66);

/** A route's piece in one chunk, with the deck pieces of the whole route (computed once per change). */
export interface ChunkRoutePart {
  route: FreewayRoute;
  part: RouteChunkPart;
  deckPieces: readonly DeckPiece[];
}

/** What a finished chunk shows. */
export interface ChunkContent {
  group: THREE.Group;
  chimneyTops: THREE.Vector3[];
  triangleCount: number;
}

export interface ChunkContentSources {
  map: CityMap;
  materials: SurfaceMaterials;
  roadDecorator: RoadDecorator;
  elevatedDecorator: ElevatedDecorator;
  buildings: BuildingFactory;
  freeways: FreewayRenderer;
  addTree: AddTree;
  /** Freeway pieces drawn with a chunk. */
  routePartsIn(chunkKey: number): readonly ChunkRoutePart[];
  /** Buildings rising into place are drawn on their own until they finish: skip them here. */
  isGrowing(item: { lot: Lot } | { blockIndex: number }): boolean;
}

/** Flat ground for the chunk's developed blocks, in runs of one colour along each row. */
function addGround(soup: TriangleSoup, map: CityMap, chunkColumn: number, chunkRow: number): void {
  const color = new THREE.Color();
  const firstColumn = chunkColumn * CHUNK_SIZE;
  const firstRow = chunkRow * CHUNK_SIZE;
  const lastColumn = Math.min(GRID_SIZE, firstColumn + CHUNK_SIZE);
  for (let row = firstRow; row < Math.min(GRID_SIZE, firstRow + CHUNK_SIZE); row++) {
    let runStart = firstColumn;
    let runColor: number | null = null;
    let runHeight = 0;
    const flush = (endColumn: number) => {
      if (runColor === null || endColumn <= runStart) return;
      color.setHex(runColor);
      const west = runStart - HALF_GRID;
      const east = endColumn - HALF_GRID;
      const north = row - HALF_GRID;
      const south = north + 1;
      soup.addFlatQuad('matte', color, [[west, runHeight, north], [west, runHeight, south], [east, runHeight, south], [east, runHeight, north]]);
    };
    for (let column = firstColumn; column <= lastColumn; column++) {
      let colorHere: number | null = null;
      let heightHere = 0;
      if (column < lastColumn) {
        const index = row * GRID_SIZE + column;
        const tile = map.tile(index);
        colorHere = groundColorFor(tile, index);
        // Roads sit flush with the region plane; everything else a hair above, so edges read.
        heightHere = tile.isRoad ? 0 : 0.01;
      }
      if (colorHere !== runColor || heightHere !== runHeight) {
        flush(column);
        runStart = column;
        runColor = colorHere;
        runHeight = heightHere;
      }
    }
  }
}

interface GroveTree {
  x: number;
  z: number;
  scale: number;
  /** Seeds the tree's shape and colour. */
  seed: number;
}

/** Trees scattered over open country: the same places every time, at every level of detail. */
export function groveTrees(chunkColumn: number, chunkRow: number): GroveTree[] {
  const random = new SeededRandom(((chunkRow * 7919) ^ (chunkColumn * 104729)) >>> 0);
  const trees: GroveTree[] = [];
  for (let row = 0; row < CHUNK_SIZE; row++) {
    for (let column = 0; column < CHUNK_SIZE; column++) {
      if (random.next() >= GROVE_DENSITY) continue;
      trees.push({
        x: chunkColumn * CHUNK_SIZE + column - HALF_GRID + random.next(),
        z: chunkRow * CHUNK_SIZE + row - HALF_GRID + random.next(),
        scale: 0.8 + random.next() * 0.6,
        seed: Math.floor(random.next() * 4294967296),
      });
    }
  }
  return trees;
}

function addGroves(group: THREE.Group, addTree: AddTree, chunkColumn: number, chunkRow: number): void {
  for (const tree of groveTrees(chunkColumn, chunkRow)) addTree(group, tree.x, tree.z, tree.scale, new SeededRandom(tree.seed));
}

const MID_TREE_COLOR = new THREE.Color(0x68a24e);

/** Groves at mid distance: one green block per tree, where the near ring puts the tree. */
function addMidGroves(soup: TriangleSoup, chunkColumn: number, chunkRow: number): void {
  for (const tree of groveTrees(chunkColumn, chunkRow)) {
    const radius = 0.19 * tree.scale;
    soup.addBox('matte', MID_TREE_COLOR, tree.x - radius, 0.2 * tree.scale, tree.z - radius, tree.x + radius, 0.76 * tree.scale, tree.z + radius);
  }
}

function chunkKeyFor(map: CityMap, chunkColumn: number, chunkRow: number): number {
  return chunkRow * map.chunksPerSide + chunkColumn;
}

function finish(soup: TriangleSoup, chimneyTops: THREE.Vector3[], options: Parameters<TriangleSoup['toGroup']>[0]): ChunkContent {
  return { group: soup.toGroup(options), chimneyTops, triangleCount: soup.triangleCount };
}

/** Full detail. */
export function* buildNearChunk(sources: ChunkContentSources, chunkColumn: number, chunkRow: number, done: (content: ChunkContent) => void): BuildSteps {
  const { map } = sources;
  const soup = new TriangleSoup(sources.materials);
  const chimneyTops: THREE.Vector3[] = [];
  const take = (group: THREE.Group | null) => {
    if (!group) return;
    soup.addObject(group);
    disposeOwnGeometry(group);
  };

  if (map.chunkAt(chunkColumn, chunkRow)) {
    addGround(soup, map, chunkColumn, chunkRow);
    yield;
    const indices = map.indicesInChunk(chunkColumn, chunkRow);
    for (let position = 0; position < indices.length; position++) {
      const index = indices[position] ?? 0;
      const tile = map.tile(index);
      if (tile.isRoad) take(sources.roadDecorator.decorate(index));
      if (tile.elevated) take(sources.elevatedDecorator.decorate(index));
      if (!tile.lot && tile.kind !== 'grass' && !tile.isRoad && !sources.isGrowing({ blockIndex: index })) {
        const built = sources.buildings.buildBlock(tile, index, worldX(index), worldZ(index));
        if (built) {
          chimneyTops.push(...built.chimneyTops);
          take(built.group);
        }
      }
      if (position % BLOCKS_PER_STEP === BLOCKS_PER_STEP - 1) yield;
    }
    let lotsSinceYield = 0;
    for (const lot of map.lots.inChunk(chunkKeyFor(map, chunkColumn, chunkRow))) {
      if (lot.level <= 0 || sources.isGrowing({ lot })) continue;
      const built = sources.buildings.buildLot(lot);
      chimneyTops.push(...built.chimneyTops);
      take(built.group);
      if (++lotsSinceYield === 8) {
        lotsSinceYield = 0;
        yield;
      }
    }
  } else {
    const groves = new THREE.Group();
    addGroves(groves, sources.addTree, chunkColumn, chunkRow);
    take(groves);
    yield;
  }

  for (const { route, part, deckPieces } of sources.routePartsIn(chunkKeyFor(map, chunkColumn, chunkRow))) {
    take(sources.freeways.buildRange(route, part.from, part.to, deckPieces, part.exits));
    yield;
  }
  done(finish(soup, chimneyTops, { castShadows: true }));
}

/** Simplified boxes for buildings, remembered between builds (a building only changes when its lot does). */
export class BuildingOutlines {
  private readonly byLot = new Map<number, { seed: number; level: number; box: THREE.Box3 }>();
  private readonly byBlock = new Map<number, { seed: number; box: THREE.Box3 | null }>();

  constructor(private readonly buildings: BuildingFactory) {}

  forLot(lot: Lot): THREE.Box3 {
    const cached = this.byLot.get(lot.id);
    if (cached?.seed === lot.seed && cached.level === lot.level) return cached.box;
    const built = this.buildings.buildLot(lot);
    const box = BuildingOutlines.outlineOf(built.group, lot.column - HALF_GRID, lot.row - HALF_GRID, lot.width, lot.height);
    disposeOwnGeometry(built.group);
    this.byLot.set(lot.id, { seed: lot.seed, level: lot.level, box });
    return box;
  }

  forBlock(tile: Tile, index: number): THREE.Box3 | null {
    const cached = this.byBlock.get(index);
    if (cached?.seed === tile.seed) return cached.box;
    const built = this.buildings.buildBlock(tile, index, worldX(index), worldZ(index));
    let box: THREE.Box3 | null = null;
    if (built) {
      box = BuildingOutlines.outlineOf(built.group, columnOf(index) - HALF_GRID, rowOf(index) - HALF_GRID, 1, 1);
      disposeOwnGeometry(built.group);
    }
    this.byBlock.set(index, { seed: tile.seed, box });
    return box;
  }

  forget(lotId: number): void {
    this.byLot.delete(lotId);
  }

  clear(): void {
    this.byLot.clear();
    this.byBlock.clear();
  }

  /**
   * The building's height over a slightly inset footprint: trees and fences make the full bounding
   * box overhang the lot, and a box flush with the lot edge would hide the street's curb line.
   */
  private static outlineOf(group: THREE.Group, west: number, north: number, width: number, depth: number): THREE.Box3 {
    group.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(group);
    const inset = 0.12;
    const minX = Math.max(west + inset, bounds.min.x);
    const maxX = Math.min(west + width - inset, bounds.max.x);
    const minZ = Math.max(north + inset, bounds.min.z);
    const maxZ = Math.min(north + depth - inset, bounds.max.z);
    return new THREE.Box3(new THREE.Vector3(minX, 0, minZ), new THREE.Vector3(Math.max(minX, maxX), Math.max(0.1, bounds.max.y), Math.max(minZ, maxZ)));
  }
}

/** Building colours at mid distance, by zone. */
const MID_BUILDING_COLORS: Readonly<Partial<Record<TileKind, number>>> = {
  R: 0xe8dcc6, C: 0xb9c7d8, I: 0xa89c86, School: 0xb7b0d8, Clinic: 0xeeeeee, Police: 0x9fb0cc, Transit: 0x9aa1ab, Coal: 0x5b5148, park: 0x4f8a3c,
};

/** Simplified: one matte mesh. */
export function* buildMidChunk(sources: ChunkContentSources, outlines: BuildingOutlines, chunkColumn: number, chunkRow: number, done: (content: ChunkContent) => void): BuildSteps {
  const { map } = sources;
  const soup = new TriangleSoup(sources.materials);
  const color = new THREE.Color();
  const addOutline = (box: THREE.Box3, kind: TileKind) => {
    color.setHex(MID_BUILDING_COLORS[kind] ?? 0xcccccc);
    soup.addBox('matte', color, box.min.x, 0, box.min.z, box.max.x, box.max.y, box.max.z);
  };

  if (map.chunkAt(chunkColumn, chunkRow)) {
    addGround(soup, map, chunkColumn, chunkRow);
    yield;
    const indices = map.indicesInChunk(chunkColumn, chunkRow);
    for (let position = 0; position < indices.length; position++) {
      const index = indices[position] ?? 0;
      const tile = map.tile(index);
      if (tile.deck) {
        const west = columnOf(index) - HALF_GRID;
        const north = rowOf(index) - HALF_GRID;
        soup.addBox('matte', MID_DECK_COLOR, west, DECK_HEIGHT - 0.14, north, west + 1, DECK_HEIGHT, north + 1);
      } else if (!tile.lot && tile.kind !== 'grass' && !tile.isRoad && !tile.elevated) {
        const box = outlines.forBlock(tile, index);
        if (box) addOutline(box, tile.kind);
      }
      if (position % (BLOCKS_PER_STEP * 4) === BLOCKS_PER_STEP * 4 - 1) yield;
    }
    let lotsSinceYield = 0;
    for (const lot of map.lots.inChunk(chunkKeyFor(map, chunkColumn, chunkRow))) {
      if (lot.level <= 0) continue;
      addOutline(outlines.forLot(lot), lot.zone);
      if (++lotsSinceYield === 16) {
        lotsSinceYield = 0;
        yield;
      }
    }
  } else {
    addMidGroves(soup, chunkColumn, chunkRow);
  }

  for (const { route, part } of sources.routePartsIn(chunkKeyFor(map, chunkColumn, chunkRow))) {
    addDeckRibbon(soup, route, part.from, part.to, DECK_HEIGHT, true);
  }
  done(finish(soup, [], { onlyClass: 'matte', castShadows: false }));
}

/** A freeway as a flat ribbon at deck height, with walls down to the ground when `walls` is set. */
export function addDeckRibbon(soup: TriangleSoup, route: FreewayRoute, from: number, to: number, height: number, walls: boolean): void {
  for (let sampleNumber = from; sampleNumber < to; sampleNumber++) {
    const near = route.frame(sampleNumber);
    const far = route.frame(sampleNumber + 1);
    const edge = (frame: typeof near, side: number, y: number): [number, number, number] =>
      [frame.column + frame.normalColumn * side * FREEWAY_HALF_WIDTH - HALF_GRID, y, frame.row + frame.normalRow * side * FREEWAY_HALF_WIDTH - HALF_GRID];
    soup.addFlatQuad('matte', MID_DECK_TOP_COLOR, [edge(near, 1, height), edge(near, -1, height), edge(far, -1, height), edge(far, 1, height)]);
    if (!walls) continue;
    for (const side of [1, -1]) {
      // A vertical quad: the soup's flat-quad normal points up, which reads fine at this distance.
      soup.addFlatQuad('matte', MID_DECK_COLOR, [edge(near, side, 0), edge(near, side, height), edge(far, side, height), edge(far, side, 0)]);
    }
  }
}
