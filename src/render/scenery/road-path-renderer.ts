/* Draws roads off the grid (diagonals and their curves): a band of asphalt along the path's centre
   line with curbs on both edges, and the same lane markings, at the same distances from the centre,
   as the grid road of that size. Over a block that already carries a grid road, nothing is drawn:
   the grid road's own surface and markings show there. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { CityMap } from '../../model/map/city-map';
import { indexAtPoint } from '../../model/map/grid';
import { PATH_SAMPLE_SPACING, type PathFrame, type RoadPath } from '../../model/roads/road-path';
import { ROAD_TIERS } from '../../model/roads/road-tiers';
import { SurfaceBuilder, type Point3 } from './geometry-helpers';
import type { MaterialLibrary } from '../scene/world-scene';

const CURB_WIDTH = 0.13;
const CURB_HEIGHT = 0.03;
const PAINT_HEIGHT = 0.004;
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

    for (let sample = Math.max(0, from); sample < Math.min(path.lastSample, to); sample++) {
      const near = path.frame(sample);
      const far = path.frame(sample + 1);
      // Over a grid road, the grid road draws itself.
      const middleColumn = (near.column + far.column) / 2;
      const middleRow = (near.row + far.row) / 2;
      const under = indexAtPoint(middleColumn, middleRow);
      if (under >= 0) {
        const tile = this.map.tile(under);
        if (tile.roadAxes.x || tile.roadAxes.z) continue;
      }
      upQuad(asphalt, at(near, -halfWidth, 0.001), at(near, halfWidth, 0.001), at(far, halfWidth, 0.001), at(far, -halfWidth, 0.001));
      if (simple) continue;

      for (const side of [1, -1]) {
        const outer = side * halfWidth;
        const inner = side * (halfWidth - CURB_WIDTH);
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

    asphalt.addTo(group, this.materials.solid(ROAD_TIERS[path.tier].colorHex), false, true);
    curbs.addTo(group, this.materials.solid(0xb6bac1), false);
    white.addTo(group, this.materials.solid(0xefeee8), false, true);
    yellow.addTo(group, this.materials.solid(0xf2c14e), false, true);
    median.addTo(group, this.materials.solid(0x6fa75a), false, true);
    medianCurb.addTo(group, this.materials.solid(0xb6bac1), false, true);
    return group;
  }
}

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
