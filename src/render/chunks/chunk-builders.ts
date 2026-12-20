/* Builds what one chunk shows at each level of detail, a little at a time.

   - Near: everything, as the game always drew it (ground, curbs and markings, decks and ramps,
     buildings with windows, trees, freeway pieces), merged into about nine meshes.
   - Mid: the same city as coloured ground, one box per building and flat freeway decks, all in a
     single matte mesh that casts no shadow.

   Builders are generators: they yield every few blocks so the frame-budget scheduler can stop them
   when a frame's time is used up. */

import * as THREE from 'three';
import { GRID_SIZE, HALF_GRID } from '../../config';
import type { CityMap } from '../../model/map/city-map';
import { FREEWAY_HALF_WIDTH, type DeckPiece, type FreewayRoute } from '../../model/freeways/freeway-network';
import { columnOf, rowOf, worldX, worldZ } from '../../model/map/grid';
import type { Lot } from '../../model/buildings/lot';
import { SeededRandom } from '../../model/shared/random';
import { ROAD_TIERS } from '../../model/roads/road-tiers';
import { isZone, type Tile, type TileKind, type ZoneKind } from '../../model/map/tile';
import { CHUNK_SIZE } from '../../model/map/storage/chunked-tile-store';
import { DECK_HEIGHT } from '../../model/freeways/ramp-geometry';
import type { RouteChunkPart } from '../../model/freeways/route-chunks';
import type { RoadPath } from '../../model/roads/road-path';
import type { RoadPathRenderer } from '../scenery/road-path-renderer';
import type { BuildingFactory } from '../scenery/building-factory';
import type { ElevatedDecorator } from '../scenery/elevated-decorator';
import type { FreewayRenderer } from '../scenery/freeway-renderer';
import { disposeOwnGeometry } from '../scenery/geometry-helpers';
import type { RoadDecorator } from '../scenery/road-decorator';
import type { AddTree } from '../scene/world-scene';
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
/** Blocks, and full-detail buildings, handled between yields: each step stays around a millisecond or two. */
const BLOCKS_PER_STEP = 32;
const NEAR_LOTS_PER_STEP = 4;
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
  /** Whether a block is part of a road bend, which draws its own curved surface. */
  isRoadBend(index: number): boolean;
  /** A grid road block cut short where it runs into a road off the grid: it draws its own surface. */
  isRoadCut(index: number): boolean;
  /** Where a zone beside a road off the grid stops (a line along the road), or null for a whole block. */
  zoneEdgeOf(index: number): ZoneEdge | null;
  /** For a block a road off the grid made road: the zones beside it and the half of the block each colours. */
  roadsideZonesOf(index: number): (ZoneEdge & { zoneIndex: number })[];
  /** Draws roads off the grid (diagonals). */
  roadPaths: RoadPathRenderer;
  /** Buildings rising into place are drawn on their own until they finish: skip them here. */
  isGrowing(item: { lot: Lot } | { blockIndex: number }): boolean;
}

/**
 * Flat ground for the chunk's developed blocks, in runs of one colour along each row. Blocks
 * `isDrawnElsewhere` says yes to are left out (a road bend draws its own curved surface).
 */
/**
 * A straight edge a zone stops at, beside a road off the grid (see RoadNetwork.zoneReachAt): the
 * zone covers points p with (p − foot)·away ≤ limit, in blocks.
 */
export interface ZoneEdge {
  footColumn: number;
  footRow: number;
  awayColumn: number;
  awayRow: number;
  limit: number;
}

