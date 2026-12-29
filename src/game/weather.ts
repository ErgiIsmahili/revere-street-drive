import * as THREE from 'three';
import { PICKED, type Weather, type WeatherNow } from '../net/weather';
import { isLightMode, isPhoneMode } from './phoneMode';

export type WeatherMode = Weather;

const RAIN_COUNT = 1350;
const BOX_W = 54;
const BOX_H = 26;
const BOX_D = 54;
const HALF_W = BOX_W * 0.5;
const HALF_D = BOX_D * 0.5;

const FLAKES = 5200;
/** Half the width and the height of the air around the camera that is full of flakes (m). */
const AIR = [19, 15] as const;

/**
 * Snowflakes around the camera, one draw call. Each falls, drifts and sways by itself in the vertex shader, and comes back at
 * the top once it is through, so nothing has to be moved here.
 */
function snowfall(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.BufferGeometry();
  const spots = new Float32Array(FLAKES * 3).map(() => Math.random());
  const own = new Float32Array(FLAKES).map(() => Math.random());
  geometry.setAttribute('position', new THREE.BufferAttribute(spots, 3));
  geometry.setAttribute('own', new THREE.BufferAttribute(own, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uFallen: { value: new THREE.Vector3() }, uSway: { value: 0 }, uTall: { value: 600 }, uColor: { value: new THREE.Color() }, uCover: { value: 0.9 } },
    vertexShader: /* glsl */ `
      attribute float own;
      uniform vec3 uFallen; // how far the wind and their weight have taken them
      uniform float uSway;
      uniform float uTall;
      varying float vShown;
      void main() {
        vec3 air = vec3(${(AIR[0] * 2).toFixed(1)}, ${AIR[1].toFixed(1)}, ${(AIR[0] * 2).toFixed(1)});
        vec3 at = position * air + uFallen * (0.75 + 0.5 * own);
        at.xz += vec2(sin(uSway + own * 40.0), cos(uSway * 0.8 + own * 70.0)) * 0.35;
        // Where they are in the world stays the same while the camera drives through them
        vec3 low = cameraPosition - air * vec3(0.5, 0.4, 0.5);
        at = low + mod(at - low, air);
        vec4 seen = viewMatrix * vec4(at, 1.0);
        float away = -seen.z;
        gl_Position = projectionMatrix * seen;
        gl_PointSize = clamp(uTall * (0.03 + 0.035 * own) / max(away, 0.1), 1.6, 10.0);
        // None right in front of the eyes or inside the car, and none popping up at the edge
        vShown = smoothstep(1.8, 3.5, away) * (1.0 - smoothstep(${(AIR[0] * 0.6).toFixed(1)}, ${AIR[0].toFixed(1)}, length(at.xz - cameraPosition.xz)));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uCover;
      varying float vShown;
      void main() {
        float round = 1.0 - smoothstep(0.2, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(uColor, round * vShown * uCover);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const flakes = new THREE.Points(geometry, material);
  flakes.frustumCulled = false;
  flakes.visible = false;
  flakes.renderOrder = 5; // in front of bare trees, which are see-through too
  return flakes;
}

/**
 * Rain and snow around the player, one draw call each and nothing while it is dry.
 * Draws 1,350 wind-driven slanted Atlantic rain streaks wrapping seamlessly around the player/car
 * with zero per-frame garbage allocations, hidden completely when weather !== 'rain'.
 */
export class WeatherSystem {
  private now: WeatherNow = PICKED.clear;
  private readonly flakes = snowfall();
  private lines: THREE.LineSegments;
  private mat: THREE.LineBasicMaterial;
  private posAttr: THREE.BufferAttribute;
  private positions: Float32Array;

  // Local drop coordinates inside [-HALF_W..HALF_W, 0..BOX_H, -HALF_D..HALF_D]
  private ox = new Float32Array(RAIN_COUNT);
  private oy = new Float32Array(RAIN_COUNT);
  private oz = new Float32Array(RAIN_COUNT);
  private fallSpeed = new Float32Array(RAIN_COUNT);
  private streakLen = new Float32Array(RAIN_COUNT);

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(RAIN_COUNT * 6);
    for (let i = 0; i < RAIN_COUNT; i++) {
      this.ox[i] = (Math.random() - 0.5) * BOX_W;
      this.oy[i] = Math.random() * BOX_H;
      this.oz[i] = (Math.random() - 0.5) * BOX_D;
      this.fallSpeed[i] = 24 + Math.random() * 14;
      this.streakLen[i] = 0.55 + Math.random() * 0.65;
    }

    const geom = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', this.posAttr);

    this.mat = new THREE.LineBasicMaterial({
      color: 0xcbd8e8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    this.lines = new THREE.LineSegments(geom, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines, this.flakes);
  }

  public set(now: WeatherNow): void {
    this.now = now;
    this.lines.visible = now.kind === 'rain';
    this.lines.geometry.setDrawRange(0, 2 * Math.round(RAIN_COUNT * (0.3 + 0.7 * now.amount)));
    this.flakes.visible = now.kind === 'snow';
    this.flakes.geometry.setDrawRange(0, Math.round(FLAKES * (0.25 + 0.75 * now.amount) * (isPhoneMode() || isLightMode() ? 0.4 : 1)));
  }

  public setTone(time: 'day' | 'golden' | 'night'): void {
    // At night flakes are only seen where a lamp shines on them
    this.flakes.material.uniforms.uColor.value.setHex(time === 'night' ? 0x5d6672 : time === 'golden' ? 0xb9b3ba : 0xf4f7fb);
    this.flakes.material.uniforms.uCover.value = time === 'night' ? 0.5 : 0.85;
    if (time === 'night') {
      this.mat.color.setHex(0x88b4e8);
      this.mat.opacity = 0.36;
    } else if (time === 'golden') {
      this.mat.color.setHex(0xf6cba0);
      this.mat.opacity = 0.32;
    } else {
      this.mat.color.setHex(0xcbd5e1);
      this.mat.opacity = 0.30;
    }
  }

  /** `tall` is the height of the picture in pixels. */
  public update(dt: number, focusX: number, focusY: number, focusZ: number, tall: number): void {
    if (this.now.kind === 'snow') {
      const { uFallen, uSway, uTall } = this.flakes.material.uniforms;
      const wind = 0.4 + this.now.wind * 0.22;
      uFallen.value.x -= wind * dt;
      uFallen.value.y -= 1.25 * dt;
      uFallen.value.z += wind * 0.4 * dt;
      uSway.value += dt * 1.3;
      uTall.value = tall;
    }
    if (this.now.kind !== 'rain') return;
    const windX = -3.6;
    const windZ = 1.4;
    const pos = this.positions;
    const baseY = Math.max(0, focusY - 2.0);

    for (let i = 0; i < RAIN_COUNT; i++) {
      let lx = this.ox[i] + windX * dt;
      let ly = this.oy[i] - this.fallSpeed[i] * dt;
      let lz = this.oz[i] + windZ * dt;

      if (ly < 0) ly += BOX_H;
      if (lx < -HALF_W) lx += BOX_W;
      else if (lx > HALF_W) lx -= BOX_W;
      if (lz < -HALF_D) lz += BOX_D;
      else if (lz > HALF_D) lz -= BOX_D;

      this.ox[i] = lx;
      this.oy[i] = ly;
      this.oz[i] = lz;

      const wx = focusX + lx;
      const wy = baseY + ly;
      const wz = focusZ + lz;
      const len = this.streakLen[i];
      const idx = i * 6;

      pos[idx] = wx;
      pos[idx + 1] = wy;
      pos[idx + 2] = wz;
      pos[idx + 3] = wx - windX * 0.032 * len;
      pos[idx + 4] = wy + len;
      pos[idx + 5] = wz - windZ * 0.032 * len;
    }

    this.posAttr.needsUpdate = true;
  }
}
