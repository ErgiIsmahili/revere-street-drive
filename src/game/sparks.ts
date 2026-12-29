import * as THREE from 'three';

/** The most sparks there are at once. */
const MOST = 72;
/** How long the streak behind a spark is, in seconds of its flight. */
const STREAK = 0.03;
/** Half as wide as it is drawn, up close and for each meter further away (m), so that it never gets thinner than a dot of the screen. */
const WIDE = 0.005;
const WIDER = 0.0011;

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
  private readonly mesh: THREE.Mesh;
  private readonly at: THREE.BufferAttribute;
  private readonly glow: THREE.BufferAttribute;

  constructor(scene: THREE.Scene, private readonly camera: THREE.Camera) {
    const geometry = new THREE.BufferGeometry();
    this.at = new THREE.BufferAttribute(new Float32Array(MOST * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.glow = new THREE.BufferAttribute(new Float32Array(MOST * 12), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.at);
    geometry.setAttribute('color', this.glow);
    geometry.setIndex(Array.from({ length: MOST }, (_, i) => [0, 1, 2, 2, 1, 3].map((k) => i * 4 + k)).flat());
    const paint = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.mesh = new THREE.Mesh(geometry, paint);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** A few sparks at a spot, thrown along vx, vz and away from the wall toward nx, nz. */
  public throw(many: number, x: number, y: number, z: number, vx: number, vz: number, nx: number, nz: number, ground: number): void {
    for (let i = 0; i < many && this.sparks.length < MOST; i++) {
      // They fly along with the car for a moment, between it and the wall, and fall behind
      const fast = 0.5 + Math.random() * 0.45;
      const life = 0.14 + Math.random() * 0.3;
      const off = Math.random() * 1.2 - 0.5;
      this.sparks.push({
        x, y: y + (Math.random() - 0.5) * 0.25, z,
        vx: vx * fast + nx * off + (Math.random() - 0.5) * 1.6,
        vy: 0.3 + Math.random() * 4.2,
        vz: vz * fast + nz * off + (Math.random() - 0.5) * 1.6,
        left: life, life, ground,
      });
    }
  }

  private readonly eye = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly side = new THREE.Vector3();

  public update(dt: number): void {
    const { sparks, mesh, at, glow, eye, way, side } = this;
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
      // A thin strip that always faces whoever looks
      eye.set(s.x, s.y, s.z).sub(this.camera.position);
      way.set(s.vx, s.vy, s.vz);
      side.crossVectors(way, eye).normalize().multiplyScalar(WIDE + WIDER * eye.length());
      way.multiplyScalar(STREAK);
      const k = i * 4;
      at.setXYZ(k, s.x + side.x, s.y + side.y, s.z + side.z);
      at.setXYZ(k + 1, s.x - side.x, s.y - side.y, s.z - side.z);
      at.setXYZ(k + 2, s.x - way.x + side.x * 0.3, s.y - way.y + side.y * 0.3, s.z - way.z + side.z * 0.3);
      at.setXYZ(k + 3, s.x - way.x - side.x * 0.3, s.y - way.y - side.y * 0.3, s.z - way.z - side.z * 0.3);
      // From white-hot to a dull orange
      const heat = s.left / s.life;
      for (const c of [k, k + 1]) glow.setXYZ(c, 4 * heat + 0.5, 2.5 * heat * heat + 0.14, 1.1 * heat * heat * heat);
      for (const c of [k + 2, k + 3]) glow.setXYZ(c, 0.8 * heat, 0.24 * heat * heat, 0);
    });
    mesh.geometry.setDrawRange(0, sparks.length * 6);
    mesh.visible = sparks.length > 0;
    at.needsUpdate = glow.needsUpdate = true;
  }
}
