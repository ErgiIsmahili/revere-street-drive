import * as THREE from 'three';
import { BALL_GRAVITY, BALL_RADIUS } from './hoopsFlight';

const TRAIL = 10;
const DOTS = 8;

export function createBasketballTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d85b18';
  ctx.fillRect(0, 0, W, H);
  let s = 4421;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,180,100,0.12)' : 'rgba(90,26,4,0.15)';
    ctx.fillRect(rnd() * W, rnd() * H, 2, 2);
  }
  ctx.strokeStyle = '#181412';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.5);
  ctx.lineTo(W, H * 0.5);
  ctx.moveTo(W * 0.25, 0);
  ctx.lineTo(W * 0.25, H);
  ctx.moveTo(W * 0.75, 0);
  ctx.lineTo(W * 0.75, H);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.5, W * 0.22, H * 0.36, 0, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Where a rebound comes down. The outer ring closes in, and the moment it meets the inner one is the moment to jump. */
export class ReboundMark {
  private readonly spot: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly clock: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  constructor(scene: THREE.Scene) {
    const ring = (inner: number, outer: number) =>
      new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide, depthWrite: false })
      );
    this.spot = ring(0.5, 0.63);
    this.clock = ring(0.64, 0.74);
    this.hide();
    scene.add(this.spot, this.clock);
  }

  public hide(): void {
    this.spot.visible = this.clock.visible = false;
  }

  /** `left`: seconds until the moment to jump, less than 0 after it. `now`: this is the moment. */
  public show(x: number, floorY: number, z: number, left: number, now: boolean): void {
    const { spot, clock } = this;
    spot.visible = true;
    clock.visible = left > 0 && !now;
    spot.position.set(x, floorY + 0.02, z);
    clock.position.copy(spot.position);
    const size = 1 + Math.min(1, Math.max(0, left) / 0.7) * 2.1;
    clock.scale.set(size, 1, size);
    // Not white, like the lines of the court
    const hex = now ? 0x4ade80 : left > 0 ? 0xfde047 : 0xfca5a5;
    spot.material.color.setHex(hex);
    clock.material.color.setHex(hex);
    spot.material.opacity = now ? 1 : 0.8;
    clock.material.opacity = 0.55 + 0.4 * (1 - Math.min(1, Math.max(0, left) / 0.7));
    const big = now ? 1.18 : 1;
    spot.scale.set(big, 1, big);
  }
}

/** The basketball on screen, with its shadow, the trail behind a shot, and the dots that show where one would go. */
export class BasketballView {
  /** Where the ball is. Set it, then call show(). */
  public readonly at = new THREE.Vector3();
  private readonly ball: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly dots: THREE.Mesh[] = [];
  private readonly dotMat: THREE.MeshBasicMaterial;
  private readonly trail: THREE.Mesh[] = [];
  /** Where the ball was, newest first. */
  private readonly path: THREE.Vector3[] = [];
  private pathLength = 0;
  private sampleIn = 0;
  // Lets the ball glide into the hands when the way it is held changes, see glide()
  private who: string | number = '';
  private how = '';
  private readonly last = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  /** Thrown over to somebody: from where, how long that takes at most and really, and how much of that is left (s). */
  private readonly thrownFrom = new THREE.Vector3();
  private throwMost = 0;
  private throwS = 0;
  private throwLeft = 0;

