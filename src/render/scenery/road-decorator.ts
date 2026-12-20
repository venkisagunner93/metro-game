/* Draws the details of one road block: curbs, lane paint, medians, street lamps,
   crosswalks and traffic-light mast arms. The block's flat asphalt is drawn with the chunk's ground. */

import * as THREE from 'three';
import type { CityMap } from '../../model/map/city-map';
import { columnOf, indexAt, rowOf, worldX, worldZ, type Axis } from '../../model/map/grid';
import { DECK_HEIGHT, RAMP_BLOCKS, rampCentreAcross, rampKindOf, rampWidth } from '../../model/freeways/ramp-geometry';
import { hasCrosswalkAcross, type JunctionControl } from '../../model/roads/junction-rules';
import { CORNER_TRIM, type RoadNetwork } from '../../model/roads/road-network';
import type { RoadPath } from '../../model/roads/road-path';
import { isZone, type RoadLane, type Tile } from '../../model/map/tile';
import { SeededRandom } from '../../model/shared/random';
import { LampPoolMaker, PartBuilder, SurfaceBuilder, type Point3 } from './geometry-helpers';
import { CURVED_CORNERS, directionOffset, type Direction } from '../../model/roads/road-shapes';
import { ROAD_TIERS, type RoadTier } from '../../model/roads/road-tiers';
import type { AddTree, MaterialLibrary, SharedGeometries } from '../scene/world-scene';

/** A stretch of one curb, in block-local units from -0.5 to 0.5. */
type CurbRun = readonly [number, number];
/** A gap in the curb where a ramp lands: centre and half-width along the curb. */
interface CurbGap { centre: number; halfWidth: number }

/** Paint and street-furniture materials. */
interface StreetPalette {
  curb: THREE.Material;
  rail: THREE.Material;
  whitePaint: THREE.Material;
  yellowPaint: THREE.Material;
  median: THREE.Material;
  barrier: THREE.Material;
  signalHousing: THREE.Material;
  stopSign: THREE.Material;
}

const CROSSWALK_STRIPE_SPACING = 0.16;
/** The radius of the rounded curb on a junction's outside corners, in blocks. */
const CORNER_RADIUS = 0.45;
/** A curb stops this far short of a road off the grid's band, so it doesn't poke into it. */
const CURB_PATH_MARGIN = 0.08;
/** Where a stop line sits in the block before a junction, measured from the block's centre. */
const STOP_LINE_ALONG = 0.42;
const STOP_SIGN_RED = 0xc8102e;
const MAST_ARM_HEIGHT = 0.94;
/** Signals under a deck hang at least this far in from its edge. */
const DECK_EDGE_CLEARANCE = 0.08;
/**
 * How far from the block's centre, either way along the carriageway, to look for deck to hang signals
 * from: enough to reach a narrowed deck from the exit's junction, not a freeway from the next junction.
 */
const DECK_SEARCH_REACH = 1.1;
const DECK_SEARCH_STEPS = 22;
/** Height of a freeway deck's underside, where signals under it are fixed. */
const DECK_UNDERSIDE = DECK_HEIGHT - 0.14;

export class RoadDecorator {
  private readonly palette: StreetPalette;
  private readonly lampPools: LampPoolMaker;

  constructor(
    private readonly map: CityMap,
    private readonly roads: RoadNetwork,
    private readonly materials: MaterialLibrary,
    private readonly geometries: SharedGeometries,
    private readonly addTree: AddTree,
    /** Whether a freeway deck is overhead at a point (in blocks), at least `margin` in from its edge. */
    private readonly isUnderDeck: (column: number, row: number, margin: number) => boolean,
  ) {
    this.palette = {
      curb: materials.solid(0xb6bac1),
      rail: materials.solid(0x8a8f98),
      whitePaint: materials.solid(0xefeee8),
      yellowPaint: materials.solid(0xf2c14e),
      median: materials.solid(0x6fa75a),
      barrier: materials.solid(0xc9ccd1),
      signalHousing: materials.solid(0x23262b),
      stopSign: materials.solid(STOP_SIGN_RED),
    };
    this.lampPools = new LampPoolMaker(materials);
  }

  decorate(index: number): THREE.Group {
    const tile = this.map.tile(index);
    const group = new THREE.Group();
    const parts = new PartBuilder(group, this.geometries);
    const column = columnOf(index);
    const row = rowOf(index);
    const roadNorth = this.map.isRoadAt(column, row - 1);
    const roadSouth = this.map.isRoadAt(column, row + 1);
    const roadWest = this.map.isRoadAt(column - 1, row);
    const roadEast = this.map.isRoadAt(column + 1, row);

    // A block only a road off the grid covers: the path draws it (see RoadPathRenderer).
    if (!tile.roadAxes.x && !tile.roadAxes.z) {
      group.position.set(worldX(index), 0, worldZ(index));
      return group;
    }

    // A road turning a corner: the square's first block draws the whole curve; the rest draw nothing.
    const bend = CURVED_CORNERS && tile.isJunction ? this.roads.junctionShapeAt(index) : null;
    if (bend?.bend) {
      if (column === bend.firstColumn && row === bend.firstRow) this.addBend(parts, bend.columns, bend.bend.tier, bend.bend.arms);
      group.position.set(worldX(index), 0, worldZ(index));
      return group;
    }

    // Curbs on every side without a grid road beside it (where a road off the grid meets this
    // side, its band trims the curb back instead).
    const gridRoadAt = (atColumn: number, atRow: number) => {
      const beside = this.map.tileAt(atColumn, atRow);
      return beside?.isRoad === true && (beside.roadAxes.x !== undefined || beside.roadAxes.z !== undefined);
    };
    const cut = this.roads.gridCutAt(index);
    if (tile.isJunction) {
      for (const [cornerColumn, cornerRow] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const vertexColumn = column + (cornerColumn > 0 ? 1 : 0);
        const vertexRow = row + (cornerRow > 0 ? 1 : 0);
        const open = this.roundedCornerAt(vertexColumn, vertexRow);
        if (open && open[0] === cornerColumn && open[1] === cornerRow) this.addRoundedCorner(parts, tile, cornerColumn, cornerRow);
      }
    }
    if (!gridRoadAt(column, row - 1)) this.addCurb(parts, index, tile, 'z', -1, cut);
    if (!gridRoadAt(column, row + 1)) this.addCurb(parts, index, tile, 'z', 1, cut);
    if (!gridRoadAt(column - 1, row)) this.addCurb(parts, index, tile, 'x', -1, cut);
    if (!gridRoadAt(column + 1, row)) this.addCurb(parts, index, tile, 'x', 1, cut);
    if (cut) {
      // Cut where it runs into a road off the grid: only the part it keeps, plain; that road's band covers the rest.
      this.addCutSurface(parts, tile, column, row, cut);
      group.position.set(worldX(index), 0, worldZ(index));
      return group;
    }

    if (tile.isJunction) this.decorateJunction(parts, tile, column, row, { roadNorth, roadSouth, roadWest, roadEast });
    else this.decorateStraight(parts, index, tile, { roadNorth, roadSouth, roadWest, roadEast });

    group.position.set(worldX(index), 0, worldZ(index));
    return group;
  }

