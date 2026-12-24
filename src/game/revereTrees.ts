/**
 * Revere's trees, standing where the state's one-metre canopy map shows them and as wide as their real crowns.
 *
 * Each tree is one of four shapes built from small leaf clusters. Clusters are lit as if they lay on a smooth
 * crown, so no card turns black from behind. Far neighborhoods use a version with about a quarter of the triangles.
 */
import * as THREE from 'three';
import treesFile from '../data/revereTrees.json';
import { getDistrictName, isOceanCoordinate } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { buildChunkedInstancedMesh, InstancedPlacement, SpatialChunkManager } from './spatialChunks';

export interface TreeSpot {
  x: number;
  z: number;
  /** Crown radius in meters. */
  r: number;
  evergreen: boolean;
}

/** The trees on the canopy map whose neighborhood passes `inRegion`. */
export function mappedTrees(inRegion: (district: string) => boolean): TreeSpot[] {
  const raw = atob((treesFile as { trees: string }).trees);
  const out: TreeSpot[] = [];
  for (let i = 0; i + 3 < raw.length; i += 4) {
    const v = (raw.charCodeAt(i) | (raw.charCodeAt(i + 1) << 8) | (raw.charCodeAt(i + 2) << 16) | (raw.charCodeAt(i + 3) << 24)) >>> 0;
    const x = (v & 8191) - 3080 + (((v * 7) % 11) / 11 - 0.5) * 0.7;
    const z = ((v >>> 13) & 8191) - 3230 + (((v * 13) % 17) / 17 - 0.5) * 0.7;
    if (inRegion(getDistrictName(x, z))) out.push({ x, z, r: ((v >>> 26) & 31) * 0.2, evergreen: v >>> 31 === 1 });
  }
  return out;
}

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- leaves

const CELL = 512;
/** Atlas quarters: leaf clusters, finer leaf clusters, needles, bark. */
const LEAF = 0;
const FINE = 1;
const NEEDLE = 2;
const BARK = 3;