  constructor(scene: THREE.Scene) {
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 16, 14),
      new THREE.MeshStandardMaterial({ map: createBasketballTexture(), roughness: 0.72, metalness: 0.05 })
    );
    this.ball.castShadow = true;
    const flat = new THREE.CircleGeometry(0.16, 12).rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(
      flat,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
    );
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.72, depthWrite: false });
    const dot = new THREE.SphereGeometry(0.055, 8, 6);
    for (let i = 0; i < DOTS; i++) this.dots.push(new THREE.Mesh(dot, this.dotMat));
    const puff = new THREE.SphereGeometry(BALL_RADIUS * 0.86, 8, 6);
    for (let i = 0; i < TRAIL; i++) {
      const fade = 1 - i / TRAIL;
      const mat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: fade * 0.42, depthWrite: false });
      const mesh = new THREE.Mesh(puff, mat);
      mesh.scale.setScalar(Math.max(0.28, fade * 0.92));
      this.trail.push(mesh);
      this.path.push(new THREE.Vector3());
    }
    this.hide();
    scene.add(this.ball, this.shadow, ...this.dots, ...this.trail);
  }

  /** Takes everything off the scene for good. */
  public dispose(): void {
    for (const mesh of [this.ball, this.shadow, ...this.dots, ...this.trail]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.map?.dispose();
      material.dispose();
    }
  }

  public hide(): void {
    this.ball.visible = this.shadow.visible = false;
    this.throwLeft = 0;
    this.hideAim();
    this.endTrail();
  }

  /**
   * Call after setting `at`. When somebody else has the ball or holds it in a new way (picked up, gathered, dribbled
   * again), it moves there within about a tenth of a second instead of jumping, unless that is more than `most` meters.
   */
  public glide(dt: number, who: string | number, how: string, most = 3.5): void {
    if (this.throwLeft > 0) {
      const { at, thrownFrom } = this;
      const far = thrownFrom.distanceTo(at);
      if (this.throwLeft === this.throwS) this.throwLeft = this.throwS = Math.min(this.throwMost, THREE.MathUtils.clamp(far / 11, 0.2, 0.75));
      this.throwLeft = Math.max(0, this.throwLeft - dt);
      const u = 1 - this.throwLeft / this.throwS;
      at.lerpVectors(thrownFrom, at, u);
      at.y += (0.15 + 0.1 * far) * 4 * u * (1 - u);
      this.who = who;
      this.how = how;
      this.offset.set(0, 0, 0);
      this.last.copy(at);
      return;
    }
    if (who !== this.who || how !== this.how) {
      this.who = who;
      this.how = how;
      this.offset.subVectors(this.last, this.at);
      if (this.offset.length() > most) this.offset.set(0, 0, 0);
    }
    this.offset.multiplyScalar(Math.exp(-dt * 20));
    this.at.add(this.offset);
    this.last.copy(this.at);
  }

  /** From wherever it is now to whoever has it next, in an arc, and there `within` so many seconds. */
  public throwOver(within: number): void {
    this.thrownFrom.copy(this.last);
    this.throwMost = within;
    this.throwLeft = this.throwS = within > 0 ? 1 : 0;
  }

  public show(floorY: number, turnX: number, turnZ = 0): void {
    this.ball.visible = this.shadow.visible = true;
    this.ball.position.copy(this.at);
    this.ball.rotation.x += turnX;
    this.ball.rotation.z += turnZ;
    const size = Math.max(0.35, 1 - Math.max(0, this.at.y - floorY) * 0.14);
    this.shadow.position.set(this.at.x, floorY + 0.015, this.at.z);
    this.shadow.scale.set(size, 1, size);
  }

  /** Dots along the way a shot from here would take, in the color of its timing. */
  public aim(rim: THREE.Vector3, apexY: number, timing: 'green' | 'early' | 'late'): void {
    this.dotMat.color.setHex(timing === 'green' ? 0x4ade80 : timing === 'late' ? 0xf87171 : 0xfbbf24);
    this.dotMat.opacity = timing === 'green' ? 0.92 : 0.65;
    const { x, y, z } = this.at;
    const rise = Math.sqrt(2 * BALL_GRAVITY * Math.max(0.28, apexY - y));
    const time = rise / BALL_GRAVITY + Math.sqrt((2 * Math.max(0.22, apexY - rim.y)) / BALL_GRAVITY);
    for (let i = 0; i < DOTS; i++) {
      const u = (i + 1) / (DOTS + 1);
      const t = u * time;
      const dot = this.dots[i];
      dot.visible = true;
      dot.position.set(x + (rim.x - x) * u, y + rise * t - 0.5 * BALL_GRAVITY * t * t, z + (rim.z - z) * u);
      dot.scale.setScalar((timing === 'green' ? 1.15 : 0.85) * (1 - Math.abs(u - 0.5) * 0.35));
    }
  }

  public hideAim(): void {
    if (this.dots[0].visible) for (const dot of this.dots) dot.visible = false;
  }

  /** Draws the trail one frame further: on fire during a streak, green behind a perfect release. */
  public follow(dt: number, look: 'fire' | 'green' | 'plain'): void {
    this.sampleIn -= dt;
    if (this.sampleIn <= 0) {
      this.sampleIn = 0.02;
      this.path.unshift(this.path.pop()!.copy(this.at));
      this.pathLength = Math.min(TRAIL, this.pathLength + 1);
    }
    for (let i = 1; i < TRAIL; i++) {
      const puff = this.trail[i];
      puff.visible = i < this.pathLength;
      if (!puff.visible) continue;
      puff.position.copy(this.path[i]);
      const near = i < 4;
      const hex = look === 'fire' ? (near ? 0xfef08a : 0xf97316) : look === 'green' ? (near ? 0x86efac : 0x22c55e) : 0xfb923c;
      (puff.material as THREE.MeshBasicMaterial).color.setHex(hex);
    }
  }

  public endTrail(): void {
    if (!this.pathLength && !this.trail[0].visible) return;
    this.pathLength = 0;
    for (const puff of this.trail) puff.visible = false;
  }
}
