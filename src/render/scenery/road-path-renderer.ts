/* Draws roads off the grid (diagonals and their curves): a band of asphalt along the path's centre
   line with curbs on both edges, and the same lane markings, at the same distances from the centre,
   as the grid road of that size. Over a block that already carries a grid road, nothing is drawn:
   the grid road's own surface and markings show there. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { CityMap } from '../../model/map/city-map';
import { indexAtPoint } from '../../model/map/grid';
import { junctionControl, type JunctionControl } from '../../model/roads/junction-rules';
import { PATH_SAMPLE_SPACING, type PathFrame, type RoadPath } from '../../model/roads/road-path';
import { ROAD_TIERS } from '../../model/roads/road-tiers';
import { SurfaceBuilder, type Point3 } from './geometry-helpers';
import type { MaterialLibrary } from '../scene/world-scene';

const CURB_WIDTH = 0.13;
const CURB_HEIGHT = 0.03;
const PAINT_HEIGHT = 0.004;
/** Asphalt height: bigger roads a hair higher, so where two overlap the bigger one shows, without flicker. */
const ASPHALT_HEIGHT: Readonly<Record<RoadPath['tier'], number>> = { small: 0.001, medium: 0.002, large: 0.003 };
const DASH_LENGTH = 0.25;

/** A line painted along the road: its offset from the centre, width, and whether it's dashed. */
interface PaintedLine {
  offset: number;
  width: number;
  dashed: boolean;
  yellow: boolean;
}

/** Markings for each size, matching the grid roads (offsets measured from the road's centre). */
const LINES: Readonly<Record<RoadPath['tier'], readonly PaintedLine[]>> = {
  small: [{ offset: 0, width: 0.035, dashed: true, yellow: false }],
  medium: [
    { offset: -0.5, width: 0.035, dashed: true, yellow: false },
    { offset: 0.5, width: 0.035, dashed: true, yellow: false },
    { offset: -0.03, width: 0.03, dashed: false, yellow: true },
    { offset: 0.03, width: 0.03, dashed: false, yellow: true },
  ],
  large: [
    { offset: -0.87, width: 0.035, dashed: true, yellow: false },
    { offset: 0.87, width: 0.035, dashed: true, yellow: false },
    { offset: -0.29, width: 0.03, dashed: false, yellow: false },
    { offset: 0.29, width: 0.03, dashed: false, yellow: false },
  ],
};

export class RoadPathRenderer {
  constructor(
    private readonly map: CityMap,
    private readonly materials: MaterialLibrary,
  ) {}

