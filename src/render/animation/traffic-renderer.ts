/* Cars: street traffic driving the road network block to block, and freeway traffic
   running along planned routes, taking exits and joining from on-ramps.

   Cars only exist in the near ring around the camera (the chunks drawn in full detail). A car that
   drives out of it is put back on a random road inside; elsewhere traffic is just a flow number
   (see model/roads/traffic-flow.ts). All cars are drawn by a CarFleet, one instanced mesh per colour. */

import * as THREE from 'three';
import { HALF_GRID } from '../../config';
import type { CityModel } from '../../model/city/city-model';
import { carsForArea, trafficFlowOf } from '../../model/roads/traffic-flow';
import type { FreewayExit, FreewayRoute } from '../../model/freeways/freeway-network';
import { columnOf, indexAtPoint, rowOf, worldX, worldZ, type Axis } from '../../model/map/grid';
import { pickOne, type RandomSource } from '../../model/shared/random';
import { DECK_HEIGHT, RAMP_BLOCKS, RAMP_LANE_WIDTH, isOffRamp, rampKindOf, rampPoint, rampWidth } from '../../model/freeways/ramp-geometry';
import { ELEVATED_NODE_OFFSET, RoadNetwork, isElevatedNode, tileIndexOfNode } from '../../model/roads/road-network';
import { ROAD_TIERS } from '../../model/roads/road-tiers';
import { CarFleet, type FleetCar } from './car-fleet';
import type { MaterialLibrary, SharedGeometries } from '../scene/world-scene';

/** Cars stop here, part-way into a block, when its light is red. */
const STOP_LINE_PROGRESS = 0.4;
/** How long a car stands at a stop sign before going on. */
const STOP_SIGN_WAIT_SECONDS = 0.7;
/** Street cars keep this far right of a block's centre line. */
const KEEP_RIGHT = 0.17;

interface StreetCar extends FleetCar {
  /** Graph node the car left. */
  from: number;
  /** Graph node it's heading to. */
  to: number;
  /** 0 → 1 between the two. */
  progress: number;
  speed: number;
  /** On a two-lane ramp: which lane, -1 or +1. */
  rampLane: number;
  /** Seconds (at normal speed) still to wait at a stop sign; 0 when moving. */
  stopWait: number;
  /** Already stopped at this block's stop sign: go on once the wait is over. */
  stoppedHere: boolean;
}

interface FreewayCar extends FleetCar {
  route: FreewayRoute;
  mode: 'main' | 'ramp';
  /** On the main deck: position in samples, direction ±1, lane 0–2 (2 is the exit lane). */
  position: number;
  direction: number;
  lane: number;
  speed: number;
  /** On a ramp: which exit, its path, and progress 0 → 1. */
  exit: FreewayExit | null;
  path: readonly { x: number; y: number; z: number }[];
  rampProgress: number;
}

/** How much faster everything moves at each game speed (paused cars stand still). */
function speedMultiplier(gameSpeed: number): number {
  return gameSpeed ? 1 + gameSpeed * 0.4 : 0;
}

export class TrafficRenderer {
  private readonly streetCars: StreetCar[] = [];
  private readonly freewayCars: FreewayCar[] = [];
  /** Per route, its built samples inside the near ring. */
  private nearSamplesByRoute = new Map<FreewayRoute, number[]>();
  private readonly fleet: CarFleet;
  /** Chunks in the near ring: the only place cars drive. */
  private nearChunks = new Set<number>();
  /** Road nodes in the near ring where a car can start; rebuilt when the ring moves or roads change. */
  private startingNodes: number[] | null = null;
  /** Street cars the whole city would have (from its population); the near ring gets its share. */
  private cityCars = 0;

  constructor(
    scene: THREE.Scene,
    private readonly model: CityModel,
    materials: MaterialLibrary,
    geometries: SharedGeometries,
    private readonly random: RandomSource,
  ) {
    this.fleet = new CarFleet(scene, geometries.box, materials.carBodies);
  }

  private newStreetCar(node: number, paint: number, speed: number): StreetCar {
    return { body: CarFleet.newBody(), paint, visible: true, from: node, to: node, progress: 1, speed, rampLane: 0, stopWait: 0, stoppedHere: false };
  }

