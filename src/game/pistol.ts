import * as THREE from 'three';
import { createRadialGradientTexture } from './textures';

/**
 * The pistol and what a shot looks like: the flash, the streak of the bullet and the puff where it lands. A made-up gun, of no
 * brand. Nothing here lights up the street, since a lamp that comes and goes would make the graphics chip start over.
 */

const STEEL = 0x23262b;
const GRIP = 0x17191c;

/** In the hand's own directions: the barrel runs along +Y, as straight fingers do, and up is +X. */
export function buildPistol(): { group: THREE.Group; muzzle: THREE.Object3D } {
  const group = new THREE.Group();
  group.name = 'Pistol';
  const steel = new THREE.MeshStandardMaterial({ color: STEEL, metalness: 0.75, roughness: 0.38 });
  const grip = new THREE.MeshStandardMaterial({ color: GRIP, metalness: 0.05, roughness: 0.85 });
  const part = (material: THREE.Material, [up, long, wide]: [number, number, number], [x, y, z]: [number, number, number], tilt = 0): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(up, long, wide), material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = tilt;
    mesh.castShadow = true;
    group.add(mesh);
  };
  part(steel, [0.031, 0.186, 0.027], [0.062, 0.062, 0]); // the slide
  part(grip, [0.02, 0.158, 0.025], [0.037, 0.052, 0]); // the frame under it
  part(grip, [0.112, 0.05, 0.029], [-0.018, -0.006, 0], 0.27); // the handle
  part(grip, [0.004, 0.05, 0.01], [0.001, 0.05, 0]); // the guard, and the trigger in it
  part(grip, [0.026, 0.004, 0.01], [0.014, 0.075, 0]);
  part(steel, [0.02, 0.005, 0.006], [0.02, 0.043, 0], -0.2);
  part(steel, [0.007, 0.006, 0.004], [0.081, 0.145, 0]); // the sights
  part(steel, [0.007, 0.006, 0.013], [0.081, -0.02, 0]);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 12), steel);
  barrel.position.set(0.064, 0.159, 0);
  group.add(barrel);
  // Into the palm of a closed right hand
  group.position.set(-0.004, 0.083, 0.036);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0.064, 0.172, 0);
  group.add(muzzle);
  return { group, muzzle };
}

/** What a bullet lands in. */
export type Landing = 'steel' | 'board' | 'wall' | 'ground' | null;

const PUFF: Record<NonNullable<Landing>, { color: number; size: number; lasts: number; rises: number }> = {
  steel: { color: 0xffd9a0, size: 0.34, lasts: 0.14, rises: 0 },
  board: { color: 0xd9c7a4, size: 0.32, lasts: 0.32, rises: 0.3 },
  wall: { color: 0xc9c2b8, size: 0.5, lasts: 0.42, rises: 0.35 },
  ground: { color: 0xa8977c, size: 0.62, lasts: 0.5, rises: 0.7 },
};
const FLASH_S = 0.045;
const STREAK_S = 0.07;
/** The streak is seen for this much of the way at a time (m), and thin. */
const STREAK = { long: 9, wide: 0.022 };
const PUFFS = 8;

interface Puff {
  sprite: THREE.Sprite;
  left: number;
  lasts: number;
  rises: number;
  size: number;
}

const _way = new THREE.Vector3();
const _along = new THREE.Vector3(0, 0, 1);

/** Everything a shot leaves in the air. All of it is there from the start and only shown when needed. */
export class ShotLook {
  public readonly group = new THREE.Group();
  private readonly flash: THREE.Sprite;
  private readonly streak: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  private readonly puffs: Puff[];
  private flashLeft = 0;
  private streakLeft = 0;
  private next = 0;
  private readonly from = new THREE.Vector3();
  private far = 0;

  constructor() {
    const glow = createRadialGradientTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.5)', 'rgba(255,255,255,0)');
    const sprite = (color: number, additive: boolean): THREE.Sprite => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, color, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })
      );
      s.visible = false;
      this.group.add(s);
      return s;
    };
    this.flash = sprite(0xffc46b, true);
    this.streak = new THREE.Mesh(
      new THREE.BoxGeometry(STREAK.wide, STREAK.wide, 1),
      new THREE.MeshBasicMaterial({ color: 0xffe2ad, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    this.streak.visible = false;
    this.group.add(this.streak);
    this.puffs = Array.from({ length: PUFFS }, () => ({ sprite: sprite(0xffffff, false), left: 0, lasts: 1, rises: 0, size: 1 }));
    this.group.name = 'Shots';
  }

  /** A shot from the muzzle to where it lands. */
  public shot(from: THREE.Vector3, to: THREE.Vector3, landing: Landing): void {
    this.flash.position.copy(from);
    this.flash.scale.setScalar(0.2 + Math.random() * 0.12);
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.visible = true;
    this.flashLeft = FLASH_S;

    _way.subVectors(to, from);
    this.far = _way.length();
    this.from.copy(from);
    this.streak.visible = this.far > 1;
    this.streak.quaternion.setFromUnitVectors(_along, _way.divideScalar(this.far || 1));
    this.streakLeft = STREAK_S;
    this.placeStreak();

    if (!landing) return;
    const look = PUFF[landing];
    const puff = this.puffs[(this.next = (this.next + 1) % PUFFS)];
    // A little in front of the wall, so that it does not sink into it
    puff.sprite.position.copy(to).addScaledVector(_way, -0.08);
    puff.sprite.material.color.setHex(look.color);
    puff.sprite.visible = true;
    Object.assign(puff, { left: look.lasts, lasts: look.lasts, rises: look.rises, size: look.size });
  }

  public update(dt: number): void {
    if (this.flashLeft > 0 && (this.flashLeft -= dt) <= 0) this.flash.visible = false;
    if (this.streakLeft > 0) {
      this.streakLeft -= dt;
      if (this.streakLeft <= 0) this.streak.visible = false;
      else this.placeStreak();
    }
    for (const puff of this.puffs) {
      if (puff.left <= 0) continue;
      puff.left -= dt;
      const gone = 1 - Math.max(0, puff.left) / puff.lasts;
      puff.sprite.visible = puff.left > 0;
      puff.sprite.scale.setScalar(puff.size * (0.35 + 0.65 * Math.sqrt(gone)));
      puff.sprite.material.opacity = 0.75 * (1 - gone);
      puff.sprite.position.y += puff.rises * dt;
    }
  }

  private placeStreak(): void {
    const gone = 1 - this.streakLeft / STREAK_S;
    const long = Math.min(STREAK.long, this.far);
    const at = long / 2 + (this.far - long) * gone;
    this.streak.scale.z = long;
    this.streak.position.copy(this.from).addScaledVector(_way.set(0, 0, 1).applyQuaternion(this.streak.quaternion), at);
    this.streak.material.opacity = 0.8 * (1 - gone);
  }
}
