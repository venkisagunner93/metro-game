import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, ChunkBatcher } from './chunk-batcher';

const box = new THREE.BoxGeometry(1, 1, 1);
const red = new THREE.MeshBasicMaterial({ color: 0xff0000 });
const blue = new THREE.MeshBasicMaterial({ color: 0x0000ff });

function groupAt(x: number, z: number, ...materials: THREE.Material[]): THREE.Group {
  const group = new THREE.Group();
  for (const material of materials) group.add(new THREE.Mesh(box, material));
  group.position.set(x, 0, z);
  return group;
}

const meshesIn = (scene: THREE.Scene) => scene.children.filter((child) => child instanceof THREE.Mesh);

describe('ChunkBatcher', () => {
  it('merges everything of one material in an area into a single mesh', () => {
    const scene = new THREE.Scene();
    const batcher = new ChunkBatcher(scene);
    batcher.add(groupAt(0.5, 0.5, red, blue));
    batcher.add(groupAt(1.5, 0.5, red));
    batcher.flush();
    expect(meshesIn(scene)).toHaveLength(2);
    expect(batcher.mergedMeshCount).toBe(2);
    const redMesh = meshesIn(scene).find((mesh) => (mesh as THREE.Mesh).material === red) as THREE.Mesh;
    // Two boxes of 36 corners each, positioned where their groups were.
    expect(redMesh.geometry.getAttribute('position').count).toBe(72);
    redMesh.geometry.computeBoundingBox();
    expect(redMesh.geometry.boundingBox?.max.x).toBeCloseTo(2);
  });

  it('keeps different areas apart', () => {
    const scene = new THREE.Scene();
    const batcher = new ChunkBatcher(scene);
    batcher.add(groupAt(0.5, 0.5, red));
    batcher.add(groupAt(0.5 + CHUNK_SIZE, 0.5, red));
    batcher.flush();
    expect(batcher.mergedMeshCount).toBe(2);
  });

  it('re-merges an area when something leaves it, and frees the old mesh', () => {
    const scene = new THREE.Scene();
    const batcher = new ChunkBatcher(scene);
    const leaving = groupAt(0.5, 0.5, blue);
    batcher.add(groupAt(1.5, 0.5, red));
    batcher.add(leaving);
    batcher.flush();
    expect(batcher.mergedMeshCount).toBe(2);
    batcher.remove(leaving);
    batcher.flush();
    expect(batcher.mergedMeshCount).toBe(1);
    expect(meshesIn(scene)).toHaveLength(1);
  });

  it('combines instanced meshes per shape and material, keeping them instanced', () => {
    const scene = new THREE.Scene();
    const batcher = new ChunkBatcher(scene);
    for (const x of [0.5, 1.5]) {
      const group = new THREE.Group();
      const panes = new THREE.InstancedMesh(box, red, 3);
      for (let pane = 0; pane < 3; pane++) panes.setMatrixAt(pane, new THREE.Matrix4().makeTranslation(pane, 0, 0));
      group.add(panes);
      group.position.set(x, 0, 0.5);
      batcher.add(group);
    }
    batcher.flush();
    const instanced = scene.children.filter((child) => child instanceof THREE.InstancedMesh);
    expect(instanced).toHaveLength(1);
    expect(instanced[0]?.count).toBe(6);
  });

  it('empties the scene on clear', () => {
    const scene = new THREE.Scene();
    const batcher = new ChunkBatcher(scene);
    batcher.add(groupAt(0.5, 0.5, red));
    batcher.flush();
    batcher.clear();
    expect(scene.children).toHaveLength(0);
  });
});
