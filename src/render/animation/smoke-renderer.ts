/* Puffs of smoke rising from chimneys while the game clock runs. Puffs are pooled and reused. */

import * as THREE from 'three';
import type { RandomSource } from '../../model/shared/random';

const MAXIMUM_PUFFS = 90;
/** Puffs started per second across the whole city, while time runs. */
const PUFFS_PER_SECOND = 14;

interface Puff {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  /** 1 when new, 0 when gone. */
  life: number;
  driftX: number;
}

export class SmokeRenderer {
  private readonly puffs: Puff[] = [];
  private readonly geometry = new THREE.SphereGeometry(0.12, 6, 4);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly random: RandomSource,
  ) {}

  private emit(from: THREE.Vector3): void {
    let puff = this.puffs.find((candidate) => candidate.life <= 0);
    if (!puff) {
      if (this.puffs.length >= MAXIMUM_PUFFS) return;
      const material = new THREE.MeshBasicMaterial({ color: 0xcfd2d6, transparent: true, depthWrite: false });
      puff = { mesh: new THREE.Mesh(this.geometry, material), life: 0, driftX: 0 };
      this.scene.add(puff.mesh);
      this.puffs.push(puff);
    }
    puff.life = 1;
    puff.driftX = 0.15 + this.random.next() * 0.1;
    puff.mesh.position.copy(from);
    puff.mesh.visible = true;
  }

  /** Age every puff; while time runs, start new ones at random chimney tops. */
  update(secondsElapsed: number, timeRunning: boolean, chimneyTops: readonly THREE.Vector3[]): void {
    for (const puff of this.puffs) {
      if (puff.life <= 0) continue;
      puff.life -= secondsElapsed * 0.35;
      puff.mesh.position.y += secondsElapsed * 0.6;
      puff.mesh.position.x += secondsElapsed * puff.driftX;
      const growth = 1 + (1 - puff.life) * 3;
      puff.mesh.scale.set(growth, growth, growth);
      puff.mesh.material.opacity = Math.max(0, puff.life) * 0.55;
      if (puff.life <= 0) puff.mesh.visible = false;
    }
    if (timeRunning && chimneyTops.length && this.random.next() < secondsElapsed * PUFFS_PER_SECOND) {
      const top = chimneyTops[Math.floor(this.random.next() * chimneyTops.length)];
      if (top) this.emit(top);
    }
  }
}
