import * as THREE from 'three';
import { BALL_RADIUS, FLOOR_Y, type ShotStyle } from './tennisBall';
import { worldX, worldZ, type CourtView } from './tennisCourt';
import { GRIP_ANGLE } from './tennisStrokes';

/** Rackets, the ball, and what is drawn on the court because of it. */

export function buildTennisRacket(frameHex: number): THREE.Group {
  const g = new THREE.Group();
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.8 });
  const frameMat = new THREE.MeshStandardMaterial({ color: frameHex, roughness: 0.35, metalness: 0.55 });
  const stringMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
  });

  // Handle + throat
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.24, 8), gripMat);
  handle.position.y = -0.12;
  g.add(handle);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.14, 6), frameMat);
  neck.position.y = -0.30;
  g.add(neck);

  // Oval head hoop
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.016, 7, 18), frameMat);
  hoop.scale.set(0.84, 1.18, 1);
  hoop.position.y = -0.52;
  g.add(hoop);

  // String bed
  const bed = new THREE.Mesh(new THREE.CircleGeometry(0.145, 16), stringMat);
  bed.scale.set(0.82, 1.16, 1);
  bed.position.y = -0.52;
  g.add(bed);

  return g;
}

/** Puts the racket in the right hand at the angle the strokes expect. */
export function gripRacket(racket: THREE.Group): void {
  const alongX = Math.sin(GRIP_ANGLE);
  const alongY = Math.cos(GRIP_ANGLE);
  racket.position.set(-alongX * 0.07, 0.085 - alongY * 0.07, 0.035);
  racket.rotation.set(0, 0, Math.PI - GRIP_ANGLE);
}

const TRAIL = 10;
const TRAIL_EVERY_S = 0.018;
const FLASH_S = 0.48;

/** A flat ring on the ground. */
function ring(inner: number, outer: number, color: number, opacity: number): THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> {
  const geometry = new THREE.RingGeometry(inner, outer, 24);
  geometry.rotateX(-Math.PI / 2);
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })
  );
}

/** The ball with its shadow and trail, and the rings: where it will land, where it did, and where the player aims. */
export class BallOnCourt {
  private readonly ball: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly landing = ring(0.24, 0.38, 0xfef08a, 0.82);
  private readonly aim = ring(0.44, 0.66, 0x38bdf8, 0.85);
  /** Around it when a shot there gets past the other player. */
  private readonly gap = ring(0.84, 0.98, 0xfde047, 0.9);
  private readonly flash = ring(0.18, 0.42, 0x4ade80, 0.9);
  private flashLeft = 0;
  private readonly trail: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly trailAt = new Float32Array(TRAIL * 3);
  private trailCount = 0;
  private trailAge = 0;

