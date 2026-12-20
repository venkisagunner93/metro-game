/* Small builders shared by the renderers. */

import * as THREE from 'three';
import type { MaterialLibrary, SharedGeometries } from '../scene/world-scene';

export type Point3 = readonly [number, number, number];

/** Adds scaled unit shapes to one group. */
export class PartBuilder {
  constructor(
    readonly group: THREE.Group,
    private readonly geometries: SharedGeometries,
  ) {}

  /**
   * A box of size (width, height, depth) standing on `baseHeight`, centred at (x, z).
   * The design's renderers all place boxes by their base, so that's the convention here.
   */
  box(material: THREE.Material, width: number, height: number, depth: number, x: number, z: number, baseHeight = 0, castShadow = false): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometries.box, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, baseHeight + height / 2, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  /** A box centred at (x, y, z) rather than standing on a base. */
  centredBox(material: THREE.Material, width: number, height: number, depth: number, x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometries.box, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    return mesh;
  }

  sphere(material: THREE.Material, width: number, height: number, depth: number, x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometries.sphere, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    return mesh;
  }
}

/** A soft disc of lamplight on the ground; bright in the middle, fading to the rim. */
export function createLampPoolGeometry(): THREE.CircleGeometry {
  const geometry = new THREE.CircleGeometry(1, 24);
  geometry.rotateX(-Math.PI / 2);
  const vertexCount = geometry.attributes.position?.count ?? 0;
  const colors = new Float32Array(vertexCount * 3);
  // Vertex 0 is the centre; every other vertex sits on the rim.
  colors[0] = colors[1] = colors[2] = 1;
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Adds lamp pools to groups, sharing one geometry and the night-faded material. */
export class LampPoolMaker {
  private readonly geometry = createLampPoolGeometry();

  constructor(private readonly materials: MaterialLibrary) {}

  add(group: THREE.Group, x: number, z: number, radius: number, height = 0.012): void {
    const pool = new THREE.Mesh(this.geometry, this.materials.lampPool);
    pool.scale.set(radius, 1, radius);
    pool.position.set(x, height, z);
    pool.renderOrder = 2;
    group.add(pool);
  }
}

/** Collects quads (as two triangles each) and turns them into one double-sided mesh. */
export class SurfaceBuilder {
  private readonly positions: number[] = [];

  /** Corners in order around the quad. */
  quad(first: Point3, second: Point3, third: Point3, fourth: Point3): void {
    this.positions.push(...first, ...second, ...third, ...first, ...third, ...fourth);
  }

  get isEmpty(): boolean {
    return this.positions.length === 0;
  }

  /**
   * Adds the mesh to `group` unless no quads were collected. Surfaces are double-sided unless
   * `oneSided` is set (for flat ground whose quads all face up: double-sided ground shadows itself).
   */
  addTo(group: THREE.Group, material: THREE.Material, castShadow = true, oneSided = false): void {
    if (this.isEmpty) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, oneSided ? material : doubleSided(material));
    markOwnsGeometry(mesh);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

const doubleSidedCopies = new WeakMap<THREE.Material, THREE.Material>();

/** A double-sided copy of a material, made once and shared. */
export function doubleSided(material: THREE.Material): THREE.Material {
  let copy = doubleSidedCopies.get(material);
  if (!copy) {
    copy = material.clone();
    copy.side = THREE.DoubleSide;
    doubleSidedCopies.set(material, copy);
  }
  return copy;
}

/** Mark a mesh whose geometry was made for it alone, so disposeOwnGeometry frees it. */
export function markOwnsGeometry(mesh: THREE.Mesh): void {
  mesh.userData.ownsGeometry = true;
}

/** Free the GPU memory of geometry made just for this object; shared geometry is left alone. */
export function disposeOwnGeometry(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh && child.userData.ownsGeometry === true) (child.geometry as THREE.BufferGeometry).dispose();
  });
}
