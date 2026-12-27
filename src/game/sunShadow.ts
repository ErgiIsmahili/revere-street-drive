import * as THREE from 'three';
import type { QualityPresetConfig } from './quality';

/**
 * The shadows the sun throws. three.js draws them from one picture taken from the sun's side, which only covers the
 * surroundings of the player. This keeps that picture where it is seen most: ahead rather than behind.
 */

/** How far ahead the middle of the shadows lies, against half their width. The rest reaches this much farther. */
const AHEAD = 0.5;
/** Meters from the player to where the light starts. Whatever is taller or farther toward the sun throws no shadow. */
const HIGH = 300;
const [NEAR, FAR] = [12, 760];
/** Where shadows begin to fade toward the edge, so that driving on does not show where they end. */
const FADES = 0.8;

const HARD_EDGE = 'return mix( 1.0, shadow, shadowIntensity );';
const SOFT_EDGE = /* glsl */ `vec2 fromMiddle = abs( shadowCoord.xy * 2.0 - 1.0 );
		return mix( 1.0, shadow, shadowIntensity * ( 1.0 - smoothstep( ${FADES.toFixed(2)}, 1.0, max( fromMiddle.x, fromMiddle.y ) ) ) );`;

/** Call before anything is drawn. Answers whether three.js still has the place for it, which verify:sky asks. */
export function layShadowFade(): boolean {
  const chunks = THREE.ShaderChunk;
  chunks.shadowmap_pars_fragment = chunks.shadowmap_pars_fragment.replace(HARD_EDGE, SOFT_EDGE);
  return chunks.shadowmap_pars_fragment.includes(SOFT_EDGE);
}

export class SunShadow {
  private half = 0;
  private tall = 0;
  private readonly toSun = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly middle = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(private readonly light: THREE.DirectionalLight, preset: QualityPresetConfig) {
    const { shadow } = light;
    shadow.camera.near = NEAR;
    shadow.camera.far = FAR;
    shadow.bias = -0.00028;
    shadow.normalBias = 0.03;
    this.setQuality(preset);
  }

  public setQuality(q: QualityPresetConfig): void {
    const { light } = this;
    light.castShadow = q.shadows;
    if (light.shadow.mapSize.width !== q.shadowMapSize) {
      light.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
    this.half = q.shadowFrustum;
    this.tall = 0;
  }

  /** Call on each frame with where the player is, where the light comes from, and the camera. */
  public follow(x: number, y: number, z: number, from: readonly [number, number, number], camera: THREE.Camera): void {
    const { light, half, toSun, right, up, middle } = this;
    toSun.set(...from).normalize();
    // The same axes three.js gives the shadow's own camera
    right.set(toSun.z, 0, -toSun.x).normalize();
    up.crossVectors(toSun, right);

    // A low sun stretches shadows over the ground, so seen from there a flatter picture covers as much
    const tall = half * (0.5 + 0.5 * toSun.y);
    if (Math.abs(tall - this.tall) > 0.01) {
      this.tall = tall;
      const { camera: eye } = light.shadow;
      [eye.left, eye.right, eye.top, eye.bottom] = [-half, half, tall, -tall];
      eye.updateProjectionMatrix();
    }

    camera.getWorldDirection(this.look);
    middle.set(x + this.look.x * half * AHEAD, y, z + this.look.z * half * AHEAD);
    // Moved in whole dots of the picture, or the edges of shadows would crawl while driving
    const size = light.shadow.mapSize.width;
    const [across, along] = [(half * 2) / size, (tall * 2) / size];
    const [u, v] = [middle.dot(right), middle.dot(up)];
    middle.addScaledVector(right, Math.round(u / across) * across - u).addScaledVector(up, Math.round(v / along) * along - v);

    light.target.position.copy(middle);
    light.target.updateMatrixWorld();
    light.position.copy(middle).addScaledVector(toSun, HIGH);
  }
}
