import { onPromenade } from './beachPavilions';
import * as THREE from 'three';
import { getCoastXAtZ, isOceanCoordinate } from '../data/revereCity';
import { getTerrainHeight, getTerrainPitchRoll } from '../data/elevation';
import { grows, snowHold } from './groundCover';
import { isInsideAthleticArea } from './parksAndCourts';
import { onSeason, season } from './season';
import { SpatialChunkManager } from './spatialChunks';

export interface GroundDetailsContext {
  roadGrid: { minCurbClearance: (x: number, z: number) => number };
  collider: { touches: (x: number, z: number, r: number) => boolean };
  chunkMgr: SpatialChunkManager;
  windTimeUniform: { value: number };
  isInsideParkingLot?: (x: number, z: number) => boolean;
  isGrassAt?: (x: number, z: number) => boolean;
  isMarshAt?: (x: number, z: number) => boolean;
  /** What fallen leaves lie on away from the grass, and the trees they fall from. */
  walkHeight?: (x: number, z: number) => number;
  trees?: readonly { x: number; z: number; evergreen: boolean }[];
}

export interface NaturalGroundDetailsSystem {
  update: (focusX: number, focusZ: number) => void;
}

function seededRand(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Fast deterministic hash -> [0, 1) from integer grid coordinates (zero allocations). */
function cellHash(ix: number, iz: number, salt: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(salt, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

/**
 * Crisp 256x256 alpha-cutout multi-blade grass tuft texture (lush New England turf OR golden-olive beach sea-oats).
 */
function createGrassTuftTexture(kind: 'lawn' | 'dune'): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  // Hardly there, but it keeps the edges of the blades from turning black
  ctx.fillStyle = kind === 'lawn' ? 'rgba(58, 82, 38, 0.1)' : 'rgba(150, 146, 94, 0.1)';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRand(kind === 'lawn' ? 41923 : 88217);
  const bladeCount = kind === 'lawn' ? 54 : 34;

  for (let i = 0; i < bladeCount; i++) {
    const baseX = S * (0.08 + rand() * 0.84);
    const baseY = S + 4;
    const height =
      kind === 'lawn'
        ? S * (0.34 + rand() * 0.56)
        : S * (0.50 + rand() * 0.46);
    const lean = (rand() - 0.5) * (kind === 'lawn' ? 110 : 158);
    const width = kind === 'lawn' ? 3.8 + rand() * 3.6 : 3.6 + rand() * 3.4;

    const grad = ctx.createLinearGradient(baseX, baseY, baseX + lean, baseY - height);
    if (kind === 'lawn') {
      const hueShift = (rand() - 0.5) * 10;
      grad.addColorStop(0.0, `rgb(${Math.round(44 + hueShift * 0.3)}, ${Math.round(62 + hueShift * 0.4)}, 30)`);
      grad.addColorStop(0.5, `rgb(${Math.round(58 + hueShift * 0.5)}, ${Math.round(82 + hueShift * 0.6)}, 38)`);
      grad.addColorStop(1.0, `rgb(${Math.round(76 + hueShift * 0.6)}, ${Math.round(100 + hueShift * 0.7)}, 48)`);
    } else {
      // Sun-bleached olive/straw New England beach marram grass (Amophila breviligulata)
      const dry = rand();
      grad.addColorStop(0.0, dry > 0.5 ? '#6e7544' : '#7d7348');
      grad.addColorStop(0.48, dry > 0.45 ? '#969c5d' : '#a89a62');
      grad.addColorStop(1.0, dry > 0.4 ? '#bfb57c' : '#b2b478');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - width * 0.5, baseY);
    ctx.quadraticCurveTo(
      baseX + lean * 0.35 - width * 0.28,
      baseY - height * 0.55,
      baseX + lean,
      baseY - height
    );
    ctx.quadraticCurveTo(
      baseX + lean * 0.38 + width * 0.28,
      baseY - height * 0.55,
      baseX + width * 0.5,
      baseY
    );
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Lightweight 3-plane crossed tuft geometry (6 triangles total) with soft upward-tilted normals
 * so tufts blend naturally into the terrain lighting below without flat card shading seams.
 */
function createCrossedTuftGeometry(width: number, height: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const angles = [0, Math.PI / 3, (Math.PI * 2) / 3];
  const hw = width * 0.5;
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const base = i * 4;
    const yBot = -0.04;
    const splay = 1.18;
    positions.push(
      -hw * ca, yBot, -hw * sa,
       hw * ca, yBot,  hw * sa,
       hw * splay * ca, height,  hw * splay * sa,
      -hw * splay * ca, height, -hw * splay * sa
    );
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

export function attachWindSway(
  mat: THREE.MeshStandardMaterial,
  windTimeUniform: { value: number },
  swayAmp: number,
  heightScale: number
): void {
  // Handed over rather than written into the shader, which three.js would then share between plants of different heights
  const sway = { value: new THREE.Vector2(swayAmp, heightScale) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTimeUniform;
    shader.uniforms.uSway = sway;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform vec2 uSway;\nvarying vec3 vUpViewN;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vUpViewN = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
         float tipMask = clamp(position.y / uSway.y, 0.0, 1.0);
         tipMask *= tipMask;
         #ifdef USE_INSTANCING
           vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
         #else
           vec3 instPos = vec3(0.0);
         #endif
         float phase = uWindTime * 2.25 + instPos.x * 0.24 + instPos.z * 0.19;
         transformed.x += sin(phase) * uSway.x * tipMask;
         transformed.z += cos(phase * 0.81) * uSway.x * 0.65 * tipMask;`
      );
    // Keep normal pointing sky-upward on BOTH front & back faces of DoubleSide grass cards so backfaces never turn black!
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUpViewN;')
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
         normal = normalize(vUpViewN);`
      );
  };
}

function createSummerPlantTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  ctx.fillStyle = 'rgba(46, 78, 34, 0.1)';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRand(59317);

  // Broad arching New England summer fern / hosta / clover leaves radiating from base
  for (let i = 0; i < 28; i++) {
    const baseX = S * (0.20 + rand() * 0.60);
    const baseY = S + 4;
    const h = S * (0.34 + rand() * 0.42);
    const lean = (rand() - 0.5) * 160;
    const w = 11 + rand() * 12;
    const grad = ctx.createLinearGradient(baseX, baseY, baseX + lean, baseY - h);
    const gShift = (rand() - 0.5) * 14;
    grad.addColorStop(0.0, `rgb(${Math.round(28 + gShift * 0.3)}, ${Math.round(54 + gShift * 0.4)}, 22)`);
    grad.addColorStop(0.55, `rgb(${Math.round(44 + gShift * 0.5)}, ${Math.round(78 + gShift * 0.6)}, 32)`);
    grad.addColorStop(1.0, `rgb(${Math.round(62 + gShift * 0.6)}, ${Math.round(98 + gShift * 0.7)}, 42)`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - w * 0.25, baseY);
    ctx.quadraticCurveTo(baseX + lean * 0.45 - w * 0.75, baseY - h * 0.58, baseX + lean, baseY - h);
    ctx.quadraticCurveTo(baseX + lean * 0.45 + w * 0.75, baseY - h * 0.58, baseX + w * 0.25, baseY);
    ctx.closePath();
    ctx.fill();
  }

  // Delicate, subtle natural clover & tiny buttercup buds (organic, never distracting white stickers!)
  for (let f = 0; f < 4; f++) {
    const fx = S * (0.24 + rand() * 0.52);
    const fy = S * (0.28 + rand() * 0.34);
    ctx.fillStyle = f % 2 === 0 ? 'rgba(218, 206, 148, 0.85)' : 'rgba(212, 218, 204, 0.82)';
    ctx.beginPath();
    ctx.arc(fx, fy, 3.0 + rand() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Fallen leaves, seen from above. */
function createFallenLeavesTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(148, 90, 44, 0.1)';
  ctx.fillRect(0, 0, S, S);
  const rand = seededRand(7013);
  const colors = ['#a8622a', '#c08a35', '#8a4a26', '#b8a040', '#94602f', '#a03c24', '#7a5433'];
  for (let i = 0; i < 74; i++) {
    // Thinner toward the edge, so that one patch runs into the next
    const [a, d] = [rand() * Math.PI * 2, Math.pow(rand(), 0.7) * S * 0.46];
    const l = 6 + rand() * 4;
    ctx.save();
    ctx.translate(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d);
    ctx.rotate(rand() * 6.28);
    ctx.scale(1, 0.55 + rand() * 0.45);
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const t = (k / 10) * Math.PI * 2;
      const r = l * (k % 2 ? 0.55 : 1);
      ctx.lineTo(Math.cos(t) * r, Math.sin(t) * r);
    }
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * GTA V-style dynamic player-following dense 3D foliage & coastal beach surface detail system:
 *  - Dense lush 3D swaying grass blade tufts across every lawn, park & hillside within 34m of the player (1 draw call!)
 *  - Lush summer understory ferns, hostas & wildflower plants across lawns, yards & parks within 36m (1 draw call!)
 *  - Dense swaying golden coastal dune sea-oats along the Revere Beach seawall & upper dunes (1 draw call!)
 *  - Dense 3D Atlantic beach pebbles & quahog clam shells scattered across open beach sand (2 draw calls!)
 * All positions are deterministically hashed on a world grid so there is zero popping as you walk or drive.
 */
export function buildNaturalGroundDetails(
  parent: THREE.Group,
  ctx: GroundDetailsContext
): NaturalGroundDetailsSystem {
  const { roadGrid, collider, windTimeUniform, isInsideParkingLot, isGrassAt, isMarshAt } = ctx;

  // 1. Dynamic Dense 3D Lawn/Park Grass Mesh
  const MAX_LAWN = 2600;
  const lawnTex = createGrassTuftTexture('lawn');
  const lawnGeom = createCrossedTuftGeometry(0.66, 0.21);
  const lawnMat = new THREE.MeshStandardMaterial({
    map: lawnTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
  });
  attachWindSway(lawnMat, windTimeUniform, 0.052, 0.21);
  // As bright as the ground they stand on
  lawnMat.color.setRGB(2.4, 2, 2.2);
  snowHold(grows(lawnMat), 0.4);
  const lawnMesh = new THREE.InstancedMesh(lawnGeom, lawnMat, MAX_LAWN);
  lawnMesh.count = 0;
  lawnMesh.receiveShadow = true;
  lawnMesh.frustumCulled = false;
  parent.add(lawnMesh);

  // 1b. Dynamic 3D Summer Understory Plants (ferns, hostas & wildflower clumps — 1 draw call!)
  const MAX_PLANTS = 760;
  const plantTex = createSummerPlantTexture();
  const plantGeom = createCrossedTuftGeometry(0.92, 0.46);
  const plantMat = new THREE.MeshStandardMaterial({
    map: plantTex,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.84,
    metalness: 0.0,
  });
  attachWindSway(plantMat, windTimeUniform, 0.075, 0.46);
  plantMat.color.setRGB(1.8, 1.7, 1.8);
  grows(plantMat);
  const plantMesh = new THREE.InstancedMesh(plantGeom, plantMat, MAX_PLANTS);
  plantMesh.count = 0;
  plantMesh.receiveShadow = true;
  plantMesh.frustumCulled = false;
  parent.add(plantMesh);

  // 1c. In fall, leaves under the trees instead: on the grass, the sidewalk and along the curb
  const litterGeom = new THREE.PlaneGeometry(1.7, 1.7);
  litterGeom.rotateX(-Math.PI / 2);
  let litterMesh: THREE.InstancedMesh | null = null;
  const layLeaves = (): THREE.InstancedMesh => {
    const mat = new THREE.MeshStandardMaterial({ map: createFallenLeavesTexture(), alphaTest: 0.35, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4 });
    const mesh = new THREE.InstancedMesh(litterGeom, mat, MAX_PLANTS);
    mesh.count = 0;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  const TREE_CELL = 9;
  const treeCells = new Set<number>();
  const treeCell = (x: number, z: number): number => (Math.floor(x / TREE_CELL) + 4096) * 8192 + Math.floor(z / TREE_CELL) + 4096;
  const nearTree = (x: number, z: number): boolean => {
    if (!treeCells.size) for (const t of ctx.trees ?? []) if (!t.evergreen) treeCells.add(treeCell(t.x, t.z));
    for (const dx of [-5, 5]) for (const dz of [-5, 5]) if (treeCells.has(treeCell(x + dx, z + dz))) return true;
    return false;
  };

  // 2. Dynamic Dense 3D Coastal Beach Dune Sea-Oats Mesh
  const MAX_DUNE = 520;
  const duneTex = createGrassTuftTexture('dune');
  const duneGeom = createCrossedTuftGeometry(0.86, 0.54);
  const duneMat = new THREE.MeshStandardMaterial({
    map: duneTex,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
  });
  attachWindSway(duneMat, windTimeUniform, 0.125, 0.54);
  snowHold(grows(duneMat), 0.4);
  const duneMesh = new THREE.InstancedMesh(duneGeom, duneMat, MAX_DUNE);
  duneMesh.count = 0;
  duneMesh.receiveShadow = true;
  duneMesh.frustumCulled = false;
  parent.add(duneMesh);

  // 2b. Salt marsh hay: knee-high, straw and olive, swept over by the wind
  const MAX_MARSH = 2600;
  const marshGeom = createCrossedTuftGeometry(1.75, 0.6);
  const marshMat = new THREE.MeshStandardMaterial({ map: duneTex, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.92 });
  attachWindSway(marshMat, windTimeUniform, 0.15, 0.62);
  snowHold(grows(marshMat), 0.6);
  const marshMesh = new THREE.InstancedMesh(marshGeom, marshMat, MAX_MARSH);
  marshMesh.count = 0;
  marshMesh.receiveShadow = true;
  marshMesh.frustumCulled = false;
  parent.add(marshMesh);
  const marshColors = [0x929f58, 0x788b45, 0x86944e, 0x69803e, 0xa3a662].map((c) => new THREE.Color(c));

  // 3. Dynamic 3D Atlantic Beach Pebbles & Smooth Cobbles Mesh
  const MAX_PEBBLES = 700;
  const pebbleGeom = new THREE.DodecahedronGeometry(0.088, 0);
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.76,
    metalness: 0.06,
  });
  const pebbleMesh = new THREE.InstancedMesh(pebbleGeom, pebbleMat, MAX_PEBBLES);
  pebbleMesh.count = 0;
  pebbleMesh.receiveShadow = true;
  pebbleMesh.frustumCulled = false;
  parent.add(pebbleMesh);

  // 4. Dynamic 3D New England Quahog / Clam Shells Mesh
  const MAX_SHELLS = 420;
  const shellGeom = new THREE.SphereGeometry(0.068, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.08,
  });
  const shellMesh = new THREE.InstancedMesh(shellGeom, shellMat, MAX_SHELLS);
  shellMesh.count = 0;
  shellMesh.receiveShadow = true;
  shellMesh.frustumCulled = false;
  parent.add(shellMesh);

  const lawnColors = [
    new THREE.Color(0xe6ebbe),
    new THREE.Color(0xdae5b2),
    new THREE.Color(0xcfdda8),
    new THREE.Color(0xf0f0ca),
    new THREE.Color(0xd6e2b4),
  ];
  const plantColors = [
    new THREE.Color(0xd2f0c4),
    new THREE.Color(0xc4e8b8),
    new THREE.Color(0xe4f5cf),
    new THREE.Color(0xdbe8ff),
    new THREE.Color(0xffe6e6),
  ];
  const duneColors = [
    new THREE.Color(0xc8c27e),
    new THREE.Color(0xb6b972),
    new THREE.Color(0xd8ca8b),
    new THREE.Color(0xa3ac68),
  ];
  const pebbleColors = [
    new THREE.Color(0x8c877d),
    new THREE.Color(0x6d6a64),
    new THREE.Color(0xa49884),
    new THREE.Color(0x5b5a57),
    new THREE.Color(0x9a8f7b),
  ];
  const shellColors = [
    new THREE.Color(0xf4efe4),
    new THREE.Color(0xe9e1d2),
    new THREE.Color(0xded7cd),
    new THREE.Color(0xeee9e2),
  ];

  // Zero-GC reusable transform scratch
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';

  let lastUpdateX = Number.NaN;
  let lastUpdateZ = Number.NaN;

  const isClearForLawn = (x: number, z: number, coastX: number): boolean => {
    if (x > coastX - 43.2 && !isMarshAt?.(x, z)) return false;
    if (isOceanCoordinate(x, z)) return false;
    if (isGrassAt && !isGrassAt(x, z)) return false;
    if (isInsideAthleticArea(x, z, 2.8)) return false;
    if (isInsideParkingLot && isInsideParkingLot(x, z)) return false;
    // Keep off roads & sidewalks (minCurbClearance < 3.4 is street + sidewalk strip)
    if (roadGrid.minCurbClearance(x, z) < 3.5) return false;
    if (collider.touches(x, z, 1.35)) return false;
    return true;
  };

  // The ground never changes during play, so each spot is checked once. The carpet is laid again every few
  // meters, and without this every spot under it was checked again too.
  const lawnGround = new Map<number, number>();
  const LAWN_KEPT = 24_000;

  /** Ground height where grass can grow, NaN where it cannot. */
  const lawnHeight = (gx: number, gz: number, x: number, z: number): number => {
    const key = (gx + 32768) * 65536 + (gz + 32768);
    let y = lawnGround.get(key);
    if (y === undefined) {
      y = isClearForLawn(x, z, getCoastXAtZ(z)) ? getTerrainHeight(x, z) : Number.NaN;
      if (y < 0.25) y = Number.NaN;
      lawnGround.set(key, y);
    }
    return y;
  };

  /** How high fallen leaves lie, NaN where there are none. */
  const litterGround = new Map<number, number>();
  const litterHeight = (gx: number, gz: number, x: number, z: number): number => {
    const key = (gx + 32768) * 65536 + (gz + 32768);
    let y = litterGround.get(key);
    if (y === undefined) {
      y = Number.NaN;
      if (nearTree(x, z) && !isOceanCoordinate(x, z) && !isInsideAthleticArea(x, z, 1)) {
        const lawn = lawnHeight(gx, gz, x, z);
        const curb = Number.isNaN(lawn) ? roadGrid.minCurbClearance(x, z) : 9;
        if (!Number.isNaN(lawn)) y = lawn;
        else if (curb > 3) y = isGrassAt?.(x, z) && !collider.touches(x, z, 0.8) ? getTerrainHeight(x, z) : Number.NaN;
        else if (curb > -0.8 && !collider.touches(x, z, 0.8)) y = ctx.walkHeight?.(x, z) ?? Number.NaN;
      }
      litterGround.set(key, y);
    }
    return y;
  };

  /** Forgets the spots visited longest ago. */
  const trimGround = (kept: Map<number, number>): void => {
    if (kept.size < LAWN_KEPT) return;
    let extra = kept.size - LAWN_KEPT / 2;
    for (const key of kept.keys()) {
      if (extra-- <= 0) break;
      kept.delete(key);
    }
  };

  let now = season();
  const dress = (): void => {
    plantMesh.visible = now === 'spring' || now === 'summer';
    if (now === 'fall') litterMesh ??= layLeaves();
    if (litterMesh) litterMesh.visible = now === 'fall';
  };
  dress();
  onSeason((to) => {
    now = to;
    dress();
    lastUpdateX = Number.NaN;
  });

  const update = (focusX: number, focusZ: number): void => {
    if (!Number.isNaN(lastUpdateX)) {
      const dx = focusX - lastUpdateX;
      const dz = focusZ - lastUpdateZ;
      if (dx * dx + dz * dz < 9.0) return; // only rebuild ring when player moves >= 3m
    }
    lastUpdateX = focusX;
    lastUpdateZ = focusZ;
    trimGround(lawnGround);
    trimGround(litterGround);

    // --- A. Rebuild Dense 3D Summer Grass Carpet & Understory Plants within 36m ---
    const lawnCell = 1.40;
    const lawnRad = 35.0;
    const lawnRadSq = lawnRad * lawnRad;
    const gxMin = Math.floor((focusX - lawnRad) / lawnCell);
    const gxMax = Math.ceil((focusX + lawnRad) / lawnCell);
    const gzMin = Math.floor((focusZ - lawnRad) / lawnCell);
    const gzMax = Math.ceil((focusZ + lawnRad) / lawnCell);

    let lawnCount = 0;
    let plantCount = 0;
    let litterCount = 0;
    // Winter leaves it thin and short
    const [growth, thick] = now === 'winter' ? [0.62, 0.5] : now === 'fall' ? [0.85, 0.7] : [1, 0.78];
    let marshCount = 0;
    for (let gz = gzMin; gz <= gzMax && lawnCount < MAX_LAWN; gz++) {
      for (let gx = gxMin; gx <= gxMax && lawnCount < MAX_LAWN; gx++) {
        // Lush peak-summer clumpy density (~78% occupancy)
        const hKeep = cellHash(gx, gz, 11);
        if (hKeep > 0.78) continue;

        const wx = (gx + 0.15 + cellHash(gx, gz, 23) * 0.70) * lawnCell;
        const wz = (gz + 0.15 + cellHash(gx, gz, 37) * 0.70) * lawnCell;
        const dx = wx - focusX;
        const dz = wz - focusZ;
        const distSq = dx * dx + dz * dz;
        if (distSq > lawnRadSq) continue;

        const dist = Math.sqrt(distSq);
        const edgeFade = dist > 25.0 ? Math.max(0.05, 1.0 - (dist - 25.0) / 10.0) : 1.0;
        if (now === 'fall' && litterCount < MAX_PLANTS && cellHash(gx, gz, 487) < 0.62) {
          const ly = litterHeight(gx, gz, wx, wz);
          if (!Number.isNaN(ly)) {
            const turn = cellHash(gx, gz, 491) * Math.PI * 2;
            const slope = getTerrainPitchRoll(wx, wz, turn);
            const size = (0.6 + cellHash(gx, gz, 499) * 0.7) * edgeFade;
            dummy.position.set(wx, ly + 0.03, wz);
            dummy.rotation.set(slope.pitch, -turn, -slope.roll);
            dummy.scale.set(size, 1, size);
            dummy.updateMatrix();
            litterMesh!.setMatrixAt(litterCount++, dummy.matrix);
          }
        }

        const wy = lawnHeight(gx, gz, wx, wz);
        if (Number.isNaN(wy)) continue;

        const sc = (0.72 + cellHash(gx, gz, 53) * 0.72) * edgeFade * growth;
        const sy = sc * (0.78 + cellHash(gx, gz, 71) * 0.54);

        dummy.position.set(wx, wy, wz);
        dummy.rotation.set(0, cellHash(gx, gz, 89) * Math.PI * 2, 0);
        dummy.scale.set(sc, sy, sc);
        dummy.updateMatrix();
        if (isMarshAt?.(wx, wz)) {
          if (marshCount < MAX_MARSH) {
            marshMesh.setMatrixAt(marshCount, dummy.matrix);
            marshMesh.setColorAt(marshCount++, marshColors[Math.floor(cellHash(gx >> 3, gz >> 3, 101) * 2.2 + cellHash(gx, gz, 103) * 2.7)]);
          }
          continue;
        }
        if (hKeep > thick) continue;
        lawnMesh.setMatrixAt(lawnCount, dummy.matrix);
        lawnMesh.setColorAt(
          lawnCount,
          lawnColors[Math.floor(cellHash(gx, gz, 101) * lawnColors.length)]
        );
        lawnCount++;

        // Scatter leafy summer ferns, hostas & wildflower clumps (~22% of grass cells)
        if (plantMesh.visible && plantCount < MAX_PLANTS && cellHash(gx, gz, 419) < 0.22) {
          const psc = (0.75 + cellHash(gx, gz, 431) * 0.75) * edgeFade;
          dummy.position.set(wx + (cellHash(gx, gz, 443) - 0.5) * 0.5, wy, wz + (cellHash(gx, gz, 457) - 0.5) * 0.5);
          dummy.rotation.set(0, cellHash(gx, gz, 461) * Math.PI * 2, 0);
          dummy.scale.set(psc, psc * (0.82 + cellHash(gx, gz, 467) * 0.45), psc);
          dummy.updateMatrix();
          plantMesh.setMatrixAt(plantCount, dummy.matrix);
          plantMesh.setColorAt(
            plantCount,
            plantColors[Math.floor(cellHash(gx, gz, 479) * plantColors.length)]
          );
          plantCount++;
        }
      }
    }
    lawnMesh.count = lawnCount;
    lawnMesh.instanceMatrix.needsUpdate = true;
    if (lawnMesh.instanceColor) lawnMesh.instanceColor.needsUpdate = true;

    marshMesh.count = marshCount;
    marshMesh.instanceMatrix.needsUpdate = true;
    if (marshMesh.instanceColor) marshMesh.instanceColor.needsUpdate = true;

    plantMesh.count = plantCount;
    plantMesh.instanceMatrix.needsUpdate = true;
    if (plantMesh.instanceColor) plantMesh.instanceColor.needsUpdate = true;

    if (litterMesh) {
      litterMesh.count = litterCount;
      litterMesh.instanceMatrix.needsUpdate = true;
    }

    // --- B. Rebuild Coastal Dune Sea-Oats & Beach Pebbles/Shells ONLY when near the coast! ---
    const focusCoastX = getCoastXAtZ(focusZ);
    if (focusX < focusCoastX - 115) {
      if (duneMesh.count !== 0) duneMesh.count = 0;
      if (pebbleMesh.count !== 0) pebbleMesh.count = 0;
      if (shellMesh.count !== 0) shellMesh.count = 0;
      return;
    }

    // 1. Coastal Sea-Oats tucked along Revere Beach seawall & upper sand dunes (coastX - 41.4 .. coastX - 32.0)
    const duneCell = 1.75;
    const duneRad = 48.0;
    const duneRadSq = duneRad * duneRad;
    const dxMin = Math.floor((focusX - duneRad) / duneCell);
    const dxMax = Math.ceil((focusX + duneRad) / duneCell);
    const dzMin = Math.floor((focusZ - duneRad) / duneCell);
    const dzMax = Math.ceil((focusZ + duneRad) / duneCell);

    let duneCount = 0;
    for (let gz = dzMin; gz <= dzMax && duneCount < MAX_DUNE; gz++) {
      for (let gx = dxMin; gx <= dxMax && duneCount < MAX_DUNE; gx++) {
        const wx = (gx + 0.15 + cellHash(gx, gz, 131) * 0.70) * duneCell;
        const wz = (gz + 0.15 + cellHash(gx, gz, 149) * 0.70) * duneCell;
        const ddx = wx - focusX;
        const ddz = wz - focusZ;
        const distSq = ddx * ddx + ddz * ddz;
        if (distSq > duneRadSq) continue;
        const coastX = getCoastXAtZ(wz);
        const distFromSeawall = wx - (coastX - 41.5);
        if (distFromSeawall < 0.4 || distFromSeawall > 9.5) continue;
        // Denser right beside the seawall, tapering naturally out onto upper dry sand
        const chance = distFromSeawall < 3.6 ? 0.56 : 0.24;
        if (cellHash(gx, gz, 163) > chance) continue;

        if (isOceanCoordinate(wx, wz) || onPromenade(wx, wz, 0.2)) continue;
        const wy = getTerrainHeight(wx, wz);
        if (wy < 0.75) continue;

        const dist = Math.sqrt(distSq);
        const fade = dist > 36.0 ? Math.max(0.05, 1.0 - (dist - 36.0) / 12.0) : 1.0;
        const sc = (0.72 + cellHash(gx, gz, 179) * 0.65) * fade;

        dummy.position.set(wx, wy, wz);
        dummy.rotation.set(0, cellHash(gx, gz, 193) * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.82 + cellHash(gx, gz, 211) * 0.48), sc);
        dummy.updateMatrix();
        duneMesh.setMatrixAt(duneCount, dummy.matrix);
        duneMesh.setColorAt(
          duneCount,
          duneColors[Math.floor(cellHash(gx, gz, 227) * duneColors.length)]
        );
        duneCount++;
      }
    }
    duneMesh.count = duneCount;
    duneMesh.instanceMatrix.needsUpdate = true;
    if (duneMesh.instanceColor) duneMesh.instanceColor.needsUpdate = true;

    // 2. Beach Pebbles & Quahog Clam Shells across open Revere Beach sand within 28m
    const beachCell = 1.65;
    const beachRad = 28.0;
    const beachRadSq = beachRad * beachRad;
    const bxMin = Math.floor((focusX - beachRad) / beachCell);
    const bxMax = Math.ceil((focusX + beachRad) / beachCell);
    const bzMin = Math.floor((focusZ - beachRad) / beachCell);
    const bzMax = Math.ceil((focusZ + beachRad) / beachCell);

    let pebbleCount = 0;
    let shellCount = 0;
    for (let gz = bzMin; gz <= bzMax; gz++) {
      for (let gx = bxMin; gx <= bxMax; gx++) {
        const wx = (gx + 0.1 + cellHash(gx, gz, 251) * 0.8) * beachCell;
        const wz = (gz + 0.1 + cellHash(gx, gz, 263) * 0.8) * beachCell;
        const ddx = wx - focusX;
        const ddz = wz - focusZ;
        const distSq = ddx * ddx + ddz * ddz;
        if (distSq > beachRadSq) continue;
        const coastX = getCoastXAtZ(wz);
        if (wx < coastX - 40.5 || wx > coastX - 2.5) continue;
        if (isOceanCoordinate(wx, wz) || isGrassAt?.(wx, wz)) continue;
        const wy = getTerrainHeight(wx, wz);
        if (wy < 0.05) continue;

        const kindRoll = cellHash(gx, gz, 277);
        if (kindRoll < 0.34 && pebbleCount < MAX_PEBBLES) {
          const slope = getTerrainPitchRoll(wx, wz, 0);
          const s = 0.58 + cellHash(gx, gz, 293) * 1.15;
          dummy.position.set(wx, wy + 0.012, wz);
          dummy.rotation.set(slope.pitch, cellHash(gx, gz, 307) * Math.PI * 2, -slope.roll);
          dummy.scale.set(
            s * (0.85 + cellHash(gx, gz, 313) * 0.45),
            s * 0.42,
            s * (0.85 + cellHash(gx, gz, 331) * 0.45)
          );
          dummy.updateMatrix();
          pebbleMesh.setMatrixAt(pebbleCount, dummy.matrix);
          pebbleMesh.setColorAt(
            pebbleCount,
            pebbleColors[Math.floor(cellHash(gx, gz, 347) * pebbleColors.length)]
          );
          pebbleCount++;
        } else if (kindRoll >= 0.34 && kindRoll < 0.54 && wx > coastX - 28.0 && shellCount < MAX_SHELLS) {
          const s = 0.72 + cellHash(gx, gz, 359) * 0.85;
          dummy.position.set(wx, wy + 0.010, wz);
          dummy.rotation.set(0, cellHash(gx, gz, 373) * Math.PI * 2, 0);
          dummy.scale.set(s, s * 0.52, s * 0.85);
          dummy.updateMatrix();
          shellMesh.setMatrixAt(shellCount, dummy.matrix);
          shellMesh.setColorAt(
            shellCount,
            shellColors[Math.floor(cellHash(gx, gz, 389) * shellColors.length)]
          );
          shellCount++;
        }
      }
    }
    pebbleMesh.count = pebbleCount;
    pebbleMesh.instanceMatrix.needsUpdate = true;
    if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true;

    shellMesh.count = shellCount;
    shellMesh.instanceMatrix.needsUpdate = true;
    if (shellMesh.instanceColor) shellMesh.instanceColor.needsUpdate = true;
  };

  return { update };
}