  /** The near ring moved: cars outside it go, and its share of the city's cars is recomputed. */
  setNearChunks(chunkKeys: readonly number[]): void {
    const next = new Set(chunkKeys);
    if (next.size === this.nearChunks.size && [...next].every((key) => this.nearChunks.has(key))) return;
    this.nearChunks = next;
    this.startingNodes = null;
    this.syncStreetCars(this.cityCars);
    this.syncFreewayCars();
  }

  /** Roads were drawn or removed: starting points are found again when next needed. */
  roadsChanged(): void {
    this.startingNodes = null;
  }

  private isNearNode(node: number): boolean {
    return this.nearChunks.has(this.model.map.chunkKeyOf(tileIndexOfNode(node)));
  }

  private nearStartingNodes(): number[] {
    if (this.startingNodes) return this.startingNodes;
    const roads = this.model.roads;
    const map = this.model.map;
    const nodes: number[] = [];
    for (const chunkKey of this.nearChunks) {
      const chunkColumn = chunkKey % map.chunksPerSide;
      const chunkRow = Math.floor(chunkKey / map.chunksPerSide);
      if (!map.chunkAt(chunkColumn, chunkRow)) continue;
      for (const index of map.indicesInChunk(chunkColumn, chunkRow)) {
        const tile = map.tile(index);
        if (tile.isRoad && roads.neighbours(index).length) nodes.push(index);
        if (tile.elevated && roads.neighbours(index + ELEVATED_NODE_OFFSET).length) nodes.push(index + ELEVATED_NODE_OFFSET);
      }
    }
    this.startingNodes = nodes;
    return nodes;
  }

  /* ---------- street traffic ---------- */

  /**
   * The city's population calls for `cityCars` street cars. The near ring gets its share, by
   * traffic flow; cars are added on random roads inside it or taken away to match.
   */
  syncStreetCars(cityCars: number): void {
    this.cityCars = cityCars;
    const map = this.model.map;
    let nearFlow = 0;
    for (const chunkKey of this.nearChunks) nearFlow += trafficFlowOf(map.chunkTotals(chunkKey));
    const target = carsForArea(cityCars, nearFlow, trafficFlowOf(map.totals));
    this.streetCars.length = Math.min(this.streetCars.length, target);
    const startingNodes = this.nearStartingNodes();
    if (!startingNodes.length) {
      this.streetCars.length = 0;
      return;
    }
    while (this.streetCars.length < target) {
      this.streetCars.push(this.newStreetCar(pickOne(this.random, startingNodes), this.streetCars.length, 0.9 + this.random.next() * 0.8));
    }
  }

  /** Remove every car, e.g. before a new city. */
  clear(): void {
    this.streetCars.length = 0;
    this.freewayCars.length = 0;
    this.startingNodes = null;
    this.fleet.draw([]);
  }

  /** Whether the light at `to` (or at a ramp's foot) holds traffic coming from `from`. */
  private isRedLight(from: number, to: number): boolean {
    const map = this.model.map;
    const signals = this.model.signals;
    if (isElevatedNode(from)) {
      const ramp = map.tile(tileIndexOfNode(from)).ramp;
      return !!ramp && isOffRamp(ramp) && ramp.step === RAMP_BLOCKS - 1 && to === ramp.footIndex && !signals.isGreen(ramp.axis);
    }
    if (isElevatedNode(to)) return false;
    const fromTile = map.tile(from);
    const toTile = map.tile(to);
    if (!toTile.hasSignals || fromTile.hasSignals) return false;
    // Coming off a road off the grid, a car takes the phase across the grid road it meets.
    const fromGrid = !!fromTile.roadAxes.x || !!fromTile.roadAxes.z;
    const travelAxis: Axis = !fromGrid ? (toTile.roadAxes.x ? 'z' : 'x') : Math.abs(to - from) === 1 ? 'x' : 'z';
    return !signals.isGreen(travelAxis);
  }

