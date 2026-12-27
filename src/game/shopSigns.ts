/** Lettered signs on real shops, listed in src/data/shopSigns.json. All share one picture, so those of a stretch of street are one thing to draw. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY, type BuildingData } from '../data/revereCity';
import signsFile from '../data/shopSigns.json';
import { blockFloor, isPhotoBlock } from './revereBlocks';
import { getChunkKey, releaseGeometryCpuArraysOnUpload, type SpatialChunkManager } from './spatialChunks';

interface ShopSign {
  at: number[];
  along: number;
  y: number;
  w: number;
  h: number;
  text: string;
  sub?: string;
  bg: string;
  ink: string;
  /** Colored border. */
  edge?: string;
  /** Handwriting instead of block letters. */
  script?: boolean;
  /** Both lines the same size. */
  even?: boolean;
  /** Three colored stripes on each side of the text. */
  stripes?: string[];
  /** Direction the wall with the sign faces, if it is not the building's front. */
  face?: number;
  /** Sticks out from the wall and is read from either side. */
  blade?: boolean;
}

const WIDE = 512;
const PER_METER = 110;
/** Next to each other in the picture. Phones halve its longer side, so the closer to a square it is, the sharper the letters stay. */
const COLUMNS = 4;
const GAP = 6;
/** The narrow sides of all signs take their color from a strip below them. */
const EDGE = '#3a3b3e';
const STRIP = 24;
/** Signs in the same square of the city are drawn in one go (m). */
const SQUARE = 120;

function letter(g: CanvasRenderingContext2D, s: ShopSign, x: number, y: number, w: number, h: number): void {
  g.fillStyle = s.bg;
  g.fillRect(x, y, w, h);
  if (s.edge) {
    g.strokeStyle = s.edge;
    g.lineWidth = Math.max(3, h * 0.05);
    g.strokeRect(x + g.lineWidth, y + g.lineWidth, w - g.lineWidth * 2, h - g.lineWidth * 2);
  }
  s.stripes?.forEach((color, i) => {
    g.fillStyle = color;
    for (const x0 of [x + w * 0.02, x + w * 0.66]) g.fillRect(x0, y + h * (0.2 + i * 0.22), w * 0.32, h * 0.15);
  });
  g.fillStyle = s.ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const line = (text: string, middle: number, size: number, script = false): void => {
    g.font = script ? `italic 600 ${size}px Georgia, 'Times New Roman', serif` : `800 ${size}px 'Arial Narrow', Arial, sans-serif`;
    g.fillText(text, x + w / 2, y + h * middle, w * (s.stripes ? 0.29 : 0.88));
  };
  if (!s.sub) line(s.text, 0.53, h * 0.62, s.script);
  else if (s.even) {
    line(s.text, 0.31, h * (s.blade ? 0.2 : 0.4), s.blade);
    line(s.sub, s.blade ? 0.6 : 0.72, h * (s.blade ? 0.3 : 0.4));
  } else {
    line(s.sub, 0.22, h * 0.24);
    line(s.text, 0.64, h * 0.5);
  }
}

const signs = (signsFile as { signs: ShopSign[] }).signs;

/** True for buildings with their own lettering here, so they do not also get a made-up sign. */
export const hasShopSign = (b: BuildingData): boolean => b.ob !== undefined && signs.some((s) => Math.hypot(b.ob![0] - s.at[0], b.ob![1] - s.at[1]) < 2);

/** The longest wall facing the street: its middle, the way it faces and its length. */
function frontOf(b: BuildingData, face = b.f ?? 0): { x: number; z: number; nx: number; nz: number; length: number } {
  const [fx, fz] = [Math.sin(face), Math.cos(face)];
  const [cx, cz] = [b.ob![0], b.ob![1]];
  let best = -Infinity;
  let front = { x: cx, z: cz, nx: fx, nz: fz, length: 4 };
  b.p.forEach((p, i) => {
    const q = b.p[(i + 1) % b.p.length];
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < 0.5) return;
    const [x, z] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let [nx, nz] = [-(q[1] - p[1]) / length, (q[0] - p[0]) / length];
    if (nx * (x - cx) + nz * (z - cz) < 0) [nx, nz] = [-nx, -nz];
    const score = (nx * fx + nz * fz) * 20 + Math.min(length, 24);
    if (score > best) [best, front] = [score, { x, z, nx, nz, length }];
  });
  return front;
}

