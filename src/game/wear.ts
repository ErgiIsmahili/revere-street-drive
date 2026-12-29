/**
 * What years of weather leave on walls and roofs: fading, dust, rain streaks, green film on the sides the sun never
 * reaches, splashed dirt near the ground. All of it is worked out in the shaders from where a spot is in the city, so
 * every player sees the same, no two houses look alike, and there is nothing to download.
 *
 * Phones do without. Low graphics skips it too, which can change while the game runs.
 */
import * as THREE from 'three';
import { snowHold } from './groundCover';
import { isPhoneMode } from './phoneMode';

/** 1 when wear is drawn, for shaders. */
export const wearSwitch = { value: 1 };
const extras: THREE.Object3D[] = [];

/** Shows or leaves out wear and small things, for the graphics settings. */
export function setWear(shown: boolean): void {
  wearSwitch.value = shown ? 1 : 0;
  for (const o of extras) o.visible = shown;
}
export const wearShown = (): boolean => wearSwitch.value > 0;

/** A group for small things that low graphics does without. */
export function wearGroup(parent: THREE.Object3D): THREE.Group {
  const group = new THREE.Group();
  group.visible = wearShown();
  extras.push(group);
  parent.add(group);
  return group;
}

/** The same number between 0 and 1 for the same spot, for everybody. `k` gives another one for something else there. */
export function spotHash(x: number, z: number, k = 0): number {
  const s = Math.sin(Math.round(x * 8) * 12.9898 + Math.round(z * 8) * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/** Height above the ground, in meters, at the top of what the fourth part of a wall's color can say. The very top means clean. */
export const WEAR_TALL = 16;

/** Noise without sines: of numbers as large as a place in the city times 48 they come out in rows, like woven cloth. */
export const WEAR_NOISE = /* glsl */ `
  float wearHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec2 wearHash2(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.xx + q.yz) * q.zy);
  }
  float wearNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wearHash(i), wearHash(i + vec2(1.0, 0.0)), f.x), mix(wearHash(i + vec2(0.0, 1.0)), wearHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

/** How much is left of the contrast of grains of a size where one pixel covers several of them, as in a photo. Only for fragment shaders. */
export const WEAR_GRAIN = /* glsl */ `
  float wearGrain(vec2 at, float size) {
    float foot = max(fwidth(at.x), fwidth(at.y)) / size;
    return inversesqrt(1.0 + 1.6 * foot * foot);
  }
`;

/**
 * `vWear`: meters along the wall, height, how far it faces north, and how neglected it is. Walls one behind the other get
 * different stretches of the pattern.
 */
const WALL_VERTEX = /* glsl */ `
  {
    vec3 wearAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
    vec3 wearN = normalize(mat3(modelMatrix) * objectNormal);
    vec2 wearOut = length(wearN.xz) > 0.05 ? normalize(wearN.xz) : vec2(0.0, 1.0);
    vWear = vec4(dot(wearAt.xz, vec2(-wearOut.y, wearOut.x)) + dot(wearAt.xz, wearOut) * 1.37, wearAt.y, smoothstep(-0.1, 0.8, -wearN.z), smoothstep(0.2, 0.8, wearNoise(wearAt.xz * 0.041)));
  }
`;

/** `shop` is for fronts matched to photos, which only get a little of it. */
type Surface = 'siding' | 'brick' | 'roof' | 'trim' | 'facade' | 'shop';

const WALL = /* glsl */ `
  float broad = wearNoise(vec2(s * 0.27, y * 0.34)), fine = wearNoise(vec2(s * 1.3, y * 1.1) + 17.0);
  // Bleached where the sun shines, dusty in soft patches
  c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))) * 1.05, 0.18 * age * (1.0 - north));
  c *= 0.84 + 0.25 * broad + 0.12 * fine;
  // Rain washes the dirt down in streaks
  float run = wearNoise(vec2(s * 1.1, y * 0.42) + 5.0) * 0.45 + wearNoise(vec2(s * 6.1, y * 0.17) + 9.0) * 0.30 + wearNoise(vec2(s * 17.0, y * 0.30) + 13.0) * 0.25;
  c *= 1.0 - (0.13 + 0.16 * age) * smoothstep(0.50, 0.70, run);
  // A green-gray film where it stays damp
  float film = north * (0.35 + 0.65 * age) * smoothstep(0.42, 0.78, broad * 0.5 + fine * 0.3 + 0.26 * (1.0 - smoothstep(0.0, 4.5, h)));
  c = mix(c, c * vec3(0.72, 0.79, 0.65), 0.9 * film);
  // Splashed dirt near the ground
  c = mix(c, c * vec3(0.64, 0.58, 0.50), 0.85 * (1.0 - smoothstep(0.2, 1.1 + 1.7 * fine, h)));