  private moveStreetCars(secondsElapsed: number, gameSpeed: number): void {
    const map = this.model.map;
    const roads = this.model.roads;
    for (const car of this.streetCars) {
      if (car.stopWait > 0) {
        // Standing at a stop sign.
        car.stopWait -= secondsElapsed * speedMultiplier(gameSpeed);
        this.placeStreetCar(car);
        continue;
      }
      const progressBefore = car.progress;
      const toTile = map.tile(tileIndexOfNode(car.to));
      const roadSpeed = isElevatedNode(car.to) ? 2 : ROAD_TIERS[toTile.mainRoadTier ?? 'small'].speedFactor;
      car.progress += secondsElapsed * car.speed * speedMultiplier(gameSpeed) * roadSpeed;
      if (progressBefore <= STOP_LINE_PROGRESS && car.progress > STOP_LINE_PROGRESS) {
        if (this.isRedLight(car.from, car.to)) {
          car.progress = STOP_LINE_PROGRESS;
        } else if (!car.stoppedHere && roads.stopsBefore(car.from, car.to)) {
          car.progress = STOP_LINE_PROGRESS;
          car.stopWait = STOP_SIGN_WAIT_SECONDS;
          car.stoppedHere = true;
        }
      }

      if (car.progress >= 1) {
        if (!roads.isDrivable(car.to) || !this.isNearNode(car.to)) {
          // The road went away under the car, or it left the near ring: put it back on a road inside.
          const startingNodes = this.nearStartingNodes();
          if (!startingNodes.length) continue;
          car.from = car.to = pickOne(this.random, startingNodes);
        }
        const options = roads.neighbours(car.to);
        const forward = options.filter((node) => node !== car.from);
        const choices = forward.length ? forward : options;
        if (!choices.length) continue;
        car.from = car.to;
        car.to = pickOne(this.random, choices);
        car.progress = 0;
        car.stoppedHere = false;
      }
      this.placeStreetCar(car);
    }
  }

  private placeStreetCar(car: StreetCar): void {
    const map = this.model.map;
    const fromIndex = tileIndexOfNode(car.from);
    const toIndex = tileIndexOfNode(car.to);
    const fromTile = map.tile(fromIndex);
    const toTile = map.tile(toIndex);
    const ramp = (isElevatedNode(car.from) ? fromTile.ramp : null) ?? (isElevatedNode(car.to) ? toTile.ramp : null);

    if (ramp) {
      // On a ramp the car follows the ramp's curve and slope, in one of its lanes.
      const along = (index: number) => (ramp.axis === 'x' ? columnOf(index) : rowOf(index));
      const position = along(fromIndex) + (along(toIndex) - along(fromIndex)) * car.progress;
      const distance = (position - (ramp.startAlong - 0.5 * ramp.direction)) * ramp.direction;
      const here = rampPoint(ramp, distance);
      const travelSign = Math.sign(along(toIndex) - along(fromIndex)) || 1;
      const ahead = rampPoint(ramp, distance + 0.05 * travelSign * ramp.direction);
      const length = Math.hypot(ahead.x - here.x, ahead.z - here.z) || 1;
      const headingX = (ahead.x - here.x) / length;
      const headingZ = (ahead.z - here.z) / length;
      if (car.rampLane === 0) car.rampLane = this.random.next() < 0.5 ? -1 : 1;
      const laneShift = car.rampLane * (rampWidth(Math.max(0, Math.min(RAMP_BLOCKS, distance)), rampKindOf(ramp)) - RAMP_LANE_WIDTH) / 2;
      car.body.position.set(here.x - headingZ * laneShift, here.y + 0.06, here.z + headingX * laneShift);
      car.body.rotation.y = Math.atan2(-headingZ, headingX);
      return;
    }

    const startX = worldX(fromIndex);
    const startZ = worldZ(fromIndex);
    const deltaX = worldX(toIndex) - startX;
    const deltaZ = worldZ(toIndex) - startZ;
    const startHeight = RoadNetwork.nodeHeight(car.from, fromTile);
    const endHeight = RoadNetwork.nodeHeight(car.to, toTile);
    // On a narrowed deck lane the car shifts in towards the barrier.
    const deckShift = (node: number): [number, number] => {
      if (!isElevatedNode(node)) return [0, 0];
      const deck = map.tile(tileIndexOfNode(node)).deck;
      if (!deck || deck.droppedForExit === null || deck.lane === 1) return [0, 0];
      const shift = deck.lane === 0 ? 0.25 : -0.25;
      return deck.axis === 'x' ? [0, shift] : [shift, 0];
    };
    const [fromShiftX, fromShiftZ] = deckShift(car.from);
    const [toShiftX, toShiftZ] = deckShift(car.to);
    const keepRight = fromShiftX || fromShiftZ || toShiftX || toShiftZ ? 0 : KEEP_RIGHT;
    car.body.position.set(
      startX + deltaX * car.progress - deltaZ * keepRight + fromShiftX + (toShiftX - fromShiftX) * car.progress,
      0.06 + startHeight + (endHeight - startHeight) * car.progress,
      startZ + deltaZ * car.progress + deltaX * keepRight + fromShiftZ + (toShiftZ - fromShiftZ) * car.progress,
    );
    car.body.rotation.y = Math.atan2(-deltaZ, deltaX);
  }