  /* ---------- curbs ---------- */

  /**
   * Gaps in a block side where an exit ramp's foot lands. "x" sides face west/east (sign -1/+1),
   * "z" sides face north/south. Positions are along the side, in block-local units.
   */
  private rampGaps(index: number, axis: Axis, sign: number): CurbGap[] {
    const column = columnOf(index);
    const row = rowOf(index);
    return this.roads.rampFeetTouching(index)
      .filter((ramp) => ramp.axis === axis && -ramp.direction === sign)
      .map((ramp) => ({
        centre: rampCentreAcross(ramp, RAMP_BLOCKS) - (axis === 'x' ? row : column),
        halfWidth: rampWidth(RAMP_BLOCKS, rampKindOf(ramp)) / 2,
      }));
  }

  /**
   * A curb along one side of a block (`axis` 'x' puts it on the west or east side, by `sign`). It
   * leaves gaps for ramps and freeway feet, stops where a road off the grid covers it, and keeps
   * to the part of a cut block (see RoadNetwork.gridCutAt) that the grid road keeps.
   */
  private addCurb(parts: PartBuilder, index: number, tile: Tile, axis: Axis, sign: number, cut: { axis: Axis; from: number; to: number } | null = null): void {
    const isFreeway = tile.mainRoadTier === 'highway';
    const material = isFreeway ? this.palette.rail : this.palette.curb;
    const thickness = isFreeway ? 0.04 : 0.13;
    const height = isFreeway ? 0.08 : 0.03;
    const offset = sign * (0.5 - thickness / 2);

    // Split the side around ramp gaps …
    const segments: CurbRun[] = [];
    let from = -0.5;
    for (const gap of this.rampGaps(index, axis, sign).sort((first, second) => first.centre - second.centre)) {
      segments.push([from, gap.centre - gap.halfWidth - 0.01]);
      from = gap.centre + gap.halfWidth + 0.01;
    }
    segments.push([from, 0.5]);

    // … and around planned freeways' ramp feet, found by sampling along the side.
    const blockX = worldX(index);
    const blockZ = worldZ(index);
    const touchesFreewayFoot = (along: number) => {
      const pointX = axis === 'x' ? blockX + offset : blockX + along;
      const pointZ = axis === 'x' ? blockZ + along : blockZ + offset;
      return this.map.freewayFeet.some((foot) => axis === 'x'
        ? Math.abs(pointX - foot.x) < 0.65 && Math.abs(pointZ - foot.z) < foot.width / 2 + 0.04
        : Math.abs(pointZ - foot.z) < 0.65 && Math.abs(pointX - foot.x) < foot.width / 2 + 0.04);
    };
    // Points along the curb's middle, in blocks.
    const curbColumn = (along: number) => columnOf(index) + 0.5 + (axis === 'x' ? offset : along);
    const curbRow = (along: number) => rowOf(index) + 0.5 + (axis === 'x' ? along : offset);
    const outsideCut = (along: number) => {
      if (!cut) return false;
      const position = cut.axis === 'x' ? curbColumn(along) : curbRow(along);
      return position < cut.from - 1e-6 || position > cut.to + 1e-6;
    };
    // A road off the grid trims a curb where it covers it; along the road's sides, only one that
    // crosses the road (one running along on top of it leaves the curbs be).
    const roadAxis: Axis | undefined = tile.isJunction ? undefined : tile.roadAxes.x ? 'x' : tile.roadAxes.z ? 'z' : undefined;
    const isSideCurb = roadAxis !== undefined && roadAxis !== axis;
    const only = isSideCurb ? (path: RoadPath) => path.crossesGridRoadAt(index, roadAxis) : undefined;
    const coveredByPath = (along: number) => this.roads.pathCovers(curbColumn(along), curbRow(along), CURB_PATH_MARGIN, { only })
      || this.roads.curbCornerNear(curbColumn(along), curbRow(along), CORNER_TRIM - 0.03) !== undefined;
    const STEP = 0.04;
    const runs: CurbRun[] = [];
    for (const [segmentStart, segmentEnd] of segments) {
      let runStart: number | null = null;
      for (let along = segmentStart; along <= segmentEnd + 1e-6; along += STEP) {
        const blocked = touchesFreewayFoot(along) || outsideCut(along) || coveredByPath(along) || this.nearRoundedCorner(curbColumn(along), curbRow(along));
        if (!blocked && runStart === null) runStart = along;
        if ((blocked || along + STEP > segmentEnd + 1e-6) && runStart !== null) {
          runs.push([runStart, blocked ? along - STEP : segmentEnd]);
          runStart = null;
        }
      }
    }

    for (const [runStart, runEnd] of runs) {
      if (runEnd - runStart < 0.02) continue;
      const middle = (runStart + runEnd) / 2;
      const length = runEnd - runStart;
      if (axis === 'x') parts.box(material, thickness, height, length, offset, middle);
      else parts.box(material, length, height, thickness, middle, offset);
    }
  }