`;

const LOOKS: Record<Surface, string> = {
  // Most homes in the city photos have vinyl siding that is nearly clean
  siding: `${WALL}
    c = mix(diffuseColor.rgb, c, 0.42);
    // Boards from different boxes, and the seams where one length ends and the next begins
    float row = floor(vMapUv.y * 8.0);
    float length_ = s / 3.66 + wearHash(vec2(row, 3.0));
    c *= 1.0 + near * 0.055 * (wearHash(vec2(row, floor(length_))) - 0.5);
    float seam = min(fract(length_), 1.0 - fract(length_)) * 3.66;
    c *= 1.0 - 0.28 * near * (1.0 - smoothstep(0.004, 0.010 + fwidth(s), seam)) * min(1.0, 0.012 / max(fwidth(s), 0.001));`,
  brick: `${WALL}
    // Every brick was fired a little differently
    vec2 tile = floor(vMapUv), in_ = fract(vMapUv);
    float course = floor((1.0 - in_.y) * 14.0);
    float one = wearHash(vec2(floor((in_.x * 256.0 - mod(course, 2.0) * 28.0) / 56.0) + tile.x * 5.0, course - tile.y * 14.0) + 3.0);
    c *= mix(1.0, (one > 0.92 ? 0.72 : 0.90 + 0.22 * one), 1.0 - smoothstep(14.0, 55.0, far));
    // Mended joints are paler, and salt blooms out of damp brick
    c = mix(c, c * 1.10 + 0.014, 0.8 * smoothstep(0.62, 0.68, wearNoise(vec2(s * 0.33, y * 0.47) + 30.0)));
    c = mix(c, vec3(0.50, 0.47, 0.43), 0.16 * smoothstep(0.55, 0.85, wearNoise(vec2(s * 1.1, y * 1.5) + 50.0)) * (1.0 - smoothstep(0.7, 2.4, h)));`,
  facade: WALL,
  shop: `${WALL}
    c = mix(diffuseColor.rgb, c, 0.6);`,
  roof: /* glsl */ `
    float broad = wearNoise(vec2(s * 0.31, y * 0.4) + 3.0);
    c *= 0.90 + 0.20 * broad;
    // Black streaks of algae down the slopes away from the sun
    float run = wearNoise(vec2(s * 1.7, y * 0.24) + 7.0) * 0.6 + wearNoise(vec2(s * 5.3, y * 0.3)) * 0.4;
    c *= 1.0 - (0.12 + 0.24 * north) * (0.4 + 0.6 * age) * smoothstep(0.46, 0.74, run);`,
  trim: /* glsl */ `
    c *= 0.90 + 0.12 * wearNoise(vec2(s * 0.7, y * 0.6)) + 0.04 * age;`,
};

/** Goes after the color of a wall is known. `h` is how high above the ground, where the surface says so. */
export const wearLook = (surface: Surface, h = '99.0'): string => /* glsl */ `
  if (uWear > 0.5 && ${h} < ${(WEAR_TALL - 0.03).toFixed(2)} + ${surface === 'siding' || surface === 'brick' ? '0.0' : '1000.0'}) {
    float s = vWear.x, y = vWear.y, north = vWear.z, age = vWear.w, h = ${h};
    float far = length(vViewPosition), near = 1.0 - smoothstep(16.0, 60.0, far);
    vec3 c = diffuseColor.rgb;
    ${LOOKS[surface]}
    diffuseColor.rgb = c;
  }