function drawFoliage(): THREE.DataTexture {
  const S = CELL * 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const R = rng(907);
  const shade = (h: number, s: number, l: number) => `hsl(${h + (R() - 0.5) * 12}, ${s}%, ${l + (R() - 0.5) * 6}%)`;

  const cluster = (cell: number, count: number, len: number, wide: number, hue: number): void => {
    const [ox, oy] = [(cell % 2) * CELL + CELL / 2, Math.floor(cell / 2) * CELL + CELL / 2];
    const lobes = Array.from({ length: 7 }, (_, i) => 0.6 + R() * 0.2 + (i % 2) * 0.2);
    const edge = (a: number): number => {
      const t = ((a / (Math.PI * 2)) * 7 + 7) % 7;
      const i = Math.floor(t);
      return lobes[i] + (lobes[(i + 1) % 7] - lobes[i]) * (t - i);
    };
    for (let i = 0; i < count; i++) {
      const depth = i / count;
      const a = R() * Math.PI * 2;
      // Thinner toward the rim, with a few strays, so a cluster never reads as a disc
      const d = Math.pow(R(), i % 5 ? 0.62 : 0.36) * edge(a) * (CELL / 2 - len * 0.75);
      const [x, y] = [ox + Math.cos(a) * d, oy + Math.sin(a) * d];
      const turn = a + (R() - 0.5) * 2.4;
      const l = len * (0.7 + R() * 0.5);
      const w = l * wide;
      g.save();
      g.translate(x, y);
      g.rotate(turn);
      g.fillStyle = shade(hue, 50 + depth * 6, 8 + depth * 15);
      g.beginPath();
      g.moveTo(-l / 2, 0);
      g.quadraticCurveTo(-l * 0.1, -w, l / 2, 0);
      g.quadraticCurveTo(-l * 0.1, w, -l / 2, 0);
      g.fill();
      g.strokeStyle = 'rgba(20,34,12,0.28)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-l * 0.45, 0);
      g.lineTo(l * 0.4, 0);
      g.stroke();
      g.restore();
    }
  };
  cluster(LEAF, 300, 50, 0.42, 92);
  cluster(FINE, 520, 34, 0.34, 84);

  // Needles: drooping sprays off a central twig
  {
    const [ox, oy] = [CELL / 2, CELL + CELL / 2];
    for (let i = 0; i < 1500; i++) {
      const t = R();
      const side = R() < 0.5 ? -1 : 1;
      const reach = (1 - t * 0.72) * 215 * Math.sqrt(R());
      const x = ox + side * reach;
      const y = oy + 205 - t * 420 + reach * 0.34;
      g.strokeStyle = shade(122, 26, 9 + (i / 1500) * 15);
      g.lineWidth = 3.2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + side * (10 + R() * 14), y + 9 + R() * 12);
      g.stroke();
    }
  }

  // Bark: gray-brown with vertical furrows
  {
    const [ox, oy] = [CELL, CELL];
    g.fillStyle = '#6d6257';
    g.fillRect(ox, oy, CELL, CELL);
    for (let i = 0; i < 520; i++) {
      const x = ox + 3 + R() * (CELL - 6);
      const y = oy + R() * CELL;
      g.strokeStyle = R() < 0.55 ? `rgba(38,31,26,${0.16 + R() * 0.3})` : `rgba(168,156,140,${0.08 + R() * 0.2})`;
      g.lineWidth = 1.5 + R() * 5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (R() - 0.5) * 9, Math.min(oy + CELL, y + 30 + R() * 90));
      g.stroke();
    }
  }

  // Empty pixels take the color of nearby leaves, so shrunken copies have no dark outline
  const img = g.getImageData(0, 0, S, S);
  const px = img.data;
  const fill: [number, number, number][] = [[38, 60, 20], [44, 64, 24], [29, 45, 27], [92, 82, 72]];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    if (px[i + 3] < 250) {
      const c = fill[(y >= CELL ? 2 : 0) + (x >= CELL ? 1 : 0)];
      const a = px[i + 3] / 255;
      for (let k = 0; k < 3; k++) px[i + k] = px[i + k] * a + c[k] * (1 - a);
    }
  }
  const tex = new THREE.DataTexture(new Uint8Array(px.buffer.slice(0)), S, S, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------- shapes

/** One tree, one meter across from trunk to crown edge and one meter tall, stretched to size where it stands. */
class TreeShape {
  private p: number[] = [];
  private n: number[] = [];
  private u: number[] = [];
  private c: number[] = [];
  private ix: number[] = [];

  private vertex(p: THREE.Vector3, n: THREE.Vector3, cell: number, u: number, v: number, shade: number): number {
    this.p.push(p.x, p.y, p.z);
    this.n.push(n.x, n.y, n.z);
    const pad = 0.012;
    this.u.push(((cell % 2) + pad + u * (1 - 2 * pad)) / 2, (Math.floor(cell / 2) + pad + v * (1 - 2 * pad)) / 2);
    this.c.push(shade, shade, shade);
    return this.p.length / 3 - 1;
  }

  /** Tapered limb with the given number of sides. */
  limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, tall: number): void {
    // Radii are in meters across a tree of `tall` meters, so sideways and upward scales are handled by the caller
    const axis = b.clone().sub(a).normalize();
    const e1 = new THREE.Vector3(1, 0, 0).cross(axis);
    if (e1.lengthSq() < 0.01) e1.set(0, 0, 1).cross(axis);
    e1.normalize();
    const e2 = axis.clone().cross(e1);
    const base = this.p.length / 3;
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      const n = e1.clone().multiplyScalar(Math.cos(t)).addScaledVector(e2, Math.sin(t));
      this.vertex(a.clone().addScaledVector(n, ra), n, BARK, i / sides, 1, 0.6);
      this.vertex(b.clone().addScaledVector(n, rb), n, BARK, i / sides, 1 - Math.min(1, tall), 0.46);
    }
    for (let i = 0; i < sides; i++) {
      const q = base + i * 2;
      this.ix.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
    }
  }

  /** A square of leaves centered at `at`, facing roughly along `face`, lit with `light`. */
  card(at: THREE.Vector3, face: THREE.Vector3, light: THREE.Vector3, half: number, tallness: number, roll: number, cell: number, shade: number): void {
    const f = face.clone().normalize();
    const e1 = new THREE.Vector3(0, 1, 0).cross(f);
    if (e1.lengthSq() < 0.02) e1.set(1, 0, 0);
    e1.normalize();
    const e2 = f.clone().cross(e1);
    const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
    const ax = e1.clone().multiplyScalar(cr).addScaledVector(e2, sr);
    const ay = e2.clone().multiplyScalar(cr).addScaledVector(e1, -sr);
    const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => {
      const q = ax.clone().multiplyScalar(s * half).addScaledVector(ay, t * half);
      q.y *= tallness;
      return this.vertex(at.clone().add(q), light, cell, (s + 1) / 2, (1 - t) / 2, shade);
    });
    this.ix.push(v[0], v[1], v[2], v[0], v[2], v[3]);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.ix);
    return g;
  }
}

