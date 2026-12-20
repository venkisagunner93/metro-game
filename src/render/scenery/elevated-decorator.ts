/* Draws what stands above a block on the straight freeway: one block of deck, or one block of exit ramp. */

import * as THREE from 'three';
import type { CityMap } from '../../model/map/city-map';
import { columnOf, rowOf, worldX, worldZ, type Axis } from '../../model/map/grid';
import { DECK_HEIGHT, RAMP_BLOCKS, RAMP_DIVIDER, isOffRamp, rampDividerDashes, rampKindOf, rampPoint, rampWidth } from '../../model/freeways/ramp-geometry';
import type { FreewayDeck, RampPlacement, Tile } from '../../model/map/tile';
import { LampPoolMaker, PartBuilder, SurfaceBuilder, type Point3 } from './geometry-helpers';
import type { MaterialLibrary, SharedGeometries } from '../scene/world-scene';

/** Ramp surfaces are sampled this many times per block along the slope. */
const RAMP_SAMPLES_PER_BLOCK = 16;
const SIGNAL_ARM_HEIGHT = 0.94;

/** Concrete and paint for freeway structures (shared with the planned-freeway renderer). */
export interface FreewayPalette {
  deckSide: THREE.Material;
  asphalt: THREE.Material;
  wall: THREE.Material;
  panelSeam: THREE.Material;
  barrier: THREE.Material;
  whitePaint: THREE.Material;
  signalHousing: THREE.Material;
}

export function createFreewayPalette(materials: MaterialLibrary): FreewayPalette {
  return {
    deckSide: materials.solid(0xd9d3c4),
    asphalt: materials.solid(0x43474e),
    wall: materials.solid(0xcfc6b2),
    panelSeam: materials.solid(0xa89f8b),
    barrier: materials.solid(0xc9ccd1),
    whitePaint: materials.solid(0xefeee8),
    signalHousing: materials.solid(0x23262b),
  };
}

export class ElevatedDecorator {
  private readonly palette: FreewayPalette;
  private readonly lampPools: LampPoolMaker;

  constructor(
    private readonly map: CityMap,
    private readonly materials: MaterialLibrary,
    private readonly geometries: SharedGeometries,
  ) {
    this.palette = createFreewayPalette(materials);
    this.lampPools = new LampPoolMaker(materials);
  }

  decorate(index: number): THREE.Group | null {
    const tile = this.map.tile(index);
    const group = new THREE.Group();
    const parts = new PartBuilder(group, this.geometries);
    const ramp = tile.ramp;
    const deck = tile.deck;
    if (ramp) this.decorateRamp(parts, index, ramp);
    else if (deck) this.decorateDeck(parts, index, tile, deck);
    else return null;
    group.position.set(worldX(index), 0, worldZ(index));
    return group;
  }

  /* ---------- deck ---------- */

  private deckAcross(index: number, axis: Axis, offset: number): FreewayDeck | null {
    const column = columnOf(index);
    const row = rowOf(index);
    return (axis === 'z' ? this.map.tileAt(column + offset, row) : this.map.tileAt(column, row + offset))?.deck ?? null;
  }

