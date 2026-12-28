/**
 * The towns around Revere, and Revere itself seen from far away.
 *
 * Lynn, Saugus, Malden, Everett, Chelsea, East Boston and Winthrop are a backdrop: real building outlines
 * and heights drawn as simple houses and blocks, real hills, woods, streets and water on the ground. Windows,
 * colors and roof shapes are typical, not surveyed. See "Towns Around Revere" in docs/revere-parity-ledger.md.
 *
 * The same simple shapes stand in for Revere's own buildings and trees once those are too far to draw in full.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY, type BuildingData } from '../data/revereCity';
import { SEA_LEVEL } from '../data/water';
import { WAITING, keepAsking, loadPicture } from './downloads';
import { buildHeadlands, buildSkyline, buildTobinBridge } from './farSkyline';
import { farLeaves, grows } from './groundCover';
import { isPhoneMode } from './phoneMode';
import type { SpatialChunkManager } from './spatialChunks';
import type { SpatialColliderGrid } from './spatialGrid';
import { breathe } from './startup';

const HALF_W = REVERE_CITY.meta.worldW / 2;
const HALF_D = REVERE_CITY.meta.worldD / 2;

/** The ground picture covers this much, and the height grid a little more. */
const PICTURE = { x: -6000, z: -6100, w: 15000, d: 11730 };
const GRID = { x: -7040, z: -6240, step: 80 };

/** Kinds of building in far-towns.bin. */
const KIND = { gable: 0, hip: 1, flat: 2, apartment: 3, shop: 4, plant: 5, tank: 6, civic: 7 } as const;

/** How far the backdrop is drawn at normal quality. Haze has nearly swallowed it by then. */
const FAR = 2600;
/** How far the full models of houses, other buildings and trees are drawn, and in squares of what size, from the modules that draw them. */
const HOUSES = { grid: 240, end: 1050 };
const OTHERS = { grid: 240, end: 720 };
const TREES = { grid: 200, end: 620 };

export interface FarFiles {
  picture: HTMLImageElement;
  heights: Uint8Array;
  cols: number;
  rows: number;
  count: number;
  at: Int16Array;
  /** Length, width, angle, height and kind, one list after another. */
  shape: Uint8Array;
}

/** Fetches the backdrop. Gives null when it cannot be had, and the game goes on without it. */
export async function loadFarTowns(): Promise<FarFiles | null> {
  try {
    const [bytes, picture] = await Promise.all([
      keepAsking(async () => {
        const response = await fetch('./assets/far/far-towns.bin');
        if (!response.ok) throw Object.assign(new Error('No towns around'), { response });
        return response.arrayBuffer();
      }, WAITING),
      loadPicture('./assets/far/far-ground.png', WAITING),
    ]);
    if (!picture) return null;
    await picture.decode();
    const [cols, rows, count] = new Int32Array(bytes, 0, 3);
    const start = 16 + cols * rows;
    return {
      picture, cols, rows, count,
      heights: new Uint8Array(bytes, 16, cols * rows),
      at: new Int16Array(bytes.slice(start, start + count * 4)),
      shape: new Uint8Array(bytes, start + count * 4, count * 5),
    };
  } catch {
    return null;
  }
}

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const fromBox = (x: number, z: number): number => Math.hypot(Math.max(0, Math.abs(x) - HALF_W), Math.max(0, Math.abs(z) - HALF_D));

/** Ground height anywhere: the game's own inside the map, blending into the hills around it. */
function heightField(files: FarFiles): (x: number, z: number) => number {
  const { heights, cols, rows } = files;
  const grid = (x: number, z: number): number => {
    const u = Math.min(cols - 1.001, Math.max(0, (x - GRID.x) / GRID.step));
    const v = Math.min(rows - 1.001, Math.max(0, (z - GRID.z) / GRID.step));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [p, q] = [u - i, v - j];
    const k = j * cols + i;
    const near = heights[k] * (1 - p) + heights[k + 1] * p;
    const far = heights[k + cols] * (1 - p) + heights[k + cols + 1] * p;
    return (near * (1 - q) + far * q) / 2 - 2;
  };
  return (x, z) => {
    const d = fromBox(x, z);
    if (d <= 0) return getTerrainHeight(x, z);
    if (d >= 130) return grid(x, z);
    const t = d / 130;
    const s = t * t * (3 - 2 * t);
    return getTerrainHeight(x, z) * (1 - s) + grid(x, z) * s;
  };
}

// ---------------------------------------------------------------- ground

/** Class colors in far-ground.png, in its own order: water, paved, lawn, bare, marsh, sand, woods, street. */
const WATER_RGB = [70, 96, 112];
const WOODS_RGB = [52, 74, 36];

