/* The Three.js scene every other engine module draws into: renderer, camera, orbit controls,
   lights, shared geometry and materials, and the land around the city. */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMERA_START_POSITION, GRID_SIZE, SKY_DAY_COLOR } from '../../config';
import type { RandomSource } from '../../model/shared/random';

/**
 * The design was drawn with Three.js r128. Two newer defaults would change its look, so we opt out:
 * - colour management: r128 used hex colours as-is, with no sRGB conversion;
 * - physical light units: r128 multiplied hemisphere and directional light by π internally.
 * Every light intensity passes through this factor so the design's numbers keep their meaning.
 */
export const LEGACY_LIGHT_SCALE = Math.PI;
THREE.ColorManagement.enabled = false;

/** Rendering resolution never exceeds 1.5 device pixels per CSS pixel, to spare weaker graphics. */
export const MAXIMUM_PIXEL_RATIO = 1.5;

export interface MaterialLibrary {
  /** A matte material in this colour; the same colour and options always return the same material. */
  solid(colorHex: number, options?: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial;
  /** Window panes; they glow after dusk. */
  litWindow: THREE.MeshStandardMaterial;
  /** Street-lamp heads; they glow after dusk. */
  lampHead: THREE.MeshStandardMaterial;
  /** Pools of lamplight on the ground: additive, faded in after dusk. */
  lampPool: THREE.MeshBasicMaterial;
  pole: THREE.MeshStandardMaterial;
  /** Signal lenses facing traffic along x and along z; recoloured as the signals cycle. */
  signalAlongX: THREE.MeshStandardMaterial;
  signalAlongZ: THREE.MeshStandardMaterial;
  /** Car paints; their faint glow stands in for headlights at night. */
  carBodies: readonly THREE.MeshStandardMaterial[];
}

/** Unit-sized shapes that every mesh scales into place. */
export interface SharedGeometries {
  box: THREE.BoxGeometry;
  cylinder: THREE.CylinderGeometry;
  /** Four-sided cone: hip roofs. */
  pyramid: THREE.ConeGeometry;
  /** Eight-sided cone: pine crowns. */
  cone: THREE.ConeGeometry;
  sphere: THREE.SphereGeometry;
}

/** Add a tree to a group; its shape and colour come from `random`, so a seeded source gives the same tree every time. */
export type AddTree = (group: THREE.Group, x: number, z: number, scale: number, random: RandomSource) => void;

export interface WorldScene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  hemisphereLight: THREE.HemisphereLight;
  sunLight: THREE.DirectionalLight;
  materials: MaterialLibrary;
  geometries: SharedGeometries;
  addTree: AddTree;
  resizeToFit(widthPixels: number, heightPixels: number): void;
  render(): void;
  dispose(): void;
}

