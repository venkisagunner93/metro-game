/* The large-world benchmark: builds about 200,000 buildings and a freeway network across the whole
   region, then flies the camera over it on a fixed path, measuring every frame. The result is shown
   on the page and left in window.benchmarkResult for automated runs.

   Address options: ?seconds=N shortens or lengthens the flight (default 32). */

import '../styles/benchmark.css';
import * as THREE from 'three';
import { GRID_SIZE } from '../config';
import { CityModel } from '../model/city/city-model';
import { SeededRandom } from '../model/shared/random';
import { CityRenderer } from '../render/city-renderer';
import { SkyCycle } from '../render/scene/sky-cycle';
import { createWorldScene } from '../render/scene/world-scene';
import { requireElement } from '../ui/dom-helpers';
import { buildBenchmarkWorld, type BenchmarkWorldSummary } from '../benchmark/benchmark-world';
import { FrameStats, type FrameSummary } from '../benchmark/frame-stats';

export interface BenchmarkResult {
  world: BenchmarkWorldSummary;
  /** Seconds from start until the first frame was ready (world built, nearby chunks drawn). */
  startupSeconds: number;
  /** Chunk builds finished during the flight, and still queued at its end. */
  chunkBuilds: { near: number; mid: number; queuedAtEnd: number };
  frames: FrameSummary;
  memory: {
    /** JavaScript heap in use (Chrome only; 0 elsewhere). */
    jsHeapMegabytes: number;
    /** Vertex data held for drawing. */
    geometryMegabytes: number;
    /** Block storage for every stored chunk. */
    blockMegabytes: number;
  };
  /** The targets: 60 fps, under 300 draw calls, under 500 MB, no frame's own work longer than one frame. */
  budgets: { fps: boolean; drawCalls: boolean; memory: boolean; noStalls: boolean };
}

declare global {
  interface Window {
    benchmarkResult?: BenchmarkResult;
  }
}

/** A point on the flight: where the camera looks, how far back it is, and from which side. */
interface Waypoint {
  seconds: number;
  x: number;
  z: number;
  distance: number;
  /** Radians around the vertical axis. */
  heading: number;
}

/** Over the city, east across the towns, up high to the north, back down and west. As fractions of the flight. */
const FLIGHT: readonly Omit<Waypoint, 'seconds'>[] = [
  { x: 0, z: 0, distance: 41, heading: 0.75 },
  { x: 40, z: 0, distance: 45, heading: 1.0 },
  { x: 650, z: 0, distance: 60, heading: 1.2 },
  { x: 650, z: -420, distance: 280, heading: 1.6 },
  { x: 300, z: -420, distance: 50, heading: 2.2 },
  { x: -300, z: -420, distance: 55, heading: 2.6 },
];

const DEFAULT_FLIGHT_SECONDS = 32;
const WARM_UP_SECONDS = 1;
const MEGABYTE = 1024 * 1024;

function waypointAt(seconds: number, totalSeconds: number): Omit<Waypoint, 'seconds'> {
  const position = Math.max(0, Math.min(1, seconds / totalSeconds)) * (FLIGHT.length - 1);
  const index = Math.min(FLIGHT.length - 2, Math.floor(position));
  const from = FLIGHT[index] ?? FLIGHT[0];
  const to = FLIGHT[index + 1] ?? from;
  if (!from || !to) throw new Error('the flight has waypoints');
  // Ease in and out of each leg so the camera doesn't jolt at waypoints.
  const linear = position - index;
  const eased = linear * linear * (3 - 2 * linear);
  const mix = (first: number, second: number) => first + (second - first) * eased;
  return { x: mix(from.x, to.x), z: mix(from.z, to.z), distance: mix(from.distance, to.distance), heading: mix(from.heading, to.heading) };
}

/** Bytes of vertex data in the scene, each geometry counted once. */
function geometryBytes(scene: THREE.Scene): number {
  const seen = new Set<THREE.BufferGeometry>();
  let bytes = 0;
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = (object as THREE.Mesh).geometry;
    if (seen.has(geometry)) return;
    seen.add(geometry);
    for (const attribute of Object.values(geometry.attributes)) bytes += (attribute as THREE.BufferAttribute).array.byteLength;
    if (object instanceof THREE.InstancedMesh) bytes += (object as THREE.InstancedMesh).instanceMatrix.array.byteLength;
  });
  return bytes;
}