  constructor(scene: THREE.Scene) {
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xd9f99d, emissive: 0xa3e635, emissiveIntensity: 0.42, roughness: 0.65 })
    );
    this.ball.castShadow = true;
    const spot = new THREE.CircleGeometry(0.11, 12);
    spot.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(spot, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false }));
    const bead = new THREE.SphereGeometry(BALL_RADIUS * 0.78, 8, 6);
    for (let i = 0; i < TRAIL; i++) {
      const fade = 1 - i / TRAIL;
      const m = new THREE.Mesh(bead, new THREE.MeshBasicMaterial({ color: 0xbef264, transparent: true, opacity: fade * 0.46, depthWrite: false }));
      m.scale.setScalar(Math.max(0.28, fade * 0.92));
      this.trail.push(m);
    }
    scene.add(this.ball, this.shadow, this.landing, this.aim, this.gap, this.flash, ...this.trail);
    this.hide();
  }

  public hide(): void {
    this.hideBall();
    this.showLanding(null, 0, 0);
    this.showAim(null, 0, 0, 'topspin', false, false, 0);
    this.flash.visible = false;
    this.flashLeft = 0;
  }

  public hideBall(): void {
    this.ball.visible = false;
    this.shadow.visible = false;
    this.clearTrail();
  }

  private clearTrail(): void {
    this.trailCount = 0;
    this.trailAge = 0;
    for (const m of this.trail) m.visible = false;
  }

  /** `flying` leaves a trail behind it. */
  public showBall(c: CourtView, x: number, y: number, z: number, spin: number, flying: boolean, dt: number): void {
    const wx = worldX(c, x, z);
    const wz = worldZ(c, x, z);
    this.ball.visible = this.shadow.visible = true;
    this.ball.position.set(wx, c.y + y, wz);
    this.ball.rotation.x += dt * 12;
    this.shadow.position.set(wx, c.y + FLOOR_Y + 0.015, wz);
    const size = Math.max(0.35, 1 - Math.max(0, y - FLOOR_Y) * 0.12);
    this.shadow.scale.set(size, 1, size);

    if (!flying) {
      if (this.trailCount > 0) this.clearTrail();
      return;
    }
    this.trailAge += dt;
    if (this.trailAge >= TRAIL_EVERY_S) {
      this.trailAge = 0;
      this.trailAt.copyWithin(3, 0, (TRAIL - 1) * 3);
      this.trailAt[0] = wx;
      this.trailAt[1] = c.y + y;
      this.trailAt[2] = wz;
      this.trailCount = Math.min(TRAIL, this.trailCount + 1);
    }
    const color = spin < -0.25 ? 0x38bdf8 : spin > 1.8 ? 0xfacc15 : 0xbef264;
    for (let i = 0; i < TRAIL; i++) {
      const m = this.trail[i];
      m.visible = i > 0 && i < this.trailCount;
      if (!m.visible) continue;
      m.position.fromArray(this.trailAt, i * 3);
      m.material.color.setHex(color);
    }
  }

  /** Where the ball will come down on the player's side, or null for nowhere. */
  public showLanding(c: CourtView | null, x: number, z: number): void {
    this.landing.visible = c !== null;
    if (c) this.landing.position.set(worldX(c, x, z), c.y + FLOOR_Y + 0.02, worldZ(c, x, z));
  }

  /**
   * Where the player aims, as big as the shot may stray (m). Green while the shot meter is in the green, and gold with a
   * second ring while a shot there gets past the other player.
   */
  public showAim(c: CourtView | null, x: number, z: number, style: ShotStyle, green: boolean, open: boolean, stray: number): void {
    const { aim, gap } = this;
    aim.visible = c !== null;
    gap.visible = c !== null && open;
    if (!c) return;
    aim.position.set(worldX(c, x, z), c.y + FLOOR_Y + 0.025, worldZ(c, x, z));
    const { color } = aim.material;
    color.setHex(green ? 0x22c55e : open ? 0xfde047 : style === 'topspin' ? 0xbef264 : style === 'lob' ? 0xf0abfc : 0x38bdf8);
    aim.material.opacity = green ? 0.95 : 0.85;
    const pulse = green || open ? 1.08 + Math.sin(performance.now() * 0.018) * 0.08 : 1;
    const size = pulse * (1 + stray * 1.5);
    aim.scale.set(size, 1, size);
    gap.position.copy(aim.position);
    gap.scale.copy(aim.scale);
  }

  /** Marks where the ball landed: green for in, red for out. */
  public flashAt(c: CourtView, x: number, z: number, good: boolean): void {
    this.flash.position.set(worldX(c, x, z), c.y + FLOOR_Y + 0.026, worldZ(c, x, z));
    this.flash.material.color.setHex(good ? 0x4ade80 : 0xf87171);
    this.flash.visible = true;
    this.flashLeft = FLASH_S;
  }

  public update(dt: number): void {
    if (this.flashLeft <= 0) return;
    this.flashLeft = Math.max(0, this.flashLeft - dt);
    const u = 1 - this.flashLeft / FLASH_S;
    this.flash.scale.setScalar(0.55 + u * 2.2);
    this.flash.material.opacity = (1 - u) * 0.92;
    this.flash.visible = this.flashLeft > 0;
  }
}
