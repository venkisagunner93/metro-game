/* How roads connect: junction features (signals, median gaps) and the graph cars drive on.

   Traffic graph nodes: a street block is its index; the raised structure above a block
   (deck or ramp) is index + TILE_COUNT, so a block can carry both a street and a freeway. */

import type { CityMap } from '../map/city-map';
import { EDGE_NEIGHBOR_OFFSETS, TILE_COUNT, columnOf, indexAt, isInsideGrid, rowOf, type Axis } from '../map/grid';
import { DECK_HEIGHT, RAMP_BLOCKS, isOffRamp, rampHeight } from '../freeways/ramp-geometry';
import { isZone, type RampPlacement, type Tile } from '../map/tile';
import { junctionControl, junctionControlOf, type JunctionControl } from './junction-rules';
import type { RoadPath } from './road-path';
import { junctionShapeAt, type JunctionShape, type RoadLookup } from './road-shapes';

export const ELEVATED_NODE_OFFSET = TILE_COUNT;

/** How many blocks either way gridCutAt looks for roads off the grid, and follows the grid road. */
const CUT_SEARCH = 3;
const CUT_RUN_LIMIT = 64;

/** How deep zones reach from a road, in blocks: as deep as the deepest lot, so every zone can build. */
export const ZONE_DEPTH = 3;
/**
 * Beside a road off the grid, zones reach this far from the band's edge, measured across the road:
 * as far as a building turned to face it reaches. The zone ends at a straight line there.
 */
export const PATH_ZONE_DEPTH = 2;
/** A block whose middle is up to this far past that line (so the line still cuts it) is zoned, as the part inside the line. */
const PATH_ZONE_OVERLAP = 0.7;

/**
 * Why a block can be zoned: a grid road within ZONE_DEPTH blocks straight along its row or column
 * ('grid'), or a road off the grid whose band's edge is within PATH_ZONE_DEPTH across it ('path'). For
 * a path, the zone stops at a line parallel to the road: points p with (p − foot)·away ≤ limit,
 * where foot is on the centre line and away points across the road towards the block.
 */
export type ZoneReach =
  | { kind: 'grid' }
  | { kind: 'path'; footColumn: number; footRow: number; awayColumn: number; awayRow: number; limit: number };

/** How far back from a rounded corner each curb stops, in blocks; the curve runs between. */
export const CORNER_TRIM = 0.45;

/**
 * A rounded corner between a road off the grid and a grid road: where their curbs' outer edges
 * meet (in blocks), the unit directions of each curb away from it, and the path's sample it's at.
 */
export interface CurbCorner {
  column: number;
  row: number;
  towardsPath: readonly [number, number];
  towardsGrid: readonly [number, number];
  sample: number;
}

/** Where the outer edges of a path's curbs run into a grid road (see RoadNetwork.curbCornersOf). */
function findCurbCorners(path: RoadPath, roads: RoadNetwork): CurbCorner[] {
  const corners: CurbCorner[] = [];
  const halfWidth = path.width / 2;
  for (const side of [1, -1]) {
    const edge = (sample: number): [number, number] => {
      const frame = path.frame(sample);
      return [frame.column + frame.normalColumn * side * halfWidth, frame.row + frame.normalRow * side * halfWidth];
    };
    let before = edge(0);
    let reachedBefore = roads.gridRoadReaches(before[0], before[1]);
    for (let sample = 1; sample <= path.lastSample; sample++) {
      const after = edge(sample);
      const reachedAfter = roads.gridRoadReaches(after[0], after[1]);
      if (reachedAfter !== reachedBefore) {
        const corner = cornerBetween(path, roads, reachedBefore ? after : before, reachedBefore ? before : after, sample);
        if (corner) corners.push(corner);
      }
      before = after;
      reachedBefore = reachedAfter;
    }
  }
  return corners;
}

