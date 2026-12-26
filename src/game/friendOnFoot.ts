import * as THREE from 'three';
import type { BodyPose, FootPose, LookChoice } from '../net/protocol';
import type { GameContext } from './context';
import type { DunkStyle, HumanAnimClipName, RiggedHumanActor, RiggedHumanPoseInput, SportsPoseMode } from './humanCharacter';
import { characterOf, cleanLook, makeActor } from './looks';
import { createBasketballTexture } from './basketballView';
import { BALL_RADIUS } from './hoopsFlight';
import { Presence } from './presence';
import { buildTennisRacket, gripRacket } from './tennisGear';
import type { StrokeName } from './tennisStrokes';
import { createRadialGradientTexture } from './textures';

const RIGHT_HANDED: readonly HumanAnimClipName[] = [
  'ball_idle', 'ball_walk', 'ball_drive', 'ball_run', 'ball_side', 'ball_strafe_left', 'ball_strafe_right', 'ball_back', 'ball_run_back', 'ball_cross',
];
const CLIPS = new Set<string>([
  'idle', 'walk', 'jog', 'run', 'run_back', 'run_strafe_left', 'run_strafe_right', 'def_left', 'def_right', 'jump',
  ...RIGHT_HANDED,
  ...RIGHT_HANDED.map((clip) => `${clip}_lefty`),
]);
const STROKES = new Set<string>(['forehand', 'backhand', 'slice', 'chop', 'serve', 'cheer'] satisfies StrokeName[]);

/**
 * What a friend's body does, for RiggedHumanActor.update(). Names it does not know are left out: they come
 * from another device, and some would stop the game.
 */
export function readBody(body: BodyPose, out: RiggedHumanPoseInput): void {
  out.anim = (CLIPS.has(body.anim) ? body.anim : 'idle') as HumanAnimClipName;
  out.animSpeed = body.animSpeed;
  const stroke = body.stroke !== undefined && STROKES.has(body.stroke) ? (body.stroke as StrokeName) : undefined;
  // Poses are only compared with the ones there are
  out.sportsPose = body.sportsPose === 'tennis_stroke' && !stroke ? 'tennis_ready' : (body.sportsPose as SportsPoseMode | undefined);
  out.stroke = stroke;
  out.posePhase = body.posePhase;
  out.posePower = body.posePower;
  out.poseSide = body.poseSide;
  out.isFadeaway = body.isFadeaway;
  out.dunkStyle = body.dunkStyle as DunkStyle | undefined;
  out.strikePoint = body.strikePoint;
  out.stretch = body.stretch;
}

/** Whether the ball is in somebody's hands, by what their body does. */
export function hasBall(body: BodyPose): boolean {
  const { sportsPose = '', posePhase = 0 } = body;
  if (sportsPose === 'layup' || sportsPose === 'dunk') return posePhase < 0.7;
  // Defenders and tennis players borrow the sideways steps of a dribble
  if (sportsPose.startsWith('defense') || sportsPose.startsWith('tennis')) return false;
  return body.anim.startsWith('ball_') || sportsPose.startsWith('dribble_') || sportsPose === 'shoot_charge' || sportsPose === 'pump_fake';
}

const shadowShape = new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2);
let ballMaterial: THREE.MeshStandardMaterial | null = null;
const ballShape = new THREE.SphereGeometry(BALL_RADIUS, 16, 14);
const _left = new THREE.Vector3();
const _right = new THREE.Vector3();

/** A friend walking around: their body, what they hold, and a soft shadow. */
export class FriendOnFoot {
  public readonly group = new THREE.Group();
  public readonly presence: Presence;
  public readonly actor: RiggedHumanActor;
  /** Up to the top of the head, from the ground (m). */
  public readonly height: number;
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly pose: RiggedHumanPoseInput = { dt: 0, anim: 'idle' };
  private racket: THREE.Group | null = null;
  private ball: THREE.Mesh | null = null;
  private readonly ballAt = new THREE.Vector3();
  private state: 'loading' | 'preparing' | 'ready' | 'gone' = 'loading';
  private busy: Promise<unknown> = Promise.resolve();
  private waited = 0;
  private turn = 0;

