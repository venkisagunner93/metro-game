/* The route being sketched in the freeway planner. Points snap to the block grid, each stretch
   runs at a multiple of 45°, and corners become arcs of a fixed radius. */

import { GRID_SIZE } from '../../config';

export type PlannerPoint = readonly [number, number];

/** Large roads by block, for checking crossings: none, along x, along z, or a junction of large roads. */
/** What large road, if any, is at a block. A function, so no whole-map array is ever built. */
export type LargeRoadLookup = (column: number, row: number) => LargeRoadKind;
export type LargeRoadKind = 'none' | 'alongX' | 'alongZ' | 'junction';

/** Corners are rounded to this radius in blocks. */
export const CORNER_RADIUS = 7;
/** An exit needs this many straight samples each side of the road it serves. */
const EXIT_CLEARANCE_SAMPLES = 14 + 8;
const EXIT_LENGTH_SAMPLES = 14;

/** Where a finished path crosses a large road, and whether an exit fits there. */
export interface ExitMark {
  column: number;
  row: number;
  fits: boolean;
}

/** Why the next point can't go here: '' when it can, 'same' when it's the point already placed. */
export type PlacementProblem = string;

export class FreewayDraft {
  private placedPoints: [number, number][] = [];

  constructor(private readonly largeRoads: LargeRoadLookup | null) {}

  get points(): readonly PlannerPoint[] {
    return this.placedPoints;
  }

  get isEmpty(): boolean {
    return this.placedPoints.length === 0;
  }

  get canFinish(): boolean {
    return this.placedPoints.length >= 2;
  }

  private get lastPoint(): PlannerPoint | undefined {
    return this.placedPoints[this.placedPoints.length - 1];
  }

  /**
   * Where a click at `cursor` would place the next point: the first point snaps to the nearest
   * grid corner; later ones go a whole number of steps from the last point at 0°, 45° or 90°.
   */
  snap(cursor: PlannerPoint): [number, number] {
    const last = this.lastPoint;
    if (!last) return [Math.round(cursor[0]), Math.round(cursor[1])];
    const deltaColumn = cursor[0] - last[0];
    const deltaRow = cursor[1] - last[1];
    if (Math.hypot(deltaColumn, deltaRow) < 0.5) return [last[0], last[1]];
    const angle = Math.round(Math.atan2(deltaRow, deltaColumn) / (Math.PI / 4)) * (Math.PI / 4);
    const stepColumn = Math.round(Math.cos(angle));
    const stepRow = Math.round(Math.sin(angle));
    const steps = Math.max(1, Math.round((deltaColumn * stepColumn + deltaRow * stepRow) / (stepColumn * stepColumn + stepRow * stepRow)));
    return [
      Math.max(0, Math.min(GRID_SIZE, last[0] + stepColumn * steps)),
      Math.max(0, Math.min(GRID_SIZE, last[1] + stepRow * steps)),
    ];
  }

  /** Why `candidate` can't be the next point ('' when it can). */
  problemWith(candidate: PlannerPoint): PlacementProblem {
    const points = this.placedPoints;
    const last = this.lastPoint;
    if (!last) return '';
    if (candidate[0] === last[0] && candidate[1] === last[1]) return 'same';

    const beforeLast = points[points.length - 2];
    if (beforeLast) {
      const { turnAngle, tangentLength } = cornerAt(beforeLast, last, candidate);
      if (turnAngle > Math.PI / 2 + 0.01) return 'Turns sharper than 90° are not allowed.';
      const twoBack = points[points.length - 3];
      const previousCornerLength = twoBack ? cornerAt(twoBack, beforeLast, last).tangentLength : 0;
      const lastStretch = Math.hypot(last[0] - beforeLast[0], last[1] - beforeLast[1]);
      if (lastStretch < previousCornerLength + tangentLength - 0.01) return 'The last stretch is too short for this turn. Make it longer first.';
    }
    return this.problemCrossingLargeRoads(last, candidate);
  }