  /* ---------- freeway traffic ---------- */

  /** Built samples of a route that lie in the near ring. */
  private nearSamplesOf(route: FreewayRoute): number[] {
    const samples: number[] = [];
    for (let sampleNumber = 0; sampleNumber < route.builtSamples; sampleNumber++) {
      const frame = route.frame(sampleNumber);
      const index = indexAtPoint(frame.column, frame.row);
      if (index >= 0 && this.nearChunks.has(this.model.map.chunkKeyOf(index))) samples.push(sampleNumber);
    }
    return samples;
  }

  /**
   * One car per 8 built samples of each route inside the near ring (up to 24 a route); new cars, and
   * cars on a stretch that's gone, are re-seeded somewhere in the ring.
   */
  syncFreewayCars(): void {
    const wanted: { route: FreewayRoute; nearSamples: number[] }[] = [];
    this.nearSamplesByRoute = new Map();
    for (const route of this.model.freeways.allRoutes) {
      const nearSamples = this.nearSamplesOf(route);
      this.nearSamplesByRoute.set(route, nearSamples);
      const carCount = Math.min(24, Math.floor(nearSamples.length / 8));
      for (let carNumber = 0; carNumber < carCount; carNumber++) wanted.push({ route, nearSamples });
    }
    this.freewayCars.length = Math.min(this.freewayCars.length, wanted.length);
    wanted.forEach(({ route, nearSamples }, carNumber) => {
      let car = this.freewayCars[carNumber];
      if (!car) {
        car = { body: CarFleet.newBody(), paint: carNumber, visible: true, route, mode: 'main', position: 0, direction: 1, lane: 0, speed: 1, exit: null, path: [], rampProgress: 0 };
        this.freewayCars[carNumber] = car;
        car.position = Number.NaN;
      }
      if (car.route !== route || !(car.position <= route.builtSamples)) {
        Object.assign(car, {
          route, mode: 'main', exit: null, path: [],
          position: pickOne(this.random, nearSamples) + this.random.next(),
          direction: this.random.next() < 0.5 ? 1 : -1,
          lane: Math.floor(this.random.next() * 3),
          speed: 0.8 + this.random.next() * 0.6,
        });
      }
    });
  }

  private moveFreewayCars(secondsElapsed: number, gameSpeed: number): void {
    for (const car of this.freewayCars) {
      const built = car.route.builtSamples;
      car.visible = built >= 1;
      if (built < 1) continue;
      const distance = secondsElapsed * car.speed * speedMultiplier(gameSpeed) * 2;
      if (car.mode === 'main') this.keepInNearRing(car);
      if (car.mode === 'ramp') this.moveAlongRamp(car, distance);
      else this.moveAlongDeck(car, distance);
    }
  }

  /** A car that drove out of the near ring reappears on a random near stretch of its route. */
  private keepInNearRing(car: FreewayCar): void {
    const nearSamples = this.nearSamplesByRoute.get(car.route);
    if (!nearSamples?.length) return;
    const frame = car.route.frame(Math.floor(car.position));
    const index = indexAtPoint(frame.column, frame.row);
    if (index >= 0 && this.nearChunks.has(this.model.map.chunkKeyOf(index))) return;
    car.position = pickOne(this.random, nearSamples) + this.random.next() * 0.5;
  }

