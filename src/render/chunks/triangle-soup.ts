/* Collects triangles from many small meshes into a few big ones. Each source material is mapped to
   a surface class; plain materials share one vertex-coloured material per class (their colour is
   baked into every vertex), and the few materials that change at runtime (lit windows, lamps,
   signals, lamp pools) keep their own. A whole chunk then draws in about nine calls. */

import * as THREE from 'three';
import type { MaterialLibrary } from '../scene/world-scene';

export type SurfaceClass =
  | 'matte' | 'matteDoubleSided' | 'glossy' | 'glossyDoubleSided'
  | 'litWindow' | 'lampHead' | 'signalAlongX' | 'signalAlongZ' | 'lampPool';

const ALL_CLASSES: readonly SurfaceClass[] = ['matte', 'matteDoubleSided', 'glossy', 'glossyDoubleSided', 'litWindow', 'lampHead', 'signalAlongX', 'signalAlongZ', 'lampPool'];

/** Classes whose meshes cast shadows. */
const SHADOW_CASTING = new Set<SurfaceClass>(['matte', 'matteDoubleSided', 'glossy', 'glossyDoubleSided']);

/** A float array that grows as values are pushed. */
class GrowableFloats {
  private data = new Float32Array(1024);
  length = 0;

  push3(first: number, second: number, third: number): void {
    if (this.length + 3 > this.data.length) {
      const larger = new Float32Array(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
    }
    this.data[this.length++] = first;
    this.data[this.length++] = second;
    this.data[this.length++] = third;
  }

  append(other: GrowableFloats): void {
    for (let position = 0; position < other.length; position += 3) {
      this.push3(other.data[position] ?? 0, other.data[position + 1] ?? 0, other.data[position + 2] ?? 0);
    }
  }

  /** The values, without copying: a view of the used part of the buffer. */
  toArray(): Float32Array {
    return this.length === this.data.length ? this.data : this.data.subarray(0, this.length);
  }
}

class SurfaceBuffers {
  readonly positions = new GrowableFloats();
  readonly normals = new GrowableFloats();
  readonly colors = new GrowableFloats();

  get triangleCount(): number {
    return this.positions.length / 9;
  }
}

/** The shared materials merged meshes draw with. */
export class SurfaceMaterials {
  readonly byClass: Readonly<Record<SurfaceClass, THREE.Material>>;

  constructor(private readonly library: MaterialLibrary) {
    const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02 });
    const glossy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.35 });
    this.byClass = {
      matte,
      matteDoubleSided: Object.assign(matte.clone(), { side: THREE.DoubleSide }),
      glossy,
      glossyDoubleSided: Object.assign(glossy.clone(), { side: THREE.DoubleSide }),
      litWindow: library.litWindow,
      lampHead: library.lampHead,
      signalAlongX: library.signalAlongX,
      signalAlongZ: library.signalAlongZ,
      lampPool: library.lampPool,
    };
  }

  /** The surface class for a source material. */
  classify(material: THREE.Material): SurfaceClass {
    const library = this.library;
    if (material === library.litWindow) return 'litWindow';
    if (material === library.lampHead) return 'lampHead';
    if (material === library.signalAlongX) return 'signalAlongX';
    if (material === library.signalAlongZ) return 'signalAlongZ';
    if (material === library.lampPool) return 'lampPool';
    const shiny = material instanceof THREE.MeshStandardMaterial && material.metalness > 0.1;
    const doubleSided = material.side === THREE.DoubleSide;
    if (shiny) return doubleSided ? 'glossyDoubleSided' : 'glossy';
    return doubleSided ? 'matteDoubleSided' : 'matte';
  }
}

const scratchNormalMatrix = new THREE.Matrix3();
const scratchInstanceMatrix = new THREE.Matrix4();
const scratchCombined = new THREE.Matrix4();
const scratchCorners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const scratchCornerNormals = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const scratchCornerColors: [number, number, number][] = [[1, 1, 1], [1, 1, 1], [1, 1, 1]];

/** Keeps triangles whose centre lies in a region (e.g. one chunk); return false to drop one. */
export type TriangleFilter = (centreX: number, centreZ: number) => boolean;