  /**
   * Whether the outside corner of a junction at this grid vertex (block corner) is rounded: of the
   * four blocks around it, the junction block, a grid road either side of it, and open ground
   * opposite the junction (which the rounded corner cuts into). The direction of the open block
   * from the vertex, or null.
   */
  private roundedCornerAt(vertexColumn: number, vertexRow: number): readonly [number, number] | null {
    const around = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    const tileTowards = (columnSign: number, rowSign: number) => this.map.tileAt(vertexColumn + (columnSign > 0 ? 0 : -1), vertexRow + (rowSign > 0 ? 0 : -1));
    const isGridRoad = (tile: Tile | null | undefined) => tile?.isRoad === true && (tile.roadAxes.x !== undefined || tile.roadAxes.z !== undefined) && tile.mainRoadTier !== 'highway';
    for (const [columnSign, rowSign] of around) {
      const open = tileTowards(columnSign, rowSign);
      if (!open || open.isRoad || open.lot !== null || open.elevated !== null || !(open.kind === 'grass' || isZone(open.kind))) continue;
      const opposite = tileTowards(-columnSign, -rowSign);
      if (!opposite?.isJunction || !isGridRoad(opposite)) continue;
      if (!isGridRoad(tileTowards(columnSign, -rowSign)) || !isGridRoad(tileTowards(-columnSign, rowSign))) continue;
      const oppositeIndex = indexAt(vertexColumn + (columnSign > 0 ? -1 : 0), vertexRow + (rowSign > 0 ? -1 : 0));
      if (CURVED_CORNERS && this.roads.junctionShapeAt(oppositeIndex)?.bend) continue;
      return [columnSign, rowSign];
    }
    return null;
  }

  /** Whether a point on a curb (in blocks) is where a rounded junction corner replaces it. */
  private nearRoundedCorner(column: number, row: number): boolean {
    const vertexColumn = Math.round(column);
    const vertexRow = Math.round(row);
    if (Math.hypot(column - vertexColumn, row - vertexRow) >= CORNER_RADIUS) return false;
    return this.roundedCornerAt(vertexColumn, vertexRow) !== null;
  }

  /**
   * A junction block's rounded outside corner, towards (cornerColumn, cornerRow): a quarter-circle
   * curb, and asphalt filling the corner of the open block inside it.
   */
  private addRoundedCorner(parts: PartBuilder, tile: Tile, cornerColumn: number, cornerRow: number): void {
    const vertexX = cornerColumn * 0.5;
    const vertexZ = cornerRow * 0.5;
    const centreX = vertexX + cornerColumn * CORNER_RADIUS;
    const centreZ = vertexZ + cornerRow * CORNER_RADIUS;
    const point = (radius: number, angle: number, height: number): Point3 =>
      [centreX - cornerColumn * radius * Math.sin(angle), height, centreZ - cornerRow * radius * Math.cos(angle)];
    const up = (builder: SurfaceBuilder, first: Point3, second: Point3, third: Point3, fourth: Point3) => {
      const facesUp = (second[2] - first[2]) * (third[0] - first[0]) - (second[0] - first[0]) * (third[2] - first[2]) > 0;
      if (facesUp) builder.quad(first, second, third, fourth);
      else builder.quad(first, fourth, third, second);
    };
    const segments = 8;
    const asphalt = new SurfaceBuilder();
    const curb = new SurfaceBuilder();
    const curbInner = CORNER_RADIUS + 0.13;
    for (let segment = 0; segment < segments; segment++) {
      const from = (segment / segments) * Math.PI / 2;
      const to = ((segment + 1) / segments) * Math.PI / 2;
      // Asphalt from the corner out to the curve, just above the open block's ground.
      const corner: Point3 = [vertexX, 0.012, vertexZ];
      up(asphalt, corner, point(CORNER_RADIUS, from, 0.012), point(CORNER_RADIUS, to, 0.012), point(CORNER_RADIUS, to, 0.012));
      up(curb, point(CORNER_RADIUS, from, 0.03), point(curbInner, from, 0.03), point(curbInner, to, 0.03), point(CORNER_RADIUS, to, 0.03));
      curb.quad(point(curbInner, from, 0), point(curbInner, from, 0.03), point(curbInner, to, 0.03), point(curbInner, to, 0));
    }
    asphalt.addTo(parts.group, this.materials.solid(ROAD_TIERS[tile.mainRoadTier ?? 'small'].colorHex), false);
    curb.addTo(parts.group, this.palette.curb, false);
  }

  /** The asphalt a cut block keeps (its ground isn't drawn, so the part past the cut shows grass). */
  private addCutSurface(parts: PartBuilder, tile: Tile, column: number, row: number, cut: { axis: Axis; from: number; to: number }): void {
    const length = cut.to - cut.from;
    if (length <= 0.001) return;
    const tier = tile.mainRoadTier ?? 'small';
    const middle = (cut.from + cut.to) / 2 - (cut.axis === 'x' ? column : row) - 0.5;
    const asphalt = this.materials.solid(ROAD_TIERS[tier].colorHex);
    if (cut.axis === 'x') parts.box(asphalt, length, 0.0005, 1, middle, 0);
    else parts.box(asphalt, 1, 0.0005, length, 0, middle);
  }