export function createWorldScene(canvas: HTMLCanvasElement): WorldScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  // 1.5× is sharp on high-density screens at about half the pixels of 2×.
  renderer.setPixelRatio(Math.min(MAXIMUM_PIXEL_RATIO, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true;
  // Soft-edged shadows. (r186 folded the old PCFSoftShadowMap into PCFShadowMap.)
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  // Distant land fades into the sky colour; the sky cycle recolours this fog.
  scene.fog = new THREE.Fog(SKY_DAY_COLOR, 70, 190);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 700);
  camera.position.set(CAMERA_START_POSITION.x, CAMERA_START_POSITION.y, CAMERA_START_POSITION.z);

  // The left button stays free for build tools: right-drag rotates, middle-drag pans, the wheel zooms.
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.maxPolarAngle = 1.32; // never look from below the ground
  controls.minDistance = 6;
  // Pulled right back, the far ring and fog still cover the view (see ring-planner).
  controls.maxDistance = 300;
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_PAN };
  const blockContextMenu = (event: Event) => { event.preventDefault(); };
  canvas.addEventListener('contextmenu', blockContextMenu);

  const hemisphereLight = new THREE.HemisphereLight(0xdfefff, 0x5d6b4a, 0.6 * LEGACY_LIGHT_SCALE);
  scene.add(hemisphereLight);
  const sunLight = new THREE.DirectionalLight(0xffffff, 0.9 * LEGACY_LIGHT_SCALE);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  Object.assign(sunLight.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 160 });
  sunLight.shadow.bias = -0.0008;
  scene.add(sunLight, sunLight.target);

  const materials = createMaterialLibrary();
  const geometries = createSharedGeometries();
  const addTree = createTreeMaker(materials, geometries);

  // The region plane is one quad thousands of blocks across: depth across a triangle that big is
  // coarse, so it sits well below the ground drawn on it and is pushed further back in depth.
  const regionPlaneMaterial = new THREE.MeshStandardMaterial({ color: 0x84ae6a, roughness: 0.85, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
  scene.add(createGroundPlane(GRID_SIZE, -0.03, regionPlaneMaterial));
  // A larger field under the map so the horizon is never empty at the map's edge.
  scene.add(createGroundPlane(GRID_SIZE + 1200, -0.12, materials.solid(0x7aa262)));

  return {
    renderer, scene, camera, controls, hemisphereLight, sunLight, materials, geometries, addTree,
    resizeToFit(widthPixels, heightPixels) {
      renderer.setSize(widthPixels, heightPixels, false);
      camera.aspect = widthPixels / Math.max(1, heightPixels);
      camera.updateProjectionMatrix();
    },
    render() {
      controls.update();
      renderer.render(scene, camera);
    },
    dispose() {
      canvas.removeEventListener('contextmenu', blockContextMenu);
      controls.dispose();
      renderer.dispose();
    },
  };
}

function createMaterialLibrary(): MaterialLibrary {
  const solidMaterials = new Map<string, THREE.MeshStandardMaterial>();
  const solid = (colorHex: number, options: THREE.MeshStandardMaterialParameters = {}) => {
    const cacheKey = `${String(colorHex)}${JSON.stringify(options)}`;
    let material = solidMaterials.get(cacheKey);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.85, metalness: 0.02, ...options });
      solidMaterials.set(cacheKey, material);
    }
    return material;
  };
  return {
    solid,
    litWindow: new THREE.MeshStandardMaterial({ color: 0x2e3b4d, emissive: 0xffd27a, emissiveIntensity: 0, roughness: 0.3, metalness: 0.4 }),
    lampHead: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1c4, emissiveIntensity: 0 }),
    lampPool: new THREE.MeshBasicMaterial({ color: 0xffd9a0, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    pole: solid(0x3a3f47),
    signalAlongX: new THREE.MeshStandardMaterial({ color: 0x5cd68a, emissive: 0x5cd68a, emissiveIntensity: 0.9 }),
    signalAlongZ: new THREE.MeshStandardMaterial({ color: 0xf2545b, emissive: 0xf2545b, emissiveIntensity: 0.9 }),
    carBodies: [0xd8453b, 0xf2f2f2, 0x2f6fd0, 0x2b2f36, 0xf2c14e].map((color) => new THREE.MeshStandardMaterial({ color, emissive: 0xfff2c8, emissiveIntensity: 0, roughness: 0.4 })),
  };
}

function createSharedGeometries(): SharedGeometries {
  return {
    box: new THREE.BoxGeometry(1, 1, 1),
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
    pyramid: new THREE.ConeGeometry(0.5, 1, 4),
    cone: new THREE.ConeGeometry(0.5, 1, 8),
    sphere: new THREE.SphereGeometry(0.5, 8, 6),
  };
}

function createGroundPlane(size: number, height: number, material: THREE.Material): THREE.Mesh {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = height;
  plane.receiveShadow = true;
  return plane;
}

/** A trunk plus a cone or ball crown, in one of three greens. */
function createTreeMaker(materials: MaterialLibrary, geometries: SharedGeometries): AddTree {
  const crownMaterials = [materials.solid(0x4f8a3c), materials.solid(0x3f7a33), materials.solid(0x5e9a46)];
  const trunkMaterial = materials.solid(0x7a5a3c);

  return (group, x, z, scale, random) => {
    const trunk = new THREE.Mesh(geometries.cylinder, trunkMaterial);
    trunk.scale.set(0.07 * scale, 0.25 * scale, 0.07 * scale);
    trunk.position.set(x, 0.12 * scale, z);
    group.add(trunk);

    const crownShape = random.next() < 0.5 ? geometries.cone : geometries.sphere;
    const crownMaterial = crownMaterials[Math.floor(random.next() * crownMaterials.length)] ?? trunkMaterial;
    const crown = new THREE.Mesh(crownShape, crownMaterial);
    crown.scale.set(0.38 * scale, 0.55 * scale, 0.38 * scale);
    crown.position.set(x, 0.48 * scale, z);
    crown.castShadow = true;
    group.add(crown);
  };
}
