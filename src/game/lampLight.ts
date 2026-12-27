import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { createRadialGradientTexture } from './textures';

/**
 * The light street lamps throw on what is around them: road, sidewalk, houses, trees, people and cars.
 *
 * There are over two thousand lamps, far too many for lights of three.js. So where their light falls is worked
 * out once and kept in one picture of the city seen from above, and every lit surface looks up its spot in it.
 * That costs one look-up, and nothing while the lamps are off.
 */
export interface Lamp {
  x: number;
  z: number;
  /** What it stands on. On a bridge that is not the ground. */
  y: number;
  /** How high above that its light hangs. */
  top: number;
  /** Against an ordinary street lamp. */
  power: number;
}

/** Meters of city in one dot of the picture. */
const DOT = 5;
/** How far a lamp reaches, how far from it the light is down to 40%, and how high up it hangs. */
const REACH = 42;
const SPREAD = 13;
const HANGS = 8;
/** The most light a dot can hold, against right under one lamp. */
const MOST = 1.8;
/** Height of the ground that the picture can hold, in meters. */
const HILLS = 80;
/** Light on a white sheet of paper right under a lamp. The noon sun would be about 1.3, but at night the eye opens up. */
const BRIGHT = 1.9;
const COLOR = [1, 0.8, 0.54];
/**
 * From `full` on, a surface gets brighter more slowly, and never brighter than `most`. That is just under where the
 * screen effects take something for a light of its own: white paint under a lamp used to glow over the whole street.
 */
export const SHINE = { full: 0.3, most: 0.8 };

/** Shared by every shader: three.js hands on plain objects as they are, so changing it here changes it everywhere. */
const strength = { x: 0, y: 0, z: 0 };

/** The glow around each lamp itself. */
let halos: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;

/** 0 is off, 1 is a dark night. */
export function setLampLight(on: number): void {
  if (halos) {
    halos.visible = on > 0.02;
    halos.material.opacity = on * 0.85;
  }
  [strength.x, strength.y, strength.z] = COLOR.map((c) => c * on * BRIGHT * Math.PI);
}

const root = (v: number): number => Math.sign(v) * Math.sqrt(Math.min(1, Math.abs(v) / MOST));

/** Red and green: which way the light comes from, seen from above. Blue: how much reaches the ground. Alpha: how high that ground is. */
export function drawLampPicture(lamps: Lamp[]): { data: Uint8Array; w: number; h: number; x0: number; z0: number } {
  const [xs, zs] = [lamps.map((l) => l.x), lamps.map((l) => l.z)];
  const lowest = (v: number[]): number => v.reduce((a, b) => Math.min(a, b), Infinity) - REACH - DOT;
  const across = (v: number[], from: number): number => Math.ceil((v.reduce((a, b) => Math.max(a, b), -Infinity) + REACH + DOT - from) / DOT);
  const [x0, z0] = [lowest(xs), lowest(zs)];
  const [w, h] = [across(xs, x0), across(zs, z0)];
  const sums = new Float32Array(w * h * 4);
  const far = Math.ceil(REACH / DOT);
  for (const l of lamps) {
    const lift = l.y - getTerrainHeight(l.x, l.z);
    const [ci, cj] = [Math.floor((l.x - x0) / DOT), Math.floor((l.z - z0) / DOT)];
    for (let j = Math.max(0, cj - far); j <= Math.min(h - 1, cj + far); j++) {
      for (let i = Math.max(0, ci - far); i <= Math.min(w - 1, ci + far); i++) {
        const [dx, dz] = [l.x - (x0 + (i + 0.5) * DOT), l.z - (z0 + (j + 0.5) * DOT)];
        const d = Math.hypot(dx, dz);
        if (d >= REACH) continue;
        const light = (l.power * (1 - (d / REACH) ** 2) ** 2) / (1 + (d / SPREAD) ** 2);
        // Walls catch it once it comes in low enough
        const wall = (light * Math.min(0.55, (0.5 * d) / HANGS)) / Math.max(d, 0.1);
        const k = (j * w + i) * 4;
        sums[k] += wall * dx;
        sums[k + 1] += wall * dz;
        sums[k + 2] += light;
        sums[k + 3] += light * lift;
      }
    }
  }
  const data = new Uint8Array(w * h * 4);
  for (let k = 0; k < sums.length; k += 4) {
    const light = sums[k + 2];
    data[k] = Math.round(128 + 127 * root(sums[k]));
    data[k + 1] = Math.round(128 + 127 * root(sums[k + 1]));
    if (light <= 0) continue;
    data[k + 2] = Math.round(255 * root(light));
    const at = k / 4;
    const ground = getTerrainHeight(x0 + ((at % w) + 0.5) * DOT, z0 + (Math.floor(at / w) + 0.5) * DOT) + sums[k + 3] / light;
    data[k + 3] = Math.round(255 * Math.max(0, Math.min(1, ground / HILLS)));
  }
  return { data, w, h, x0, z0 };
}

