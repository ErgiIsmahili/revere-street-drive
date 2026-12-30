import * as THREE from 'three';
import { GUN_FITS } from '../data/gunFits';
import { GUNS, gunInfo, type GunId, type GunInfo } from '../data/guns';
import { assetManager } from './assetManager';
import { boltAt, loadingHand, magazineAt, pumpAt, type TwoHands } from './gunMoves';
import { mirrorSky } from './mirrorSky';
import { isPhoneMode } from './phoneMode';

const CM = 0.01;
const keyFor = (id: GunId): string => `gun_${id}`;
/** How far the handle of a bolt is turned up before it can be pulled (radians), and how far out a magazine falls (m). */
const TURNS = 1.05;
const FALLS = 0.13;

/**
 * Each gun is a file of its own in public/models/guns, made by scripts/models/guns.py, which is only downloaded when somebody takes it out or
 * looks at it. It holds the nodes `body`, `slide`, `mag` and `pump`, as far as the gun has them. A few stay in memory, and the rest are let go.
 */
const inUse = new Map<GunId, number>();
/** The most recently wanted last. */
const recent: GunId[] = [];

function letGo(): void {
  const idle = recent.filter((id) => !inUse.get(id));
  for (const id of idle.slice(0, Math.max(0, idle.length - (isPhoneMode() ? 1 : 3)))) {
    recent.splice(recent.indexOf(id), 1);
    assetManager.release(keyFor(id));
  }
}

/** A gun as it is seen, in the hand's own directions: the barrel runs along +Y, as straight fingers do, up is +X, and +Z is to the left. */
export class GunModel {
  public readonly group = new THREE.Group();
  public readonly muzzle = new THREE.Object3D();
  public readonly port = new THREE.Object3D();
  public readonly info: GunInfo;
  /** For the hands, or null for a gun that hangs in one of them. */
  public readonly hold: TwoHands | null;
  private readonly parts: Partial<Record<'slide' | 'pump' | 'mag', THREE.Object3D>> = {};
  private there = false;
  private gone = false;

  constructor(public readonly id: GunId) {
    const fit = GUN_FITS[id];
    this.info = gunInfo(id)!;
    this.group.name = this.info.name;
    this.muzzle.position.set(fit.muzzle[1] * CM, fit.muzzle[0] * CM, 0);
    this.port.position.set(fit.port[1] * CM, fit.port[0] * CM, -0.02);
    this.group.add(this.muzzle, this.port);
    const m = ([along, up]: readonly [number, number]): readonly [number, number] => [along * CM, up * CM];
    this.hold = !fit.fore ? null : { fore: m(fit.fore), well: m(fit.well), bolt: m(fit.bolt), stock: fit.stock! * CM, shells: this.info.pellets > 1, pump: 0, jolt: this.info.kick.up / GUNS[0].kick.up };
  }

  /** It can be seen. */
  public get ready(): boolean {
    return this.there;
  }

  /** Downloads what it looks like, unless that is here already. False when it cannot be had, for example offline. */
  public async load(onProgress?: (part: number) => void): Promise<boolean> {
    if (this.there) return true;
    const { id } = this;
    const { bytes } = GUN_FITS[id];
    const asset = await assetManager.loadGLB(keyFor(id), `./models/guns/${id}.glb`, { now: true, onProgress: onProgress && ((got) => onProgress(Math.min(1, got / bytes))) });
    if (!asset) return false;
    if (recent.includes(id)) recent.splice(recent.indexOf(id), 1);
    recent.push(id);
    if (this.gone || this.there) {
      letGo();
      return this.there;
    }
    inUse.set(id, (inUse.get(id) ?? 0) + 1);
    this.there = true;
    const gun = assetManager.cloneStatic(asset);
    gun.traverse((part) => {
      const { material } = part as THREE.Mesh;
      // Bare metal shows what it mirrors, which would be nothing out in the city
      if (material) mirrorSky(material as THREE.MeshStandardMaterial);
      if (part.name === 'slide' || part.name === 'pump' || part.name === 'mag') this.parts[part.name] = part;
    });
    this.group.add(gun);
    letGo();
    return true;
  }

  /** Moves what moves: `kick` goes from 1 to 0 after a shot, which was `since` seconds ago, and `load` from 0 to 1 while it is being loaded. */
  public move(kick: number, since: number, load: number | null): void {
    const fit = GUN_FITS[this.id];
    const { slide, pump, mag } = this.parts;
    const pulled = load === null ? 0 : loadingHand(load, this.hold?.shells ?? false).pull;
    if (slide && this.info.works === 'bolt') {
      const { turn, back } = load === null ? boltAt(since) : { turn: Math.min(1, pulled * 3), back: pulled };
      // Turns around the barrel, which does not go through the hand
      const up = fit.muzzle[1] * CM;
      const angle = -TURNS * turn;
      slide.rotation.y = angle;
      slide.position.set(up * (1 - Math.cos(angle)), -fit.slide * CM * back, up * Math.sin(angle));
    } else if (slide) {
      // Goes back and forth faster than the arms
      const shot = Math.min(1, kick * 1.4) * (kick > 0.3 ? 1 : kick / 0.3);
      slide.position.y = -fit.slide * CM * Math.max(shot, pulled);
    }
    if (this.hold && fit.pump) {
      this.hold.pump = fit.pump * CM * Math.max(pumpAt(since), pulled);
      if (pump) pump.position.y = -this.hold.pump;
    }
    if (!mag) return;
    const out = magazineAt(load);
    mag.visible = out !== null;
    mag.position.x = -(out ?? 0) * FALLS;
  }

  /** Takes it away. The file stays around for a while. */
  public dispose(): void {
    this.group.removeFromParent();
    if (this.gone) return;
    this.gone = true;
    if (!this.there) return;
    inUse.set(this.id, inUse.get(this.id)! - 1);
    letGo();
  }
}