export class TriangleSoup {
  private readonly surfaces = new Map<SurfaceClass, SurfaceBuffers>();

  constructor(private readonly materials: SurfaceMaterials) {}

  private buffersFor(surface: SurfaceClass): SurfaceBuffers {
    let buffers = this.surfaces.get(surface);
    if (!buffers) {
      buffers = new SurfaceBuffers();
      this.surfaces.set(surface, buffers);
    }
    return buffers;
  }

  get triangleCount(): number {
    let count = 0;
    for (const buffers of this.surfaces.values()) count += buffers.triangleCount;
    return count;
  }

  get isEmpty(): boolean {
    return this.triangleCount === 0;
  }

  /** Every mesh in an object, in world space (call updateMatrixWorld first if it has moved). */
  addObject(object: THREE.Object3D, filter?: TriangleFilter): void {
    object.updateMatrixWorld(true);
    object.traverse((child) => {
      if (child instanceof THREE.InstancedMesh) {
        const instanced = child as THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;
        for (let instance = 0; instance < instanced.count; instance++) {
          instanced.getMatrixAt(instance, scratchInstanceMatrix);
          scratchCombined.multiplyMatrices(instanced.matrixWorld, scratchInstanceMatrix);
          this.addGeometry(instanced.geometry, instanced.material, scratchCombined, filter);
        }
      } else if (child instanceof THREE.Mesh) {
        const mesh = child as THREE.Mesh;
        if (!Array.isArray(mesh.material)) this.addGeometry(mesh.geometry, mesh.material, mesh.matrixWorld, filter);
      }
    });
  }

  /** One geometry, transformed, with its material's colour baked into each vertex. */
  addGeometry(geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4, filter?: TriangleFilter): void {
    const surface = this.materials.classify(material);
    const buffers = this.buffersFor(surface);
    const positions = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const vertexColors = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    const index = geometry.getIndex();
    const baseColor = (material as THREE.Material & { color?: THREE.Color }).color;
    const useVertexColors = surface === 'lampPool' && vertexColors !== undefined;
    scratchNormalMatrix.getNormalMatrix(matrix);
    const cornerCount = index ? index.count : positions.count;

    for (let first = 0; first + 2 < cornerCount; first += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const vertex = index ? index.getX(first + corner) : first + corner;
        (scratchCorners[corner] as THREE.Vector3).fromBufferAttribute(positions, vertex).applyMatrix4(matrix);
        const cornerNormal = scratchCornerNormals[corner] as THREE.Vector3;
        if (normals) cornerNormal.fromBufferAttribute(normals, vertex).applyMatrix3(scratchNormalMatrix).normalize();
        else cornerNormal.set(0, 1, 0);
        const cornerColor = scratchCornerColors[corner] as [number, number, number];
        if (useVertexColors) {
          cornerColor[0] = vertexColors.getX(vertex);
          cornerColor[1] = vertexColors.getY(vertex);
          cornerColor[2] = vertexColors.getZ(vertex);
        } else if (baseColor) {
          cornerColor[0] = baseColor.r;
          cornerColor[1] = baseColor.g;
          cornerColor[2] = baseColor.b;
        } else {
          cornerColor[0] = cornerColor[1] = cornerColor[2] = 1;
        }
      }
      const [a, b, c] = scratchCorners as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      if (filter && !filter((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3)) continue;
      for (let corner = 0; corner < 3; corner++) {
        const cornerPosition = scratchCorners[corner] as THREE.Vector3;
        const cornerNormal = scratchCornerNormals[corner] as THREE.Vector3;
        const cornerColor = scratchCornerColors[corner] as [number, number, number];
        buffers.positions.push3(cornerPosition.x, cornerPosition.y, cornerPosition.z);
        buffers.normals.push3(cornerNormal.x, cornerNormal.y, cornerNormal.z);
        buffers.colors.push3(cornerColor[0], cornerColor[1], cornerColor[2]);
      }
    }
  }

