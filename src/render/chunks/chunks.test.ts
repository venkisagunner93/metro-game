import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { MaterialLibrary } from '../scene/world-scene';
import { farChunkColor } from './far-layer';
import { AGING_PER_RUN, FrameBudgetScheduler, type BuildSteps } from './frame-budget-scheduler';
import { chunkDistance, chunksAround, desiredLevel, fogFor, radiiFor } from './ring-planner';
import { SurfaceMaterials, TriangleSoup } from './triangle-soup';
import { clipToZoneEdge } from './chunk-builders';

describe('ring planner', () => {
  const radii = { near: 1, mid: 4, far: 10 };

  it('draws chunks finer the closer they are, and nothing past the far ring', () => {
    expect(desiredLevel(0, null, radii)).toBe('near');
    expect(desiredLevel(1, null, radii)).toBe('near');
    expect(desiredLevel(2, null, radii)).toBe('mid');
    expect(desiredLevel(10, null, radii)).toBe('far');
    expect(desiredLevel(11, null, radii)).toBeNull();
  });

  it('holds a chunk at its level until it is a full chunk past the ring edge', () => {
    expect(desiredLevel(2, 'near', radii)).toBe('near');
    expect(desiredLevel(3, 'near', radii)).toBe('mid');
    expect(desiredLevel(11, 'far', radii)).toBe('far');
    expect(desiredLevel(12, 'far', radii)).toBeNull();
    // Getting finer happens at once.
    expect(desiredLevel(1, 'mid', radii)).toBe('near');
  });

  it('pushes fog and the far ring out as the camera pulls back', () => {
    expect(fogFor(300).far).toBeGreaterThan(fogFor(30).far);
    expect(radiiFor(300, 32).far).toBeGreaterThan(radiiFor(30, 32).far);
    expect(radiiFor(30, 32).mid).toBeLessThan(radiiFor(30, 32).far);
  });

  it('lists chunks on the map nearest first', () => {
    const around = chunksAround({ chunkColumn: 0, chunkRow: 0 }, 2, 80);
    expect(around).toHaveLength(9);
    expect(around[0]).toMatchObject({ chunkColumn: 0, chunkRow: 0, distance: 0 });
    expect(around.every((chunk, position) => position === 0 || chunk.distance >= (around[position - 1]?.distance ?? 0))).toBe(true);
    expect(chunkDistance({ chunkColumn: 1, chunkRow: 5 }, { chunkColumn: 4, chunkRow: 3 })).toBe(3);
  });

  it('keeps the draw-call budget at the widest view: near and mid chunks stay under 150', () => {
    const widest = radiiFor(300, 32);
    const detailed = (2 * widest.mid + 1) ** 2;
    expect(detailed).toBeLessThan(150);
  });
});

describe('FrameBudgetScheduler', () => {
  /** A job that logs each step; every step takes one millisecond on the test clock. */
  const clock = { time: 0 };
  function* counting(log: string[], name: string, steps: number): BuildSteps {
    for (let step = 0; step < steps; step++) {
      log.push(`${name}${String(step)}`);
      clock.time += 1;
      yield;
    }
  }

  it('runs the most urgent job first and stops when the budget is spent', () => {
    clock.time = 0;
    const scheduler = new FrameBudgetScheduler<string>(() => clock.time);
    const log: string[] = [];
    scheduler.schedule('far', 5, counting(log, 'far', 3));
    scheduler.schedule('near', 1, counting(log, 'near', 3));
    scheduler.run(2);
    expect(log).toEqual(['near0', 'near1']);
    expect(scheduler.pendingCount).toBe(2);
    scheduler.run(100);
    expect(log).toEqual(['near0', 'near1', 'near2', 'far0', 'far1', 'far2']);
    expect(scheduler.pendingCount).toBe(0);
  });

  it('lets a job that has waited long enough go ahead of newer, more urgent ones', () => {
    clock.time = 0;
    const scheduler = new FrameBudgetScheduler<string>(() => clock.time);
    const log: string[] = [];
    scheduler.schedule('patient', 3, counting(log, 'patient', 1));
    // Every frame a fresh urgent job arrives and takes the whole budget.
    for (let frame = 0; frame < 20 && !log.includes('patient0'); frame++) {
      scheduler.schedule(`urgent${String(frame)}`, 0, counting(log, `urgent${String(frame)}-`, 1));
      scheduler.run(1);
    }
    expect(log).toContain('patient0');
    // It waits about as many frames as its priority gap divided by the aging rate.
    expect(log.indexOf('patient0')).toBeLessThanOrEqual(3 / AGING_PER_RUN + 1);
  });

  it('always makes progress, and replaces a job scheduled again under the same key', () => {
    const scheduler = new FrameBudgetScheduler<string>(() => clock.time);
    const log: string[] = [];
    scheduler.schedule('chunk', 1, counting(log, 'old', 5));
    scheduler.run(0);
    expect(log).toEqual(['old0']);
    expect(scheduler.has('chunk')).toBe(true);
    scheduler.schedule('chunk', 1, counting(log, 'new', 1));
    scheduler.run(1000);
    expect(log).toEqual(['old0', 'new0']);
    scheduler.cancel('missing');
    expect(scheduler.has('chunk')).toBe(false);
  });
});