  /**
   * The stretch of `path` from sample `from` to sample `to`, as a group in world space.
   * `simple` draws only the asphalt band (for the mid ring).
   */
  buildPiece(path: RoadPath, from: number, to: number, simple = false): THREE.Group {
    const group = new THREE.Group();
    const asphalt = new SurfaceBuilder();
    const curbs = new SurfaceBuilder();
    const white = new SurfaceBuilder();
    const yellow = new SurfaceBuilder();
    const median = new SurfaceBuilder();
    const medianCurb = new SurfaceBuilder();
    const halfWidth = path.width / 2;
    const paint = { white, yellow };

    for (let sample = Math.max(0, from); sample < Math.min(path.lastSample, to); sample++) {
      const near = path.frame(sample);
      const far = path.frame(sample + 1);
      // Over a grid road, the grid road draws itself (it's a junction there).
      const crossing = this.gridRoadUnder(path, sample);
      if (crossing) continue;
      // Arriving at a junction just ahead, or (driving the other way) just behind: stop markings.
      const ahead = simple ? null : this.gridRoadUnder(path, sample + 1);
      if (ahead?.control) this.addApproach(group, paint, path, far, 1, { control: ahead.control, gridAxis: ahead.gridAxis });
      const behind = simple || sample === 0 ? null : this.gridRoadUnder(path, sample - 1);
      if (behind?.control) this.addApproach(group, paint, path, near, -1, { control: behind.control, gridAxis: behind.gridAxis });
      const surface = ASPHALT_HEIGHT[path.tier];
      upQuad(asphalt, at(near, -halfWidth, surface), at(near, halfWidth, surface), at(far, halfWidth, surface), at(far, -halfWidth, surface));
      if (simple) continue;
      // Where another path crosses, the crossing is plain asphalt.
      const middleColumn = (near.column + far.column) / 2;
      const middleRow = (near.row + far.row) / 2;
      if (this.insideOtherPath(path, middleColumn, middleRow)) continue;

      for (const side of [1, -1]) {
        const outer = side * halfWidth;
        const inner = side * (halfWidth - CURB_WIDTH);
        // No curb where this edge runs over another road (a crossing or a join).
        const [edgeX, , edgeZ] = at({ ...near, column: (near.column + far.column) / 2, row: (near.row + far.row) / 2 }, outer, 0);
        const underEdge = indexAtPoint(edgeX + HALF_GRID, edgeZ + HALF_GRID);
        if (underEdge >= 0) {
          const edgeTile = this.map.tile(underEdge);
          if (edgeTile.roadAxes.x || edgeTile.roadAxes.z) continue;
          if (this.insideOtherPath(path, edgeX + HALF_GRID, edgeZ + HALF_GRID)) continue;
        }
        upQuad(curbs, at(near, inner, CURB_HEIGHT), at(near, outer, CURB_HEIGHT), at(far, outer, CURB_HEIGHT), at(far, inner, CURB_HEIGHT));
        curbs.quad(at(near, inner, 0), at(near, inner, CURB_HEIGHT), at(far, inner, CURB_HEIGHT), at(far, inner, 0));
      }
      const distance = sample * PATH_SAMPLE_SPACING;
      const dashOn = Math.floor(distance / DASH_LENGTH) % 2 === 0;
      for (const line of LINES[path.tier]) {
        if (line.dashed && !dashOn) continue;
        const from = line.offset - line.width / 2;
        const toOffset = line.offset + line.width / 2;
        upQuad(line.yellow ? yellow : white, at(near, from, PAINT_HEIGHT), at(near, toOffset, PAINT_HEIGHT), at(far, toOffset, PAINT_HEIGHT), at(far, from, PAINT_HEIGHT));
      }
      if (path.tier === 'large') {
        upQuad(median, at(near, -0.2, 0.06), at(near, 0.2, 0.06), at(far, 0.2, 0.06), at(far, -0.2, 0.06));
        upQuad(medianCurb, at(near, -0.23, 0.04), at(near, 0.23, 0.04), at(far, 0.23, 0.04), at(far, -0.23, 0.04));
      }
    }

    // A dead end (nothing beyond it) gets a curb across.
    if (!simple) {
      for (const atStart of [true, false]) {
        const sample = atStart ? 0 : path.lastSample;
        if (sample < from || sample > to) continue;
        if (this.continuesBeyond(path, atStart)) continue;
        const frame = path.frame(sample);
        const inward = atStart ? 1 : -1;
        const inside: PathFrame = { ...frame, column: frame.column + frame.tangentColumn * inward * CURB_WIDTH, row: frame.row + frame.tangentRow * inward * CURB_WIDTH };
        upQuad(curbs, at(frame, -halfWidth, CURB_HEIGHT), at(frame, halfWidth, CURB_HEIGHT), at(inside, halfWidth, CURB_HEIGHT), at(inside, -halfWidth, CURB_HEIGHT));
        curbs.quad(at(inside, -halfWidth, 0), at(inside, halfWidth, 0), at(inside, halfWidth, CURB_HEIGHT), at(inside, -halfWidth, CURB_HEIGHT));
      }
    }

    asphalt.addTo(group, this.materials.solid(ROAD_TIERS[path.tier].colorHex), false, true);
    curbs.addTo(group, this.materials.solid(0xb6bac1), false);
    white.addTo(group, this.materials.solid(0xefeee8), false, true);
    yellow.addTo(group, this.materials.solid(0xf2c14e), false, true);
    median.addTo(group, this.materials.solid(0x6fa75a), false, true);
    medianCurb.addTo(group, this.materials.solid(0xb6bac1), false, true);
    return group;
  }

  /** Whether a road carries on past this end of the path (another road block just beyond it). */
  private continuesBeyond(path: RoadPath, atStart: boolean): boolean {
    const frame = path.frame(atStart ? 0 : path.lastSample);
    const outward = atStart ? -1 : 1;
    const beyond = indexAtPoint(frame.column + frame.tangentColumn * outward * 0.6, frame.row + frame.tangentRow * outward * 0.6);
    if (beyond < 0) return false;
    const tile = this.map.tile(beyond);
    return tile.isRoad && (!!tile.roadAxes.x || !!tile.roadAxes.z || this.map.paths.at(beyond).some((other) => other.id !== path.id));
  }

