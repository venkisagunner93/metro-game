/* Draws planned freeways: any stretch of a built route (the world renderer asks for one stretch per
   chunk), its exits, and an amber band on the ground for the stretches still to be built. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { CityMap } from '../../model/map/city-map';
import {
  FREEWAY_HALF_WIDTH,
  exitRampDistance,
  exitRampOffset,
  type FreewayExit,
  type FreewayPlan,
  type DeckPiece,
  type FreewayRoute,
  type RouteFrame,
} from '../../model/freeways/freeway-network';
import { indexAtPoint } from '../../model/map/grid';
import { DECK_HEIGHT, RAMP_DIVIDER, rampDividerDashes, rampHeight, rampWidth } from '../../model/freeways/ramp-geometry';
import { createFreewayPalette, type FreewayPalette } from './elevated-decorator';
import { disposeOwnGeometry, LampPoolMaker, markOwnsGeometry, SurfaceBuilder, type Point3 } from './geometry-helpers';
import type { MaterialLibrary, SharedGeometries } from '../scene/world-scene';

/** Half the deck width once an exit has taken the outer lane. */
const NARROWED_HALF_WIDTH = 1.0;
const SIGNAL_ARM_HEIGHT = 0.94;
const LAMP_EVERY_SAMPLES = 8;

/** The surfaces of one route, collected before they become meshes. */
interface RouteSurfaces {
  top: SurfaceBuilder;
  walls: SurfaceBuilder;
  parapets: SurfaceBuilder;
  barriers: SurfaceBuilder;
  paint: SurfaceBuilder;
  undersides: SurfaceBuilder;
}