  constructor(
    private readonly ctx: GameContext,
    look: LookChoice,
    color: string,
    /** They are new here, so they build up from the ground. Otherwise they only fade in. */
    private readonly fresh: boolean,
    /** Somebody made up in a friend's game, who may be taller or wear something else than a player can pick (m). */
    made?: { height?: number }
  ) {
    const clean = made ? look : cleanLook(look);
    this.height = made?.height ?? characterOf(clean).height;
    this.actor = makeActor(clean, undefined, made?.height);
    this.shadow = new THREE.Mesh(
      shadowShape,
      new THREE.MeshBasicMaterial({
        map: createRadialGradientTexture('rgba(6, 9, 15, 0.64)', 'rgba(6, 9, 15, 0.24)', 'rgba(6, 9, 15, 0)'),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    this.shadow.position.y = 0.02;
    this.shadow.userData.free = true;
    this.group.add(this.actor.container, this.shadow);
    this.presence = new Presence(this.group, color, { wide: 2.6, high: this.height });
    ctx.scene.add(this.group);
  }

  /**
   * `far` is how far away they are (m), `want` how much of them should be seen, 0 to 1. `rival`: the player is in a
   * game against them, in which the sports engine puts the one ball there is in their hands.
   */
  public update(dt: number, pose: FootPose, far: number, want: number, rival: boolean): void {
    const { actor, group, presence } = this;
    group.position.set(pose.x, pose.y, pose.z);
    group.rotation.y = -pose.heading;
    if (this.state === 'loading' && actor.ready) void this.makeReady();
    presence.update(dt, pose.y, this.state === 'ready' ? want : 0);
    if (this.state !== 'ready' || !group.visible) return;

    actor.container.position.y = pose.jump;
    actor.heightOffFloor = pose.jump;
    actor.wearKit(pose.kit);
    this.shadow.material.opacity = presence.shown * Math.max(0.35, 1 - pose.jump * 0.5);
    if (pose.racket && !this.racket) {
      this.racket = buildTennisRacket(0x2563eb);
      gripRacket(this.racket);
      actor.attachToRightHand(this.racket);
      presence.adopt();
    }
    if (this.racket) this.racket.visible = pose.racket;

    // Nobody can tell from afar whether somebody moves thirty times a second or ten
    this.waited += dt;
    if (++this.turn % (far < 35 ? 1 : far < 80 ? 2 : 4) === 0) {
      readBody(pose.body, this.pose);
      this.pose.dt = this.waited;
      this.waited = 0;
      actor.update(this.pose);
    }
    this.updateBall(dt, pose, !rival && far < 60 && hasBall(pose.body) && presence.shown > 0.6);
  }

  /** While they are in a car or on the train. */
  public hide(dt: number): void {
    this.presence.update(dt, this.group.position.y, 0);
    if (this.ball) this.ball.visible = false;
  }

  private async makeReady(): Promise<void> {
    this.state = 'preparing';
    this.presence.adopt();
    this.busy = this.ctx.prepare(this.actor.container);
    await this.busy;
    if (this.state !== 'preparing') return;
    this.state = 'ready';
    if (this.fresh) this.presence.arrive();
  }

  /** The ball while it is in their hands. */
  private updateBall(dt: number, pose: FootPose, held: boolean): void {
    if (this.ball) this.ball.visible = held;
    if (!held) return;
    const { actor, ballAt } = this;
    const floor = pose.y + BALL_RADIUS;
    const [fx, fz] = [Math.sin(pose.heading), -Math.cos(pose.heading)];
    const { sportsPose, posePhase = 0 } = pose.body;
    if (!actor.getBallWorldPosition(ballAt)) {
      if (!actor.getHandWorldPosition('left', _left) || !actor.getHandWorldPosition('right', _right)) return;
      if (sportsPose === 'dribble_right' || sportsPose === 'dribble_left') {
        const [hand, side] = sportsPose === 'dribble_right' ? [_right, 0.34] : [_left, -0.34];
        const up = Math.abs(Math.sin(posePhase)) ** 0.72;
        ballAt.set(pose.x - fz * side + fx * 0.3, floor, pose.z + fx * side + fz * 0.3);
        _left.set(hand.x + fx * 0.04, Math.max(floor + 0.1, hand.y - 0.08), hand.z + fz * 0.04);
        ballAt.lerp(_left, up);
      } else if (sportsPose === 'layup' || (sportsPose === 'dunk' && pose.body.dunkStyle !== 'twohand')) {
        ballAt.set(_right.x + fx * 0.06, _right.y + 0.08, _right.z + fz * 0.06);
      } else {
        ballAt.addVectors(_left, _right).multiplyScalar(0.5);
        ballAt.x += fx * 0.06;
        ballAt.y += 0.07;
        ballAt.z += fz * 0.06;
      }
    }
    if (!this.ball) {
      ballMaterial ??= new THREE.MeshStandardMaterial({ map: createBasketballTexture(), roughness: 0.72, metalness: 0.05 });
      this.ball = new THREE.Mesh(ballShape, ballMaterial);
      this.ball.castShadow = true;
      this.ctx.scene.add(this.ball);
      this.ball.position.copy(ballAt);
    }
    ballAt.y = Math.max(ballAt.y, floor);
    // Passed from hand to hand it glides over instead of jumping
    this.ball.position.lerp(ballAt, 1 - Math.exp(-dt * 38));
    this.ball.rotation.x += dt * 4.5;
  }

  public dispose(): void {
    this.state = 'gone';
    this.group.removeFromParent();
    this.ball?.removeFromParent();
    this.shadow.material.dispose();
    this.racket?.traverse((node) => (node as THREE.Mesh).geometry?.dispose());
    void this.busy.then(() => {
      this.presence.dispose();
      this.actor.container.traverse((node) => (node as THREE.SkinnedMesh).skeleton?.dispose());
    });
  }
}