  private decorateDeck(parts: PartBuilder, index: number, tile: Tile, deck: FreewayDeck): void {
    const runsAlongZ = deck.axis === 'z';
    const palette = this.palette;
    /** A box running the length of the block, `width` across at `offset`. */
    const along = (length: number, height: number, width: number, offset: number, baseHeight: number, material: THREE.Material, castShadow = false) => {
      if (runsAlongZ) parts.box(material, width, height, length, offset, 0, baseHeight, castShadow);
      else parts.box(material, length, height, width, 0, offset, baseHeight, castShadow);
    };
    const dashes = (offset: number) => {
      for (const position of [-0.25, 0.25]) {
        if (runsAlongZ) parts.box(palette.whitePaint, 0.035, 0.004, 0.24, offset, position, DECK_HEIGHT + 0.006);
        else parts.box(palette.whitePaint, 0.24, 0.004, 0.035, position, offset, DECK_HEIGHT + 0.006);
      }
    };

    const outerSide = deck.lane === 0 ? -1 : deck.lane === 2 ? 1 : 0;
    const isNarrowed = deck.droppedForExit !== null && outerSide !== 0;
    // A narrowed block keeps only its inner half: the ramp has taken the outer half.
    const fillWidth = isNarrowed ? 0.5 : 1;
    const fillOffset = isNarrowed ? -outerSide * 0.25 : 0;

    along(1, 0.14, fillWidth, fillOffset, DECK_HEIGHT - 0.14, palette.deckSide, true);
    along(1, 0.012, fillWidth, fillOffset, DECK_HEIGHT - 0.006, palette.asphalt);

    if (!tile.isRoad) {
      // Over open ground the deck stands on a solid wall, with a panel seam on each outer face.
      along(1, DECK_HEIGHT - 0.14, fillWidth, fillOffset, 0, palette.wall, true);
      for (const side of [-1, 1]) {
        if (this.deckAcross(index, deck.axis, side)?.axis === deck.axis) continue;
        const face = side === outerSide && isNarrowed ? 0 : side * 0.5;
        if (runsAlongZ) parts.box(palette.panelSeam, 0.02, DECK_HEIGHT - 0.2, 0.03, face + side * 0.008, -0.5);
        else parts.box(palette.panelSeam, 0.03, DECK_HEIGHT - 0.2, 0.02, -0.5, face + side * 0.008);
      }
    }

    // Rails on the outer edges; where a lane narrowed, the rail moves to the new edge (or a line, while the ramp is alongside).
    for (const side of [-1, 1]) {
      if (this.deckAcross(index, deck.axis, side)?.axis === deck.axis) continue;
      if (isNarrowed && side === outerSide) {
        if (deck.dropOpen) along(1, 0.004, 0.03, 0, DECK_HEIGHT + 0.006, palette.whitePaint);
        else along(1.02, 0.1, 0.06, 0, DECK_HEIGHT, palette.deckSide, true);
        continue;
      }
      along(1.02, 0.1, 0.06, side * 0.47, DECK_HEIGHT, palette.deckSide, true);
    }

    if (deck.lane === 1) {
      along(1, 0.14, 0.1, 0, DECK_HEIGHT, palette.barrier, true);
      dashes(-0.47);
      dashes(0.47);
      const positionAlong = runsAlongZ ? rowOf(index) : columnOf(index);
      if (positionAlong % 3 === 1) this.addBarrierLamp(parts, runsAlongZ);
    } else if (!isNarrowed) {
      dashes(0);
      along(1, 0.004, 0.03, (deck.lane === 0 ? -1 : 1) * 0.44, DECK_HEIGHT + 0.006, palette.whitePaint);
    }
  }

  /** A double lamp on the centre barrier, lighting both carriageways. */
  private addBarrierLamp(parts: PartBuilder, runsAlongZ: boolean): void {
    parts.box(this.materials.pole, 0.04, 0.6, 0.04, 0, 0, DECK_HEIGHT + 0.14);
    for (const side of [-1, 1]) {
      const headX = runsAlongZ ? side * 0.3 : 0;
      const headZ = runsAlongZ ? 0 : side * 0.3;
      parts.box(this.materials.pole, runsAlongZ ? 0.6 : 0.03, 0.03, runsAlongZ ? 0.03 : 0.6, 0, 0, DECK_HEIGHT + 0.72);
      parts.sphere(this.materials.lampHead, 0.12, 0.06, 0.12, headX, DECK_HEIGHT + 0.7, headZ);
      this.lampPools.add(parts.group, runsAlongZ ? side * 0.9 : 0, runsAlongZ ? 0 : side * 0.9, 0.7, DECK_HEIGHT + 0.014);
    }
  }

  /* ---------- ramp ---------- */