  private problemCrossingLargeRoads(from: PlannerPoint, to: PlannerPoint): PlacementProblem {
    if (!this.largeRoads) return '';
    const directionColumn = Math.sign(to[0] - from[0]);
    const directionRow = Math.sign(to[1] - from[1]);
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    for (let distance = 0; distance <= length; distance += 0.25) {
      const column = Math.floor(from[0] + (to[0] - from[0]) * distance / length);
      const row = Math.floor(from[1] + (to[1] - from[1]) * distance / length);
      if (column < 0 || row < 0 || column >= GRID_SIZE || row >= GRID_SIZE) continue;
      const kind = this.largeRoads(column, row);
      if (kind === 'junction') return 'Cross boulevards between junctions, not through one.';
      if ((kind === 'alongX' && directionColumn !== 0) || (kind === 'alongZ' && directionRow !== 0)) return 'Cross boulevards straight on, at 90°.';
    }
    return '';
  }

  /** Add the point a click at `cursor` asks for; returns false if it isn't allowed. */
  addPointNear(cursor: PlannerPoint): boolean {
    if (this.isEmpty) {
      this.placedPoints.push([Math.round(cursor[0]), Math.round(cursor[1])]);
      return true;
    }
    const candidate = this.snap(cursor);
    if (this.problemWith(candidate)) return false;
    this.placedPoints.push(candidate);
    return true;
  }

  undo(): void {
    this.placedPoints.pop();
  }

  clear(): void {
    this.placedPoints = [];
  }

  /** The drawn path with each corner replaced by a smooth arc. */
  smoothedPath(): [number, number][] {
    return smoothCorners(this.placedPoints);
  }

  /** Where the path crosses large roads, and whether an exit fits at each (the city's own rule). */
  exitMarks(path: readonly PlannerPoint[]): ExitMark[] {
    if (!this.largeRoads || path.length < 2) return [];
    return findExitMarks(path, this.largeRoads);
  }
}

/** The turn angle at `corner`, and how far back along each stretch the arc starts. */
export function cornerAt(before: PlannerPoint, corner: PlannerPoint, after: PlannerPoint, radius = CORNER_RADIUS): { turnAngle: number; tangentLength: number } {
  const inColumn = corner[0] - before[0];
  const inRow = corner[1] - before[1];
  const outColumn = after[0] - corner[0];
  const outRow = after[1] - corner[1];
  const cosine = Math.max(-1, Math.min(1, (inColumn * outColumn + inRow * outRow) / (Math.hypot(inColumn, inRow) * Math.hypot(outColumn, outRow))));
  const turnAngle = Math.acos(cosine);
  return { turnAngle, tangentLength: radius * Math.tan(turnAngle / 2) };
}

/** Replace each interior corner with a 12-segment quadratic arc of about `radius` blocks. */
export function smoothCorners(points: readonly PlannerPoint[], radius = CORNER_RADIUS): [number, number][] {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return [];
  if (points.length < 2) return [[first[0], first[1]]];
  const path: [number, number][] = [[first[0], first[1]]];
  for (let pointNumber = 1; pointNumber < points.length - 1; pointNumber++) {
    const before = points[pointNumber - 1] as PlannerPoint;
    const corner = points[pointNumber] as PlannerPoint;
    const after = points[pointNumber + 1] as PlannerPoint;
    const { turnAngle, tangentLength } = cornerAt(before, corner, after, radius);
    if (turnAngle < 1e-3) { path.push([corner[0], corner[1]]); continue; }
    const inLength = Math.hypot(corner[0] - before[0], corner[1] - before[1]);
    const outLength = Math.hypot(after[0] - corner[0], after[1] - corner[1]);
    const reach = Math.min(tangentLength, inLength / 2, outLength / 2);
    const arcStart: PlannerPoint = [corner[0] - (corner[0] - before[0]) / inLength * reach, corner[1] - (corner[1] - before[1]) / inLength * reach];
    const arcEnd: PlannerPoint = [corner[0] + (after[0] - corner[0]) / outLength * reach, corner[1] + (after[1] - corner[1]) / outLength * reach];
    for (let segment = 0; segment <= 12; segment++) {
      const progress = segment / 12;
      const startWeight = (1 - progress) * (1 - progress);
      const cornerWeight = 2 * (1 - progress) * progress;
      const endWeight = progress * progress;
      path.push([
        startWeight * arcStart[0] + cornerWeight * corner[0] + endWeight * arcEnd[0],
        startWeight * arcStart[1] + cornerWeight * corner[1] + endWeight * arcEnd[1],
      ]);
    }
  }
  path.push([last[0], last[1]]);
  return path;
}