`;

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Hands a shader what `wearLook` needs. */
export function wearInputs(shader: Shader): void {
  shader.uniforms.uWear = wearSwitch;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec4 vWear;\n${WEAR_NOISE}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WALL_VERTEX}`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uWear;\nvarying vec4 vWear;\n${WEAR_NOISE}`);
}

/** Weathers an ordinary material. Walls carry their height above the ground in the fourth part of their color. */
export function weather<M extends THREE.Material>(material: M, surface: Surface): M {
  if (isPhoneMode()) return material;
  const h = surface === 'siding' || surface === 'brick' ? `(vColor.a * ${WEAR_TALL.toFixed(1)})` : undefined;
  material.onBeforeCompile = (shader) => {
    wearInputs(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${wearLook(surface, h)}`);
  };
  material.customProgramCacheKey = () => `revere-wear-${surface}`;
  return material;
}

// ---------------------------------------------------------------- stains

/** Four stains side by side, white with the shape in the alpha: under a sill, under a pipe, a smear, a round spot. */
export const STAINS = { sill: 0, drip: 1, smear: 2, spot: 3 } as const;
export type Stain = keyof typeof STAINS;

export function stainUv(kind: Stain): number[] {
  const [u0, u1] = [(STAINS[kind] + 0.03) / 4, (STAINS[kind] + 0.97) / 4];
  return [u0, 0.02, u1, 0.02, u1, 0.98, u0, 0.98];
}

let stainPicture: THREE.CanvasTexture | null = null;

export function stainTexture(): THREE.CanvasTexture {
  if (stainPicture) return stainPicture;
  const S = 128;
  const c = document.createElement('canvas');
  [c.width, c.height] = [S * 4, S];
  const g = c.getContext('2d')!;
  const img = g.createImageData(S * 4, S);
  const cells = new Float32Array(33 * 33 * 4).map((_, i) => spotHash(i, 7, 3));
  /** Smooth noise from 0 to 1. */
  const noise = (x: number, y: number, layer: number): number => {
    const [i, j] = [Math.floor(x) % 32, Math.floor(y) % 32];
    const [fx, fy] = [x - Math.floor(x), y - Math.floor(y)].map((f) => f * f * (3 - 2 * f));
    const at = (a: number, b: number): number => cells[layer * 1089 + b * 33 + a];
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
  };
  const step = (a: number, b: number, v: number): number => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S * 4; x++) {
    const kind = Math.floor(x / S);
    const [u, v] = [(x % S) / S, y / S]; // v runs down
    const across = Math.abs(u - 0.5) * 2;
    let a = 0;
    if (kind === STAINS.sill) {
      // Strongest under both ends of the sill, where the water runs off
      const ends = Math.exp(-(((across - 0.8) / 0.13) ** 2));
      const streaks = noise(u * 24, v * 1.5, 0) * 0.6 + noise(u * 9 + 3, v * 2, 1) * 0.4;
      a = (0.75 * ends + 0.9 * step(0.42, 0.8, streaks)) * (1 - step(0.15 + 0.75 * noise(u * 15, 2, 2), 1, v)) * (1 - step(0.86, 1, across));
    } else if (kind === STAINS.drip) {
      a = Math.exp(-((across / (0.22 + 0.25 * v + 0.2 * noise(u * 8, v * 5, 1))) ** 2)) * (1 - step(0.3, 1, v + 0.3 * noise(u * 14, 1, 3)));
    } else if (kind === STAINS.smear) {
      a = step(0.25, 0.75, noise(u * 6, v * 4, 1) * 0.6 + noise(u * 17, v * 9, 2) * 0.4) * (1 - step(0.4, 1, across)) * Math.sin(Math.PI * v);
    } else {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2 + (noise(u * 9, v * 9, 3) - 0.5) * 0.5;
      a = (1 - step(0.25, 0.85, r)) * (0.7 + 0.3 * noise(u * 25, v * 25, 0));
    }
    const i = (y * S * 4 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, a)));
  }
  g.putImageData(img, 0, 0);
  stainPicture = new THREE.CanvasTexture(c);
  stainPicture.anisotropy = 4;
  return stainPicture;
}

/** Stains lie on what is under them, and snow never on them. Their color and strength are in the colors of the shape. */
export function stainMaterial(options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return snowHold(new THREE.MeshStandardMaterial({
    map: stainTexture(), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, envMapIntensity: 0.4,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, ...options,
  }), 0);
}
