/**
 * What the season and the weather lay over the city: grass that is green, dull or straw-colored, and snow.
 *
 * There are hundreds of materials, so this is added once to the shaders they all share, and a few numbers that every
 * shader reads change it everywhere at once. A material takes part when it says so: `grows()` for what is green in summer,
 * `letSnowLie()` for the whole city. Nothing here adds to what is drawn.
 */
import * as THREE from 'three';
import { isLightMode, isPhoneMode } from './phoneMode';
import { onSeason, season, type Season } from './season';

/** What green turns into, for one part of light, and how much of it does. */
const GRASS: Record<Season, [number, number, number, number]> = {
  spring: [0.72, 1.36, 0.3, 0.5],
  summer: [1, 1, 1, 0],
  fall: [1.12, 1.12, 0.44, 0.45],
  winter: [1.34, 1.08, 0.6, 0.95],
};

/** three.js hands on plain objects as they are, so changing these changes them in every shader. */
const grass = { x: 1, y: 1, z: 1, w: 0 };
/** How much snow lies, from 0 to 1, how white it looks, and whether it lies in patches or, on phones, evenly. */
const snow = { x: 0, y: 0.8, z: 1 };

/** Leaves of trees too far away to have their own: two colors as light, how much of each tree has them, and how bare it is. */
const LEAVES: Record<Season, [a: number[], b: number[], share: number, bare: number]> = {
  spring: [[0.24, 0.4, 0.09], [0.3, 0.42, 0.12], 0.6, 0],
  summer: [[0, 0, 0], [0, 0, 0], 0, 0],
  fall: [[0.5, 0.17, 0.05], [0.52, 0.36, 0.07], 0.75, 0.05],
  winter: [[0.2, 0.17, 0.14], [0.26, 0.22, 0.18], 1, 0.3],
};
export const farLeaves = { a: { value: new THREE.Vector3() }, b: { value: new THREE.Vector3() }, share: { value: new THREE.Vector2() } };

const dress = (now: Season): void => {
  [grass.x, grass.y, grass.z, grass.w] = GRASS[now];
  const [a, b, share, bare] = LEAVES[now];
  farLeaves.a.value.fromArray(a);
  farLeaves.b.value.fromArray(b);
  farLeaves.share.value.set(share, bare);
};

/** Call once, before anything is drawn: shaders made earlier do not know about it. */
export function layGroundCover(): void {
  dress(season());
  onSeason(dress);
  snow.z = isPhoneMode() || isLightMode() ? 0 : 1;
  for (const name of ['lambert', 'phong', 'toon', 'standard', 'physical']) {
    Object.assign(THREE.ShaderLib[name].uniforms, { uGrassNow: { value: grass }, uSnow: { value: snow } });
  }
  THREE.ShaderChunk.emissivemap_pars_fragment += /* glsl */ `
    uniform vec4 uGrassNow;
    uniform vec3 uSnow;
    float snowHash(const in vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
    float snowNoise(const in vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x), mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
  `;
  THREE.ShaderChunk.emissivemap_fragment += /* glsl */ `
    #ifdef GROWS
      if (uGrassNow.w > 0.0) {
        // Only what is green changes, so that sand and stone next to it stay as they are
        vec3 grown = diffuseColor.rgb;
        float green = smoothstep(0.02, 0.26, (grown.g - max(grown.r * 0.92, grown.b)) / max(grown.g, 0.001));
        vec3 turned = uGrassNow.rgb;
        if (uSnow.z > 0.5 && green > 0.0) {
          // Never the same all over: here and there some of it stays a dull green
          vec2 growsAt = (cameraPosition - vViewPosition * mat3(viewMatrix)).xz;
          float fresh = smoothstep(0.42, 0.72, snowNoise(growsAt * 0.16) * 0.6 + snowNoise(growsAt * 1.1) * 0.4);
          turned = mix(turned, vec3(0.8, 1.02, 0.42), fresh * 0.7);
        }
        diffuseColor.rgb = mix(grown, dot(grown, vec3(0.3, 0.6, 0.1)) * turned, green * uGrassNow.w * float(GROWS));
      }
    #endif
    #ifdef SNOW
      if (uSnow.x > 0.0) {
        // It lies on whatever faces up. Where little fell, the ground shows through in patches
        float snowUp = smoothstep(0.42, 0.72, max(dot(nonPerturbedNormal, viewMatrix[1].xyz), dot(normal, viewMatrix[1].xyz)));
        // Walls are spared the rest
        if (snowUp > 0.0) {
          vec3 snowAt = cameraPosition - vViewPosition * mat3(viewMatrix);
          float snowPatch = uSnow.z > 0.5 ? snowNoise(snowAt.xz * 0.42) * 0.6 + snowNoise(snowAt.xz * 2.3) * 0.4 : 0.5;
          float snowDeep = uSnow.x * float(SNOW);
          float snowOn = snowUp * smoothstep(1.0 - 1.25 * snowDeep, 1.3 - 1.25 * snowDeep, snowPatch);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.97, 1.0) * uSnow.y * (0.9 + 0.14 * snowPatch), snowOn);
          normal = normalize(mix(normal, nonPerturbedNormal, snowOn * 0.7));
          #ifdef STANDARD
            roughnessFactor = mix(roughnessFactor, 0.9, snowOn);
            metalnessFactor *= 1.0 - snowOn;
          #endif
        }
      }
    #endif
  `;
}

/** This is green in summer and follows the seasons. `share` below 1 follows only so far. */
export function grows<T extends THREE.Material>(material: T, share = 1): T {
  material.defines = { ...material.defines, GROWS: share.toFixed(2) };
  return material;
}

/** Materials that snow never lies on. Not told to the shader, since it would be the same one as before and still be made once more. */
const bare = new WeakSet<THREE.Material>();

/** How much snow stays on this: 0 for none, or the name of a number that the material's own shader works out. Each number is one more shader. */
export function snowHold<T extends THREE.Material>(material: T, share: number | string): T {
  if (share === 0) bare.add(material);
  else material.defines = { ...material.defines, SNOW: typeof share === 'number' ? share.toFixed(2) : share };
  return material;
}

/** Snow can lie on everything under `root` from now on. Call before it is drawn. */
export function letSnowLie(root: THREE.Object3D): void {
  root.traverse((object) => {
    const own = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const material of Array.isArray(own) ? own : own ? [own] : []) {
      const lit = (material as THREE.MeshStandardMaterial).isMeshStandardMaterial || (material as THREE.MeshLambertMaterial).isMeshLambertMaterial || (material as THREE.MeshPhongMaterial).isMeshPhongMaterial;
      if (lit && material.defines?.SNOW === undefined && !bare.has(material)) snowHold(material, 1);
    }
  });
}

/** How much snow lies on the ground, and how much of a night it is, from 0 to 1. At night snow is kept dark, as the whole city is. */
export function setSnow(amount: number, night: number): void {
  snow.x = Math.max(0, Math.min(1, amount));
  snow.y = 0.74 - 0.44 * night;
}