  /** A flat, upward-facing quad of one colour (corners in order around it). */
  addFlatQuad(surface: SurfaceClass, color: THREE.Color, corners: readonly (readonly [number, number, number])[]): void {
    const buffers = this.buffersFor(surface);
    const [a, b, c, d] = corners as readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
    for (const point of [a, b, c, a, c, d]) {
      buffers.positions.push3(point[0], point[1], point[2]);
      buffers.normals.push3(0, 1, 0);
      buffers.colors.push3(color.r, color.g, color.b);
    }
  }

  /** An axis-aligned box of one colour, without its bottom face. */
  addBox(surface: SurfaceClass, color: THREE.Color, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): void {
    const buffers = this.buffersFor(surface);
    const face = (normal: [number, number, number], corners: [number, number, number][]) => {
      const [a, b, c, d] = corners as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
      for (const point of [a, b, c, a, c, d]) {
        buffers.positions.push3(point[0], point[1], point[2]);
        buffers.normals.push3(normal[0], normal[1], normal[2]);
        buffers.colors.push3(color.r, color.g, color.b);
      }
    };
    face([0, 1, 0], [[minX, maxY, minZ], [minX, maxY, maxZ], [maxX, maxY, maxZ], [maxX, maxY, minZ]]);
    face([0, 0, 1], [[minX, minY, maxZ], [maxX, minY, maxZ], [maxX, maxY, maxZ], [minX, maxY, maxZ]]);
    face([0, 0, -1], [[maxX, minY, minZ], [minX, minY, minZ], [minX, maxY, minZ], [maxX, maxY, minZ]]);
    face([1, 0, 0], [[maxX, minY, maxZ], [maxX, minY, minZ], [maxX, maxY, minZ], [maxX, maxY, maxZ]]);
    face([-1, 0, 0], [[minX, minY, minZ], [minX, minY, maxZ], [minX, maxY, maxZ], [minX, maxY, minZ]]);
  }

  /** Copy another soup's triangles into this one. */
  append(other: TriangleSoup): void {
    for (const [surface, buffers] of other.surfaces) {
      const mine = this.buffersFor(surface);
      mine.positions.append(buffers.positions);
      mine.normals.append(buffers.normals);
      mine.colors.append(buffers.colors);
    }
  }

  /**
   * One mesh per surface class. With `onlyClass`, every triangle is drawn with that class's material
   * (the simplified mid ring draws everything matte, in one call).
   */
  toGroup(options: { onlyClass?: SurfaceClass; castShadows?: boolean } = {}): THREE.Group {
    const steps = this.toGroupInSteps(options);
    for (;;) {
      const result = steps.next();
      if (result.done) return result.value;
    }
  }

  /** As toGroup, one mesh per step, for builds that share a frame budget. */
  *toGroupInSteps(options: { onlyClass?: SurfaceClass; castShadows?: boolean } = {}): Generator<undefined, THREE.Group, undefined> {
    const group = new THREE.Group();
    const merged = new Map<SurfaceClass, SurfaceBuffers>();
    if (options.onlyClass) {
      const single = new SurfaceBuffers();
      for (const buffers of this.surfaces.values()) {
        single.positions.append(buffers.positions);
        single.normals.append(buffers.normals);
        single.colors.append(buffers.colors);
      }
      merged.set(options.onlyClass, single);
    } else {
      for (const [surface, buffers] of this.surfaces) merged.set(surface, buffers);
    }
    for (const surface of ALL_CLASSES) {
      const buffers = merged.get(surface);
      if (!buffers || buffers.triangleCount === 0) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions.toArray(), 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(buffers.normals.toArray(), 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors.toArray(), 3));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, this.materials.byClass[surface]);
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = surface !== 'lampPool';
      mesh.castShadow = (options.castShadows ?? true) && SHADOW_CASTING.has(surface);
      if (surface === 'lampPool') mesh.renderOrder = 2;
      group.add(mesh);
      yield;
    }
    return group;
  }
}

/** Free a merged group's geometry (materials are shared and stay). */
export function disposeMergedGroup(group: THREE.Group): void {
  group.traverse((child) => { if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose(); });
}
