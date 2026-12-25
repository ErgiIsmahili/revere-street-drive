import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import type { BarNote } from './audio';
import type { GameContext } from './context';
import type { RiggedHumanActor } from './humanCharacter';
import { makeActor } from './looks';
import type { Spot } from './rideParty';
import { headingOf } from './streetNetwork';

/** The Reinstein Bandstand, as heroLandmarks.ts builds it: its middle, and how high the floor is (m). */
const STAGE = { x: 336, z: 1362.4 };
const FLOOR = getTerrainHeight(STAGE.x, STAGE.z) + 1.31;

/** From the curb, across the boulevard and up the steps to the front of the stage. */
export const WAY_UP: readonly Spot[] = [
  { x: 312, z: 1366.6 },
  { x: 326.8, z: 1362.4 },
  { x: 330.2, z: 1362.4, top: FLOOR },
  { x: 332.2, z: 1362.4, top: FLOOR },
];

/** Two in the band, and the crowd at the foot of the steps. */
const PEOPLE: readonly { person: string; x: number; z: number; band?: boolean }[] = [
  { person: 'ped_m1', x: 335.4, z: 1360.1, band: true },
  { person: 'ped_f7', x: 335.2, z: 1364.9, band: true },
  { person: 'ped_f8', x: 326.6, z: 1357.6 },
  { person: 'ped_m6', x: 325.4, z: 1359.2 },
  { person: 'ped_f1', x: 326.9, z: 1366.2 },
  { person: 'ped_m4', x: 325.6, z: 1367.6 },
];

/** Seconds to a beat, and beats before the tune comes round again. */
const BEAT = 0.29;
const ROUND = 32;
/** A bright swing in F, made for this game. Bass, then chords, then the tune. */
const TUNE: readonly BarNote[] = [
  ...[41, 45, 48, 50, 38, 41, 45, 48, 46, 50, 53, 50, 48, 46, 45, 43, 41, 45, 48, 50, 46, 50, 53, 55, 43, 46, 48, 40, 41, 48, 41, 36].map((p, i): BarNote => [p, i, 0.9, 1]),
  ...[[57, 60, 65], [57, 62, 65], [58, 62, 65], [58, 60, 64], [57, 60, 65], [58, 62, 65], [58, 62, 64], [57, 60, 65]].flatMap((chord, bar) =>
    [1, 3].flatMap((beat) => chord.map((p): BarNote => [p, bar * 4 + beat, 0.35, 0.3]))
  ),
  ...([[72, 1, 0.6], [74, 1.65, 0.35], [77, 2, 1], [81, 3, 1], [79, 4, 1.6], [77, 5.65, 0.35], [74, 6, 1], [72, 7, 1], [77, 8, 0.6], [79, 8.65, 0.35], [81, 9, 1], [84, 10, 1], [81, 11, 1], [79, 12, 2.4], [72, 15, 0.6], [74, 15.65, 0.35], [77, 16, 1], [81, 17, 1], [84, 18, 1.6], [86, 19.65, 0.35], [84, 20, 1], [81, 21, 1], [77, 22, 1], [74, 23, 1], [79, 24, 1], [81, 25, 0.6], [79, 25.65, 0.35], [76, 26, 1], [74, 27, 1], [77, 28, 2.6]] as const).map(([p, at, beats]): BarNote => [p, at, beats, 0.62]),
];

/** The show at the end of the first ride: a small band, a small crowd, and a few bars of music. */
export class BandstandShow {
  private people: { root: THREE.Group; actor: RiggedHumanActor; beat: number }[] = [];
  private next = 0;
  private playing = false;
  private frame = 0;

  constructor(private readonly ctx: GameContext) {}

  /** They turn up. Does nothing if they are there already. */
  public gather(): void {
    if (this.people.length > 0) return;
    const { me } = this.ctx.profile;
    this.people = PEOPLE.filter((p) => p.person !== me.look.person).map(({ person, x, z, band }, i) => {
      const actor = makeActor({ person });
      const root = new THREE.Group();
      root.add(actor.container);
      root.position.set(x, band ? FLOOR : this.ctx.world.getWalkSurfaceY(x, z), z);
      // The band faces the street, the crowd faces the band
      root.rotation.y = -(band ? headingOf(-1, (z - STAGE.z) * -0.12) : headingOf(STAGE.x - x, STAGE.z - z));
      this.ctx.scene.add(root);
      return { root, actor, beat: i * 0.31 };
    });
  }

  /** The band starts, and goes on until everybody has gone home. */
  public play(): void {
    this.playing = true;
  }

  public leave(): void {
    this.playing = false;
    this.next = 0;
    for (const { root } of this.people) {
      this.ctx.scene.remove(root);
      root.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton.dispose());
    }
    this.people = [];
  }

  public update(dt: number): void {
    if (this.people.length === 0) return;
    this.frame++;
    if (this.playing && (this.next -= dt) <= 0) {
      this.next = ROUND * BEAT;
      this.ctx.audio.playBars(TUNE, BEAT);
    }
    this.people.forEach((p, i) => {
      p.root.visible = p.actor.ready;
      if ((this.frame + i) % 2) return;
      p.beat += dt * 2.4;
      // Once she is here, most of the crowd has a hand up
      p.actor.update({ dt: dt * 2, anim: 'idle', sportsPose: this.playing && i > 1 && i !== 3 ? 'wave' : 'none', posePhase: p.beat });
    });
  }
}
