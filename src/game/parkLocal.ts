import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import type { GameContext } from './context';
import type { RiggedHumanActor } from './humanCharacter';
import { makeActor } from './looks';
import { createRadialGradientTexture } from './textures';

/** They are drawn within this distance, and kept until a little further (m). */
const SEEN = 150;
const KEPT = 175;
/** From this far to this close they wave at the player (m). */
const WAVES = [45, 9] as const;

/** Somebody who waits on a court until the player steps on its spot: looks their way, and waves when they come. */
export class ParkLocal {
  private readonly root = new THREE.Group();
  private readonly actor: RiggedHumanActor;
  private beat = 0;

  constructor(
    private readonly ctx: GameContext,
    look: LookChoice,
    public readonly x: number,
    public readonly z: number
  ) {
    this.actor = makeActor(look);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: createRadialGradientTexture('rgba(6, 9, 15, 0.64)', 'rgba(6, 9, 15, 0.24)', 'rgba(6, 9, 15, 0)'), transparent: true, depthWrite: false })
    );
    shadow.position.y = 0.02;
    this.root.add(this.actor.container, shadow);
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
    root.visible = actor.ready;
    const to = ctx.focus();
    // Close up they look the player in the eye
    const eyes = inPicture ? camera.position : to;
    const turn = Math.atan2(eyes.x - x, -(eyes.z - z)) + root.rotation.y;
    root.rotation.y -= Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-4 * dt));
    this.beat += dt * 1.5;
    const near = Math.hypot(to.x - x, to.z - z);
    actor.update({ dt, anim: 'idle', sportsPose: near < WAVES[0] && near > WAVES[1] ? 'wave' : 'none', posePhase: this.beat });
  }

  public dispose(): void {
    const { root } = this;
    root.removeFromParent();
    root.traverse((node) => (node as THREE.SkinnedMesh).skeleton?.dispose());
    const [, shadow] = root.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
    shadow.geometry.dispose();
    shadow.material.map!.dispose();
    shadow.material.dispose();
  }
}