  /* ---------- a straight stretch ---------- */

  private decorateStraight(parts: PartBuilder, index: number, tile: Tile, sides: { roadNorth: boolean; roadSouth: boolean; roadWest: boolean; roadEast: boolean }): void {
    const axis: Axis = tile.roadAxes.x ? 'x' : 'z';
    const road = tile.roadAxes[axis] as RoadLane;
    const runsAlongZ = axis === 'z';
    const positionAlong = runsAlongZ ? rowOf(index) : columnOf(index);
    const hasDeckAbove = tile.elevated !== null;
    const paint = this.palette;

    /** A painted line along the road at `offset` across it. */
    const line = (material: THREE.Material, offset: number, dashed = false) => {
      if (dashed) {
        for (const along of [-0.25, 0.25]) {
          if (runsAlongZ) parts.box(material, 0.035, 0.004, 0.24, offset, along, 0.001);
          else parts.box(material, 0.24, 0.004, 0.035, along, offset, 0.001);
        }
      } else if (runsAlongZ) parts.box(material, 0.03, 0.004, 1, offset, 0, 0.001);
      else parts.box(material, 1, 0.004, 0.03, 0, offset, 0.001);
    };
    const strip = (material: THREE.Material, width: number, height: number) => {
      if (runsAlongZ) parts.box(material, width, height, 1, 0, 0);
      else parts.box(material, 1, height, width, 0, 0);
    };

    // Junctions just ahead, on either side along the road, and how they're controlled.
    const junctionAhead = (side: number): JunctionControl | null => {
      const aheadColumn = columnOf(index) + (runsAlongZ ? 0 : side);
      const aheadRow = rowOf(index) + (runsAlongZ ? side : 0);
      return this.map.tileAt(aheadColumn, aheadRow) ? this.roads.junctionControlAt(indexAt(aheadColumn, aheadRow)) : null;
    };
    const pocketSide = road.tier === 'large' && road.lane === 1 && !tile.medianGap
      ? [1, -1].find((side) => junctionAhead(side) !== null) ?? 0
      : 0;
    // Where a road off the grid crosses, this block is the junction: plain asphalt, no markings.
    const crossedByPath = this.roads.pathAcross(index) !== undefined;

    if (road.tier === 'large' && road.lane === 1 && positionAlong % 2 === 1 && !hasDeckAbove && !tile.medianGap && !pocketSide && !crossedByPath) {
      this.addMedianLampPost(parts, runsAlongZ);
    }

    if (!crossedByPath) switch (road.tier) {
      case 'small':
        line(paint.whitePaint, 0, true);
        break;
      case 'medium':
        line(paint.whitePaint, 0, true);
        if (road.lane === 0) { line(paint.yellowPaint, 0.47); line(paint.yellowPaint, 0.53); }
        break;
      case 'large':
        if (road.lane === 1 && tile.medianGap) {
          line(paint.yellowPaint, -0.05);
          line(paint.yellowPaint, 0.05);
        } else if (road.lane === 1 && pocketSide) {
          this.addTurnPocket(parts, axis, pocketSide);
        } else if (road.lane === 1) {
          strip(paint.median, 0.4, 0.06);
          strip(paint.curb, 0.46, 0.04);
          if (positionAlong % 2 === 0 && !hasDeckAbove) this.addTree(parts.group, 0, 0, 0.6, new SeededRandom(index));
        } else {
          line(paint.whitePaint, road.lane === 0 ? 0.13 : -0.13, true);
          line(paint.whitePaint, road.lane === 0 ? 0.71 : -0.71);
        }
        break;
      case 'highway':
        if (road.lane === 1) {
          strip(paint.barrier, 0.1, 0.13);
          line(paint.whitePaint, -0.3, true);
          line(paint.whitePaint, 0.3, true);
        } else {
          line(paint.whitePaint, -0.17, true);
          line(paint.whitePaint, 0.17, true);
        }
        break;
    }

    for (const side of [1, -1]) {
      const control = junctionAhead(side);
      if (!control || crossedByPath) continue;
      this.addJunctionApproach(parts, axis, road, side, control);
      // A crossing with a road off the grid has no junction corners for mast arms: a post instead.
      const aheadIndex = indexAt(columnOf(index) + (runsAlongZ ? 0 : side), rowOf(index) + (runsAlongZ ? side : 0));
      if (control === 'signals' && road.tier !== 'large' && this.roads.crossingPathAt(aheadIndex)) this.addSignalPost(parts, axis, road, side);
    }

    if (tile.hasSignals && road.tier === 'large' && road.lane !== 1) this.addCarriagewaySignal(parts, index, axis, road);
    else if (!crossedByPath) this.maybeAddStreetLamp(parts, index, tile, road, runsAlongZ, positionAlong, sides);
  }