interface Kind {
  /** Bottom of the leaves, as a share of the height. */
  foot: number;
  cell: number;
  /** Crown lumps: center x, y, z and radius, in crown widths and heights. */
  lumps: [number, number, number, number][];
  cards: number;
  size: number;
  /** Height in meters for a crown radius in meters. */
  tall: (r: number) => number;
  trunk: number;
  /** Crown radius over height, so leaves are not stretched. */
  even: number;
}

const KINDS: Record<'maple' | 'oak' | 'street', Kind> = {
  maple: { foot: 0.24, cell: LEAF, cards: 150, size: 0.3, trunk: 0.034, even: 0.4, tall: (r) => 2.0 * r + 2.4,
    lumps: [[0, 0.58, 0, 0.74], [0.42, 0.5, 0.16, 0.5], [-0.38, 0.52, 0.3, 0.52], [0.05, 0.48, -0.46, 0.5], [-0.1, 0.78, 0.02, 0.5]] },
  oak: { foot: 0.26, cell: LEAF, cards: 170, size: 0.28, trunk: 0.038, even: 0.43, tall: (r) => 1.75 * r + 2.6,
    lumps: [[0.5, 0.55, 0.1, 0.5], [-0.46, 0.6, 0.28, 0.52], [0, 0.72, -0.1, 0.56], [0.08, 0.5, 0.52, 0.46], [-0.2, 0.48, -0.5, 0.5], [0.36, 0.7, -0.36, 0.44]] },
  street: { foot: 0.3, cell: FINE, cards: 84, size: 0.42, trunk: 0.032, even: 0.35, tall: (r) => 2.3 * r + 1.6,
    lumps: [[0, 0.52, 0, 0.8], [0.1, 0.7, -0.06, 0.66], [-0.08, 0.84, 0.06, 0.42]] },
};