/** The corner where a path's edge crosses from `outside` into a grid road at `inside`, if it's at a grid road's side. */
function cornerBetween(path: RoadPath, roads: RoadNetwork, outside: readonly [number, number], inside: readonly [number, number], sample: number): CurbCorner | null {
  // Home in on where the edge enters the grid road.
  let low = 0;
  let high = 1;
  const pointAt = (part: number): [number, number] => [outside[0] + (inside[0] - outside[0]) * part, outside[1] + (inside[1] - outside[1]) * part];
  for (let step = 0; step < 14; step++) {
    const middle = (low + high) / 2;
    const [column, row] = pointAt(middle);
    if (roads.gridRoadReaches(column, row)) high = middle;
    else low = middle;
  }
  const justOutside = pointAt(low);
  const justInside = pointAt(high);
  // It must cross a block edge (the grid road's side), not where the grid road is cut short.
  let corner: [number, number];
  let alongEdge: [number, number];
  if (Math.floor(justOutside[0]) !== Math.floor(justInside[0])) {
    corner = [Math.round((justOutside[0] + justInside[0]) / 2), (justOutside[1] + justInside[1]) / 2];
    alongEdge = [0, 1];
  } else if (Math.floor(justOutside[1]) !== Math.floor(justInside[1])) {
    corner = [(justOutside[0] + justInside[0]) / 2, Math.round((justOutside[1] + justInside[1]) / 2)];
    alongEdge = [1, 0];
  } else return null;
  // The grid road's curb runs along that edge, away from the path's band, with grid road on one side only.
  const outward = [alongEdge, [-alongEdge[0], -alongEdge[1]] as [number, number]].filter(([columnStep, rowStep]) => {
    const column = corner[0] + columnStep * 0.3;
    const row = corner[1] + rowStep * 0.3;
    if (path.covers(column, row)) return false;
    const across: [number, number] = [rowStep, columnStep];
    const oneSide = roads.gridRoadReaches(column + across[0] * 0.05, row + across[1] * 0.05);
    const otherSide = roads.gridRoadReaches(column - across[0] * 0.05, row - across[1] * 0.05);
    return oneSide !== otherSide;
  });
  const towardsGrid = outward[0];
  if (outward.length !== 1 || !towardsGrid) return null;
  // Nothing else may be built in the corner: another road there leaves it square.
  if (roads.pathCovers(justOutside[0], justOutside[1], 0.05, { self: { path, sample } })) return null;
  const pathColumn = outside[0] - corner[0];
  const pathRow = outside[1] - corner[1];
  const length = Math.hypot(pathColumn, pathRow);
  if (length < 1e-6) return null;
  return { column: corner[0], row: corner[1], towardsPath: [pathColumn / length, pathRow / length], towardsGrid, sample };
}

export function isElevatedNode(node: number): boolean {
  return node >= ELEVATED_NODE_OFFSET;
}

export function tileIndexOfNode(node: number): number {
  return node % ELEVATED_NODE_OFFSET;
}

export class RoadNetwork {
  /** Roads at a block, for shape analysis. */
  readonly roadLookup: RoadLookup;
  private readonly cornerCache = new WeakMap<RoadPath, { stamp: number; corners: readonly CurbCorner[] }>();

  constructor(private readonly map: CityMap) {
    this.roadLookup = (column, row) => {
      const tile = this.map.tileAt(column, row);
      return tile?.isRoad ? tile.roadAxes : undefined;
    };
  }

  /** The junction square a block belongs to (crossing, T or bend), or null if it isn't one. */
  junctionShapeAt(index: number): JunctionShape | null {
    return junctionShapeAt(this.roadLookup, columnOf(index), rowOf(index));
  }

  /**
   * How the junction at a block is controlled, or null where there is none (including bends). A
   * grid road block that a path's centre line crosses is a junction too, of the two roads' sizes.
   */
  junctionControlAt(index: number): JunctionControl | null {
    const tile = this.map.tile(index);
    const control = junctionControlOf(tile);
    if (control) return this.junctionShapeAt(index)?.bend ? null : control;
    const gridTier = tile.isRoad ? tile.mainRoadTier : undefined;
    const crossing = this.crossingPathAt(index);
    return gridTier && gridTier !== 'highway' && crossing ? junctionControl(gridTier, crossing.tier) : null;
  }