  /**
   * Signals for one carriageway of a boulevard where an exit lands: a stop line, and a head over each
   * of the carriageway's two lanes, facing oncoming traffic. Under a freeway deck the heads hang from
   * a bar fixed to the deck's underside, leaving the road clear; in the open they hang from an arm on
   * a pole in the median (the exit's mouth takes up the outer curb).
   */
  private addCarriagewaySignal(parts: PartBuilder, index: number, axis: Axis, road: RoadLane): void {
    // Traffic keeps right: lane 0 of a road along x runs towards −x, along z towards +z.
    const travel = axis === 'x' ? (road.lane === 0 ? -1 : 1) : (road.lane === 0 ? 1 : -1);
    // The median lies across the road towards lane 1.
    const towardsMedian = road.lane === 0 ? 1 : -1;
    const alongZ = axis === 'z';
    const place = (along: number, across: number): [number, number] => (alongZ ? [across, along] : [along, across]);
    const lens = alongZ ? this.materials.signalAlongZ : this.materials.signalAlongX;
    const paint = this.palette.whitePaint;

    // Stop line across the carriageway, at the edge traffic arrives from.
    const [stopX, stopZ] = place(-travel * 0.45, 0);
    if (alongZ) parts.box(paint, 1, 0.004, 0.05, stopX, stopZ, 0.002);
    else parts.box(paint, 0.05, 0.004, 1, stopX, stopZ, 0.002);

    const headAcross = [towardsMedian * 0.3, -towardsMedian * 0.19];
    const barAcross = [towardsMedian * 0.385, -towardsMedian * 0.275];
    // Where an exit lands next to a freeway, the heads hang from the deck: at the spot nearest the
    // stop line, either way along the carriageway, where the deck covers the whole bar. (Exits narrow
    // the deck, and the junction may lie just beyond its edge.) With no deck near, they hang from a
    // median pole.
    const blockColumn = columnOf(index) + 0.5;
    const blockRow = rowOf(index) + 0.5;
    const coveredAt = (along: number) => barAcross.every((across) => {
      const [x, z] = place(along, across);
      return this.isUnderDeck(blockColumn + x, blockRow + z, DECK_EDGE_CLEARANCE);
    });
    const stopAlong = -travel * 0.4;
    const candidates: number[] = [];
    for (let step = -DECK_SEARCH_STEPS; step <= DECK_SEARCH_STEPS; step++) candidates.push(step * DECK_SEARCH_REACH / DECK_SEARCH_STEPS);
    candidates.sort((first, second) => Math.abs(first - stopAlong) - Math.abs(second - stopAlong));
    const hangAlong = candidates.find(coveredAt);
    const underDeck = hangAlong !== undefined;
    const signalAlong = hangAlong ?? stopAlong;
    const headHeight = MAST_ARM_HEIGHT - 0.13;
    const headTop = headHeight + 0.11;
    if (underDeck) {
      // A bar along the deck's underside across both lanes, and a short rod down to each head.
      const barHeight = DECK_UNDERSIDE - 0.016;
      const barLength = Math.abs((barAcross[0] ?? 0) - (barAcross[1] ?? 0));
      const [barX, barZ] = place(signalAlong, towardsMedian * 0.055);
      parts.centredBox(this.materials.pole, alongZ ? barLength : 0.032, 0.032, alongZ ? 0.032 : barLength, barX, barHeight, barZ);
      for (const across of headAcross) {
        const [rodX, rodZ] = place(signalAlong, across);
        parts.centredBox(this.materials.pole, 0.024, barHeight - headTop, 0.024, rodX, (barHeight + headTop) / 2, rodZ);
      }
    } else {
      const [poleX, poleZ] = place(-travel * 0.4, towardsMedian * 0.46);
      parts.centredBox(this.materials.pole, 0.045, MAST_ARM_HEIGHT, 0.045, poleX, MAST_ARM_HEIGHT / 2, poleZ);
      const armLength = 0.82;
      const [armX, armZ] = place(-travel * 0.4, towardsMedian * (0.46 - armLength / 2));
      parts.centredBox(this.materials.pole, alongZ ? armLength : 0.032, 0.032, alongZ ? 0.032 : armLength, armX, MAST_ARM_HEIGHT, armZ);
    }

    // One head over each of the carriageway's two lanes, the lens on the face towards traffic.
    for (const across of headAcross) {
      const [headX, headZ] = place(signalAlong, across);
      parts.centredBox(this.palette.signalHousing, 0.08, 0.22, 0.08, headX, headHeight, headZ);
      const [lensX, lensZ] = place(signalAlong - travel * 0.045, across);
      parts.sphere(lens, alongZ ? 0.055 : 0.03, 0.055, alongZ ? 0.03 : 0.055, lensX, headHeight, lensZ);
    }
  }

  /**
   * The way traffic in a block of this road travels along it: +1, -1, or 0 for both ways (a road's
   * single block). Traffic keeps right, so on avenues and boulevards the block with the lowest
   * coordinate across carries traffic towards −x (roads along x) or +z (roads along z).
   */
  private static travelDirection(axis: Axis, road: RoadLane): number {
    if (road.width === 1) return 0;
    const firstLaneDirection = axis === 'x' ? -1 : 1;
    if (road.lane === 0) return firstLaneDirection;
    if (road.lane === road.width - 1) return -firstLaneDirection;
    return 0;
  }

  /** Across the road, the side on a driver's right when travelling `direction` along `axis`. */
  private static rightSide(axis: Axis, direction: number): number {
    return axis === 'x' ? direction : -direction;
  }

  /**
   * Markings in the block before a junction at `side`: on a road meeting an avenue or boulevard, a
   * stop line across the lane arriving and a stop sign on the corner; before traffic lights, a stop
   * line across every lane arriving. Open junctions (road meets road) get nothing.
   */
  private addJunctionApproach(parts: PartBuilder, axis: Axis, road: RoadLane, side: number, control: JunctionControl): void {
    const stops = control === 'signals' || (control === 'stop' && road.tier === 'small');
    if (!stops || road.tier === 'highway') return;
    const travel = RoadDecorator.travelDirection(axis, road);
    if (road.width > 1 && travel !== side) return; // this block's traffic is leaving the junction
    if (road.tier === 'large' && road.lane === 1) return; // the median: its pocket has an arrow instead

    const alongZ = axis === 'z';
    const place = (along: number, across: number): [number, number] => (alongZ ? [across, along] : [along, across]);
    const right = RoadDecorator.rightSide(axis, side);
    // A road's one block carries both ways: the line spans the arriving half, curb to centre line.
    const [acrossFrom, acrossTo] = road.width === 1 ? [0.03 * right, 0.43 * right] : [-0.43, 0.43];
    const lineLength = Math.abs(acrossTo - acrossFrom);
    const [lineX, lineZ] = place(side * STOP_LINE_ALONG, (acrossFrom + acrossTo) / 2);
    if (alongZ) parts.box(this.palette.whitePaint, lineLength, 0.004, 0.06, lineX, lineZ, 0.002);
    else parts.box(this.palette.whitePaint, 0.06, 0.004, lineLength, lineX, lineZ, 0.002);
    if (control === 'stop') this.addStopSign(parts, axis, side, right);
  }

