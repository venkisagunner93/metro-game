/* Draws every car in a few calls: one instanced mesh per paint colour. Cars keep their own position
   and heading in a plain Object3D (never added to the scene); each frame the fleet copies those into
   the instance matrices. */

import * as THREE from 'three';

/** One car as the fleet sees it. */
export interface FleetCar {
  readonly body: THREE.Object3D;
  /** Index into the paint list. */
  readonly paint: number;
  visible: boolean;
}

const STARTING_CAPACITY = 64;
const CAR_SIZE = { length: 0.2, height: 0.1, width: 0.11 } as const;

export class CarFleet {
  private meshes: THREE.InstancedMesh[];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly geometry: THREE.BufferGeometry,
    private readonly paints: readonly THREE.Material[],
  ) {
    this.meshes = paints.map((paint) => this.createMesh(paint, STARTING_CAPACITY));
  }

  /** A body for a new car, sized like a car, to position and turn each frame. */
  static newBody(): THREE.Object3D {
    const body = new THREE.Object3D();
    body.scale.set(CAR_SIZE.length, CAR_SIZE.height, CAR_SIZE.width);
    return body;
  }

  get paintCount(): number {
    return this.paints.length;
  }

  /** Copy every visible car into its colour's instances. */
  draw(cars: Iterable<FleetCar>): void {
    const counts = this.meshes.map(() => 0);
    const visibleByPaint: THREE.Object3D[][] = this.meshes.map(() => []);
    for (const car of cars) {
      if (!car.visible) continue;
      visibleByPaint[car.paint % this.meshes.length]?.push(car.body);
    }
    visibleByPaint.forEach((bodies, paint) => {
      let mesh = this.meshes[paint];
      if (!mesh) return;
      if (bodies.length > mesh.instanceMatrix.count) {
        mesh = this.replaceMesh(paint, Math.max(bodies.length, mesh.instanceMatrix.count * 2));
      }
      for (const body of bodies) {
        body.updateMatrix();
        mesh.setMatrixAt(counts[paint] ?? 0, body.matrix);
        counts[paint] = (counts[paint] ?? 0) + 1;
      }
      mesh.count = bodies.length;
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  /** Meshes drawn this frame: one per colour with any car on screen. */
  get drawCount(): number {
    return this.meshes.filter((mesh) => mesh.count > 0).length;
  }

  private createMesh(paint: THREE.Material, capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, paint, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = true;
    // Cars spread over the whole near ring and move every frame: culling as a group saves nothing.
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private replaceMesh(paint: number, capacity: number): THREE.InstancedMesh {
    const previous = this.meshes[paint];
    if (previous) {
      this.scene.remove(previous);
      previous.dispose();
    }
    const mesh = this.createMesh(this.paints[paint] ?? new THREE.MeshBasicMaterial(), capacity);
    this.meshes[paint] = mesh;
    return mesh;
  }
}