  /** A path whose centre line runs through this grid road block (a crossing or T), if any. */
  crossingPathAt(index: number): RoadPath | undefined {
    const tile = this.map.tile(index);
    if (!tile.roadAxes.x && !tile.roadAxes.z) return undefined;
    const axis = tile.roadAxes.x ? 'x' : 'z';
    return this.map.paths.at(index).find((path) => path.centreBlocks.includes(index) && path.crossesGridRoadAt(index, axis));
  }

  /**
   * Where a grid road runs into a road off the grid at an angle and ends there (a T), it stops at
   * that road's centre line, so no square end pokes out past it: the part of this block the grid
   * road keeps, from and to, in blocks along its axis. Null for a block that isn't cut.
   */
  gridCutAt(index: number): { axis: Axis; from: number; to: number } | null {
    const tile = this.map.tile(index);
    if (!tile.isRoad || tile.isJunction) return null;
    const axis: Axis | null = tile.roadAxes.x ? 'x' : tile.roadAxes.z ? 'z' : null;
    const road = axis ? tile.roadAxes[axis] : undefined;
    if (!axis || !road || road.tier === 'highway') return null;
    const column = columnOf(index);
    const row = rowOf(index);
    const along = axis === 'x' ? column : row;
    const across = (axis === 'x' ? row : column) + 0.5;
    const tileAlong = (position: number) => (axis === 'x' ? this.map.tileAt(position, row) : this.map.tileAt(column, position));
    const sameRoad = (position: number) => {
      const lane = tileAlong(position)?.roadAxes[axis];
      return lane !== undefined && lane.tier === road.tier && lane.lane === road.lane;
    };
    // The paths near this block, and the run of this road's blocks along its axis.
    const paths = new Map<number, RoadPath>();
    for (let step = -CUT_SEARCH; step <= CUT_SEARCH; step++) {
      const position = along + step;
      const nearIndex = axis === 'x' ? indexAt(position, row) : indexAt(column, position);
      if (tileAlong(position)) for (const path of this.map.paths.at(nearIndex)) paths.set(path.id, path);
    }
    if (paths.size === 0) return null;
    let first = along;
    while (along - first < CUT_RUN_LIMIT && sameRoad(first - 1)) first--;
    let last = along + 1;
    while (last - along < CUT_RUN_LIMIT && sameRoad(last)) last++;
    for (const path of paths.values()) {
      if (!path.crossesGridRoadAt(index, axis)) continue;
      // How far along the road the band reaches either side of the centre line, at 45°, plus a block.
      const reach = (path.width / 2) * Math.SQRT2 + 1;
      for (const meet of path.crossingsOfLine(axis, across)) {
        // A block wholly on the road's side of the meeting isn't cut.
        if (meet > first && meet <= last && last - meet <= reach && meet < along + 1) return { axis, from: along, to: Math.max(along, meet) };
        if (meet >= first && meet < last && meet - first <= reach && meet > along) return { axis, from: Math.min(along + 1, meet), to: along + 1 };
      }
    }
    return null;
  }

  /**
   * Whether the grid road covers this point (in blocks): a grid road block, up to where it's cut
   * (see gridCutAt). Freeways don't count.
   */
  gridRoadReaches(column: number, row: number): boolean {
    const blockColumn = Math.floor(column);
    const blockRow = Math.floor(row);
    const tile = this.map.tileAt(blockColumn, blockRow);
    if (!tile?.isRoad || (!tile.roadAxes.x && !tile.roadAxes.z) || tile.mainRoadTier === 'highway') return false;
    const cut = this.gridCutAt(indexAt(blockColumn, blockRow));
    if (!cut) return true;
    const along = cut.axis === 'x' ? column : row;
    return along >= cut.from - 1e-6 && along <= cut.to + 1e-6;
  }