function addGround(soup: TriangleSoup, map: CityMap, chunkColumn: number, chunkRow: number, isDrawnElsewhere: (index: number) => boolean = () => false, zoneEdgeOf: (index: number) => ZoneEdge | null = () => null, roadsideZonesOf: (index: number) => (ZoneEdge & { zoneIndex: number })[] = () => []): void {
  const color = new THREE.Color();
  const firstColumn = chunkColumn * CHUNK_SIZE;
  const firstRow = chunkRow * CHUNK_SIZE;
  const lastColumn = Math.min(GRID_SIZE, firstColumn + CHUNK_SIZE);
  const cutZones: { index: number; edge: ZoneEdge; color: number }[] = [];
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
        colorHere = isDrawnElsewhere(index) ? null : groundColorFor(tile, index);
        // Roads sit flush with the region plane; everything else a hair above, so edges read.
        heightHere = tile.isRoad ? 0 : 0.01;
        // A zone beside a road off the grid stops at a line along the road: drawn on its own, cut.
        // A block a road off the grid made road: its corners either side of the band take the zone beside them.
        if (isPathOnly(map, index)) {
          for (const side of roadsideZonesOf(index)) {
            const zoneColor = groundColorFor(map.tile(side.zoneIndex), side.zoneIndex);
            if (zoneColor !== null) cutZones.push({ index, edge: side, color: zoneColor });
          }
        }
        const edge = colorHere !== null && isZone(tile.kind) ? zoneEdgeOf(index) : null;
        if (edge && colorHere !== null) {
          cutZones.push({ index, edge, color: colorHere });
          colorHere = null;
        }
      }
      if (colorHere !== runColor || heightHere !== runHeight) {
        flush(column);
        runStart = column;
        runColor = colorHere;
        runHeight = heightHere;
      }
    }
  }
  for (const { index, edge, color: zoneColor } of cutZones) {
    const column = index % GRID_SIZE;
    const row = Math.floor(index / GRID_SIZE);
    const kept = clipToZoneEdge([[column, row], [column, row + 1], [column + 1, row + 1], [column + 1, row]], edge);
    if (kept.length < 3) continue;
    color.setHex(zoneColor);
    const at = ([pointColumn, pointRow]: readonly [number, number]) => [pointColumn - HALF_GRID, 0.01, pointRow - HALF_GRID] as const;
    const first = kept[0] as [number, number];
    for (let corner = 1; corner < kept.length - 1; corner++) {
      const second = kept[corner] as [number, number];
      const third = kept[corner + 1] as [number, number];
      soup.addFlatQuad('matte', color, [at(first), at(second), at(third), at(third)]);
    }
  }
}