  /** A signal on a post at the right-hand curb before a junction, facing traffic arriving. */
  private addSignalPost(parts: PartBuilder, axis: Axis, road: RoadLane, side: number): void {
    const travel = RoadDecorator.travelDirection(axis, road);
    if (road.width > 1 && travel !== side) return;
    const alongZ = axis === 'z';
    const right = RoadDecorator.rightSide(axis, side);
    const [postX, postZ] = alongZ ? [right * 0.44, side * 0.38] : [side * 0.38, right * 0.44];
    parts.centredBox(this.materials.pole, 0.04, 0.6, 0.04, postX, 0.3, postZ);
    parts.centredBox(this.palette.signalHousing, 0.08, 0.22, 0.08, postX, 0.66, postZ);
    const lens = alongZ ? this.materials.signalAlongZ : this.materials.signalAlongX;
    parts.sphere(lens, alongZ ? 0.055 : 0.03, 0.055, alongZ ? 0.03 : 0.055, postX - (alongZ ? 0 : side * 0.045), 0.66, postZ - (alongZ ? side * 0.045 : 0));
  }

  /** A stop sign on the right-hand corner before a junction, facing traffic arriving. */
  private addStopSign(parts: PartBuilder, axis: Axis, side: number, right: number): void {
    const alongZ = axis === 'z';
    const [postX, postZ] = alongZ ? [right * 0.45, side * 0.36] : [side * 0.36, right * 0.45];
    parts.centredBox(this.materials.pole, 0.025, 0.42, 0.025, postX, 0.21, postZ);
    // A red eight-sided plate on top, its face turned towards the oncoming drivers.
    const plate = new THREE.Mesh(this.geometries.cylinder, this.palette.stopSign);
    plate.scale.set(0.16, 0.014, 0.16);
    plate.position.set(postX - (alongZ ? 0 : side * 0.02), 0.44, postZ - (alongZ ? side * 0.02 : 0));
    if (alongZ) plate.rotation.x = Math.PI / 2;
    else plate.rotation.z = Math.PI / 2;
    parts.group.add(plate);
  }

  /**
   * A boulevard's median in the block before a junction at `side`: the planted strip ends halfway,
   * and the near half is a left-turn pocket for traffic arriving on the carriageway beside it.
   */
  private addTurnPocket(parts: PartBuilder, axis: Axis, side: number): void {
    const alongZ = axis === 'z';
    const place = (along: number, across: number): [number, number] => (alongZ ? [across, along] : [along, across]);
    const [stripX, stripZ] = place(-side * 0.25, 0);
    if (alongZ) {
      parts.box(this.palette.median, 0.4, 0.06, 0.5, stripX, stripZ);
      parts.box(this.palette.curb, 0.46, 0.04, 0.52, stripX, stripZ);
    } else {
      parts.box(this.palette.median, 0.5, 0.06, 0.4, stripX, stripZ);
      parts.box(this.palette.curb, 0.52, 0.04, 0.46, stripX, stripZ);
    }
    // Arriving traffic travels towards `side`; its carriageway is the outer block on its right, and
    // it turns left from the pocket's half next to that carriageway.
    const right = RoadDecorator.rightSide(axis, side);
    const pocketAcross = right * 0.2;
    const paint = this.palette.whitePaint;
    // Arrow: a stem along the pocket, then a short bar bending left at its tip.
    const [stemX, stemZ] = place(side * 0.2, pocketAcross);
    if (alongZ) parts.box(paint, 0.035, 0.004, 0.24, stemX, stemZ, 0.002);
    else parts.box(paint, 0.24, 0.004, 0.035, stemX, stemZ, 0.002);
    const [barX, barZ] = place(side * 0.31, pocketAcross - right * 0.06);
    if (alongZ) parts.box(paint, 0.12, 0.004, 0.035, barX, barZ, 0.002);
    else parts.box(paint, 0.035, 0.004, 0.12, barX, barZ, 0.002);
    // A solid line between the pocket and the median strip's end.
    const [edgeX, edgeZ] = place(0, 0);
    if (alongZ) parts.box(this.palette.yellowPaint, 0.4, 0.004, 0.03, edgeX, edgeZ, 0.002);
    else parts.box(this.palette.yellowPaint, 0.03, 0.004, 0.4, edgeX, edgeZ, 0.002);
  }