/** Large-road crossings along a path, each marked with whether an exit fits there. */
export function findExitMarks(path: readonly PlannerPoint[], largeRoads: LargeRoadLookup): ExitMark[] {
  const samples = resampleEveryHalfBlock(path);
  const lastSample = samples.length - 1;
  const directionAt = (sampleNumber: number): [number, number] => {
    const before = samples[Math.max(0, sampleNumber - 1)] as [number, number];
    const after = samples[Math.min(lastSample, sampleNumber + 1)] as [number, number];
    const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    return [(after[0] - before[0]) / length, (after[1] - before[1]) / length];
  };
  const kindAt = (sampleNumber: number): LargeRoadKind => {
    const sample = samples[sampleNumber] as [number, number];
    const column = Math.floor(sample[0]);
    const row = Math.floor(sample[1]);
    return column >= 0 && row >= 0 && column < GRID_SIZE && row < GRID_SIZE ? largeRoads(column, row) : 'none';
  };
  const crossesAlong = (sampleNumber: number) => { const kind = kindAt(sampleNumber); return kind === 'alongX' || kind === 'alongZ'; };

  const marks: ExitMark[] = [];
  let previousCrossingEnd = -1e9;
  for (let sampleNumber = 0; sampleNumber <= lastSample; sampleNumber++) {
    if (!crossesAlong(sampleNumber)) continue;
    const crossingStart = sampleNumber;
    while (sampleNumber + 1 <= lastSample && crossesAlong(sampleNumber + 1)) sampleNumber++;
    const crossingEnd = sampleNumber;
    const middle = samples[(crossingStart + crossingEnd) >> 1] as [number, number];
    let fits = crossingStart - EXIT_CLEARANCE_SAMPLES >= 0 && crossingEnd + EXIT_CLEARANCE_SAMPLES <= lastSample
      && crossingStart - previousCrossingEnd >= 2 * EXIT_LENGTH_SAMPLES + 6;
    if (fits) {
      const startDirection = directionAt(crossingStart);
      for (let probe = crossingStart - EXIT_CLEARANCE_SAMPLES; probe <= crossingEnd + EXIT_CLEARANCE_SAMPLES; probe++) {
        const direction = directionAt(probe);
        if (Math.abs(direction[0] - startDirection[0]) + Math.abs(direction[1] - startDirection[1]) > 0.02) { fits = false; break; }
      }
    }
    if (fits) previousCrossingEnd = crossingEnd;
    marks.push({ column: middle[0], row: middle[1], fits });
  }
  return marks;
}

function resampleEveryHalfBlock(path: readonly PlannerPoint[]): [number, number][] {
  const first = path[0];
  if (!first) return [];
  const samples: [number, number][] = [[first[0], first[1]]];
  let carried = 0;
  for (let pointNumber = 1; pointNumber < path.length; pointNumber++) {
    const from = path[pointNumber - 1] as PlannerPoint;
    const to = path[pointNumber] as PlannerPoint;
    const segmentLength = Math.hypot(to[0] - from[0], to[1] - from[1]);
    let position = 0;
    while (segmentLength > 0 && carried + (segmentLength - position) >= 0.5) {
      position += 0.5 - carried;
      samples.push([from[0] + (to[0] - from[0]) * position / segmentLength, from[1] + (to[1] - from[1]) * position / segmentLength]);
      carried = 0;
    }
    carried += segmentLength - position;
  }
  return samples;
}