function broadleaf(kind: Kind, seed: number, far: boolean): THREE.BufferGeometry {
  const R = rng(seed);
  const t = new TreeShape();
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const fork = V((R() - 0.5) * 0.06, kind.foot + 0.05, (R() - 0.5) * 0.06);
  t.limb(V(0, -0.03, 0), fork, kind.trunk * 1.25, kind.trunk * 0.8, far ? 3 : 7, 0.6);
  if (!far) {
    t.limb(V(0, -0.03, 0), V(0, 0.04, 0), kind.trunk * 1.75, kind.trunk * 1.2, 7, 0.2);
    for (const [x, y, z, r] of kind.lumps) t.limb(fork, V(x * 0.72, y + r * 0.06, z * 0.72), kind.trunk * 0.6, kind.trunk * 0.16, 5, 0.5);
  } else t.limb(fork, V(0, 0.7, 0), kind.trunk * 0.8, kind.trunk * 0.2, 3, 0.5);

  const total = kind.lumps.reduce((a, l) => a + l[3] * l[3], 0);
  const cards = far ? Math.round(kind.cards * 0.15) : kind.cards;
  const size = kind.size * (far ? 1.95 : 1);
  const squash = 1 - kind.foot;
  for (const [lx, ly, lz, lr] of kind.lumps) {
    const n = Math.max(2, Math.round((cards * lr * lr) / total));
    for (let i = 0; i < n; i++) {
      // Even spread over a ball, then jittered
      const h = 1 - (2 * (i + 0.5)) / n;
      const a = i * 2.39996 + R() * 0.7;
      const s = Math.sqrt(Math.max(0, 1 - h * h));
      const dir = V(Math.cos(a) * s, h, Math.sin(a) * s);
      const depth = 0.62 + R() * 0.38;
      const p = V(lx + dir.x * lr * depth, ly + dir.y * lr * depth * 0.42 * squash, lz + dir.z * lr * depth);
      const flat = Math.hypot(p.x, p.z);
      if (flat > 0.9) p.multiply(V(0.9 / flat, 1, 0.9 / flat));
      p.y = Math.max(kind.foot + 0.05, Math.min(0.94, p.y));
      const light = V(p.x * 1.0, (p.y - 0.42) * 1.7 + 0.28, p.z).normalize();
      const face = V(dir.x + (R() - 0.5) * 0.9, dir.y * 0.8 + (R() - 0.5) * 0.9, dir.z + (R() - 0.5) * 0.9);
      // Shaded low and near the trunk, sunlit at the top and the rim
      const open = Math.min(1, Math.max(0, (p.y - kind.foot) / (1 - kind.foot)) * 0.62 + flat * 0.44);
      t.card(p, face, light, size * (0.78 + R() * 0.4) * 0.5 * 1.18, kind.even, R() * 6.28, kind.cell, 0.36 + open * 0.68);
    }
  }
  return t.build();
}

/** Spruce and cedar: tiers of drooping branches around a straight trunk. */
function evergreen(far: boolean): THREE.BufferGeometry {
  const R = rng(61);
  const t = new TreeShape();
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  t.limb(V(0, -0.03, 0), V(0, 0.9, 0), 0.07, 0.012, far ? 3 : 6, 0.8);
  const tiers = far ? 4 : 8;
  for (let k = 0; k < tiers; k++) {
    const y = 0.13 + (k / tiers) * 0.8;
    const reach = (1 - (y - 0.08) * 1.02) * 0.92;
    const n = far ? 4 : Math.max(4, 8 - Math.floor(k * 0.6));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + k * 0.7 + R() * 0.3;
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      const half = Math.max(0.15, reach * (far ? 0.62 : 0.5));
      const p = V(cx * reach * 0.52, y, cz * reach * 0.52);
      t.card(p, V(cx * 0.55, 0.85, cz * 0.55), V(cx, 0.55, cz).normalize(), half, 0.5, -a + Math.PI / 2 + (R() - 0.5) * 0.4, NEEDLE, 0.52 + y * 0.52);
      if (!far) t.card(V(cx * reach * 0.42, y + 0.03, cz * reach * 0.42), V(cx, 0.15, cz), V(cx, 0.45, cz).normalize(), half * 0.9, 0.36, (R() - 0.5) * 0.6, NEEDLE, 0.46 + y * 0.52);
    }
  }
  return t.build();
}

// ---------------------------------------------------------------- planting

/** Green, never neon; about one in fifty is a red-leaved maple or plum. */
const TINTS = [0xeef4da, 0xdcebc4, 0xf6fbe8, 0xc9deb0, 0xe6ecc0, 0xbcd3a8, 0xe2f2cc];

/** How much light shines through leaves: 1 by day, near 0 at night. */
export const leafGlow = { value: 1 };