  /**
   * Whether a road off the grid covers this point (in blocks), allowing `margin` past its edges.
   * `self` leaves out the band of that path near that sample (the path itself, where a point on it
   * is asked about), so only where it crosses itself counts; `only` picks which paths count.
   */
  pathCovers(column: number, row: number, margin = 0, options: { self?: { path: RoadPath; sample: number }; only?: (path: RoadPath) => boolean } = {}): boolean {
    for (const path of this.pathsNear(column, row)) {
      if (options.only && !options.only(path)) continue;
      const covered = options.self?.path === path ? path.covers(column, row, margin, options.self.sample) : path.covers(column, row, margin);
      if (covered) return true;
    }
    return false;
  }

  /** Paths whose blocks include the block under this point or one beside it. */
  private pathsNear(column: number, row: number): Set<RoadPath> {
    const blockColumn = Math.floor(column);
    const blockRow = Math.floor(row);
    const found = new Set<RoadPath>();
    for (const [columnStep, rowStep] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (!isInsideGrid(blockColumn + columnStep, blockRow + rowStep)) continue;
      for (const path of this.map.paths.at(indexAt(blockColumn + columnStep, blockRow + rowStep))) found.add(path);
    }
    return found;
  }

  /**
   * Where this path's curbs meet a grid road's curbs (where its edge runs into the grid road): the
   * corner point, and the directions of the two curbs away from it. Those corners are rounded.
   */
  curbCornersOf(path: RoadPath): readonly CurbCorner[] {
    const stamp = this.stampOf(path);
    const cached = this.cornerCache.get(path);
    if (cached && cached.stamp === stamp) return cached.corners;
    const corners = findCurbCorners(path, this);
    this.cornerCache.set(path, { stamp, corners });
    return corners;
  }

  /** A rounded curb corner within `reach` of this point (in blocks), if any. */
  curbCornerNear(column: number, row: number, reach: number): CurbCorner | undefined {
    for (const path of this.pathsNear(column, row)) {
      const corner = this.curbCornersOf(path).find((found) => Math.hypot(found.column - column, found.row - row) < reach);
      if (corner) return corner;
    }
    return undefined;
  }

  /** Changes whenever anything the path's corners depend on might have: its blocks, or the paths. */
  private stampOf(path: RoadPath): number {
    const chunkKeys = new Set(path.footprint.map((index) => this.map.chunkKeyOf(index)));
    let total = this.map.paths.version;
    for (const key of chunkKeys) {
      const chunk = this.map.chunkAt(key % this.map.chunksPerSide, Math.floor(key / this.map.chunksPerSide));
      if (chunk) total = total * 31 + this.map.saveVersionOf(chunk);
      total %= 1_000_000_007;
    }
    return total;
  }

  /** A path running across the grid road at this block whose band reaches it (a crossing or T), if any. */
  pathAcross(index: number): RoadPath | undefined {
    const tile = this.map.tile(index);
    const axis = tile.roadAxes.x ? 'x' : tile.roadAxes.z ? 'z' : null;
    if (!axis) return undefined;
    return this.map.paths.at(index).find((path) => path.crossesGridRoadAt(index, axis));
  }