/** The part of a polygon (in blocks, corners in order) on the zone's side of its edge. */
export function clipToZoneEdge(corners: readonly (readonly [number, number])[], edge: ZoneEdge): [number, number][] {
  const beyond = ([column, row]: readonly [number, number]) => (column - edge.footColumn) * edge.awayColumn + (row - edge.footRow) * edge.awayRow - edge.limit;
  const kept: [number, number][] = [];
  for (let corner = 0; corner < corners.length; corner++) {
    const here = corners[corner] as readonly [number, number];
    const next = corners[(corner + 1) % corners.length] as readonly [number, number];
    const hereBeyond = beyond(here);
    const nextBeyond = beyond(next);
    if (hereBeyond <= 0) kept.push([here[0], here[1]]);
    if ((hereBeyond <= 0) !== (nextBeyond <= 0)) {
      const part = hereBeyond / (hereBeyond - nextBeyond);
      kept.push([here[0] + (next[0] - here[0]) * part, here[1] + (next[1] - here[1]) * part]);
    }
  }
  return kept;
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

/** A block only a road off the grid covers: the path draws it, with no square of ground. */
function isPathOnly(map: CityMap, index: number): boolean {
  const tile = map.tile(index);
  return tile.isRoad && !tile.roadAxes.x && !tile.roadAxes.z && map.paths.at(index).length > 0;
}

/**
 * The stretches of paths a chunk draws: runs of samples whose segment midpoint lies in the chunk
 * (every segment is drawn by exactly one chunk), as [path, first sample, last sample].
 */
function pathStretchesIn(map: CityMap, chunkColumn: number, chunkRow: number): [RoadPath, number, number][] {
  const stretches: [RoadPath, number, number][] = [];
  for (const path of map.paths.inChunk(chunkKeyFor(map, chunkColumn, chunkRow))) {
    let runStart = -1;
    for (let sample = 0; sample < path.lastSample; sample++) {
      const [fromColumn, fromRow] = path.samples[sample] ?? [0, 0];
      const [toColumn, toRow] = path.samples[sample + 1] ?? [0, 0];
      const inChunk = Math.floor((fromColumn + toColumn) / 2 / CHUNK_SIZE) === chunkColumn && Math.floor((fromRow + toRow) / 2 / CHUNK_SIZE) === chunkRow;
      if (inChunk && runStart < 0) runStart = sample;
      if (!inChunk && runStart >= 0) {
        stretches.push([path, runStart, sample]);
        runStart = -1;
      }
    }
    if (runStart >= 0) stretches.push([path, runStart, path.lastSample]);
  }
  return stretches;
}

function chunkKeyFor(map: CityMap, chunkColumn: number, chunkRow: number): number {
  return chunkRow * map.chunksPerSide + chunkColumn;
}

/** Turn the soup into meshes, a mesh per step, and hand over the chunk's content. */
function* finish(soup: TriangleSoup, chimneyTops: THREE.Vector3[], options: Parameters<TriangleSoup['toGroup']>[0], done: (content: ChunkContent) => void): BuildSteps {
  const group = yield* soup.toGroupInSteps(options);
  done({ group, chimneyTops, triangleCount: soup.triangleCount });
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
    addGround(soup, map, chunkColumn, chunkRow, (index) => sources.isRoadBend(index) || sources.isRoadCut(index) || isPathOnly(map, index), (index) => sources.zoneEdgeOf(index), (index) => sources.roadsideZonesOf(index));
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
      if (++lotsSinceYield === NEAR_LOTS_PER_STEP) {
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

  for (const [path, from, to] of pathStretchesIn(map, chunkColumn, chunkRow)) {
    take(sources.roadPaths.buildPiece(path, from, to));
    yield;
  }
  for (const { route, part, deckPieces } of sources.routePartsIn(chunkKeyFor(map, chunkColumn, chunkRow))) {
    take(sources.freeways.buildRange(route, part.from, part.to, deckPieces, part.exits));
    yield;
  }
  yield* finish(soup, chimneyTops, { castShadows: true }, done);
}

/**
 * Height ranges of the building factory's main mass, by zone and level, plus how much each extra
 * block on the lot's narrow side adds. Mid-distance boxes use these instead of building the model.
 */
const LOT_HEIGHTS: Readonly<Record<ZoneKind, readonly (readonly [number, number, number])[]>> = {
  R: [[0.45, 0.68, 0], [0.55, 1.1, 0.12], [1.4, 2.8, 0.7]],
  C: [[0.3, 0.5, 0], [0.9, 1.9, 0.35], [2.4, 4.6, 1.2]],
  I: [[0.28, 0.42, 0], [0.45, 0.65, 0], [0.6, 0.9, 0]],
};

/**
 * Simplified boxes for buildings. Lots get a box from their zone, level, size and look seed, close to
 * what the full model would be, without building it; service buildings (few, and all different)
 * are built once and measured. Results are remembered between builds.
 */
export class BuildingOutlines {
  private readonly byBlock = new Map<number, { seed: number; box: THREE.Box3 | null }>();

  constructor(private readonly buildings: BuildingFactory) {}

  /** A lot's box: inset from the lot's edge, as tall as its zone and level make it. */
  forLot(lot: Lot): THREE.Box3 {
    const [low, high, perBlock] = LOT_HEIGHTS[lot.zone][Math.max(0, Math.min(2, lot.level - 1))] ?? [0.4, 0.6, 0];
    const narrowSide = Math.min(lot.width, lot.height);
    const height = low + (high - low) * lot.seed + perBlock * (narrowSide - 1);
    const inset = lot.level === 3 && narrowSide >= 2 ? narrowSide * 0.22 : 0.16;
    const west = lot.column - HALF_GRID + inset;
    const north = lot.row - HALF_GRID + inset;
    return new THREE.Box3(new THREE.Vector3(west, 0, north), new THREE.Vector3(lot.column + lot.width - HALF_GRID - inset, height, lot.row + lot.height - HALF_GRID - inset));
  }

  forBlock(tile: Tile, index: number): THREE.Box3 | null {
    const cached = this.byBlock.get(index);
    if (cached?.seed === tile.seed) return cached.box;
    const built = this.buildings.buildBlock(tile, index, worldX(index), worldZ(index));
    let box: THREE.Box3 | null = null;
    if (built) {
      built.group.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(built.group);
      disposeOwnGeometry(built.group);
    }
    this.byBlock.set(index, { seed: tile.seed, box });
    return box;
  }

  clear(): void {
    this.byBlock.clear();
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
    addGround(soup, map, chunkColumn, chunkRow, (index) => isPathOnly(map, index), (index) => sources.zoneEdgeOf(index), (index) => sources.roadsideZonesOf(index));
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
      if (position % (BLOCKS_PER_STEP * 8) === BLOCKS_PER_STEP * 8 - 1) yield;
    }
    let lotsSinceYield = 0;
    for (const lot of map.lots.inChunk(chunkKeyFor(map, chunkColumn, chunkRow))) {
      if (lot.level <= 0) continue;
      addOutline(outlines.forLot(lot), lot.zone);
      if (++lotsSinceYield === 128) {
        lotsSinceYield = 0;
        yield;
      }
    }
  } else {
    addMidGroves(soup, chunkColumn, chunkRow);
  }

  for (const [path, from, to] of pathStretchesIn(map, chunkColumn, chunkRow)) soup.addObject(sources.roadPaths.buildPiece(path, from, to, true));
  for (const { route, part } of sources.routePartsIn(chunkKeyFor(map, chunkColumn, chunkRow))) {
    addDeckRibbon(soup, route, part.from, part.to, DECK_HEIGHT, true);
  }
  yield* finish(soup, [], { onlyClass: 'matte', castShadows: false }, done);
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