  private decorateRamp(parts: PartBuilder, index: number, ramp: RampPlacement): void {
    const originX = worldX(index);
    const originZ = worldZ(index);
    const outwardX = ramp.axis === 'x' ? 0 : ramp.side;
    const outwardZ = ramp.axis === 'x' ? ramp.side : 0;

    /** Cross-section of the ramp at a distance along it, in block-local coordinates. */
    const sectionAt = (distance: number) => {
      const centre = rampPoint(ramp, distance);
      const width = rampWidth(distance, rampKindOf(ramp));
      const height = Math.max(centre.y, 0.014);
      // The parapet shrinks to nothing as the ramp meets the street.
      const parapet = 0.1 * Math.min(1, height / 0.25);
      const at = (offset: number, y: number): Point3 => [centre.x - originX + outwardX * offset, y, centre.z - originZ + outwardZ * offset];
      return {
        height, parapet, width,
        inner: (y: number) => at(-width / 2, y),
        outer: (y: number) => at(width / 2, y),
        parapetInside: (y: number) => at(width / 2 - 0.06, y),
      };
    };

    const top = new SurfaceBuilder();
    const walls = new SurfaceBuilder();
    const parapets = new SurfaceBuilder();
    const paint = new SurfaceBuilder();
    for (let sample = 0; sample < RAMP_SAMPLES_PER_BLOCK; sample++) {
      const startDistance = ramp.step + sample / RAMP_SAMPLES_PER_BLOCK;
      const endDistance = ramp.step + (sample + 1) / RAMP_SAMPLES_PER_BLOCK;
      const near = sectionAt(startDistance);
      const far = sectionAt(endDistance);
      top.quad(near.inner(near.height), near.outer(near.height), far.outer(far.height), far.inner(far.height));
      walls.quad(near.outer(0), near.outer(near.height + near.parapet), far.outer(far.height + far.parapet), far.outer(0));
      walls.quad(near.inner(0), far.inner(0), far.inner(far.height), near.inner(near.height));
      if (near.parapet > 0.005 || far.parapet > 0.005) {
        parapets.quad(near.parapetInside(near.height), near.parapetInside(near.height + near.parapet), far.parapetInside(far.height + far.parapet), far.parapetInside(far.height));
        parapets.quad(near.parapetInside(near.height + near.parapet), near.outer(near.height + near.parapet), far.outer(far.height + far.parapet), far.parapetInside(far.height + far.parapet));
      }
    }
    // The dashed line between an exit's two lanes, by the shared rule.
    const acrossX = ramp.axis === 'x' ? 0 : RAMP_DIVIDER.halfWidth;
    const acrossZ = ramp.axis === 'x' ? RAMP_DIVIDER.halfWidth : 0;
    const insetX = ramp.axis === 'x' ? 0 : -ramp.side * RAMP_DIVIDER.insetTowardsFreeway;
    const insetZ = ramp.axis === 'x' ? -ramp.side * RAMP_DIVIDER.insetTowardsFreeway : 0;
    const dividerPoint = (distance: number): Point3 => {
      const centre = rampPoint(ramp, distance);
      return [centre.x - originX + insetX, Math.max(centre.y, 0.014) + 0.006, centre.z - originZ + insetZ];
    };
    for (const [dashStart, dashEnd] of rampDividerDashes(ramp.step, ramp.step + 1, rampKindOf(ramp))) {
      const startPoint = dividerPoint(dashStart);
      const endPoint = dividerPoint(dashEnd);
      paint.quad(
        [startPoint[0] - acrossX, startPoint[1], startPoint[2] - acrossZ], [startPoint[0] + acrossX, startPoint[1], startPoint[2] + acrossZ],
        [endPoint[0] + acrossX, endPoint[1], endPoint[2] + acrossZ], [endPoint[0] - acrossX, endPoint[1], endPoint[2] - acrossZ],
      );
    }
    top.addTo(parts.group, this.palette.asphalt);
    walls.addTo(parts.group, this.palette.wall);
    parapets.addTo(parts.group, this.palette.deckSide);
    paint.addTo(parts.group, this.palette.whitePaint);

    if (ramp.step === RAMP_BLOCKS - 1) this.decorateRampFoot(parts, ramp, originX, originZ);
  }