export function buildMappedTrees(
  parent: THREE.Group,
  chunkMgr: SpatialChunkManager,
  wind: { value: number },
  trees: TreeSpot[]
): void {
  if (trees.length === 0) return;
  const map = drawFoliage();
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 0.6 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind;
    shader.uniforms.uLeafGlow = leafGlow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float rvLift = max(0.0, position.y - 0.25);
          float rvPhase = uWindTime * 1.5 + instanceMatrix[3][0] * 0.21 + instanceMatrix[3][2] * 0.17 + position.x * 2.1 + position.z * 1.7;
          float rvSway = (sin(rvPhase) * 0.05 + sin(rvPhase * 2.3 + 1.1) * 0.018) * rvLift;
          transformed.x += rvSway;
          transformed.z += rvSway * 0.6;
        #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      // Leaves are lit by the crown they belong to, whichever side of the card faces us
      .replace(
        '#include <normal_fragment_begin>',
        `vec3 rvUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec3 normal = normalize(normalize(vNormal) * 0.8 + rvUp * 0.5);
        vec3 nonPerturbedNormal = normal;`
      )
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.012);\nmaterial.specularF90 = 0.0;')
      // Light passing through leaves on the shaded side
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(0.05, 0.08, 0.01) * uLeafGlow;')
      .replace('#include <common>', '#include <common>\nuniform float uLeafGlow;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Small copies of the leaves lose their gaps and edges alike; this keeps distant crowns full
        vec2 rvTexel = vMapUv * 1024.0;
        float rvMip = max(0.0, 0.5 * log2(max(dot(dFdx(rvTexel), dFdx(rvTexel)), dot(dFdy(rvTexel), dFdy(rvTexel)))));
        diffuseColor.a *= 1.0 + rvMip * 0.22;
        // Clusters seen edge-on would show as floating slivers
        if (vMapUv.x < 0.5 || vMapUv.y < 0.5) {
          vec3 rvFace = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          diffuseColor.a *= smoothstep(0.12, 0.42, abs(dot(rvFace, normalize(vViewPosition))));
        }`
      );
  };
  material.customProgramCacheKey = () => 'revere-mapped-trees-v4';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5, side: THREE.DoubleSide });

  type Name = 'maple' | 'oak' | 'street' | 'evergreen';
  const groups: Record<Name, InstancedPlacement[]> = { maple: [], oak: [], street: [], evergreen: [] };
  for (const { x, z, r, evergreen: ever } of trees) {
    if (isOceanCoordinate(x, z)) continue;
    const R = rng((Math.round(x * 3) * 73856093) ^ (Math.round(z * 3) * 19349663));
    const pick = R();
    const name: Name = ever ? 'evergreen' : r < 2.7 ? 'street' : r > 4.6 ? (pick < 0.55 ? 'oak' : 'maple') : pick < 0.62 ? 'maple' : pick < 0.8 ? 'oak' : 'street';
    const tall = ever ? 2.6 * Math.min(r, 4.2) + 2.4 : KINDS[name as 'maple'].tall(r);
    const wide = (ever ? Math.min(r, 4.2) * 0.86 : r * 1.08) * (0.95 + R() * 0.12);
    groups[name].push({
      x, z, y: getTerrainHeight(x, z) - 0.05, ry: R() * 6.283, rx: (R() - 0.5) * 0.05, rz: (R() - 0.5) * 0.05,
      sx: wide, sz: wide, sy: tall * (0.88 + R() * 0.24),
      colorHex: ever ? 0xe8efe4 : R() < 0.02 ? 0xb0605c : TINTS[Math.floor(R() * TINTS.length)],
    });
  }

  const chunkSize = 200;
  const near = 45;
  for (const name of Object.keys(groups) as Name[]) {
    const list = groups[name];
    if (!list.length) continue;
    const make = (far: boolean): THREE.BufferGeometry => (name === 'evergreen' ? evergreen(far) : broadleaf(KINDS[name], { maple: 5, oak: 17, street: 29 }[name], far));
    for (const m of buildChunkedInstancedMesh(make(false), material, list, parent, chunkMgr, { chunkSize, maxDist: near, shadowDist: near, castShadow: true, useColors: true })) m.customDepthMaterial = depth;
    buildChunkedInstancedMesh(make(true), material, list, parent, chunkMgr, { chunkSize, maxDist: 620, minDist: near, useColors: true });
  }
}
