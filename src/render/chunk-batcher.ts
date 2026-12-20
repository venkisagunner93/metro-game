/* Static geometry, batched by map area. Renderers hand over finished groups (road details,
   decks, buildings); the batcher merges everything in an 8 × 8-block area into one mesh per
   material, so the GPU sees a few draw calls per area instead of hundreds. */

import * as THREE from 'three';
import { HALF_GRID } from '../config';

/** Blocks per side of one batched area. */
export const CHUNK_SIZE = 8;

/** Vertices for one material (and shadow setting) within one area. */
class VertexBatch {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  constructor(
    readonly material: THREE.Material,
    readonly castShadow: boolean,
    readonly renderOrder: number,
  ) {}

  get wantsColors(): boolean {
    return this.material.vertexColors;
  }

  toMesh(): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    if (this.wantsColors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    mesh.renderOrder = this.renderOrder;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

/** Instances of one shared shape and material within one area: stays instanced, just combined. */
class InstanceBatch {
  readonly matrices: THREE.Matrix4[] = [];

  constructor(
    readonly geometry: THREE.BufferGeometry,
    readonly material: THREE.Material,
  ) {}

  toMesh(): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.matrices.length);
    this.matrices.forEach((matrix, instance) => { mesh.setMatrixAt(instance, matrix); });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

const scratchPosition = new THREE.Vector3();
const scratchNormal = new THREE.Vector3();
const scratchNormalMatrix = new THREE.Matrix3();
const scratchInstanceMatrix = new THREE.Matrix4();

/** Copy one mesh's triangles, transformed by `matrix`, into a batch. */
function appendGeometry(batch: VertexBatch, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const colors = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  const index = geometry.getIndex();
  scratchNormalMatrix.getNormalMatrix(matrix);
  const vertexCount = index ? index.count : positions.count;
  for (let corner = 0; corner < vertexCount; corner++) {
    const vertex = index ? index.getX(corner) : corner;
    scratchPosition.fromBufferAttribute(positions, vertex).applyMatrix4(matrix);
    batch.positions.push(scratchPosition.x, scratchPosition.y, scratchPosition.z);
    if (normals) scratchNormal.fromBufferAttribute(normals, vertex).applyMatrix3(scratchNormalMatrix).normalize();
    else scratchNormal.set(0, 1, 0);
    batch.normals.push(scratchNormal.x, scratchNormal.y, scratchNormal.z);
    if (batch.wantsColors) {
      if (colors) batch.colors.push(colors.getX(vertex), colors.getY(vertex), colors.getZ(vertex));
      else batch.colors.push(1, 1, 1);
    }
  }
}

/** One area: the groups it holds, and the merged meshes currently in the scene. */
class Chunk {
  readonly groups = new Set<THREE.Object3D>();
  mergedMeshes: THREE.Mesh[] = [];
  /** Combined instanced meshes; their geometry is shared, so it's never disposed here. */
  instancedMeshes: THREE.InstancedMesh[] = [];
  isDirty = false;
}

export class ChunkBatcher {
  private readonly chunks = new Map<number, Chunk>();
  private readonly chunkOfGroup = new Map<THREE.Object3D, number>();

  constructor(private readonly scene: THREE.Scene) {}

  /** The area holding a world position. */
  static chunkKeyAt(worldX: number, worldZ: number): number {
    const chunkColumn = Math.floor((worldX + HALF_GRID) / CHUNK_SIZE);
    const chunkRow = Math.floor((worldZ + HALF_GRID) / CHUNK_SIZE);
    return chunkRow * 1000 + chunkColumn;
  }

  /** Add a finished group; it's merged into its area at the next flush. Its position decides the area. */
  add(group: THREE.Object3D): void {
    const key = ChunkBatcher.chunkKeyAt(group.position.x, group.position.z);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = new Chunk();
      this.chunks.set(key, chunk);
    }
    chunk.groups.add(group);
    chunk.isDirty = true;
    this.chunkOfGroup.set(group, key);
  }

  remove(group: THREE.Object3D): void {
    const key = this.chunkOfGroup.get(group);
    if (key === undefined) return;
    const chunk = this.chunks.get(key);
    if (chunk) {
      chunk.groups.delete(group);
      chunk.isDirty = true;
    }
    this.chunkOfGroup.delete(group);
  }

  /** Re-merge every area that changed since the last flush. */
  flush(): void {
    for (const chunk of this.chunks.values()) if (chunk.isDirty) this.rebuild(chunk);
  }

  /** Remove everything (a new city). */
  clear(): void {
    for (const chunk of this.chunks.values()) this.disposeMerged(chunk);
    this.chunks.clear();
    this.chunkOfGroup.clear();
  }

  /** How many merged meshes are in the scene: about one draw call each (plus shadows). */
  get mergedMeshCount(): number {
    let count = 0;
    for (const chunk of this.chunks.values()) count += chunk.mergedMeshes.length + chunk.instancedMeshes.length;
    return count;
  }

  private rebuild(chunk: Chunk): void {
    this.disposeMerged(chunk);
    chunk.isDirty = false;
    const batches = new Map<string, VertexBatch>();
    const instanceBatches = new Map<string, InstanceBatch>();
    const batchFor = (mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>) => {
      const material = mesh.material;
      const key = `${material.uuid}|${String(mesh.castShadow)}|${String(mesh.renderOrder)}`;
      let batch = batches.get(key);
      if (!batch) {
        batch = new VertexBatch(material, mesh.castShadow, mesh.renderOrder);
        batches.set(key, batch);
      }
      return batch;
    };

    for (const group of chunk.groups) {
      group.updateMatrixWorld(true);
      group.traverse((object) => {
        if (object instanceof THREE.InstancedMesh) {
          this.collectInstances(object as THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>, instanceBatches);
        } else if (object instanceof THREE.Mesh) {
          const mesh = object as THREE.Mesh;
          if (!Array.isArray(mesh.material)) appendGeometry(batchFor(mesh as THREE.Mesh<THREE.BufferGeometry, THREE.Material>), mesh.geometry, mesh.matrixWorld);
        }
      });
    }
    for (const batch of batches.values()) {
      if (!batch.positions.length) continue;
      const mesh = batch.toMesh();
      this.scene.add(mesh);
      chunk.mergedMeshes.push(mesh);
    }
    for (const instances of instanceBatches.values()) {
      if (!instances.matrices.length) continue;
      const mesh = instances.toMesh();
      this.scene.add(mesh);
      chunk.instancedMeshes.push(mesh);
    }
  }

  /** Add an instanced mesh's instances, in world space, to the area's batch for its shape and material. */
  private collectInstances(source: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>, instanceBatches: Map<string, InstanceBatch>): void {
    const key = `${source.geometry.uuid}|${source.material.uuid}`;
    let instances = instanceBatches.get(key);
    if (!instances) {
      instances = new InstanceBatch(source.geometry, source.material);
      instanceBatches.set(key, instances);
    }
    for (let instance = 0; instance < source.count; instance++) {
      source.getMatrixAt(instance, scratchInstanceMatrix);
      instances.matrices.push(new THREE.Matrix4().multiplyMatrices(source.matrixWorld, scratchInstanceMatrix));
    }
  }

  private disposeMerged(chunk: Chunk): void {
    for (const mesh of chunk.mergedMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    chunk.mergedMeshes = [];
    for (const mesh of chunk.instancedMeshes) {
      this.scene.remove(mesh);
      mesh.dispose();
    }
    chunk.instancedMeshes = [];
  }
}