  /** A crosswalk where the ramp meets the street, and on off-ramps a stop line and a signal. */
  private decorateRampFoot(parts: PartBuilder, ramp: RampPlacement, originX: number, originZ: number): void {
    const alongX = ramp.axis === 'x';
    const pointAt = (distance: number, offset: number): [number, number] => {
      const centre = rampPoint(ramp, distance);
      return [centre.x - originX + (alongX ? 0 : offset), centre.z - originZ + (alongX ? offset : 0)];
    };
    const paint = this.palette.whitePaint;
    const crosswalkWidth = rampWidth(RAMP_BLOCKS, rampKindOf(ramp)) - 0.1;
    for (let offset = -crosswalkWidth / 2 + 0.05; offset <= crosswalkWidth / 2 - 0.04; offset += 0.14) {
      const [stripeX, stripeZ] = pointAt(RAMP_BLOCKS + 0.065, offset);
      if (alongX) parts.box(paint, 0.2, 0.004, 0.08, stripeX, stripeZ, 0.012);
      else parts.box(paint, 0.08, 0.004, 0.2, stripeX, stripeZ, 0.012);
    }
    if (!isOffRamp(ramp)) return;

    const [stopX, stopZ] = pointAt(RAMP_BLOCKS - 0.12, 0);
    if (alongX) parts.box(paint, 0.04, 0.004, crosswalkWidth, stopX, stopZ, 0.02);
    else parts.box(paint, crosswalkWidth, 0.004, 0.04, stopX, stopZ, 0.02);

    const rampLens = alongX ? this.materials.signalAlongX : this.materials.signalAlongZ;
    const footWidth = rampWidth(RAMP_BLOCKS, rampKindOf(ramp));
    const outward = ramp.side;
    const addHead = (headX: number, headY: number, headZ: number, lens: THREE.Material, facesAlongX: boolean, facing: number) => {
      parts.box(this.palette.signalHousing, 0.08, 0.22, 0.08, headX, headZ, headY - 0.11);
      parts.sphere(lens, facesAlongX ? 0.03 : 0.055, 0.055, facesAlongX ? 0.055 : 0.03,
        headX + (facesAlongX ? facing * 0.045 : 0), headY, headZ + (facesAlongX ? 0 : facing * 0.045));
    };

    // Nothing stands on the road: the ramp hugs the deck, so an arm fixed to the deck's edge, just
    // under its slab, reaches out over both lanes and a head hangs over each. (The street's own
    // signals hang under the deck too: see RoadDecorator.)
    const armBase = DECK_HEIGHT - 0.14 - 0.037;
    const armFrom = -(footWidth / 2 + 0.05);
    const armTo = footWidth / 4 + 0.08;
    const [armX, armZ] = pointAt(RAMP_BLOCKS - 0.25, outward * (armFrom + armTo) / 2);
    const armLength = armTo - armFrom;
    if (alongX) parts.box(this.materials.pole, 0.032, 0.032, armLength, armX, armZ, armBase);
    else parts.box(this.materials.pole, armLength, 0.032, 0.032, armX, armZ, armBase);
    const headY = SIGNAL_ARM_HEIGHT - 0.02;
    const headTop = headY + 0.11;
    for (const laneOffset of [-footWidth / 4, footWidth / 4]) {
      const [headX, headZ] = pointAt(RAMP_BLOCKS - 0.25, outward * laneOffset);
      parts.box(this.materials.pole, 0.024, armBase - headTop, 0.024, headX, headZ, headTop);
      addHead(headX, headY, headZ, rampLens, alongX, -ramp.direction);
    }
  }
}
