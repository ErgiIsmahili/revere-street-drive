import * as THREE from 'three';

/** The most sparks there are at once. */
const MOST = 56;
/** How long the streak behind a spark is, in seconds of its flight. */
const STREAK = 0.028;

interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds left, and how many it had. */
  left: number;
  life: number;
  ground: number;
}

/** The sparks that fly when metal is dragged along something hard. One draw call, and none while there are none. */
export class Sparks {
  private readonly sparks: Spark[] = [];
  private readonly lines: THREE.LineSegments;
  private readonly at: THREE.BufferAttribute;
  private readonly glow: THREE.BufferAttribute;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.BufferGeometry();
    this.at = new THREE.BufferAttribute(new Float32Array(MOST * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.glow = new THREE.BufferAttribute(new Float32Array(MOST * 6), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.at);
    geometry.setAttribute('color', this.glow);
    const paint = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.lines = new THREE.LineSegments(geometry, paint);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  /** A few sparks at a spot, thrown along vx, vz and away from the wall toward nx, nz. */
  public throw(many: number, x: number, y: number, z: number, vx: number, vz: number, nx: number, nz: number, ground: number): void {
    for (let i = 0; i < many && this.sparks.length < MOST; i++) {
      const fast = 0.35 + Math.random() * 0.6;
      const life = 0.18 + Math.random() * 0.38;
      const off = 0.6 + Math.random() * 2.6;
      this.sparks.push({
        x, y: y + (Math.random() - 0.5) * 0.25, z,
        vx: vx * fast + nx * off + (Math.random() - 0.5) * 2.4,
        vy: 0.4 + Math.random() * 3.4,
        vz: vz * fast + nz * off + (Math.random() - 0.5) * 2.4,
        left: life, life, ground,
      });
    }
  }

  public update(dt: number): void {
    const { sparks, lines, at, glow } = this;
    if (sparks.length === 0) return;
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.left -= dt;
      s.vy -= 9.8 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.y < s.ground) {
        // It hops along the road
        s.y = s.ground;
        s.vy *= -0.35;
      }
      if (s.left > 0) continue;
      sparks[i] = sparks[sparks.length - 1];
      sparks.length--;
    }
    sparks.forEach((s, i) => {
      at.setXYZ(i * 2, s.x, s.y, s.z);
      at.setXYZ(i * 2 + 1, s.x - s.vx * STREAK, s.y - s.vy * STREAK, s.z - s.vz * STREAK);
      // From white-hot to a dull orange
      const heat = s.left / s.life;
      glow.setXYZ(i * 2, 3.2 * heat + 0.4, 2.1 * heat * heat + 0.12, 0.9 * heat * heat * heat);
      glow.setXYZ(i * 2 + 1, 0.7 * heat, 0.2 * heat * heat, 0);
    });
    lines.geometry.setDrawRange(0, sparks.length * 2);
    lines.visible = sparks.length > 0;
    at.needsUpdate = glow.needsUpdate = true;
  }
}
