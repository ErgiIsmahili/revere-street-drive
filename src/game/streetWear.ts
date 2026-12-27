/**
 * What use leaves on Revere's streets: oil where cars wait at lights and stop signs, crosswalks worn away by tires, notices
 * stapled to the wooden poles, gray signal cabinets with stickers on them, and the carts for trash and recycling that stand
 * beside the houses.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTerrainHeight, getTerrainPitchRoll } from '../data/elevation';
import { buildChunkedInstancedMesh, type InstancedPlacement, type SpatialChunkManager } from './spatialChunks';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import { drivewaysNear, extraWalk, standAt } from './revereGround';
import { houseBarrels, isPavedYard } from './revereHouses';
import type { StopLine } from './trafficAndSigns';
import { isPhoneMode } from './phoneMode';
import { spotHash, stainMaterial, stainUv, WEAR_NOISE, wearGroup, wearSwitch, type Stain } from './wear';

/** Gives every corner of a shape one color. */
function painted(g: THREE.BufferGeometry, tone: (y: number) => number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) colors.fill(tone(pos.getY(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** A cart with wheels: narrower at the foot, a lid that slopes to the front, and a bar to pull it by. Its front looks to +z. */
function cart(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(0.58, 0.86, 0.62).translate(0, 0.53, 0);
  const lid = new THREE.BoxGeometry(0.62, 0.07, 0.7).translate(0, 0.99, 0.01);
  for (const [g, foot] of [[body, 0.78], [lid, 1]] as const) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      if (g === body && pos.getY(i) < 0.5) pos.setXYZ(i, pos.getX(i) * foot, pos.getY(i), pos.getZ(i) * foot);
      else if (g === lid && pos.getZ(i) > 0) pos.setY(i, pos.getY(i) - 0.05);
    }
  }
  const parts = [
    painted(body, (y) => (y < 0.5 ? 0.62 : 0.95)),
    painted(lid, () => 1.15),
    painted(new THREE.BoxGeometry(0.46, 0.045, 0.045).translate(0, 0.95, -0.4), () => 0.8),
    painted(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 8).rotateZ(Math.PI / 2).translate(0, 0.12, -0.24), () => 0.12),
  ];
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  parts.forEach((g) => g.dispose());
  merged.computeVertexNormals();
  return merged;
}

export function buildCarts(parent: THREE.Object3D, chunkMgr: SpatialChunkManager): void {
  const spots = houseBarrels.map(([x, z, ry, colorHex]): InstancedPlacement => ({ x, y: getTerrainHeight(x, z) + 0.05, z, ry, colorHex, sy: 0.94 + 0.1 * spotHash(x, z) }));
  const plastic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.02 });
  buildChunkedInstancedMesh(cart(), plastic, spots, parent, chunkMgr, { chunkSize: 200, maxDist: 120, useColors: true, receiveShadow: true, castShadow: true, shadowDist: 25 });
}

/** Flat on the ground: one of the stains from wear.ts, a meter wide and long. */
function stainOnGround(kind: Stain, alpha: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const [u0, v0, u1, , , v1] = stainUv(kind);
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v1, u1, v1, u0, v0, u1, v0], 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(4).fill([0.016, 0.015, 0.017, alpha]).flat(), 4));
  return g;
}

/** Drips in the middle of the lane where cars stand and wait. */
function oilAtStopLines(parent: THREE.Object3D, chunkMgr: SpatialChunkManager, lines: readonly StopLine[]): void {
  const [spots, bands]: InstancedPlacement[][] = [[], []];
  for (const { x, z, dirX, dirZ, kind } of lines) {
    const heading = Math.atan2(dirX, -dirZ);
    const lay = (list: InstancedPlacement[], behind: number, aside: number, sx: number, sz: number): void => {
      const [px, pz] = [x - dirX * behind - dirZ * aside, z - dirZ * behind + dirX * aside];
      const slope = getTerrainPitchRoll(px, pz, heading, 1.2);
      list.push({ x: px, y: getTerrainHeight(px, pz) + 0.146, z: pz, rx: slope.pitch, ry: -heading, rz: -slope.roll, sx, sz });
    };
    const busy = kind === 'signal' ? 5 : 3;
    for (let i = 0; i < busy; i++) {
      const [a, b, c] = [spotHash(x, z, i * 3 + 1), spotHash(x, z, i * 3 + 2), spotHash(x, z, i * 3 + 3)];
      lay(spots, 1.6 + i * 1.7 + a, (b - 0.5) * 0.8, 0.35 + 0.75 * c, 0.5 + 1.3 * c * a);
    }
    lay(bands, 5.2, 0, 1.25, kind === 'signal' ? 9 : 6.5);
  }
  const mat = stainMaterial({ roughness: 0.55, polygonOffsetFactor: -2 });
  for (const [list, shape] of [[spots, stainOnGround('spot', 0.5)], [bands, stainOnGround('smear', 0.34)]] as const) {
    buildChunkedInstancedMesh(shape, mat, list, parent, chunkMgr, { chunkSize: 260, maxDist: 75, receiveShadow: true });
  }
}