export class FreewayRenderer {
  private readonly palette: FreewayPalette;
  private readonly lampPools: LampPoolMaker;
  private planOverlay: THREE.Group | null = null;
  private readonly overlayBand = new THREE.MeshBasicMaterial({ color: 0xf5b83d, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
  private readonly overlayDash = new THREE.MeshBasicMaterial({ color: 0xfff4d6, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });

  constructor(
    private readonly scene: THREE.Scene,
    private readonly map: CityMap,
    private readonly materials: MaterialLibrary,
    private readonly geometries: SharedGeometries,
  ) {
    this.palette = createFreewayPalette(materials);
    this.lampPools = new LampPoolMaker(materials);
  }

  /**
   * The route's geometry from sample `fromSample` up to `toSample`, plus the given exits, as a group in
   * world space (not added to the scene). Ranges that meet share no geometry: a deck piece belongs to
   * the range its start lies in. Deck pieces are passed in so a caller building many ranges computes
   * them once per route change. Returns null when there is nothing to draw.
   */
  buildRange(route: FreewayRoute, fromSample: number, toSample: number, pieces: readonly DeckPiece[], exits: readonly FreewayExit[]): THREE.Group | null {
    const from = Math.max(0, fromSample);
    const to = Math.min(route.builtSamples, toSample);
    if (route.builtSamples < 1 || (from >= to && !exits.length)) return null;
    const group = new THREE.Group();
    const surfaces: RouteSurfaces = {
      top: new SurfaceBuilder(), walls: new SurfaceBuilder(), parapets: new SurfaceBuilder(),
      barriers: new SurfaceBuilder(), paint: new SurfaceBuilder(), undersides: new SurfaceBuilder(),
    };
    if (from < to) this.buildDeck(group, route, surfaces, from, to, pieces);
    for (const exit of exits) this.buildExitRamp(group, route, exit, surfaces);
    // Close the ends where the built stretch stops.
    for (const sampleNumber of [0, route.builtSamples]) {
      const inRange = sampleNumber >= from && (sampleNumber < to || (sampleNumber === to && to === route.builtSamples));
      if (!inRange || from >= to) continue;
      const frame = route.frame(sampleNumber);
      surfaces.walls.quad(at(frame, FREEWAY_HALF_WIDTH, 0), at(frame, -FREEWAY_HALF_WIDTH, 0), at(frame, -FREEWAY_HALF_WIDTH, DECK_HEIGHT + 0.1), at(frame, FREEWAY_HALF_WIDTH, DECK_HEIGHT + 0.1));
    }
    surfaces.top.addTo(group, this.palette.asphalt);
    surfaces.walls.addTo(group, this.palette.wall);
    surfaces.parapets.addTo(group, this.palette.deckSide);
    surfaces.barriers.addTo(group, this.palette.barrier);
    surfaces.paint.addTo(group, this.palette.whitePaint);
    surfaces.undersides.addTo(group, this.palette.deckSide);
    return group;
  }

  /** Where the built deck is open over streets and where it stands on a wall. */
  deckPiecesOf(route: FreewayRoute): DeckPiece[] {
    return route.deckPieces((frame) => this.isOverStreet(frame));
  }

  /** Whether the deck crosses a street here: it then stands on piers, open underneath. */
  private isOverStreet(frame: RouteFrame): boolean {
    return [0, -1.2, 1.2].some((offset) => {
      const index = indexAtPoint(frame.column + frame.normalColumn * offset, frame.row + frame.normalRow * offset);
      return index >= 0 && this.map.tile(index).isRoad;
    });
  }

  private buildDeck(group: THREE.Group, route: FreewayRoute, surfaces: RouteSurfaces, from: number, to: number, pieces: readonly DeckPiece[]): void {
    const halfWidthAt = (sampleNumber: number, side: number) => (route.isLaneDropped(sampleNumber, side) ? NARROWED_HALF_WIDTH : FREEWAY_HALF_WIDTH);

    // Structure follows the deck pieces, so walls start and stop exactly at a street's edge.
    let previous: { overStreet: boolean; sampleNumber: number } | null = null;
    for (const piece of pieces) {
      // Pieces before the range still matter: the first piece inside may need a cross wall.
      if (piece.from >= to) break;
      const inRange = piece.from >= from;
      const near = route.frameAt(piece.from);
      const far = route.frameAt(piece.to);
      const sampleNumber = Math.min(Math.floor(piece.from), route.builtSamples - 1);
      const wallBase = piece.overStreet ? DECK_HEIGHT - 0.14 : 0;

      // Where the deck changes between solid wall and open span, close it off with a cross wall.
      if (inRange && previous && piece.overStreet !== previous.overStreet) {
        const earlier = previous.sampleNumber;
        const plus = Math.min(halfWidthAt(sampleNumber, 1), halfWidthAt(earlier, 1));
        const minus = Math.min(halfWidthAt(sampleNumber, -1), halfWidthAt(earlier, -1));
        surfaces.walls.quad(at(near, plus, 0), at(near, -minus, 0), at(near, -minus, DECK_HEIGHT - 0.14), at(near, plus, DECK_HEIGHT - 0.14));
      }
      previous = { overStreet: piece.overStreet, sampleNumber };
      if (!inRange) continue;

      for (const side of [1, -1]) this.buildDeckSideStructure(route, sampleNumber, near, far, side, wallBase, surfaces);
      if (piece.overStreet) {
        const plusEdge = halfWidthAt(sampleNumber, 1);
        const minusEdge = -halfWidthAt(sampleNumber, -1);
        surfaces.undersides.quad(at(near, plusEdge, DECK_HEIGHT - 0.14), at(near, minusEdge, DECK_HEIGHT - 0.14), at(far, minusEdge, DECK_HEIGHT - 0.14), at(far, plusEdge, DECK_HEIGHT - 0.14));
      }
    }

    // Markings, the barrier top and lamps keep their regular half-block rhythm.
    for (let sampleNumber = Math.floor(from); sampleNumber < Math.min(route.builtSamples, Math.ceil(to)); sampleNumber++) {
      const near = route.frame(sampleNumber);
      const far = route.frame(sampleNumber + 1);
      for (const side of [1, -1]) this.buildDeckSideMarkings(route, sampleNumber, near, far, side, surfaces);
      surfaces.barriers.quad(at(near, 0.05, DECK_HEIGHT + 0.14), at(near, -0.05, DECK_HEIGHT + 0.14), at(far, -0.05, DECK_HEIGHT + 0.14), at(far, 0.05, DECK_HEIGHT + 0.14));
      if (sampleNumber % LAMP_EVERY_SAMPLES === LAMP_EVERY_SAMPLES / 2) this.addBarrierLamp(group, near);
    }
  }

  /** One side of a deck piece: surface, outer wall, parapet or open edge, barrier face. */
  private buildDeckSideStructure(route: FreewayRoute, sampleNumber: number, near: RouteFrame, far: RouteFrame, side: number, wallBase: number, surfaces: RouteSurfaces): void {
    const dropped = route.isLaneDropped(sampleNumber, side);
    const edgeOpen = dropped && route.isDropEdgeOpen(sampleNumber, side);
    const halfWidth = dropped ? NARROWED_HALF_WIDTH : FREEWAY_HALF_WIDTH;
    const edge = side * halfWidth;
    const insideParapet = side * (halfWidth - 0.06);
    const lineCentre = side * (halfWidth - 0.03);

    surfaces.top.quad(at(near, 0, DECK_HEIGHT), at(near, edge, DECK_HEIGHT), at(far, edge, DECK_HEIGHT), at(far, 0, DECK_HEIGHT));
    const wallTop = DECK_HEIGHT + (edgeOpen ? 0 : 0.1);
    surfaces.walls.quad(at(near, edge, wallBase), at(near, edge, wallTop), at(far, edge, wallTop), at(far, edge, wallBase));
    if (edgeOpen) {
      // While the exit lane is still alongside, the edge is a painted line, not a parapet.
      surfaces.paint.quad(at(near, lineCentre - 0.015, DECK_HEIGHT + 0.006), at(near, lineCentre + 0.015, DECK_HEIGHT + 0.006), at(far, lineCentre + 0.015, DECK_HEIGHT + 0.006), at(far, lineCentre - 0.015, DECK_HEIGHT + 0.006));
    } else {
      surfaces.parapets.quad(at(near, insideParapet, DECK_HEIGHT), at(near, insideParapet, DECK_HEIGHT + 0.1), at(far, insideParapet, DECK_HEIGHT + 0.1), at(far, insideParapet, DECK_HEIGHT));
      surfaces.parapets.quad(at(near, insideParapet, DECK_HEIGHT + 0.1), at(near, edge, DECK_HEIGHT + 0.1), at(far, edge, DECK_HEIGHT + 0.1), at(far, insideParapet, DECK_HEIGHT + 0.1));
    }
    surfaces.barriers.quad(at(near, side * 0.05, DECK_HEIGHT), at(near, side * 0.05, DECK_HEIGHT + 0.14), at(far, side * 0.05, DECK_HEIGHT + 0.14), at(far, side * 0.05, DECK_HEIGHT));
  }

  /** Short dashes between lanes, twice a block; a solid line along the outer edge. */
  private buildDeckSideMarkings(route: FreewayRoute, sampleNumber: number, near: RouteFrame, far: RouteFrame, side: number, surfaces: RouteSurfaces): void {
    const dropped = route.isLaneDropped(sampleNumber, side);
    const dashStart = interpolate(near, far, 0.26);
    const dashEnd = interpolate(near, far, 0.74);
    for (const laneLine of dropped ? [0.5] : [0.5, 1.0]) {
      const offset = side * laneLine;
      surfaces.paint.quad(at(dashStart, offset - 0.0175, DECK_HEIGHT + 0.006), at(dashStart, offset + 0.0175, DECK_HEIGHT + 0.006), at(dashEnd, offset + 0.0175, DECK_HEIGHT + 0.006), at(dashEnd, offset - 0.0175, DECK_HEIGHT + 0.006));
    }
    if (!dropped) {
      const offset = side * 1.44;
      surfaces.paint.quad(at(near, offset - 0.015, DECK_HEIGHT + 0.006), at(near, offset + 0.015, DECK_HEIGHT + 0.006), at(far, offset + 0.015, DECK_HEIGHT + 0.006), at(far, offset - 0.015, DECK_HEIGHT + 0.006));
    }
  }

  private addBarrierLamp(group: THREE.Group, frame: RouteFrame): void {
    const [poleX, , poleZ] = at(frame, 0, 0);
    const pole = new THREE.Mesh(this.geometries.box, this.materials.pole);
    pole.scale.set(0.04, 0.6, 0.04);
    pole.position.set(poleX, DECK_HEIGHT + 0.44, poleZ);
    group.add(pole);
    for (const side of [1, -1]) {
      const [headX, , headZ] = at(frame, side * 0.3, 0);
      const head = new THREE.Mesh(this.geometries.sphere, this.materials.lampHead);
      head.scale.set(0.12, 0.06, 0.12);
      head.position.set(headX, DECK_HEIGHT + 0.7, headZ);
      group.add(head);
      const [poolX, , poolZ] = at(frame, side * 0.9, 0);
      this.lampPools.add(group, poolX, poolZ, 0.7, DECK_HEIGHT + 0.014);
    }
  }

  private buildExitRamp(group: THREE.Group, route: FreewayRoute, exit: FreewayExit, surfaces: RouteSurfaces): void {
    const step = exit.endSample > exit.farSample ? 1 : -1;
    /** A point across the ramp: side -1 is its inner edge, +1 its outer edge. */
    const edgePoint = (frame: RouteFrame, distance: number, edge: number, height: number) =>
      at(frame, exitRampOffset(exit, distance) + edge * exit.side * rampWidth(distance, exit.kind) / 2, height);
    const parapetInside = (frame: RouteFrame, distance: number, height: number) =>
      at(frame, exitRampOffset(exit, distance) + exit.side * (rampWidth(distance, exit.kind) / 2 - 0.06), height);

    for (let sampleNumber = exit.farSample; sampleNumber !== exit.endSample; sampleNumber += step) {
      const near = route.frame(sampleNumber);
      // The last stretch stops at the street's edge, not at the next half-block sample.
      const far = sampleNumber + step === exit.endSample ? route.frameAt(exit.footPosition) : route.frame(sampleNumber + step);
      const nearDistance = exitRampDistance(exit, sampleNumber);
      const farDistance = exitRampDistance(exit, sampleNumber + step);
      const nearHeight = Math.max(rampHeight(nearDistance), 0.014);
      const farHeight = Math.max(rampHeight(farDistance), 0.014);
      const nearParapet = 0.1 * Math.min(1, nearHeight / 0.25);
      const farParapet = 0.1 * Math.min(1, farHeight / 0.25);

      surfaces.top.quad(edgePoint(near, nearDistance, -1, nearHeight), edgePoint(near, nearDistance, 1, nearHeight), edgePoint(far, farDistance, 1, farHeight), edgePoint(far, farDistance, -1, farHeight));
      surfaces.walls.quad(edgePoint(near, nearDistance, 1, 0), edgePoint(near, nearDistance, 1, nearHeight + nearParapet), edgePoint(far, farDistance, 1, farHeight + farParapet), edgePoint(far, farDistance, 1, 0));
      surfaces.walls.quad(edgePoint(near, nearDistance, -1, 0), edgePoint(far, farDistance, -1, 0), edgePoint(far, farDistance, -1, farHeight), edgePoint(near, nearDistance, -1, nearHeight));
      if (nearParapet > 0.005 || farParapet > 0.005) {
        surfaces.parapets.quad(parapetInside(near, nearDistance, nearHeight), parapetInside(near, nearDistance, nearHeight + nearParapet), parapetInside(far, farDistance, farHeight + farParapet), parapetInside(far, farDistance, farHeight));
        surfaces.parapets.quad(parapetInside(near, nearDistance, nearHeight + nearParapet), edgePoint(near, nearDistance, 1, nearHeight + nearParapet), edgePoint(far, farDistance, 1, farHeight + farParapet), parapetInside(far, farDistance, farHeight + farParapet));
      }
    }
    this.buildExitDivider(route, exit, step, surfaces);
    this.buildExitFoot(group, route, exit, step);
  }

  /** The dashed line between an exit's two lanes, by the same rule as the starting freeway's ramps. */
  private buildExitDivider(route: FreewayRoute, exit: FreewayExit, step: number, surfaces: RouteSurfaces): void {
    // Distance d along the ramp sits at sample farSample + step × 2d; the ramp ends at its foot.
    const footDistance = Math.abs(exit.footPosition - exit.farSample) / 2;
    const pointAt = (distance: number, across: number) => {
      const frame = route.frameAt(exit.farSample + step * 2 * distance);
      const height = Math.max(rampHeight(distance), 0.014) + 0.006;
      return at(frame, exitRampOffset(exit, distance) - exit.side * RAMP_DIVIDER.insetTowardsFreeway + across, height);
    };
    const halfWidth = RAMP_DIVIDER.halfWidth;
    for (const [dashStart, dashEnd] of rampDividerDashes(0, footDistance, exit.kind)) {
      surfaces.paint.quad(pointAt(dashStart, -halfWidth), pointAt(dashStart, halfWidth), pointAt(dashEnd, halfWidth), pointAt(dashEnd, -halfWidth));
    }
  }

  /** Crosswalk at the foot; off-ramps also get a stop line and a signal. */
  private buildExitFoot(group: THREE.Group, route: FreewayRoute, exit: FreewayExit, step: number): void {
    const endFrame = route.frameAt(exit.footPosition);
    const distance = exitRampDistance(exit, exit.endSample);
    const centreOffset = exitRampOffset(exit, distance);
    const footWidth = rampWidth(distance, exit.kind);
    const travelX = endFrame.tangentColumn * step;
    const travelZ = endFrame.tangentRow * step;
    const outwardX = endFrame.normalColumn * exit.side;
    const outwardZ = endFrame.normalRow * exit.side;
    const footX = endFrame.column + endFrame.normalColumn * centreOffset - HALF_GRID;
    const footZ = endFrame.row + endFrame.normalRow * centreOffset - HALF_GRID;
    const heading = Math.atan2(-travelZ, travelX);

    const flatMark = (length: number, width: number, x: number, z: number, height: number) => {
      const mark = new THREE.Mesh(this.geometries.box, this.palette.whitePaint);
      mark.scale.set(length, 0.004, width);
      mark.position.set(x, height, z);
      mark.rotation.y = heading;
      group.add(mark);
    };
    for (let offset = -footWidth / 2 + 0.07; offset <= footWidth / 2 - 0.05; offset += 0.14) flatMark(0.2, 0.08, footX + outwardX * offset, footZ + outwardZ * offset, 0.024);
    if (exit.kind !== 'off') return;

    flatMark(0.04, footWidth - 0.06, footX - travelX * 0.2, footZ - travelZ * 0.2, 0.026);
    const rampLens = exit.signalAxis === 'x' ? this.materials.signalAlongX : this.materials.signalAlongZ;
    // Nothing stands on the road: the ramp hugs the deck, so an arm fixed to the deck's edge, just
    // under its slab, reaches out over both lanes and a head hangs over each.
    const armBaseX = footX - travelX * 0.3;
    const armBaseZ = footZ - travelZ * 0.3;
    const armHeight = DECK_HEIGHT - 0.14 - 0.021;
    const armFrom = -(footWidth / 2 + 0.05);
    const armTo = footWidth / 4 + 0.08;
    const armLength = armTo - armFrom;
    const arm = new THREE.Mesh(this.geometries.box, this.materials.pole);
    arm.scale.set(0.032, 0.032, armLength);
    arm.position.set(armBaseX + outwardX * (armFrom + armTo) / 2, armHeight, armBaseZ + outwardZ * (armFrom + armTo) / 2);
    arm.rotation.y = heading;
    group.add(arm);
    const headTop = SIGNAL_ARM_HEIGHT - 0.13 + 0.11;
    for (const laneOffset of [-footWidth / 4, footWidth / 4]) {
      const rod = new THREE.Mesh(this.geometries.box, this.materials.pole);
      const rodLength = armHeight - headTop;
      rod.scale.set(0.024, rodLength, 0.024);
      rod.position.set(armBaseX + outwardX * laneOffset, headTop + rodLength / 2, armBaseZ + outwardZ * laneOffset);
      group.add(rod);
    }

    /** A signal head facing one way: housing plus a lens on the face towards its traffic. */
    const addHead = (x: number, y: number, z: number, lens: THREE.Material, faceX: number, faceZ: number) => {
      const head = new THREE.Group();
      head.position.set(x, y, z);
      head.rotation.y = Math.atan2(-faceZ, faceX);
      const housing = new THREE.Mesh(this.geometries.box, this.palette.signalHousing);
      housing.scale.set(0.08, 0.22, 0.08);
      head.add(housing);
      const lensMesh = new THREE.Mesh(this.geometries.sphere, lens);
      lensMesh.scale.set(0.03, 0.055, 0.055);
      lensMesh.position.set(0.045, 0.05, 0);
      head.add(lensMesh);
      group.add(head);
    };
    for (const laneOffset of [-footWidth / 4, footWidth / 4]) {
      addHead(footX - travelX * 0.3 + outwardX * laneOffset, SIGNAL_ARM_HEIGHT - 0.13, footZ - travelZ * 0.3 + outwardZ * laneOffset, rampLens, -travelX, -travelZ);
    }
  }

  /** Amber bands on the ground for each plan's unbuilt stretch, with a dashed centre line. */
  showPlans(plans: readonly FreewayPlan[], routeFor: (planId: number) => FreewayRoute | undefined): void {
    if (this.planOverlay) {
      this.scene.remove(this.planOverlay);
      disposeOwnGeometry(this.planOverlay);
    }
    const overlay = new THREE.Group();
    for (const plan of plans) {
      const route = routeFor(plan.id);
      const remaining = route && route.builtSamples > 0 ? route.samples.slice(route.builtSamples) : plan.points;
      const points = remaining.map(([column, row]) => [column - HALF_GRID, row - HALF_GRID] as const);
      this.addOverlayStrip(overlay, points, 3, 0.05, this.overlayBand, false);
      this.addOverlayStrip(overlay, points, 0.12, 0.06, this.overlayDash, true);
    }
    this.scene.add(overlay);
    this.planOverlay = overlay;
  }

  private addOverlayStrip(overlay: THREE.Group, points: readonly (readonly [number, number])[], width: number, height: number, material: THREE.Material, dashed: boolean): void {
    const inside = ([x, z]: readonly [number, number]) => x >= -HALF_GRID && x <= HALF_GRID && z >= -HALF_GRID && z <= HALF_GRID;
    const positions: number[] = [];
    for (let pointNumber = 1; pointNumber < points.length; pointNumber++) {
      const from = points[pointNumber - 1] as readonly [number, number];
      const to = points[pointNumber] as readonly [number, number];
      if (!inside(from) || !inside(to) || (dashed && pointNumber % 2 === 1)) continue;
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const acrossX = -(to[1] - from[1]) / length * width / 2;
      const acrossZ = (to[0] - from[0]) / length * width / 2;
      positions.push(
        from[0] + acrossX, height, from[1] + acrossZ, from[0] - acrossX, height, from[1] - acrossZ, to[0] - acrossX, height, to[1] - acrossZ,
        from[0] + acrossX, height, from[1] + acrossZ, to[0] - acrossX, height, to[1] - acrossZ, to[0] + acrossX, height, to[1] + acrossZ,
      );
    }
    if (!positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const strip = new THREE.Mesh(geometry, material);
    markOwnsGeometry(strip);
    strip.renderOrder = 3;
    overlay.add(strip);
  }
}

/** World point `offset` blocks to the left of the route at a frame, at a height. */
function at(frame: Pick<RouteFrame, 'column' | 'row' | 'normalColumn' | 'normalRow'>, offset: number, height: number): Point3 {
  return [frame.column + frame.normalColumn * offset - HALF_GRID, height, frame.row + frame.normalRow * offset - HALF_GRID];
}

/** A frame part-way between two samples. */
function interpolate(from: RouteFrame, to: RouteFrame, amount: number): Pick<RouteFrame, 'column' | 'row' | 'normalColumn' | 'normalRow'> {
  return {
    column: from.column + (to.column - from.column) * amount,
    row: from.row + (to.row - from.row) * amount,
    normalColumn: from.normalColumn + (to.normalColumn - from.normalColumn) * amount,
    normalRow: from.normalRow + (to.normalRow - from.normalRow) * amount,
  };
}
