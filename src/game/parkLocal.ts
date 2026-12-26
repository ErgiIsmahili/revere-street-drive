import * as THREE from 'three';
import { LIGHT } from './characterStage';
import type { GameContext } from './context';
import { Gestures } from './gestures';
import type { RiggedHumanActor } from './humanCharacter';
import { makeActor } from './looks';
import type { MadeUp } from './sportMatch';
import { closeUp, type StageLight } from './stageVisitor';
import { createRadialGradientTexture } from './textures';

/** They are drawn within this distance, and kept until a little further (m). */
const SEEN = 150;
const KEPT = 175;
/** When the player is this close, they call them over every few seconds (m, s). */
const CALLS = 45;
const EVERY = 4.2;
/** Face to face they get the light of the character screen, and more of it: the sun may be behind them. */
const BRIGHT = 1.6;

/** Somebody who waits on a court until the player steps on its spot: looks their way, and calls them out. */
export class ParkLocal {
  private readonly root = new THREE.Group();
  private readonly actor: RiggedHumanActor;
  private readonly gestures: Gestures;
  private rest = 0.6;
  private calls = 0;
  private readonly light: StageLight = { uKey: { value: new THREE.Color(0) }, uRim: { value: new THREE.Color(0) } };
  private lit = 0;
  private readonly clothes: THREE.Material[] = [];
  private wanted = false;

  constructor(
    private readonly ctx: GameContext,
    { look, height }: MadeUp,
    public readonly x: number,
    public readonly z: number,
    /** Every so often they call the player over. Not when somebody else does it for them. */
    private readonly loud = true,
    /** Others wait with them. */
    public readonly together = false
  ) {
    this.actor = makeActor(look, undefined, height);
    this.gestures = new Gestures(this.actor);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: createRadialGradientTexture('rgba(6, 9, 15, 0.64)', 'rgba(6, 9, 15, 0.24)', 'rgba(6, 9, 15, 0)'), transparent: true, depthWrite: false })
    );
    shadow.position.y = 0.02;
    this.root.add(this.actor.container, shadow);
  }

  /** Meters. */
  public get height(): number {
    return this.actor.height;
  }

  /** Every frame. `there` is false while they are in a game, where the sports engine draws them. */
  public update(dt: number, there: boolean, inPicture: boolean): void {
    const { root, actor, ctx, x, z } = this;
    const { camera, world, scene } = ctx;
    const far = Math.hypot(camera.position.x - x, camera.position.z - z);
    const shown = there && far < (root.parent ? KEPT : SEEN);
    if (shown !== (root.parent !== null)) {
      if (shown) scene.add(root);
      else root.removeFromParent();
      root.position.set(x, world.getWalkSurfaceY(x, z), z);
    }
    if (!shown) return;
    if (!this.wanted) {
      // The player is about to meet them
      this.wanted = true;
      actor.hurry();
    }
    root.visible = actor.ready;
    if (actor.ready) this.shine(dt, inPicture);
    const to = ctx.focus();
    // Close up they look the player in the eye
    const eyes = inPicture ? camera.position : to;
    const turn = Math.atan2(eyes.x - x, -(eyes.z - z)) + root.rotation.y;
    root.rotation.y -= Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-4 * dt));
    // "Bring it", and now and then only the chin
    if (this.loud && Math.hypot(to.x - x, to.z - z) < CALLS && (this.rest -= dt) < 0) {
      this.rest = EVERY;
      this.gestures.make(this.calls++ % 3 === 2 ? 'nod' : 'bring-it');
    }
    this.gestures.eyesOn = inPicture ? camera.position : null;
    this.gestures.update({ dt, anim: 'idle' });
  }

  /** Lights them for the picture, so that their face can be seen at any time of day. */
  private shine(dt: number, on: boolean): void {
    if (this.clothes.length === 0) {
      this.actor.container.traverse((node) => {
        const mesh = node as THREE.SkinnedMesh;
        if (mesh.isSkinnedMesh) this.clothes.push((mesh.material = closeUp(mesh.material as THREE.MeshStandardMaterial, this.light, { value: 1 })));
      });
    }
    this.lit += ((on ? BRIGHT : 0) - this.lit) * (1 - Math.exp(-6 * dt));
    const { key, keyColor, rim, rimColor } = LIGHT[this.ctx.sky.time];
    this.light.uKey.value.setHex(keyColor).multiplyScalar(key * this.lit);
    this.light.uRim.value.setHex(rimColor).multiplyScalar(rim * this.lit * 0.5);
  }

  public dispose(): void {
    const { root } = this;
    root.removeFromParent();
    root.traverse((node) => (node as THREE.SkinnedMesh).skeleton?.dispose());
    const [, shadow] = root.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
    shadow.geometry.dispose();
    shadow.material.map!.dispose();
    shadow.material.dispose();
    for (const material of this.clothes) material.dispose();
  }
}
