/* Draws the details of one road block: curbs, lane paint, medians, street lamps,
   crosswalks and traffic-light mast arms. The block's flat asphalt is drawn with the chunk's ground. */

import * as THREE from 'three';
import type { CityMap } from '../../model/map/city-map';
import { columnOf, rowOf, worldX, worldZ, type Axis } from '../../model/map/grid';
import { DECK_HEIGHT, RAMP_BLOCKS, rampCentreAcross, rampKindOf, rampWidth } from '../../model/freeways/ramp-geometry';
import type { RoadNetwork } from '../../model/roads/road-network';
import type { RoadLane, Tile } from '../../model/map/tile';
import { SeededRandom } from '../../model/shared/random';
import { LampPoolMaker, PartBuilder } from './geometry-helpers';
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
}

const CROSSWALK_STRIPE_SPACING = 0.16;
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

    if (!roadNorth) this.addCurb(parts, index, tile, 'z', -1);
    if (!roadSouth) this.addCurb(parts, index, tile, 'z', 1);
    if (!roadWest) this.addCurb(parts, index, tile, 'x', -1);
    if (!roadEast) this.addCurb(parts, index, tile, 'x', 1);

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

  private addCurb(parts: PartBuilder, index: number, tile: Tile, axis: Axis, sign: number): void {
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
    const STEP = 0.04;
    const runs: CurbRun[] = [];
    for (const [segmentStart, segmentEnd] of segments) {
      let runStart: number | null = null;
      for (let along = segmentStart; along <= segmentEnd + 1e-6; along += STEP) {
        const blocked = touchesFreewayFoot(along);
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

    if (road.tier === 'large' && road.lane === 1 && positionAlong % 2 === 1 && !hasDeckAbove && !tile.medianGap) {
      this.addMedianLampPost(parts, runsAlongZ);
    }

    switch (road.tier) {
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

    if (tile.hasSignals && road.tier === 'large' && road.lane !== 1) this.addCarriagewaySignal(parts, index, axis, road);
    else this.maybeAddStreetLamp(parts, index, tile, road, runsAlongZ, positionAlong, sides);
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
    if (tile.mainRoadTier !== 'highway') {
      // Crosswalks where the junction meets an ordinary stretch of road.
      if (sides.roadNorth && !this.map.isJunctionAt(column, row - 1)) this.addCrosswalk(parts, 'north');
      if (sides.roadSouth && !this.map.isJunctionAt(column, row + 1)) this.addCrosswalk(parts, 'south');
      if (sides.roadWest && !this.map.isJunctionAt(column - 1, row)) this.addCrosswalk(parts, 'west');
      if (sides.roadEast && !this.map.isJunctionAt(column + 1, row)) this.addCrosswalk(parts, 'east');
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