  /**
   * The grid road under the path's segment from `sample` to the next, as how a junction with it is
   * controlled and the grid road's axis, or null over anything else.
   */
  private gridRoadUnder(path: RoadPath, sample: number): { control: JunctionControl | null; gridAxis: 'x' | 'z' } | null {
    if (sample < 0 || sample >= path.lastSample) return null;
    const [fromColumn, fromRow] = path.samples[sample] ?? [0, 0];
    const [toColumn, toRow] = path.samples[sample + 1] ?? [0, 0];
    const under = indexAtPoint((fromColumn + toColumn) / 2, (fromRow + toRow) / 2);
    if (under < 0) return null;
    const tile = this.map.tile(under);
    const gridTier = tile.mainRoadTier;
    if (!gridTier || gridTier === 'highway') return null;
    const gridAxis = tile.roadAxes.x ? 'x' : 'z';
    // Running along the grid road continues it: no junction, no stop markings.
    const control = path.crossesGridRoadAt(under, gridAxis) ? junctionControl(path.tier, gridTier) : null;
    return { control, gridAxis };
  }

  /** Whether another path's band covers a point (in blocks): their crossing, drawn without curbs or markings. */
  private insideOtherPath(path: RoadPath, column: number, row: number): boolean {
    const under = indexAtPoint(column, row);
    if (under < 0) return false;
    return this.map.paths.at(under).some((other) => other.id !== path.id && other.covers(column, row, -0.02));
  }

  /**
   * Markings where the path arrives at a junction, at `frame`, for traffic travelling `direction`
   * along the path (+1 with its samples): a stop line across the arriving half, and a stop sign
   * (when the path stops for a bigger road) or a signal post (at lights) on the right-hand verge.
   */
  private addApproach(group: THREE.Group, paint: { white: SurfaceBuilder; yellow: SurfaceBuilder }, path: RoadPath, frame: PathFrame, direction: number, junction: { control: JunctionControl; gridAxis: 'x' | 'z' }): void {
    const stopsHere = junction.control === 'signals' || (junction.control === 'stop' && path.tier === 'small');
    if (!stopsHere) return;
    const right = -direction;
    const halfWidth = path.width / 2;
    // The line, a little back from the junction's edge.
    const back = (along: number): PathFrame => ({ ...frame, column: frame.column - frame.tangentColumn * direction * along, row: frame.row - frame.tangentRow * direction * along });
    const lineNear = back(0.12);
    const lineFar = back(0.18);
    upQuad(paint.white, at(lineNear, 0, PAINT_HEIGHT), at(lineNear, right * (halfWidth - 0.13), PAINT_HEIGHT), at(lineFar, right * (halfWidth - 0.13), PAINT_HEIGHT), at(lineFar, 0, PAINT_HEIGHT));

    const [postX, , postZ] = at(back(0.25), right * (halfWidth + 0.12), 0);
    const pole = new THREE.Mesh(BOX, this.materials.pole);
    pole.scale.set(0.03, junction.control === 'signals' ? 0.6 : 0.42, 0.03);
    pole.position.set(postX, pole.scale.y / 2, postZ);
    group.add(pole);
    // Facing the arriving traffic.
    const facing = Math.atan2(frame.tangentRow * direction, -frame.tangentColumn * direction);
    if (junction.control === 'signals') {
      const housing = new THREE.Mesh(BOX, this.materials.solid(0x23262b));
      housing.scale.set(0.08, 0.22, 0.08);
      housing.position.set(postX, 0.66, postZ);
      group.add(housing);
      // Traffic off the grid takes the phase across the grid road it meets.
      const lens = new THREE.Mesh(SPHERE, junction.gridAxis === 'x' ? this.materials.signalAlongZ : this.materials.signalAlongX);
      lens.scale.set(0.055, 0.055, 0.03);
      lens.position.set(postX - frame.tangentColumn * direction * 0.045, 0.66, postZ - frame.tangentRow * direction * 0.045);
      lens.rotation.y = facing;
      group.add(lens);
    } else {
      const plate = new THREE.Mesh(CYLINDER, this.materials.solid(0xc8102e));
      plate.scale.set(0.16, 0.014, 0.16);
      plate.position.set(postX, 0.44, postZ);
      plate.rotation.set(Math.PI / 2, 0, 0);
      plate.rotation.y = facing;
      group.add(plate);
    }
  }
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const SPHERE = new THREE.SphereGeometry(0.5, 8, 6);
const CYLINDER = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);

/** World point `offset` blocks to the left of the path at a frame, at a height. */
function at(frame: PathFrame, offset: number, height: number): Point3 {
  return [frame.column + frame.normalColumn * offset - HALF_GRID, height, frame.row + frame.normalRow * offset - HALF_GRID];
}

/** Add a flat quad wound so it faces up, whichever way its corners were listed. */
function upQuad(builder: SurfaceBuilder, first: Point3, second: Point3, third: Point3, fourth: Point3): void {
  const facesUp = (second[2] - first[2]) * (third[0] - first[0]) - (second[0] - first[0]) * (third[2] - first[2]) > 0;
  if (facesUp) builder.quad(first, second, third, fourth);
  else builder.quad(first, fourth, third, second);
}