/** Returns the material, which glows at night with the rest of the shop windows. */
export function buildShopSigns(parent: THREE.Object3D, chunkMgr: SpatialChunkManager): THREE.MeshStandardMaterial {
  const sizes = signs.map((s): [number, number] => {
    const scale = Math.min(1, WIDE / (s.w * PER_METER));
    return [Math.round(s.w * PER_METER * scale), Math.round(s.h * PER_METER * scale)];
  });
  // Each goes into the column that is the shortest so far
  const tops = new Array<number>(COLUMNS).fill(0);
  const spots = sizes.map(([, h]): [number, number] => {
    const c = tops.indexOf(Math.min(...tops));
    const y = tops[c];
    tops[c] += h + GAP;
    return [c * (WIDE + GAP), y];
  });
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * (WIDE + GAP) - GAP;
  canvas.height = Math.max(...tops) + STRIP;
  const g = canvas.getContext('2d')!;
  g.fillStyle = EDGE;
  g.fillRect(0, 0, canvas.width, canvas.height);
  signs.forEach((s, i) => letter(g, s, ...spots[i], ...sizes[i]));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0x9a958c, emissiveIntensity: 0, roughness: 0.6 });

  const squares = new Map<string, { flat: THREE.BufferGeometry[]; blades: THREE.BufferGeometry[] }>();
  signs.forEach((s, i) => {
    const b = REVERE_CITY.buildings.find((o) => {
      const { ob } = o.was ?? o;
      return ob && Math.hypot(ob[0] - s.at[0], ob[1] - s.at[1]) < 2;
    });
    if (!b) return;
    const f = frontOf(b, s.face);
    // Left to right for someone standing in the street and looking at the shop
    const [rx, rz] = [f.nz, -f.nx];
    const out = s.blade ? s.w / 2 + 0.25 : 0.24;
    const t = (s.along * (f.length - (s.blade ? 0.6 : s.w))) / 2;
    const [x, z] = [f.x + rx * t + f.nx * out, f.z + rz * t + f.nz * out];
    const thick = s.blade ? 0.28 : 0.1;
    const box = new THREE.BoxGeometry(s.w, s.h, thick);
    const uv = box.getAttribute('uv') as THREE.BufferAttribute;
    const [px, py] = spots[i];
    const [pw, ph] = sizes[i];
    // The last two of its six sides are the front and the back
    for (let k = 0; k < 16; k++) uv.setXY(k, 0.5, STRIP / 2 / canvas.height);
    for (let k = 16; k < 24; k++) uv.setXY(k, (px + uv.getX(k) * pw) / canvas.width, 1 - (py + (1 - uv.getY(k)) * ph) / canvas.height);
    box.rotateY(Math.atan2(f.nx, f.nz) + (s.blade ? Math.PI / 2 : 0));
    box.translate(x, (isPhotoBlock(b) ? blockFloor(b) : getTerrainHeight(f.x, f.z)) + s.y, z);
    const key = getChunkKey(x, z, SQUARE);
    let square = squares.get(key);
    if (!square) squares.set(key, (square = { flat: [], blades: [] }));
    (s.blade ? square.blades : square.flat).push(box);
  });

  for (const { flat, blades } of squares.values()) for (const boxes of [flat, blades]) {
    if (boxes.length === 0) continue;
    const all = mergeGeometries(boxes);
    boxes.forEach((box) => box.dispose());
    all.computeBoundingSphere();
    const { center, radius } = all.boundingSphere!;
    releaseGeometryCpuArraysOnUpload(all);
    const mesh = new THREE.Mesh(all, material);
    // Those that stick out from the wall throw a shadow on it
    mesh.castShadow = boxes === blades;
    parent.add(mesh);
    chunkMgr.register(mesh, center.x, center.z, radius, 260, mesh.castShadow ? 60 : 0);
  }
  return material;
}