interface Picture {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

function readPicture(files: FarFiles): Picture {
  const scale = isPhoneMode() ? 0.5 : 1;
  const c = document.createElement('canvas');
  const [w, h] = [Math.round(files.picture.width * scale), Math.round(files.picture.height * scale)];
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(files.picture, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  c.width = c.height = 0;
  return { data, w, h };
}

/** Haze over distant land by day is a little darker and grayer than over open water, as the sky behind it is. */
const HAZE = { day: new THREE.Color(0.8, 0.71, 0.7), golden: new THREE.Color(1, 1, 1), night: new THREE.Color(1, 1, 1) };

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
function hazy(shader: Shader, haze: { value: THREE.Color }): void {
  shader.uniforms.uFarHaze = haze;
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uFarHaze;').replace(
    '#include <fog_fragment>',
    `#ifdef USE_FOG
      // Hills stay faintly visible on the horizon
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * uFarHaze, 0.9 * (1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)));
    #endif`
  );
}

/**
 * Decides in the shader which stand-ins to hide: those whose real models are being drawn. It follows the chunk
 * manager's rule for squares of `grid` meters, so one takes over exactly where the other stops, while many
 * squares can share a draw call.
 */
interface StandIns {
  /** Focus x and z, how close squares stay hidden, and the size of a square. Size 0 hides nothing. */
  rule: { value: THREE.Vector4 };
  from: number;
}
const STAND_IN_GLSL = `uniform vec4 uFarRule;
  bool farGone(vec2 at) {
    return uFarRule.w > 0.0 && distance((floor(at / uFarRule.w) + 0.5) * uFarRule.w, uFarRule.xy) <= uFarRule.z;
  }`;
const standIns = (grid: number, from: number): StandIns => ({ rule: { value: new THREE.Vector4(0, 0, 0, grid) }, from });

const isColor = (d: Uint8ClampedArray, i: number, rgb: number[]): boolean => d[i] === rgb[0] && d[i + 1] === rgb[1] && d[i + 2] === rgb[2];

function buildGround(picture: Picture, height: (x: number, z: number) => number, files: FarFiles, haze: { value: THREE.Color }): THREE.Mesh {
  const lines = (from: number, n: number, half: number): number[] => {
    const own = Array.from({ length: n }, (_, i) => from + i * GRID.step).filter((v) => Math.abs(Math.abs(v) - half) > 85);
    const edge = [-8, 14, 45, 85].flatMap((d) => [half + d, -half - d]);
    return [...own, ...edge].sort((a, b) => a - b);
  };
  const xs = lines(GRID.x, files.cols, HALF_W);
  const zs = lines(GRID.z, files.rows, HALF_D);
  const pos = new Float32Array(xs.length * zs.length * 3);
  const uv = new Float32Array(xs.length * zs.length * 2);
  let k = 0;
  for (const z of zs) {
    for (const x of xs) {
      // The rim is tucked under the edge of the map
      const rim = 0.5 * Math.max(0, 1 - fromBox(x, z) / 14);
      pos.set([x, height(x, z) - rim, z], k * 3);
      uv.set([(x - PICTURE.x) / PICTURE.w, (z - PICTURE.z) / PICTURE.d], k * 2);
      k++;
    }
  }
  const index: number[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    for (let i = 0; i + 1 < xs.length; i++) {
      if (Math.abs(xs[i] + xs[i + 1]) / 2 < HALF_W - 8 && Math.abs(zs[j] + zs[j + 1]) / 2 < HALF_D - 8) continue;
      const a = j * xs.length + i;
      index.push(a, a + xs.length, a + 1, a + 1, a + xs.length, a + xs.length + 1);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setIndex(index);
  geom.computeVertexNormals();

  // Water is cut out, and the sea shows through from below
  const { data, w, h } = picture;
  const px = new Uint8Array(data.length);
  px.set(data);
  for (let i = 0; i < px.length; i += 4) if (isColor(data, i, WATER_RGB)) px.set([98, 93, 74, 0], i);
  const map = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;
  const mat = grows(new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 1, metalness: 0, envMapIntensity: 0.5 }));
  mat.onBeforeCompile = (shader) => {
    hazy(shader, haze);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFarAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFarAt = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vFarAt;
        float farHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float farNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(farHash(i), farHash(i + vec2(1.0, 0.0)), f.x), mix(farHash(i + vec2(0.0, 1.0)), farHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float farNear = 1.0 - smoothstep(60.0, 500.0, length(vViewPosition));
        diffuseColor.rgb *= 0.86 + 0.28 * farNoise(vFarAt * 0.035) + (farNoise(vFarAt * 0.9) + farNoise(vFarAt * 3.1) - 1.0) * 0.16 * farNear;`
      );
  };
  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = false;
  return mesh;
}

// ---------------------------------------------------------------- buildings

const HOUSE_WALLS = [0xe6e3da, 0xdcd8cc, 0xcfc9b8, 0xd9d2bd, 0xb9bfc2, 0xa3adb3, 0x8f9aa3, 0xbfc4b2, 0x9aa58f, 0xc9b79a, 0xb59a7c, 0x8c7f73, 0xa8a49c, 0x7d8890, 0xd8cfa8, 0x9c6b5a];
const BRICK_WALLS = [0x8f5a48, 0x7d4c3e, 0x9c6a55, 0xa68a72, 0x8a5f50, 0xb5a08a];
const SHOP_WALLS = [0xc9c3b6, 0xb3aca0, 0x97928a, 0xa47a64, 0xd6d1c6, 0x8c8a88];
const PLANT_WALLS = [0xb9bab6, 0xa3a6a5, 0x8e9599, 0xc7c2b4, 0x9b8577];
const PITCHED_ROOFS = [0x4b4a4c, 0x5a5654, 0x3f4246, 0x6a5f57, 0x55504a, 0x66666a, 0x4a3f3a, 0x757069];
const FLAT_ROOFS = [0x6d6c6a, 0x8a8984, 0xa3a29c, 0x55565a, 0xb9b8b2];

interface FarBuilding {
  x: number;
  z: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  /** Top of the walls. */
  height: number;
  kind: number;
  wall?: number;
  roof?: number;
}

/** One building shape for all: a box with two roof slopes, folded into place by the shader. */
function prototype(): THREE.InstancedBufferGeometry {
  // x and z run -0.5 to 0.5 along the building; y is 0 at the ground, 1 at the eaves, 2 at the ridge. w: 0 wall, 1 roof, 2 end wall.
  const v: number[] = [];
  const index: number[] = [];
  const quad = (pts: number[][], part: number): void => {
    const at = v.length / 4;
    for (const [x, y, z] of pts) v.push(x, y, z, part);
    index.push(at, at + 1, at + 2);
    if (pts.length > 3) index.push(at, at + 2, at + 3);
  };
  for (const s of [1, -1]) {
    quad([[-0.5 * s, 0, 0.5 * s], [0.5 * s, 0, 0.5 * s], [0.5 * s, 1, 0.5 * s], [-0.5 * s, 1, 0.5 * s]], 0);
    quad([[0.5 * s, 0, 0.5 * s], [0.5 * s, 0, -0.5 * s], [0.5 * s, 1, -0.5 * s], [0.5 * s, 1, 0.5 * s]], 2);
    quad([[-0.5 * s, 1, 0.5 * s], [0.5 * s, 1, 0.5 * s], [0.5 * s, 2, 0], [-0.5 * s, 2, 0]], 1);
    quad([[0.5 * s, 1, 0.5 * s], [0.5 * s, 1, -0.5 * s], [0.5 * s, 2, 0]], 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(v.length / 4 * 3).map((_, i) => v[Math.floor(i / 3) * 4 + (i % 3)]), 3));
  g.setAttribute('farPart', new THREE.Float32BufferAttribute(new Float32Array(v.length / 4).map((_, i) => v[i * 4 + 3]), 1));
  g.setIndex(index);
  return g;
}

function buildingMaterial(night: { value: number }, haze: { value: THREE.Color }, hide: StandIns): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, flatShading: true, envMapIntensity: 0.7 });
  mat.onBeforeCompile = (shader) => {
    hazy(shader, haze);
    shader.uniforms.uFarNight = night;
    shader.uniforms.uFarRule = hide.rule;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${STAND_IN_GLSL}
        attribute float farPart;
        attribute vec4 farAt;
        attribute vec4 farSize;
        attribute vec4 farWall;
        attribute vec4 farRoof;
        varying vec4 vFarWall;
        varying vec2 vFarPlace;
        flat varying vec4 vFarFixed;`
      )
      .replace(
        '#include <begin_vertex>',
        `float farKind = floor(farWall.a * 255.0 + 0.5);
        bool farHip = farKind == 1.0;
        vec2 farP = vec2(position.x * farSize.x, position.z * farSize.y);
        if (position.y > 1.5 && farHip) farP.x -= sign(position.x) * min(farSize.y, farSize.x) * 0.48;
        float farY = position.y < 0.5 ? -2.5 : position.y < 1.5 ? farSize.z : farSize.z + farSize.w;
        vec2 farU = vec2(cos(farAt.w), sin(farAt.w));
        vec3 transformed = vec3(farAt.x, farAt.y + farY, farAt.z) + vec3(farU.x * farP.x - farU.y * farP.y, 0.0, farU.y * farP.x + farU.x * farP.y);
        if (farGone(farAt.xz)) transformed = vec3(0.0);
        bool farOnRoof = farPart == 1.0 || (farPart == 3.0 && farHip);
        vFarWall = vec4(farOnRoof ? farRoof.rgb : farWall.rgb, farOnRoof ? 1.0 : 0.0);
        bool farLong = farPart == 0.0 || farPart == 1.0;
        vFarPlace = vec2(farLong ? farP.x + farSize.x * 0.5 : farP.y + farSize.y * 0.5, farY);
        vFarFixed = vec4(farLong ? farSize.x : farSize.y, farKind, floor(farRoof.a * 255.0 + 0.5) + (farLong ? 0.0 : 7.0), farSize.z);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uFarNight;
        varying vec4 vFarWall;
        varying vec2 vFarPlace;
        // Length of this wall, kind, a number of its own, and height of the eaves
        flat varying vec4 vFarFixed;
        float farHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec3 farGlow;`
      )
      .replace(
        '#include <color_fragment>',
        `farGlow = vec3(0.0);
        diffuseColor.rgb = vFarWall.rgb;
        vec2 farPx = fwidth(vFarPlace.xy);
        if (vFarWall.a > 0.5) {
          float rows = 0.5 + 0.5 * sin(vFarPlace.x * 9.0 + sin(vFarPlace.x * 2.3) * 2.0);
          diffuseColor.rgb *= 0.94 + 0.12 * (vFarFixed.y < 1.5 ? rows : 0.5) * (1.0 - smoothstep(0.1, 0.5, farPx.x));
        } else {
          float kind = vFarFixed.y, span = vFarFixed.x;
          bool home = kind < 2.5;
          float tall = home ? 2.75 : kind == 3.0 ? 3.0 : kind == 4.0 ? 3.7 : kind == 5.0 ? 5.5 : 4.0;
          float gap = home ? 2.5 : kind == 3.0 ? 2.7 : kind == 4.0 ? 3.0 : kind == 5.0 ? 7.0 : 2.9;
          vec2 half_ = home ? vec2(0.19, 0.27) : kind == 3.0 ? vec2(0.24, 0.25) : kind == 4.0 ? vec2(0.36, 0.27) : kind == 5.0 ? vec2(0.36, 0.13) : vec2(0.33, 0.27);
          float across = max(1.0, floor((span - 0.6) / gap));
          vec2 grid = vec2((vFarPlace.x - 0.3) / (span - 0.6) * across, (vFarPlace.y - (home ? 0.7 : 0.2)) / tall);
          vec2 cell = floor(grid), at = abs(fract(grid) - vec2(0.5, 0.55));
          vec2 px = farPx * vec2(across / span, 1.0 / tall);
          bool plain = vFarFixed.w < 3.3 || (cell.y + 0.9) * tall > vFarFixed.w || grid.x < 0.0 || grid.x > across || grid.y < 0.0 || (home && farHash(cell + vFarFixed.z) < 0.16);
          vec2 inPane = smoothstep(half_ + px, half_ - px, at), inFrame = smoothstep(half_ + 0.05 + px, half_ + 0.05 - px, at);
          float seen = 1.0 - smoothstep(0.35, 1.1, max(px.x, px.y));
          float share = half_.x * half_.y * 4.0;
          float pane = plain ? 0.0 : mix(share * 0.8, inPane.x * inPane.y, seen), frame = plain ? 0.0 : mix(0.0, inFrame.x * inFrame.y, seen);
          float boards = home ? sin(vFarPlace.y * 48.0) * 0.045 * (1.0 - smoothstep(0.03, 0.09, farPx.y)) : 0.0;
          diffuseColor.rgb *= 1.0 + boards;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.85, 0.82) * (0.7 + 0.3 * step(0.0, fract(grid.y) - 0.55 + half_.y)), frame * (home ? 0.85 : 0.35));
          float lit = step(kind == 5.0 ? 0.82 : 0.6, farHash(cell * 1.7 + vFarFixed.z + 3.0));
          float sash = home ? seen * (1.0 - smoothstep(0.012, 0.012 + px.y * 1.5, abs(fract(grid.y) - 0.56))) : 0.0;
          vec3 glass = vec3(0.045, 0.056, 0.07) + vec3(0.05, 0.06, 0.07) * smoothstep(0.35, 0.8, fract(grid.y) + farHash(cell + 9.0) * 0.3) * seen;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(glass, vec3(0.6), sash), pane);
          farGlow = vec3(1.0, 0.72, 0.38) * pane * mix(0.4, lit, seen) * uFarNight * 0.85;
          // Walls are darker where they meet the ground
          diffuseColor.rgb *= 0.74 + 0.26 * smoothstep(-0.2, 1.6, vFarPlace.y);
        }`
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += farGlow;');
  };
  return mat;
}


function buildBuildings(list: FarBuilding[], parent: THREE.Object3D, chunkMgr: SpatialChunkManager, material: THREE.Material, tile: number): void {
  const tiles = new Map<string, FarBuilding[]>();
  for (const b of list) {
    const key = `${Math.floor(b.x / tile)},${Math.floor(b.z / tile)}`;
    const t = tiles.get(key);
    if (t) t.push(b);
    else tiles.set(key, [b]);
  }
  const shared = prototype();
  const color = new THREE.Color();
  for (const [key, own] of tiles) {
    const n = own.length;
    const at = new Float32Array(n * 4);
    const size = new Float32Array(n * 4);
    const wall = new Uint8Array(n * 4);
    const roof = new Uint8Array(n * 4);
    let [low, high] = [Infinity, -Infinity];
    own.forEach((b, i) => {
      const seed = hash(b.x * 0.37 + b.z * 0.73);
      const pick = (from_: number[], t: number): number => from_[Math.floor(hash(seed * 91 + t) * from_.length)];
      const pitched = b.kind === KIND.gable || b.kind === KIND.hip;
      const garage = b.height < 3.3;
      const rise = pitched ? Math.min(garage ? 1.1 : 3.4, b.width * (b.kind === KIND.hip ? 0.36 : 0.42)) : 0;
      at.set([b.x, b.y, b.z, b.angle], i * 4);
      size.set([b.length, b.width, b.height, rise], i * 4);
      const walls = b.kind <= KIND.flat ? HOUSE_WALLS : b.kind === KIND.apartment || b.kind === KIND.civic ? BRICK_WALLS : b.kind === KIND.shop ? SHOP_WALLS : PLANT_WALLS;
      const put = (to: Uint8Array, hex: number, last: number): void => {
        color.setHex(hex);
        const shade = 0.9 + 0.2 * hash(seed * 17 + last);
        to.set([color.r * shade * 255, color.g * shade * 255, color.b * shade * 255, last].map((v) => Math.min(255, Math.round(v))), i * 4);
      };
      put(wall, b.wall ?? pick(walls, 1), b.kind);
      put(roof, b.roof ?? pick(pitched ? PITCHED_ROOFS : FLAT_ROOFS, 2), Math.floor(seed * 255));
      low = Math.min(low, b.y - 3);
      high = Math.max(high, b.y + b.height + rise);
    });
    const g = new THREE.InstancedBufferGeometry();
    g.index = shared.index;
    for (const name of ['position', 'farPart']) g.setAttribute(name, shared.getAttribute(name));
    g.setAttribute('farAt', new THREE.InstancedBufferAttribute(at, 4));
    g.setAttribute('farSize', new THREE.InstancedBufferAttribute(size, 4));
    g.setAttribute('farWall', new THREE.InstancedBufferAttribute(wall, 4, true));
    g.setAttribute('farRoof', new THREE.InstancedBufferAttribute(roof, 4, true));
    g.instanceCount = n;
    const [tx, tz] = key.split(',').map(Number);
    const [cx, cz] = [(tx + 0.5) * tile, (tz + 0.5) * tile];
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (low + high) / 2, cz), Math.hypot(tile * 0.75, (high - low) / 2) + 30);
    const mesh = new THREE.Mesh(g, material);
    mesh.visible = false;
    parent.add(mesh);
    chunkMgr.register(mesh, cx, cz, tile * 0.72, FAR);
  }
}