function testLibrary(): MaterialLibrary {
  const solid = (color: number, options: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, ...options });
  return {
    solid,
    litWindow: solid(0x2e3b4d),
    lampHead: solid(0xffffff),
    lampPool: new THREE.MeshBasicMaterial({ vertexColors: true }),
    pole: solid(0x3a3f47),
    signalAlongX: solid(0x00ff00),
    signalAlongZ: solid(0xff0000),
    carBodies: [],
  };
}

describe('TriangleSoup', () => {
  const library = testLibrary();
  const materials = new SurfaceMaterials(library);

  it('merges many meshes into one per surface class, with colours baked into the vertices', () => {
    const group = new THREE.Group();
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let count = 0; count < 50; count++) {
      const mesh = new THREE.Mesh(box, library.solid(0xff0000 + count));
      mesh.position.set(count, 0, 0);
      group.add(mesh);
    }
    group.add(new THREE.Mesh(box, library.litWindow));
    const soup = new TriangleSoup(materials);
    soup.addObject(group);
    expect(soup.triangleCount).toBe(51 * 12);
    const merged = soup.toGroup();
    expect(merged.children).toHaveLength(2);
    const matte = merged.children[0] as THREE.Mesh;
    expect(matte.material).toBe(materials.byClass.matte);
    expect(matte.geometry.getAttribute('color').getX(0)).toBeCloseTo(1);
  });

  it('places instances and child transforms in world space', () => {
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), library.solid(0x00ff00), 2);
    instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(10, 0, 0));
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-10, 0, 0));
    const parent = new THREE.Group();
    parent.position.set(0, 5, 0);
    parent.add(instanced);
    const soup = new TriangleSoup(materials);
    soup.addObject(parent);
    const geometry = (soup.toGroup().children[0] as THREE.Mesh).geometry;
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.x).toBeCloseTo(-10.5);
    expect(geometry.boundingBox?.max.x).toBeCloseTo(10.5);
    expect(geometry.boundingBox?.min.y).toBeCloseTo(4.5);
  });

  it('keeps runtime-changing materials (signals, windows) shared, and can flatten everything to one class', () => {
    const soup = new TriangleSoup(materials);
    soup.addObject(new THREE.Mesh(new THREE.BoxGeometry(), library.signalAlongX));
    soup.addBox('matte', new THREE.Color(0x888888), 0, 0, 0, 1, 1, 1);
    const materialsUsed: THREE.Material[] = [];
    soup.toGroup().traverse((child) => { if (child instanceof THREE.Mesh) materialsUsed.push(child.material as THREE.Material); });
    expect(materialsUsed).toContain(library.signalAlongX);
    expect(soup.toGroup({ onlyClass: 'matte' }).children).toHaveLength(1);
  });
});

describe('farChunkColor', () => {
  const empty = { homeLevels: 0, commercialLevels: 0, industrialLevels: 0, serviceBlocks: 0, roadBlocks: 0, zonedBlocks: 0 };

  it('shows nothing for open country', () => {
    expect(farChunkColor(empty)).toBeNull();
  });

  it('tints by what is built, more strongly the more is built', () => {
    const sparseHomes = farChunkColor({ ...empty, homeLevels: 50 });
    const denseHomes = farChunkColor({ ...empty, homeLevels: 2000 });
    const industry = farChunkColor({ ...empty, industrialLevels: 2000 });
    const openCountry = new THREE.Color(0x84ae6a);
    if (!sparseHomes || !denseHomes || !industry) throw new Error('built chunks have a colour');
    const distance = (color: THREE.Color) => Math.hypot(color.r - openCountry.r, color.g - openCountry.g, color.b - openCountry.b);
    expect(distance(denseHomes)).toBeGreaterThan(distance(sparseHomes));
    expect(industry.getHex()).not.toBe(denseHomes.getHex());
  });
});

describe('clipToZoneEdge', () => {
  it('keeps the part of a block on the zone\'s side of its edge', () => {
    const block: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0]];
    // An edge across the block's middle, the zone to the west of it.
    const half = clipToZoneEdge(block, { footColumn: 0, footRow: 0, awayColumn: 1, awayRow: 0, limit: 0.5 });
    expect(half).toEqual([[0, 0], [0, 1], [0.5, 1], [0.5, 0]]);
    // Wholly inside, wholly outside.
    expect(clipToZoneEdge(block, { footColumn: 0, footRow: 0, awayColumn: 1, awayRow: 0, limit: 2 })).toHaveLength(4);
    expect(clipToZoneEdge(block, { footColumn: 0, footRow: 0, awayColumn: 1, awayRow: 0, limit: -1 })).toHaveLength(0);
  });
});