/** Call once, before anything is drawn: shaders made earlier do not know about the lamps. */
export function layLampLight(lamps: Lamp[], parent: THREE.Object3D): void {
  if (lamps.length === 0) return;
  const { data, w, h, x0, z0 } = drawLampPicture(lamps);
  const picture = new THREE.DataTexture(data, w, h);
  picture.magFilter = picture.minFilter = THREE.LinearFilter;
  picture.needsUpdate = true;
  // three.js copies the textures it finds in a list of uniforms once per material, unless they do not look like one
  (picture as { isTexture: boolean }).isTexture = false;

  for (const name of ['lambert', 'phong', 'toon', 'standard', 'physical']) {
    Object.assign(THREE.ShaderLib[name].uniforms, { uLampPicture: { value: picture }, uLampLight: { value: strength } });
  }
  const spots = new THREE.BufferGeometry();
  spots.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l.x, l.y + l.top - 0.12, l.z]), 3));
  halos = new THREE.Points(
    spots,
    new THREE.PointsMaterial({
      map: createRadialGradientTexture('rgba(255, 236, 200, 1)', 'rgba(255, 190, 112, 0.3)', 'rgba(255, 160, 70, 0)'),
      size: 3.4,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  halos.frustumCulled = false;
  halos.visible = false;
  parent.add(halos);

  const n = (v: number): string => v.toFixed(6);
  THREE.ShaderChunk.lights_pars_begin += /* glsl */ `
    uniform sampler2D uLampPicture;
    uniform vec3 uLampLight;
    vec3 lampLight(const in vec3 at, const in vec3 facing) {
      vec4 dot4 = texture2D(uLampPicture, (at.xz - vec2(${n(x0)}, ${n(z0)})) / vec2(${n(w * DOT)}, ${n(h * DOT)}));
      vec2 from = (dot4.xy * 255.0 - 128.0) / 127.0;
      from *= abs(from);
      float down = dot4.z * dot4.z;
      // Lamps shine down, so nothing much above them is lit
      float under = 1.0 - smoothstep(4.0, 9.5, at.y - dot4.w * ${n(HILLS)});
      float caught = max(0.0, facing.y * down + dot(facing.xz, from)) + 0.06 * down;
      return uLampLight * (caught * under * ${n(MOST)});
    }
  `;
  THREE.ShaderChunk.lights_fragment_maps += /* glsl */ `
    #if defined( RE_IndirectDiffuse )
      if (uLampLight.x > 0.0) {
        // Asphalt and leaves glitter under a lamp, which their dull colors alone would not show
        float dull = 1.0 - smoothstep(0.03, 0.26, dot(material.diffuseColor, vec3(0.333)));
        vec3 lamp = lampLight(cameraPosition + geometryPosition * mat3(viewMatrix), inverseTransformDirection(geometryNormal, viewMatrix)) * (1.0 + 1.3 * dull);
        float shine = dot(material.diffuseColor * lamp, vec3(0.2126, 0.7152, 0.0722)) * RECIPROCAL_PI;
        if (shine > ${n(SHINE.full)}) lamp *= (${n(SHINE.most)} - ${n(SHINE.most - SHINE.full)} * exp((${n(SHINE.full)} - shine) / ${n(SHINE.most - SHINE.full)})) / shine;
        irradiance += lamp;
      }
    #endif
  `;
}