/** Round storage tanks, like the fuel farms along Chelsea Creek. */
function buildTanks(list: FarBuilding[], parent: THREE.Object3D, haze: { value: THREE.Color }): void {
  if (!list.length) return;
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
  g.translate(0, 0.5, 0);
  const material = new THREE.MeshStandardMaterial({ color: 0xd3d3cc, roughness: 0.7 });
  material.onBeforeCompile = (shader) => hazy(shader, haze);
  const mesh = new THREE.InstancedMesh(g, material, list.length);
  const m = new THREE.Matrix4();
  list.forEach((b, i) => mesh.setMatrixAt(i, m.makeScale(b.length, b.height + 2, b.length).setPosition(b.x, b.y - 2, b.z)));
  mesh.computeBoundingSphere();
  parent.add(mesh);
}

// ---------------------------------------------------------------- trees

function drawCrowns(): THREE.CanvasTexture {
  const [W, H] = [128, 160];
  const c = document.createElement('canvas');
  c.width = W * 4;
  c.height = H;
  const ctx = c.getContext('2d')!;
  let seed = 5;
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 4; k++) {
    const pine = k === 3;
    const cx = W * (k + 0.5);
    ctx.fillStyle = '#4a4036';
    ctx.fillRect(cx - 3, H * 0.6, 6, H * 0.4);
    const lobes = Array.from({ length: 7 }, () => [cx + (rand() - 0.5) * W * 0.46, H * (0.2 + rand() * 0.42), W * (0.16 + rand() * 0.12)]);
    for (let i = 0; i < 620; i++) {
      let [x, y] = [0, 0];
      if (pine) {
        const t = Math.pow(rand(), 0.62);
        y = H * (0.03 + 0.88 * t);
        x = cx + (rand() - 0.5) * W * 0.62 * t * (0.8 + 0.2 * Math.sin(t * 34));
      } else {
        const [lx, ly, r] = lobes[Math.floor(rand() * lobes.length)];
        const a = rand() * 6.283;
        const d = Math.sqrt(rand()) * r;
        [x, y] = [lx + Math.cos(a) * d, ly + Math.sin(a) * d * 1.05];
      }
      // Leaves near the top left catch more light
      const light = Math.max(0, Math.min(1, 0.72 - (y / H) * 0.55 + (cx - x) / W * 0.3 + (rand() - 0.5) * 0.4));
      const v = Math.round(92 + light * 150);
      ctx.fillStyle = `rgb(${v},${v},${Math.round(v * 0.94)})`;
      const s = pine ? 3 + rand() * 3 : 4 + rand() * 5;
      ctx.beginPath();
      ctx.ellipse(x, y, s, s * (pine ? 0.6 : 0.8), rand() * 3, 0, 6.283);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function treeMaterial(map: THREE.Texture, haze: { value: THREE.Color }, hide: StandIns): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 1, metalness: 0, envMapIntensity: 0.5 });
  mat.onBeforeCompile = (shader) => {
    hazy(shader, haze);
    shader.uniforms.uFarRule = hide.rule;
    Object.assign(shader.uniforms, { uLeavesA: farLeaves.a, uLeavesB: farLeaves.b, uLeavesShare: farLeaves.share });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + STAND_IN_GLSL + '\nattribute vec4 farTree;\nattribute vec4 farTint;\nvarying vec3 vFarTint;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = (uv.x + floor(farTint.a * 255.0 + 0.5)) * 0.25;')
      .replace(
        '#include <beginnormal_vertex>',
        `vec2 farD = normalize(farTree.xz - cameraPosition.xz + vec2(0.001));
        vec3 farRight = vec3(-farD.y, 0.0, farD.x);
        vec3 objectNormal = normalize(farRight * position.x * 1.1 + vec3(0.0, 0.35 + position.y * 0.55, 0.0) - vec3(farD.x, 0.0, farD.y) * 0.6);`
      )
      .replace(
        '#include <begin_vertex>',
        `float farPine = step(2.5, farTint.a * 255.0);
        vec3 transformed = farTree.xyz + farRight * position.x * farTree.w * mix(2.5, 2.0, farPine) + vec3(0.0, (position.y * mix(2.3, 3.2, farPine) + position.y * 1.6 / farTree.w) * farTree.w - 0.3, 0.0);
        if (farGone(farTree.xz)) transformed = vec3(0.0);
        vFarTint = farTint.rgb;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFarTint;\nuniform vec3 uLeavesA;\nuniform vec3 uLeavesB;\nuniform vec2 uLeavesShare;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 farTexel = vMapUv * vec2(512.0, 160.0);
        diffuseColor.a *= 1.0 + 0.3 * max(0.0, 0.5 * log2(max(dot(dFdx(farTexel), dFdx(farTexel)), dot(dFdy(farTexel), dFdy(farTexel)))));
        // All but the pines turn with the season, each to a color of its own
        float farTurns = step(vMapUv.x, 0.75);
        diffuseColor.a *= 1.0 - farTurns * uLeavesShare.y;
        diffuseColor.rgb *= mix(vFarTint, mix(uLeavesA, uLeavesB, fract(vFarTint.r * 173.0)), farTurns * uLeavesShare.x);`
      );
  };
  return mat;
}