/** Notices with a headline, a picture and strips to tear off. */
function noticeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  [c.width, c.height] = [96, 128];
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3f1ea';
  g.fillRect(0, 0, 96, 128);
  g.fillStyle = '#26282b';
  g.fillRect(10, 9, 76, 11);
  g.fillStyle = '#8b8f92';
  g.fillRect(20, 27, 56, 40);
  g.fillStyle = '#4a4d50';
  for (const [y, w] of [[74, 70], [82, 62], [90, 74], [98, 40]]) g.fillRect(12, y, w, 3);
  for (let i = 1; i < 8; i++) g.fillRect(i * 12, 108, 1, 20);
  g.clearRect(37, 108, 11, 20);
  g.clearRect(73, 108, 11, 20);
  g.fillStyle = 'rgba(120,104,70,0.25)';
  g.fillRect(0, 0, 96, 5);
  g.fillRect(0, 60, 4, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Notices and what is left of older ones, on some of the wooden poles along the main streets. `ix`, `iz` is the way to the street. */
export function postNotices(parent: THREE.Object3D, chunkMgr: SpatialChunkManager, poles: { x: number; y: number; z: number; ix: number; iz: number; main: boolean }[]): void {
  if (isPhoneMode()) return;
  const spots: InstancedPlacement[] = [];
  for (const { x, y, z, ix, iz, main } of poles) {
    const luck = (k: number): number => spotHash(x, z, k);
    if (luck(1) > (main ? 0.55 : 0.1)) continue;
    const count = 1 + Math.floor(luck(2) * 2.6);
    for (let i = 0; i < count; i++) {
      // Around the side away from the number plate, where people walk by
      const turn = Math.atan2(ix, iz) + Math.PI + (luck(3 + i) - 0.5) * 2.6;
      const size = 0.65 + 0.45 * luck(6 + i);
      spots.push({
        x: x + Math.sin(turn) * 0.166, y: y + 1.25 + i * 0.3 + 0.12 * luck(9 + i), z: z + Math.cos(turn) * 0.166, ry: turn, rz: (luck(12 + i) - 0.5) * 0.16, sx: size, sy: size,
        colorHex: [0xf6f4ec, 0xf6f4ec, 0xe9e2c8, 0xd9e36a, 0xf0b26a, 0xc9d8e6][Math.floor(luck(15 + i) * 6)],
      });
    }
  }
  const paper = new THREE.MeshStandardMaterial({ map: noticeTexture(), alphaTest: 0.5, roughness: 0.95 });
  buildChunkedInstancedMesh(new THREE.PlaneGeometry(0.22, 0.29), paper, spots, wearGroup(parent), chunkMgr, { chunkSize: 240, maxDist: 45, useColors: true, receiveShadow: true });
}

/** Doors, vents, dirt and a few stickers of a signal cabinet. The left half is for the front, the right half for the sides. */
function cabinetTexture(): THREE.CanvasTexture {
  const [W, H] = [256, 192];
  const c = document.createElement('canvas');
  [c.width, c.height] = [W, H];
  const g = c.getContext('2d')!;
  g.fillStyle = '#b4b8b8';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(40,44,46,0.55)';
  g.lineWidth = 2;
  g.strokeRect(6, 8, 116, 172);
  g.strokeRect(20, 24, 44, 30);
  g.fillStyle = 'rgba(40,44,46,0.5)';
  for (let k = 0; k < 7; k++) g.fillRect(28, 128 + k * 6, 72, 2.5);
  g.fillStyle = '#54595b';
  g.fillRect(104, 84, 7, 26);
  for (const [x, y, w, h, tone] of [[72, 30, 22, 13, '#c44a38'], [78, 52, 13, 13, '#2d5e8c'], [30, 70, 26, 17, '#e8e4d4'], [168, 66, 18, 24, '#e6dfc6'], [196, 78, 14, 14, '#3a7a4d']] as const) {
    g.fillStyle = tone;
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(250,250,245,0.75)';
    g.fillRect(x + 3, y + h * 0.4, w - 6, 2.5);
  }
  // Where stickers were scraped off, and dirt from the street
  g.fillStyle = 'rgba(232,230,220,0.35)';
  g.fillRect(58, 96, 24, 15);
  g.fillRect(212, 40, 22, 26);
  for (let x = 0; x < W; x += 3) {
    const tall = 30 + 34 * spotHash(x, 1);
    const s = g.createLinearGradient(0, H - tall, 0, H);
    s.addColorStop(0, 'rgba(58,50,36,0)');
    s.addColorStop(1, 'rgba(58,50,36,0.5)');
    g.fillStyle = s;
    g.fillRect(x, H - tall, 3, tall);
    g.fillStyle = `rgba(48,44,36,${0.13 * spotHash(x, 2)})`;
    g.fillRect(x, 0, 3, 40 + 120 * spotHash(x, 3));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The cabinet with the controls of each set of lights, at the back of the sidewalk on whichever corner has room. */
function signalCabinets(parent: THREE.Object3D, chunkMgr: SpatialChunkManager, lines: readonly StopLine[], roadGrid: RoadClearanceGrid, collider: SpatialColliderGrid, inLot: (x: number, z: number) => boolean): void {
  const corners: { x: number; z: number; n: number }[] = [];
  for (const l of lines) {
    if (l.kind !== 'signal') continue;
    const known = corners.find((c) => Math.hypot(c.x / c.n - l.x, c.z / c.n - l.z) < 32);
    if (known) Object.assign(known, { x: known.x + l.x, z: known.z + l.z, n: known.n + 1 });
    else corners.push({ x: l.x, z: l.z, n: 1 });
  }
  const spots: InstancedPlacement[] = [];
  for (const c of corners) {
    const [mx, mz] = [c.x / c.n, c.z / c.n];
    let found = false;
    for (let reach = 10; reach < 26 && !found; reach += 2) for (let k = 0; k < 12 && !found; k++) {
      const turn = ((k + spotHash(mx, mz)) / 12) * Math.PI * 2;
      const [x, z] = [mx + Math.sin(turn) * reach, mz + Math.cos(turn) * reach];
      const past = roadGrid.minCurbClearance(x, z) - extraWalk(x, z, roadGrid);
      if (past < 2.1 || past > 3.4 || collider.touches(x, z, 0.8) || inLot(x, z) || isPavedYard(x, z) || drivewaysNear(x, z, 3.5).length) continue;
      // Its front to the street
      const near = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => (q * Math.PI) / 4).reduce((a, b) => (roadGrid.minCurbClearance(x + Math.sin(b), z + Math.cos(b)) < roadGrid.minCurbClearance(x + Math.sin(a), z + Math.cos(a)) ? b : a));
      spots.push({ x, y: standAt(x, z, roadGrid) - 0.05, z, ry: near });
      found = true;
    }
  }
  const box = new THREE.BoxGeometry(0.76, 1.32, 0.48).translate(0, 0.8, 0);
  // Sides in the order +x, -x, +y, -y, +z, -z: the doors at the front, the plain half on all others
  const uv = box.getAttribute('uv');
  for (let i = 0; i < 24; i++) {
    const side = Math.floor(i / 4);
    if (side === 2 || side === 3) uv.setXY(i, 0.95, 0.95);
    else uv.setXY(i, uv.getX(i) * 0.5 + (side === 4 ? 0 : 0.5), uv.getY(i));
  }
  const foot = new THREE.BoxGeometry(0.94, 0.3, 0.66);
  const plain = foot.getAttribute('uv');
  for (let i = 0; i < plain.count; i++) plain.setXY(i, 0.9, 0.9);
  const metal = new THREE.MeshStandardMaterial({ map: cabinetTexture(), roughness: 0.6, metalness: 0.25 });
  buildChunkedInstancedMesh(mergeGeometries([box, foot]), metal, spots, parent, chunkMgr, { chunkSize: 300, maxDist: 110, castShadow: true, receiveShadow: true, shadowDist: 40 });
}

export function buildStreetWear(parent: THREE.Object3D, roadGrid: RoadClearanceGrid, collider: SpatialColliderGrid, chunkMgr: SpatialChunkManager, lines: readonly StopLine[], inLot: (x: number, z: number) => boolean): void {
  buildCarts(parent, chunkMgr);
  if (isPhoneMode()) return;
  const group = wearGroup(parent);
  oilAtStopLines(group, chunkMgr, lines);
  signalCabinets(group, chunkMgr, lines, roadGrid, collider, inLot);
}

/** White paint worn by tires and weather, so the asphalt shows through where most cars drive over it. */
export function wornPaint(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  if (isPhoneMode()) return material;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWear = wearSwitch;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaintAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWear;\nvarying vec3 vPaintAt;\n${WEAR_NOISE}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        if (uWear > 0.5) {
          vec2 w = vPaintAt.xz;
          float near = 1.0 - smoothstep(18.0, 60.0, length(vViewPosition));
          // Some crossings were painted last year, others long ago
          float old = 0.25 + 0.75 * wearNoise(w * 0.021 + 4.0);
          float chips = wearNoise(w * 9.0) * 0.45 + wearNoise(w * 31.0) * 0.55;
          float driven = wearNoise(w * 0.55) * 0.6 + wearNoise(w * 1.7) * 0.4;
          float left = 1.0 - old * smoothstep(0.30, 0.85, driven + 0.55 * (chips - 0.5) * near);
          if (left < 0.3) discard;
          diffuseColor.rgb *= 0.90 + 0.10 * mix(0.5, chips, near) - 0.10 * old * driven;
          diffuseColor.rgb = mix(vec3(0.085, 0.086, 0.09), diffuseColor.rgb, 0.3 + 0.7 * left);
        }`);
  };
  material.customProgramCacheKey = () => 'revere-worn-paint';
  return material;
}