  /**
   * A road of `size` blocks turning a corner, drawn from the corner square's first block: a quarter
   * circle of road around the inside corner, a curb along the outside, and the lane markings bent
   * to follow it at the same distances from the inside edge as on the straight road.
   */
  private addBend(parts: PartBuilder, size: number, tier: RoadTier, arms: readonly [Direction, Direction]): void {
    const [firstX, firstZ] = directionOffset(arms[0]);
    const [secondX, secondZ] = directionOffset(arms[1]);
    // The square, in this block's local coordinates, runs from −0.5 to size − 0.5 both ways.
    const middle = size / 2 - 0.5;
    const cornerX = middle + (size / 2) * (firstX + secondX);
    const cornerZ = middle + (size / 2) * (firstZ + secondZ);
    const signX = -(firstX + secondX);
    const signZ = -(firstZ + secondZ);
    const segments = 10 * size;
    // Going out then round, a quad faces down when both signs agree: wind those the other way.
    const facesUpAsWound = signX * signZ > 0;
    const point = (radius: number, angle: number, height: number): Point3 =>
      [cornerX + signX * radius * Math.cos(angle), height, cornerZ + signZ * radius * Math.sin(angle)];

    /** A band between two radii, the full quarter turn (or every other short piece, when dashed). */
    const band = (builder: SurfaceBuilder, innerRadius: number, outerRadius: number, height: number, dashed = false) => {
      for (let segment = 0; segment < segments; segment++) {
        const from = (segment / segments) * Math.PI / 2;
        const to = ((segment + 1) / segments) * Math.PI / 2;
        if (dashed) {
          // Dashes about a quarter block long with equal gaps, measured along the line.
          const middleLength = ((from + to) / 2) * (innerRadius + outerRadius) / 2;
          if (Math.floor(middleLength / 0.25) % 2 === 1) continue;
        }
        // Wind every quad so it faces up, whichever quarter the curve turns through.
        if (facesUpAsWound) builder.quad(point(innerRadius, from, height), point(innerRadius, to, height), point(outerRadius, to, height), point(outerRadius, from, height));
        else builder.quad(point(innerRadius, from, height), point(outerRadius, from, height), point(outerRadius, to, height), point(innerRadius, to, height));
      }
    };

    const asphalt = new SurfaceBuilder();
    band(asphalt, 0, size, 0.001);
    asphalt.addTo(parts.group, this.materials.solid(ROAD_TIERS[tier].colorHex), false, true);

    // The curb along the outside edge: its top, and its face towards the road.
    const curb = new SurfaceBuilder();
    band(curb, size - 0.13, size, 0.03);
    for (let segment = 0; segment < segments; segment++) {
      const from = (segment / segments) * Math.PI / 2;
      const to = ((segment + 1) / segments) * Math.PI / 2;
      curb.quad(point(size - 0.13, from, 0), point(size - 0.13, from, 0.03), point(size - 0.13, to, 0.03), point(size - 0.13, to, 0));
    }
    curb.addTo(parts.group, this.palette.curb, false);

    const white = new SurfaceBuilder();
    const yellow = new SurfaceBuilder();
    const line = (builder: SurfaceBuilder, radius: number, width: number, dashed = false) => { band(builder, radius - width / 2, radius + width / 2, 0.004, dashed); };
    switch (tier) {
      case 'small':
        line(white, 0.5, 0.035, true);
        break;
      case 'medium':
        line(white, 0.5, 0.035, true);
        line(white, 1.5, 0.035, true);
        line(yellow, 0.97, 0.03);
        line(yellow, 1.03, 0.03);
        break;
      case 'large': {
        line(white, 0.63, 0.035, true);
        line(white, 2.37, 0.035, true);
        line(white, 1.21, 0.03);
        line(white, 1.79, 0.03);
        const median = new SurfaceBuilder();
        band(median, 1.3, 1.7, 0.06);
        median.addTo(parts.group, this.palette.median, false);
        const medianCurb = new SurfaceBuilder();
        band(medianCurb, 1.27, 1.73, 0.04);
        medianCurb.addTo(parts.group, this.palette.curb, false);
        break;
      }
      case 'highway':
        break;
    }
    white.addTo(parts.group, this.palette.whitePaint, false, true);
    yellow.addTo(parts.group, this.palette.yellowPaint, false, true);
  }

  /** A double lamp on a boulevard's median, every other block. */
  private addMedianLampPost(parts: PartBuilder, runsAlongZ: boolean): void {
    const pole = this.materials.pole;
    parts.centredBox(pole, 0.045, 0.78, 0.045, 0, 0.39, 0);
    if (runsAlongZ) parts.centredBox(pole, 1, 0.03, 0.03, 0, 0.78, 0);
    else parts.centredBox(pole, 0.03, 0.03, 1, 0, 0.78, 0);
    for (const side of [-1, 1]) {
      const headX = runsAlongZ ? side * 0.5 : 0;
      const headZ = runsAlongZ ? 0 : side * 0.5;
      parts.sphere(this.materials.lampHead, 0.13, 0.07, 0.13, headX, 0.75, headZ);
      this.lampPools.add(parts.group, runsAlongZ ? side * 0.8 : 0, runsAlongZ ? 0 : side * 0.8, 0.8);
    }
  }

  /** A lamp on the outer edge of the road, every other block, unless something's in the way. */
  private maybeAddStreetLamp(
    parts: PartBuilder, index: number, tile: Tile, road: RoadLane, runsAlongZ: boolean, positionAlong: number,
    sides: { roadNorth: boolean; roadSouth: boolean; roadWest: boolean; roadEast: boolean },
  ): void {
    if (road.tier === 'highway' || tile.elevated || tile.freewayRouteId !== null || positionAlong % 2 !== 0) return;
    const onOuterEdge = runsAlongZ ? !sides.roadWest || !sides.roadEast : !sides.roadNorth || !sides.roadSouth;
    if (!onOuterEdge) return;
    const spotX = runsAlongZ ? (!sides.roadWest ? -0.44 : 0.44) : 0;
    const spotZ = runsAlongZ ? 0 : (!sides.roadNorth ? -0.44 : 0.44);

    const inRampMouth = runsAlongZ
      ? this.rampGaps(index, 'x', spotX < 0 ? -1 : 1).some((gap) => Math.abs(gap.centre - spotZ) < gap.halfWidth + 0.1)
      : this.rampGaps(index, 'z', spotZ < 0 ? -1 : 1).some((gap) => Math.abs(gap.centre - spotX) < gap.halfWidth + 0.1);
    const nearFreewayFoot = this.map.freewayFeet.some((foot) => Math.hypot(worldX(index) + spotX - foot.x, worldZ(index) + spotZ - foot.z) < foot.width / 2 + 0.25);
    if (inRampMouth || nearFreewayFoot) return;

    parts.centredBox(this.materials.pole, 0.035, 0.5, 0.035, spotX, 0.25, spotZ);
    parts.sphere(this.materials.lampHead, 0.11, 0.11, 0.11, spotX, 0.52, spotZ);
    this.lampPools.add(parts.group, spotX * 0.4, spotZ * 0.4, road.tier === 'small' ? 0.5 : 0.65);
  }