const LEAVES = [0x5f7f38, 0x6b8a40, 0x55742f, 0x748f47, 0x4f6b30, 0x7d9450];

/** Trees as flat pictures that always turn to face you. `trees` is x, z, radius, pine for each. */
function buildTrees(trees: Float32Array, count: number, parent: THREE.Object3D, chunkMgr: SpatialChunkManager, material: THREE.Material, height: (x: number, z: number) => number, tile: number, to: number): void {
  const tiles = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const key = (Math.floor(trees[i * 4] / tile) + 512) * 1024 + Math.floor(trees[i * 4 + 1] / tile) + 512;
    const t = tiles.get(key);
    if (t) t.push(i);
    else tiles.set(key, [i]);
  }
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  const tints = LEAVES.map((h) => new THREE.Color(h));
  for (const [key, own] of tiles) {
    const at = new Float32Array(own.length * 4);
    const tint = new Uint8Array(own.length * 4);
    let [low, high] = [Infinity, -Infinity];
    own.forEach((i, k) => {
      const [x, z, r, pine] = [trees[i * 4], trees[i * 4 + 1], trees[i * 4 + 2], trees[i * 4 + 3]];
      const y = height(x, z);
      const roll = hash(x * 0.71 + z * 1.13);
      at.set([x, y, z, r], k * 4);
      const c = tints[Math.floor(roll * tints.length)];
      const shade = (pine ? 0.62 : 0.88) + 0.24 * hash(roll * 77);
      tint.set([c.r, c.g, c.b].map((v) => Math.round(v * shade * 255)), k * 4);
      tint[k * 4 + 3] = pine ? 3 : Math.floor(hash(roll * 31) * 3);
      low = Math.min(low, y);
      high = Math.max(high, y + r * 4);
    });
    const g = new THREE.InstancedBufferGeometry();
    g.index = plane.index;
    for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, plane.getAttribute(name));
    g.setAttribute('farTree', new THREE.InstancedBufferAttribute(at, 4));
    g.setAttribute('farTint', new THREE.InstancedBufferAttribute(tint, 4, true));
    g.instanceCount = own.length;
    const [cx, cz] = [(Math.floor(key / 1024) - 512 + 0.5) * tile, ((key % 1024) - 512 + 0.5) * tile];
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (low + high) / 2, cz), Math.hypot(tile * 0.75, (high - low) / 2) + 12);
    const mesh = new THREE.Mesh(g, material);
    mesh.visible = false;
    parent.add(mesh);
    chunkMgr.register(mesh, cx, cz, tile * 0.72, to);
  }
}