/** Heap in use; garbage is collected first when the browser allows it (Chrome with --js-flags=--expose-gc). */
function jsHeapBytes(): number {
  (window as Window & { gc?: () => void }).gc?.();
  return (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
}

function describe(result: BenchmarkResult): string {
  const { world, frames, memory, budgets } = result;
  const mark = (passed: boolean) => (passed ? 'pass' : 'MISS');
  return [
    'Large-world benchmark',
    `world      ${String(world.lots)} buildings in ${String(world.towns)} towns, ${String(world.freeways)} freeways, ${String(world.chunks)} chunks (built in ${(world.milliseconds / 1000).toFixed(1)} s)`,
    `start-up   ${result.startupSeconds.toFixed(1)} s to the first frame`,
    `chunks     ${String(result.chunkBuilds.near)} near and ${String(result.chunkBuilds.mid)} mid builds in flight; ${String(result.chunkBuilds.queuedAtEnd)} queued at the end`,
    `frames     ${String(frames.frames)}: ${frames.averageFps.toFixed(1)} fps average, p95 ${frames.p95FrameMilliseconds.toFixed(1)} ms, longest ${frames.longestFrameMilliseconds.toFixed(1)} ms`,
    `own work   longest ${frames.longestWorkMilliseconds.toFixed(1)} ms; ${String(frames.framesOverBudget)} frames over 16.7 ms; drawing longest ${frames.longestRenderMilliseconds.toFixed(1)} ms`,
    `draw calls ${frames.averageDrawCalls.toFixed(0)} average, ${String(frames.maxDrawCalls)} most; ${String(frames.maxTriangles)} triangles most`,
    `memory     ${memory.jsHeapMegabytes.toFixed(0)} MB heap, ${memory.geometryMegabytes.toFixed(0)} MB geometry, ${memory.blockMegabytes.toFixed(0)} MB blocks`,
    '',
    `60 fps ${mark(budgets.fps)} · <300 draw calls ${mark(budgets.drawCalls)} · <500 MB ${mark(budgets.memory)} · no stalls ${mark(budgets.noStalls)}`,
  ].join('\n');
}

async function runBenchmark(): Promise<void> {
  const report = requireElement('benchmark-report', HTMLElement);
  const canvas = requireElement('benchmark-canvas', HTMLCanvasElement);
  const flightSeconds = Number(new URLSearchParams(window.location.search).get('seconds')) || DEFAULT_FLIGHT_SECONDS;
  // Let the "Building…" message paint before the long build.
  await new Promise((resolve) => requestAnimationFrame(resolve));

  const started = performance.now();
  const world = createWorldScene(canvas);
  world.resizeToFit(window.innerWidth, window.innerHeight);
  const random = new SeededRandom(2026);
  const model = new CityModel(random);
  const worldSummary = buildBenchmarkWorld(model, new SeededRandom(7));
  const renderer = new CityRenderer(world, model, random, false);
  const sky = new SkyCycle(world, document.body, false);
  sky.mode = 'day';
  renderer.sync();
  renderer.syncTraffic(70);
  const startupSeconds = (performance.now() - started) / 1000;
  report.textContent = `Flying for ${String(flightSeconds)} s…`;

  const landedBeforeFlight = { ...renderer.chunks.buildsLanded };
  const stats = new FrameStats();
  const { camera, controls } = world;
  let flightStart: number | null = null;
  let previousFrame = performance.now();

  await new Promise<void>((finished) => {
    const frame = (now: number) => {
      flightStart ??= now;
      const seconds = (now - flightStart) / 1000;
      const workStart = performance.now();

      const waypoint = waypointAt(seconds - WARM_UP_SECONDS, flightSeconds);
      controls.target.set(waypoint.x, 0, waypoint.z);
      const height = waypoint.distance * 0.63;
      const across = Math.sqrt(waypoint.distance ** 2 - height ** 2);
      camera.position.set(waypoint.x + Math.sin(waypoint.heading) * across, height, waypoint.z + Math.cos(waypoint.heading) * across);
      const secondsElapsed = Math.min(0.05, (now - previousFrame) / 1000);
      sky.update(secondsElapsed, true);
      renderer.sync();
      renderer.update(secondsElapsed, 1);
      const renderStart = performance.now();
      world.render();
      const renderMilliseconds = performance.now() - renderStart;

      const workMilliseconds = renderStart - workStart;
      if (seconds > WARM_UP_SECONDS) {
        const { calls, triangles } = world.renderer.info.render;
        stats.record({ frameMilliseconds: now - previousFrame, workMilliseconds, renderMilliseconds, drawCalls: calls, triangles });
      }
      previousFrame = now;
      if (seconds < WARM_UP_SECONDS + flightSeconds) requestAnimationFrame(frame);
      else finished();
    };
    requestAnimationFrame(frame);
  });

  const frames = stats.summary();
  const memory = {
    jsHeapMegabytes: jsHeapBytes() / MEGABYTE,
    geometryMegabytes: geometryBytes(world.scene) / MEGABYTE,
    blockMegabytes: model.map.blockBytes / MEGABYTE,
  };
  const result: BenchmarkResult = {
    world: worldSummary,
    startupSeconds,
    chunkBuilds: {
      near: renderer.chunks.buildsLanded.near - landedBeforeFlight.near,
      mid: renderer.chunks.buildsLanded.mid - landedBeforeFlight.mid,
      queuedAtEnd: renderer.chunks.pendingBuilds,
    },
    frames,
    memory,
    budgets: {
      fps: frames.averageFps >= 58,
      drawCalls: frames.maxDrawCalls < 300,
      memory: memory.jsHeapMegabytes + memory.geometryMegabytes < 500,
      noStalls: frames.longestWorkMilliseconds <= 1000 / 60,
    },
  };
  window.benchmarkResult = result;
  report.textContent = describe(result);
  console.info(`Benchmark on a ${String(GRID_SIZE)}-block map`, result);
}

runBenchmark().catch((error: unknown) => {
  console.error(error);
  const report = document.getElementById('benchmark-report');
  if (report) report.textContent = `The benchmark stopped: ${error instanceof Error ? error.message : String(error)}`;
});