  /** Whether, and how far, a block can be zoned (see ZoneReach); null when it's too far from any road. */
  zoneReachAt(index: number): ZoneReach | null {
    const column = columnOf(index);
    const row = rowOf(index);
    for (const [columnStep, rowStep] of EDGE_NEIGHBOR_OFFSETS) {
      for (let step = 1; step <= ZONE_DEPTH; step++) {
        const tile = this.map.tileAt(column + columnStep * step, row + rowStep * step);
        if (!tile) break;
        if (tile.isRoad && (tile.roadAxes.x || tile.roadAxes.z) && tile.mainRoadTier !== 'highway') return { kind: 'grid' };
        if (tile.isRoad) break;
      }
    }
    const middleColumn = column + 0.5;
    const middleRow = row + 0.5;
    let best: (ZoneReach & { kind: 'path' }) | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const path of this.pathsInChunksAround(column, row)) {
      const limit = path.width / 2 + PATH_ZONE_DEPTH;
      if (!path.isWithinBounds(middleColumn, middleRow, limit + 1.5)) continue;
      const away = path.awayFrom(middleColumn, middleRow);
      // Blocks the line cuts through count too (those with a fair share inside it), drawn cut along it.
      if (away.distance > limit + PATH_ZONE_OVERLAP || away.distance >= bestDistance) continue;
      // Beside the road, not off past one of its ends.
      if (away.pastEnd > 0.5) continue;
      bestDistance = away.distance;
      best = {
        kind: 'path', limit, awayColumn: away.awayColumn, awayRow: away.awayRow,
        footColumn: middleColumn - away.awayColumn * away.distance, footRow: middleRow - away.awayRow * away.distance,
      };
    }
    return best;
  }

  /**
   * For a block that a road off the grid has made road: the zoned blocks beside it, one each side
   * of the road at most, with the half of this block on that side (as a ZoneReach-style edge, the
   * part where (p − foot)·away ≤ 0). The road's band only covers a stripe of the block; its corners
   * either side take the colour of the zone next to them.
   */
  roadsideZonesAt(index: number): { zoneIndex: number; footColumn: number; footRow: number; awayColumn: number; awayRow: number; limit: number }[] {
    const tile = this.map.tile(index);
    const path = this.map.paths.at(index)[0];
    if (!path || !tile.isRoad || tile.roadAxes.x || tile.roadAxes.z) return [];
    const column = columnOf(index);
    const row = rowOf(index);
    const here = path.awayFrom(column + 0.5, row + 0.5);
    const footColumn = column + 0.5 - here.awayColumn * here.distance;
    const footRow = row + 0.5 - here.awayRow * here.distance;
    const sides: { zoneIndex: number; footColumn: number; footRow: number; awayColumn: number; awayRow: number; limit: number }[] = [];
    const taken = new Set<number>();
    for (const [columnStep, rowStep] of EDGE_NEIGHBOR_OFFSETS) {
      const beside = this.map.tileAt(column + columnStep, row + rowStep);
      if (!beside || !isZone(beside.kind)) continue;
      // Which side of the road that neighbour is on.
      const across = (column + columnStep + 0.5 - footColumn) * here.awayColumn + (row + rowStep + 0.5 - footRow) * here.awayRow;
      const side = across >= 0 ? 1 : -1;
      if (taken.has(side)) continue;
      taken.add(side);
      sides.push({ zoneIndex: indexAt(column + columnStep, row + rowStep), footColumn, footRow, awayColumn: -here.awayColumn * side, awayRow: -here.awayRow * side, limit: 0 });
    }
    return sides;
  }

  /** Paths in the chunk holding this block and the chunks around it. */
  private pathsInChunksAround(column: number, row: number): Set<RoadPath> {
    const found = new Set<RoadPath>();
    const size = this.map.size / this.map.chunksPerSide;
    const chunkColumn = Math.floor(column / size);
    const chunkRow = Math.floor(row / size);
    for (let rowStep = -1; rowStep <= 1; rowStep++) {
      for (let columnStep = -1; columnStep <= 1; columnStep++) {
        const atColumn = chunkColumn + columnStep;
        const atRow = chunkRow + rowStep;
        if (atColumn < 0 || atRow < 0 || atColumn >= this.map.chunksPerSide || atRow >= this.map.chunksPerSide) continue;
        for (const path of this.map.paths.inChunk(atRow * this.map.chunksPerSide + atColumn)) found.add(path);
      }
    }
    return found;
  }

  /** Ramps whose foot lands on this block or right beside it, in line with the ramp. */
  rampFeetTouching(index: number): RampPlacement[] {
    const column = columnOf(index);
    const row = rowOf(index);
    const feet: RampPlacement[] = [];
    for (const ramp of this.lastRampBlocksNear(index)) {
      const footColumn = columnOf(ramp.footIndex);
      const footRow = rowOf(ramp.footIndex);
      const besideInLine = ramp.axis === 'x'
        ? footColumn === column && Math.abs(footRow - row) === 1
        : footRow === row && Math.abs(footColumn - column) === 1;
      if (ramp.footIndex === index || besideInLine) feet.push(ramp);
    }
    return feet;
  }

  /** Whether any ramp foot (exit or planned freeway) lands within one block. */
  hasRampFootWithinOneBlock(index: number): boolean {
    const column = columnOf(index);
    const row = rowOf(index);
    const nearExitFoot = this.lastRampBlocksNear(index)
      .some((ramp) => Math.abs(columnOf(ramp.footIndex) - column) <= 1 && Math.abs(rowOf(ramp.footIndex) - row) <= 1);
    if (nearExitFoot) return true;
    return this.map.freewayFeet.some((foot) => foot.tileIndex >= 0
      && Math.abs(columnOf(foot.tileIndex) - column) <= 1 && Math.abs(rowOf(foot.tileIndex) - row) <= 1);
  }

  /** Exit ramps whose last block lies within two blocks: the only ones whose foot can be near. */
  private lastRampBlocksNear(index: number): RampPlacement[] {
    const column = columnOf(index);
    const row = rowOf(index);
    const ramps: RampPlacement[] = [];
    for (let rowOffset = -2; rowOffset <= 2; rowOffset++) {
      for (let columnOffset = -2; columnOffset <= 2; columnOffset++) {
        const ramp = this.map.tileAt(column + columnOffset, row + rowOffset)?.ramp;
        if (ramp && ramp.step === RAMP_BLOCKS - 1) ramps.push(ramp);
      }
    }
    return ramps;
  }

  /**
   * Work out a road block's signals and median gap from its surroundings.
   * Signals stand where avenues and boulevards meet each other (see junction-rules), and where an
   * off-ramp lands.
   * A boulevard's median opens beside a ramp foot so traffic can turn across it.
   */
  updateRoadFeatures(index: number): void {
    const tile = this.map.tile(index);
    if (!tile.isRoad) {
      tile.hasSignals = false;
      tile.medianGap = false;
      return;
    }
    const { x: alongX, z: alongZ } = tile.roadAxes;
    const isBoulevardMiddle = [alongX, alongZ].some((road) => road?.tier === 'large' && road.lane === 1);
    tile.medianGap = this.hasRampFootWithinOneBlock(index) && isBoulevardMiddle && !tile.isJunction;

    tile.hasSignals = this.junctionControlAt(index) === 'signals' || this.isAtExitJunction(index);
  }

  /**
   * Whether an exit lands anywhere across this block's street, at this point along it. An exit's
   * foot is a signalled junction for the whole street: traffic in both directions stops, since cars
   * turning left off the ramp cross the far side. The ramp's own approach is handled by isRedLight.
   */
  isAtExitJunction(index: number): boolean {
    const tile = this.map.tile(index);
    if (tile.isJunction) return false;
    const axis: Axis = tile.roadAxes.x ? 'x' : 'z';
    const road = tile.roadAxes[axis];
    if (!road) return false;
    const column = columnOf(index);
    const row = rowOf(index);
    for (let lane = 0; lane < road.width; lane++) {
      const offset = lane - road.lane;
      const acrossColumn = axis === 'x' ? column : column + offset;
      const acrossRow = axis === 'x' ? row + offset : row;
      if (!isInsideGrid(acrossColumn, acrossRow)) continue;
      if (this.isOffRampFoot(indexAt(acrossColumn, acrossRow))) return true;
    }
    return false;
  }

  /** Whether an off-ramp (on the starting freeway or a planned one) lands on this block. */
  private isOffRampFoot(index: number): boolean {
    if (this.map.freewayFeet.some((foot) => foot.isOffRamp && foot.tileIndex === index)) return true;
    return this.lastRampBlocksNear(index).some((ramp) => isOffRamp(ramp) && ramp.footIndex === index);
  }

  /**
   * Whether a car going from block `from` into block `to` must stop first: it is on a road (the
   * smallest size) arriving at a junction with an avenue or boulevard.
   */
  stopsBefore(from: number, to: number): boolean {
    if (isElevatedNode(from) || isElevatedNode(to)) return false;
    const fromTile = this.map.tile(from);
    if (this.junctionControlAt(from) !== null) return false;
    const fromTier = fromTile.mainRoadTier ?? this.map.paths.at(from)[0]?.tier;
    if (fromTier !== 'small') return false;
    return this.junctionControlAt(to) === 'stop';
  }

  /**
   * The grid road blocks a path's end joins when it meets `beyond`: that block, or, where it is a
   * boulevard's median (no one drives there), the carriageway blocks on either side of it.
   */
  private joinPartners(beyond: number): number[] {
    if (!this.hasGridRoad(beyond)) return [];
    const tile = this.map.tile(beyond);
    if (!RoadNetwork.isMedian(tile)) return [beyond];
    const along: Axis = tile.roadAxes.x?.lane === 1 ? 'x' : 'z';
    const column = columnOf(beyond);
    const row = rowOf(beyond);
    return [-1, 1].flatMap((offset) => {
      const acrossColumn = along === 'x' ? column : column + offset;
      const acrossRow = along === 'x' ? row + offset : row;
      if (!isInsideGrid(acrossColumn, acrossRow)) return [];
      const partner = indexAt(acrossColumn, acrossRow);
      return this.hasGridRoad(partner) ? [partner] : [];
    });
  }

  /** Whether a block carries a road on the grid (along x or z). */
  private hasGridRoad(index: number): boolean {
    const tile = this.map.tile(index);
    return tile.isRoad && (!!tile.roadAxes.x || !!tile.roadAxes.z);
  }

  /** Blocks in a boulevard's or freeway's middle lane carry the median: cars never drive there. */
  static isMedian(tile: Tile | null): boolean {
    if (!tile || tile.medianGap || tile.isJunction) return false;
    const { x: alongX, z: alongZ } = tile.roadAxes;
    return [alongX, alongZ].some((road) => road?.lane === 1 && (road.tier === 'large' || road.tier === 'highway'));
  }

  /** Graph nodes a car can drive to next from `node`. */
  neighbours(node: number): number[] {
    return isElevatedNode(node) ? this.elevatedNeighbours(tileIndexOfNode(node)) : this.streetNeighbours(node);
  }

  /** Whether a node still exists (roads can be bulldozed under moving cars). */
  isDrivable(node: number): boolean {
    const tile = this.map.tile(tileIndexOfNode(node));
    return isElevatedNode(node) ? tile.elevated !== null : tile.isRoad;
  }

  /** How high a car drives at a node. */
  static nodeHeight(node: number, tile: Tile): number {
    if (!isElevatedNode(node)) return 0;
    const ramp = tile.ramp;
    return ramp ? rampHeight(ramp.step + 0.5) : DECK_HEIGHT;
  }

  private streetNeighbours(index: number): number[] {
    const tile = this.map.tile(index);
    if (RoadNetwork.isMedian(tile)) return [];
    const column = columnOf(index);
    const row = rowOf(index);
    // Along roads off the grid (diagonals) through this block's centre, and where a path's end joins
    // a grid road: from the path's last block onto the road, and back.
    const found: number[] = this.map.paths.at(index).flatMap((path) => path.centreNeighbours(index));
    for (const path of this.map.paths.at(index)) {
      for (const join of path.endJoins) if (join.endBlock === index) found.push(...this.joinPartners(join.beyond));
    }
    if (this.hasGridRoad(index) && !RoadNetwork.isMedian(tile)) {
      for (let rowOffset = -2; rowOffset <= 2; rowOffset++) {
        for (let columnOffset = -2; columnOffset <= 2; columnOffset++) {
          if (!isInsideGrid(column + columnOffset, row + rowOffset)) continue;
          for (const path of this.map.paths.at(indexAt(column + columnOffset, row + rowOffset))) {
            for (const join of path.endJoins) {
              if (this.joinPartners(join.beyond).includes(index) && !found.includes(join.endBlock)) found.push(join.endBlock);
            }
          }
        }
      }
    }
    // A block only a path covers has no grid road: cars follow the path, or don't drive there (verges).
    if (!tile.roadAxes.x && !tile.roadAxes.z) return found;

    // Up the ramps whose foot is this block.
    for (let rowOffset = -1; rowOffset <= 1; rowOffset++) {
      for (let columnOffset = -1; columnOffset <= 1; columnOffset++) {
        const ramp = this.map.tileAt(column + columnOffset, row + rowOffset)?.ramp;
        if (ramp && ramp.step === RAMP_BLOCKS - 1 && ramp.footIndex === index) found.push(indexAt(column + columnOffset, row + rowOffset) + ELEVATED_NODE_OFFSET);
      }
    }

    // Along the street: only where both blocks carry a road along that axis, unless a median gap allows a turn.
    const runsAlong = (road: Tile, axis: Axis) => road.roadAxes[axis] !== undefined;
    for (const [columnOffset, rowOffset] of EDGE_NEIGHBOR_OFFSETS) {
      const neighbour = this.map.tileAt(column + columnOffset, row + rowOffset);
      if (!neighbour?.isRoad || RoadNetwork.isMedian(neighbour)) continue;
      const axis: Axis = columnOffset !== 0 ? 'x' : 'z';
      if ((runsAlong(tile, axis) && runsAlong(neighbour, axis)) || tile.medianGap || neighbour.medianGap) {
        found.push(indexAt(column + columnOffset, row + rowOffset));
      }
    }
    return found;
  }

  private elevatedNeighbours(index: number): number[] {
    const tile = this.map.tile(index);
    const column = columnOf(index);
    const row = rowOf(index);
    const found: number[] = [];
    const nodeAt = (atColumn: number, atRow: number) => (isInsideGrid(atColumn, atRow) ? indexAt(atColumn, atRow) : -1);

    const ramp = tile.ramp;
    if (ramp) {
      const stepAlong = (offset: number) => ramp.axis === 'x' ? nodeAt(column + offset, row) : nodeAt(column, row + offset);
      for (const offset of [-1, 1]) {
        const next = stepAlong(offset);
        if (next >= 0 && this.map.tile(next).ramp?.id === ramp.id) found.push(next + ELEVATED_NODE_OFFSET);
      }
      if (ramp.step === RAMP_BLOCKS - 1 && this.map.tile(ramp.footIndex).isRoad) found.push(ramp.footIndex);
      if (ramp.step === 0) {
        const deckBlock = ramp.axis === 'x' ? nodeAt(column - ramp.direction, row - ramp.side) : nodeAt(column - ramp.side, row - ramp.direction);
        if (deckBlock >= 0 && this.map.tile(deckBlock).deck?.axis === ramp.axis) found.push(deckBlock + ELEVATED_NODE_OFFSET);
      }
      return found;
    }

    const deck = tile.deck;
    if (!deck || deck.lane === 1) return found;
    const stepAlong = (offset: number) => deck.axis === 'x' ? nodeAt(column + offset, row) : nodeAt(column, row + offset);
    for (const offset of [-1, 1]) {
      const next = stepAlong(offset);
      const nextDeck = next >= 0 ? this.map.tile(next).deck : null;
      if (nextDeck?.axis === deck.axis && nextDeck.lane === deck.lane) found.push(next + ELEVATED_NODE_OFFSET);
    }
    // Onto the first block of a ramp leaving from beside this lane.
    for (const side of [-1, 1]) {
      for (const direction of [-1, 1]) {
        const beside = deck.axis === 'x' ? nodeAt(column + direction, row + side) : nodeAt(column + side, row + direction);
        const besideRamp = beside >= 0 ? this.map.tile(beside).ramp : null;
        if (besideRamp && besideRamp.step === 0 && besideRamp.side === side && besideRamp.direction === direction) found.push(beside + ELEVATED_NODE_OFFSET);
      }
    }
    return found;
  }
}