  private moveAlongRamp(car: FreewayCar, distance: number): void {
    const exit = car.exit;
    if (!exit) { car.mode = 'main'; return; }
    const path = car.path;
    const waitingAtRed = exit.kind === 'off' && path === exit.path && car.rampProgress >= 0.9 && !this.model.signals.isGreen(exit.signalAxis);
    if (!waitingAtRed) car.rampProgress += distance / Math.max(1, path.length - 1) * 2;
    if (exit.kind === 'off' && path === exit.path && car.rampProgress > 0.9 && !this.model.signals.isGreen(exit.signalAxis)) car.rampProgress = Math.min(car.rampProgress, 0.93);

    const position = Math.min(path.length - 1.001, car.rampProgress * (path.length - 1));
    const segment = Math.floor(position);
    const blend = position - segment;
    const from = path[segment];
    const to = path[segment + 1];
    if (from && to) {
      car.body.position.set(from.x + (to.x - from.x) * blend, from.y + (to.y - from.y) * blend, from.z + (to.z - from.z) * blend);
      car.body.rotation.y = Math.atan2(-(to.z - from.z), to.x - from.x);
    }
    if (car.rampProgress < 1) return;

    if (exit.kind === 'off') {
      // Down at the street: this car carries on in the city's traffic, and another joins the freeway from an on-ramp.
      if (exit.footIndex >= 0 && this.model.map.tile(exit.footIndex).isRoad && this.isNearNode(exit.footIndex)) {
        this.streetCars.push(this.newStreetCar(exit.footIndex, car.paint, car.speed));
      }
      const onRamps = car.route.exits.filter((candidate) => candidate.kind === 'on' && candidate.path.length > 1);
      if (onRamps.length) {
        const onRamp = pickOne(this.random, onRamps);
        Object.assign(car, { exit: onRamp, path: onRamp.path.slice().reverse(), rampProgress: 0 });
      } else {
        Object.assign(car, { mode: 'main', exit: null, position: this.random.next() * car.route.builtSamples, lane: 1 });
      }
    } else {
      Object.assign(car, { mode: 'main', position: exit.farSample, lane: 2, direction: exit.side, exit: null });
    }
  }

  private moveAlongDeck(car: FreewayCar, distance: number): void {
    const route = car.route;
    const built = route.builtSamples;
    const positionBefore = car.position;
    car.position += distance * 2 * car.direction;
    if (car.position >= built) { car.position = built; car.direction = -1; }
    if (car.position <= 0) { car.position = 0; car.direction = 1; }

    for (const exit of route.exits) {
      if (exit.side !== car.direction || exit.path.length < 2) continue;
      const passedTheRamp = (positionBefore - exit.farSample) * (car.position - exit.farSample) <= 0 && positionBefore !== car.position;
      if (exit.kind === 'off' && car.lane === 2 && passedTheRamp && this.random.next() < 0.6) {
        Object.assign(car, { mode: 'ramp', exit, path: exit.path, rampProgress: 0 });
        return;
      }
      // The exit lane ends where its ramp leaves: cars still in it merge left.
      const inDroppedStretch = car.position >= exit.dropFrom && car.position <= exit.dropTo;
      if (car.lane === 2 && car.position * car.direction > Math.min(exit.dropFrom, exit.dropTo) * car.direction - 1 && inDroppedStretch) car.lane = 1;
    }

    const sampleNumber = Math.min(built - 1, Math.floor(car.position));
    const blend = car.position - sampleNumber;
    const here = route.frame(sampleNumber);
    const next = route.frame(sampleNumber + 1);
    const column = here.column + (next.column - here.column) * blend;
    const row = here.row + (next.row - here.row) * blend;
    const normalColumn = here.normalColumn + (next.normalColumn - here.normalColumn) * blend;
    const normalRow = here.normalRow + (next.normalRow - here.normalRow) * blend;
    const offset = car.direction * (0.25 + 0.5 * car.lane);
    car.body.position.set(column + normalColumn * offset - HALF_GRID, DECK_HEIGHT + 0.06, row + normalRow * offset - HALF_GRID);
    car.body.rotation.y = Math.atan2(-here.tangentRow * car.direction, here.tangentColumn * car.direction);
  }

  update(secondsElapsed: number, gameSpeed: number): void {
    this.moveStreetCars(secondsElapsed, gameSpeed);
    this.moveFreewayCars(secondsElapsed, gameSpeed);
    this.fleet.draw([...this.streetCars, ...this.freewayCars]);
  }

  /** Street and freeway cars currently driving. */
  get carCount(): number {
    return this.streetCars.length + this.freewayCars.length;
  }
}