/** Puts trees over the parts of the ground picture that are woods, thinner with distance. */
function woods(picture: Picture): [Float32Array, number] {
  const { data, w, h } = picture;
  const [stepX, stepZ] = [PICTURE.w / w, PICTURE.d / h];
  const area = stepX * stepZ;
  let out = new Float32Array(60000 * 4);
  let n = 0;
  for (let j = 0; j < h; j++) {
    const z0 = PICTURE.z + (j + 0.5) * stepZ;
    for (let i = 0; i < w; i++) {
      if (!isColor(data, (j * w + i) * 4, WOODS_RGB)) continue;
      const x0 = PICTURE.x + (i + 0.5) * stepX;
      const d = fromBox(x0, z0);
      if (d <= 0 || d > 2900) continue;
      const room = d < 400 ? 75 : d < 1100 ? 130 : 260; // square meters a tree
      const roll = hash(i * 0.618 + j * 7.13);
      if (roll > (area / room) * (isPhoneMode() ? 0.6 : 1)) continue;
      const r = (d < 400 ? 3.6 : d < 1100 ? 4.4 : 5.6) * (0.75 + 0.6 * hash(roll * 913));
      if ((n + 1) * 4 > out.length) {
        const more = new Float32Array(out.length * 2);
        more.set(out);
        out = more;
      }
      out.set([x0 + (hash(roll * 131) - 0.5) * stepX, z0 + (hash(roll * 571) - 0.5) * stepZ, r, hash(roll * 377) < 0.12 ? 1 : 0], n * 4);
      n++;
    }
  }
  return [out, n];
}

