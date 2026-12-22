import * as THREE from 'three';

export type WeatherMode = 'clear' | 'mist' | 'rain';

const RAIN_COUNT = 680;
const BOX_W = 48;
const BOX_H = 24;
const BOX_D = 48;
const HALF_W = BOX_W * 0.5;
const HALF_D = BOX_D * 0.5;

/**
 * Single-draw-call dynamic coastal weather renderer.
 * Draws 680 slanted Atlantic rain streaks wrapping seamlessly around the player/car
 * with zero per-frame garbage allocations, hidden completely when weather !== 'rain'.
 */
export class WeatherSystem {
  public mode: WeatherMode = 'clear';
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
      this.fallSpeed[i] = 22 + Math.random() * 11;
      this.streakLen[i] = 0.72 + Math.random() * 0.58;
    }

    const geom = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', this.posAttr);

    this.mat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });

    this.lines = new THREE.LineSegments(geom, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  public setMode(mode: WeatherMode): void {
    this.mode = mode;
    this.lines.visible = mode === 'rain';
  }

  public setTone(time: 'day' | 'golden' | 'night'): void {
    if (time === 'night') {
      this.mat.color.setHex(0x93c5fd);
      this.mat.opacity = 0.48;
    } else if (time === 'golden') {
      this.mat.color.setHex(0xfde68a);
      this.mat.opacity = 0.42;
    } else {
      this.mat.color.setHex(0xe2e8f0);
      this.mat.opacity = 0.40;
    }
  }

  public update(dt: number, focusX: number, focusY: number, focusZ: number): void {
    if (this.mode !== 'rain') return;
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