  /* ---------- a junction ---------- */

  private decorateJunction(parts: PartBuilder, tile: Tile, column: number, row: number, sides: { roadNorth: boolean; roadSouth: boolean; roadWest: boolean; roadEast: boolean }): void {
    const control = this.roads.junctionControlAt(indexAt(column, row));
    if (tile.mainRoadTier !== 'highway' && control) {
      // Crosswalks where the junction meets an ordinary stretch of road, across that arm's road
      // when the rules allow it (at a stop sign, only across the road, never the avenue or boulevard).
      const crossable = (axis: Axis) => {
        const tier = tile.roadAxes[axis]?.tier;
        return tier !== undefined && hasCrosswalkAcross(control, tier);
      };
      if (sides.roadNorth && !this.map.isJunctionAt(column, row - 1) && crossable('z')) this.addCrosswalk(parts, 'north');
      if (sides.roadSouth && !this.map.isJunctionAt(column, row + 1) && crossable('z')) this.addCrosswalk(parts, 'south');
      if (sides.roadWest && !this.map.isJunctionAt(column - 1, row) && crossable('x')) this.addCrosswalk(parts, 'west');
      if (sides.roadEast && !this.map.isJunctionAt(column + 1, row) && crossable('x')) this.addCrosswalk(parts, 'east');
    }
    if (!tile.hasSignals) return;

    // A signal on each outside corner of the junction.
    for (const [cornerColumn, cornerRow] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      if (this.map.isRoadAt(column + cornerColumn, row + cornerRow)) continue;
      if (this.map.isJunctionAt(column + cornerColumn, row) || this.map.isJunctionAt(column, row + cornerRow)) continue;
      this.addCornerSignal(parts, tile, column, row, cornerColumn, cornerRow);
    }
  }

  private addCrosswalk(parts: PartBuilder, side: 'north' | 'south' | 'west' | 'east'): void {
    for (let stripe = -2; stripe <= 2; stripe++) {
      const along = stripe * CROSSWALK_STRIPE_SPACING;
      if (side === 'north' || side === 'south') parts.box(this.palette.whitePaint, 0.08, 0.004, 0.16, along, side === 'north' ? -0.38 : 0.38, 0.001);
      else parts.box(this.palette.whitePaint, 0.16, 0.004, 0.08, side === 'west' ? -0.38 : 0.38, along, 0.001);
    }
  }

  /**
   * US-style mast arm: a corner pole bends into an arm over the approaching lanes, with a head
   * above each lane. Boulevards get a plain pole with one head instead.
   */
  private addCornerSignal(parts: PartBuilder, tile: Tile, column: number, row: number, cornerColumn: number, cornerRow: number): void {
    const controlsTrafficAlongX = cornerColumn === cornerRow;
    const lens = controlsTrafficAlongX ? this.materials.signalAlongX : this.materials.signalAlongZ;
    const poleX = cornerColumn * 0.44;
    const poleZ = cornerRow * 0.44;
    const approachingTier = (controlsTrafficAlongX ? tile.roadAxes.x : tile.roadAxes.z)?.tier;
    const facing = controlsTrafficAlongX ? -cornerColumn : -cornerRow;

    const addHead = (headX: number, headY: number, headZ: number) => {
      parts.centredBox(this.palette.signalHousing, 0.08, 0.22, 0.08, headX, headY, headZ);
      parts.sphere(lens,
        controlsTrafficAlongX ? 0.03 : 0.055, 0.055, controlsTrafficAlongX ? 0.055 : 0.03,
        headX + (controlsTrafficAlongX ? facing * 0.045 : 0), headY, headZ + (controlsTrafficAlongX ? 0 : facing * 0.045));
    };

    if (approachingTier === 'large') {
      parts.centredBox(this.materials.pole, 0.04, 0.5, 0.04, poleX, 0.25, poleZ);
      addHead(poleX, 0.6, poleZ);
      return;
    }

    // The arm points into the junction, across the approaching lanes.
    const armX = controlsTrafficAlongX ? 0 : -cornerColumn;
    const armZ = controlsTrafficAlongX ? -cornerRow : 0;
    let junctionBlocks = 1;
    while (this.map.isJunctionAt(column + armX * junctionBlocks, row + armZ * junctionBlocks)) junctionBlocks++;
    const nearLanes = Math.max(1, Math.floor(junctionBlocks / 2));
    const headPositions = junctionBlocks === 1 ? [0.26] : Array.from({ length: nearLanes }, (_unused, lane) => 0.44 + lane);
    const armReach = (headPositions[headPositions.length - 1] ?? 0.26) + 0.1;

    const pole = this.materials.pole;
    parts.centredBox(pole, 0.045, 0.84, 0.045, poleX, 0.42, poleZ);
    const bend = parts.centredBox(pole, armX ? 0.17 : 0.035, 0.035, armZ ? 0.17 : 0.035, poleX + armX * 0.06, 0.885, poleZ + armZ * 0.06);
    if (armZ) bend.rotation.x = -armZ * Math.PI / 4;
    else bend.rotation.z = armX * Math.PI / 4;
    const armLength = armReach - 0.12;
    parts.centredBox(pole, armX ? armLength : 0.032, 0.032, armZ ? armLength : 0.032,
      poleX + armX * (0.12 + armLength / 2), MAST_ARM_HEIGHT, poleZ + armZ * (0.12 + armLength / 2));
    for (const reach of headPositions) addHead(poleX + armX * reach, MAST_ARM_HEIGHT - 0.13, poleZ + armZ * reach);
  }
}