// ---------------------------------------------------------------- everything

export interface FarScene {
  /** Lights the windows and colors the haze. */
  setTimeOfDay: (time: 'day' | 'golden' | 'night') => void;
  /** Call after the chunk manager has moved. */
  update: () => void;
}

export async function buildFarTowns(
  files: FarFiles,
  parent: THREE.Group,
  chunkMgr: SpatialChunkManager,
  collider: SpatialColliderGrid,
  sea: THREE.Material,
  own: { houses: ReadonlySet<BuildingData>; trees: { x: number; z: number; r: number; evergreen?: boolean }[] }
): Promise<FarScene> {
  const group = new THREE.Group();
  parent.add(group);
  const height = heightField(files);
  const picture = readPicture(files);
  const haze = { value: HAZE.day };
  await breathe();
  group.add(buildGround(picture, height, files, haze));
  await breathe();

  // The sea goes on under the land on every side, and shows where the picture has water
  const far = 9000;
  const ring: number[] = [];
  for (const [x0, z0, x1, z1] of [[-far, -far, HALF_W, -HALF_D], [-far, -HALF_D, -HALF_W, HALF_D], [-far, HALF_D, 1262, far]]) {
    ring.push(x0, 0, z0, x1, 0, z1, x1, 0, z0, x0, 0, z0, x0, 0, z1, x1, 0, z1);
  }
  const water = new THREE.BufferGeometry();
  water.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
  water.computeVertexNormals();
  const waterMesh = new THREE.Mesh(water, sea);
  waterMesh.position.y = SEA_LEVEL - 0.05;
  group.add(waterMesh);

  const night = { value: 0 };
  const all = standIns(0, 0);
  const hidden = [standIns(HOUSES.grid, HOUSES.end), standIns(OTHERS.grid, OTHERS.end), standIns(TREES.grid, TREES.end)];
  const [near, tanks]: FarBuilding[][] = [[], []];
  const { count, at, shape } = files;
  for (let i = 0; i < count; i++) {
    if (i % 500 === 0) await breathe();
    const [x, z] = [at[i] / 4, at[count + i] / 4];
    const b: FarBuilding = {
      x, z, y: height(x, z), length: shape[i] / 2, width: shape[count + i] / 2, angle: (shape[count * 2 + i] * Math.PI) / 256,
      height: shape[count * 3 + i] / 2, kind: shape[count * 4 + i],
    };
    (b.kind === KIND.tank ? tanks : near).push(b);
    if (fromBox(x, z) > 0) continue;
    // Those inside the map can be driven up to, so they are solid
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]): [number, number] => {
      const [u, v] = [(p * b.length) / 2, (q * b.width) / 2];
      return [x + c * u - s * v, z + s * u + c * v];
    });
    const [px, pz] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
    collider.add({ minX: Math.min(...px), maxX: Math.max(...px), minZ: Math.min(...pz), maxZ: Math.max(...pz), pts });
  }
  buildBuildings(near, group, chunkMgr, buildingMaterial(night, haze, all), 700);
  buildTanks(tanks, group, haze);

  await breathe();
  buildSkyline(group, { haze, night });
  await breathe();
  buildHeadlands(
    group,
    { haze, night },
    (x, z) => {
      const [i, j] = [Math.floor(((x - PICTURE.x) / PICTURE.w) * picture.w), Math.floor(((z - PICTURE.z) / PICTURE.d) * picture.h)];
      const k = (Math.min(picture.h - 1, Math.max(0, j)) * picture.w + Math.min(picture.w - 1, Math.max(0, i))) * 4;
      const { data } = picture;
      if (isColor(data, k, WATER_RGB)) return null;
      return { y: Math.max(1, height(x, z)) + (isColor(data, k, WOODS_RGB) ? 8 : 0), color: (data[k] << 16) | (data[k + 1] << 8) | data[k + 2] };
    },
    near.map((b) => ({ x: b.x, z: b.z, w: b.length, d: b.width, turn: b.angle, top: b.y + b.height + (b.kind < 2 ? 1.5 : 0), low: b.y - 3, color: HOUSE_WALLS[Math.floor(hash(b.x + b.z) * HOUSE_WALLS.length)] }))
  );
  buildTobinBridge(group, (m) => {
    m.onBeforeCompile = (shader) => hazy(shader, haze);
  });

  // Revere from afar. A little smaller than the real models, which hide these while both are drawn.
  const [houses, others]: FarBuilding[][] = [[], []];
  for (const b of REVERE_CITY.buildings) {
    if (!b.ob || b.a === 9 || b.h < 2.4) continue;
    const [x, z, ux, uz, halfL, halfW] = b.ob;
    const isHouse = own.houses.has(b);
    const small = isHouse && b.h < 9.5 && halfW < 7;
    const kind = small ? (b.a === 2 ? KIND.flat : b.a === 4 || b.a === 3 ? KIND.gable : KIND.hip) : b.a === 5 || b.a === 0 ? KIND.apartment : b.a === 8 ? KIND.plant : isHouse ? KIND.flat : KIND.shop;
    const top = small && kind !== KIND.flat ? b.h * 0.72 : b.h;
    (isHouse ? houses : others).push({
      x, z, y: getTerrainHeight(x, z), angle: Math.atan2(uz, ux), length: halfL * 2 - 0.6, width: halfW * 2 - 0.6, height: Math.max(2.2, top - 0.4), kind,
      ...(b.wc === undefined ? {} : { wall: b.wc }), ...(b.rc === undefined ? {} : { roof: b.rc }),
    });
  }
  await breathe();
  buildBuildings(houses, group, chunkMgr, buildingMaterial(night, haze, hidden[0]), 900);
  await breathe();
  buildBuildings(others, group, chunkMgr, buildingMaterial(night, haze, hidden[1]), 1300);

  await breathe();
  const crowns = drawCrowns();
  const [spots, n] = woods(picture);
  buildTrees(spots, n, group, chunkMgr, treeMaterial(crowns, haze, all), height, 800, FAR * 0.9);
  await breathe();
  const mapped = new Float32Array(own.trees.length * 4);
  own.trees.forEach((t, i) => mapped.set([t.x, t.z, t.r, t.evergreen ? 1 : 0], i * 4));
  buildTrees(mapped, own.trees.length, group, chunkMgr, treeMaterial(crowns, haze, hidden[2]), getTerrainHeight, 800, FAR * 0.8);
  return {
    setTimeOfDay: (time) => {
      night.value = time === 'night' ? 1 : time === 'golden' ? 0.3 : 0;
      haze.value = HAZE[time];
    },
    update: () => {
      const [x, z] = chunkMgr.getFocus();
      const scale = chunkMgr.getViewScale();
      for (const { rule, from } of hidden) {
        const { w } = rule.value;
        rule.value.set(x, z, from * scale + w * 0.72, w);
      }
    },
  };
}
