import * as THREE from 'three';
import type { RiggedHumanActor, RiggedHumanPoseInput } from './humanCharacter';

/** Small things people do while they stand around. */
export type Gesture = 'wave' | 'nod' | 'thumbs-up' | 'glance' | 'bring-it';

/** Seconds each one takes. */
const LASTS: Record<Gesture, number> = { wave: 1.7, nod: 0.75, 'thumbs-up': 1.5, glance: 2.2, 'bring-it': 2.1 };

type Side = 'Left' | 'Right';
type Dir = readonly [number, number, number];

/** An arm held up: where the upper arm, the forearm, the fingers and the palm point. Right, up and minus forward. */
interface ArmPose {
  upper: Dir;
  fore: Dir;
  fingers: Dir;
  palm: Dir;
}

const ARMS: Partial<Record<Gesture, ArmPose>> = {
  wave: { upper: [0.42, -0.62, -0.62], fore: [0.12, 1, -0.2], fingers: [0.04, 1, -0.04], palm: [-0.1, 0.05, -1] },
  'thumbs-up': { upper: [0.36, -0.86, -0.36], fore: [-0.16, 0.5, -0.85], fingers: [-0.4, 0.22, -0.9], palm: [-0.9, 0, 0.42] },
  // An open hand, palm up, that waves the other one closer
  'bring-it': { upper: [0.5, -0.8, -0.34], fore: [0.22, 0.16, -1], fingers: [0.12, 0.2, -1], palm: [-0.1, 1, 0.2] },
};

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'] as const;
/** How far each joint of a loosely hanging hand is bent, in radians. The clips hold the fingers spread. */
const LOOSE = [0.3, 0.42, 0.24];
const FIST = [1.15, 1.45, 0.9];

const smooth = (from: number, to: number, x: number): number => {
  const t = THREE.MathUtils.clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

const _q = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _world = new THREE.Quaternion();
const _body = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _cross = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/**
 * Makes somebody who stands around look alive, on top of what their animation does: arms and hands hang
 * loosely, the eyes follow someone, and now and then they wave or nod. Call `update()` in place of the actor's own.
 */
export class Gestures {
  /** Whom to look at, in world space. */
  public eyesOn: THREE.Vector3 | null = null;
  /** What a glance goes to, in world space. */
  public glanceAt: THREE.Vector3 | null = null;

  private readonly bones = new Map<string, THREE.Object3D>();
  /** Joints that the actor leaves to the animation, which does not put them back each time. */
  private readonly loose: { bone: THREE.Object3D; clip: THREE.Quaternion }[] = [];
  private touched = false;
  private now: Gesture | null = null;
  private at = 0;
  private yaw = 0;
  private pitch = 0;

  constructor(private readonly actor: RiggedHumanActor) {}

  public make(gesture: Gesture): void {
    this.now = gesture;
    this.at = 0;
  }

  public get busy(): boolean {
    return this.now !== null;
  }

  /** `calm` is how much of this to show, from 0 while they walk to 1 when they stand. */
  public update(input: RiggedHumanPoseInput, calm = 1): void {
    if (!this.actor.ready) return;
    if (this.bones.size === 0) this.findBones();
    if (this.touched) for (const { bone, clip } of this.loose) bone.quaternion.copy(clip);
    this.actor.update(input);
    for (const { bone, clip } of this.loose) clip.copy(bone.quaternion);
    this.touched = true;

    if (this.now) {
      this.at += input.dt;
      if (this.at > LASTS[this.now]) this.now = null;
    }
    const { container } = this.actor;
    container.updateWorldMatrix(true, true);
    container.getWorldQuaternion(_body);
    this.hangArms(calm);
    this.look(input.dt, calm);
    this.gesture();
  }

  private findBones(): void {
    this.actor.container.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o);
    });
    for (const [name, bone] of this.bones) {
      if (/^(Neck|(Left|Right)(Eye|Hand(Index|Middle|Ring|Pinky|Thumb)[123]))$/.test(name)) this.loose.push({ bone, clip: bone.quaternion.clone() });
    }
  }

  /** Turns a joint around a direction given in the person's own frame. */
  private turn(name: string, axis: THREE.Vector3, angle: number): void {
    const bone = this.bones.get(name);
    if (!bone?.parent || Math.abs(angle) < 1e-4) return;
    _a.copy(axis).applyQuaternion(_body).applyQuaternion(bone.parent.getWorldQuaternion(_parent).invert());
    bone.quaternion.premultiply(_q.setFromAxisAngle(_a, angle));
  }

  /** Points a bone along `dir`, and then its palm side to `palm`. `share` 0 leaves it as it is, 1 goes all the way. */
  private point(name: string, dir: Dir, palm: Dir | null, share: number): void {
    const bone = this.bones.get(name);
    if (!bone?.parent) return;
    bone.getWorldQuaternion(_world);
    _a.copy(Y).applyQuaternion(_world);
    _b.fromArray(dir).normalize().applyQuaternion(_body);
    _world.premultiply(_q.setFromUnitVectors(_a, _b));
    if (palm) {
      // What is left is a roll around the bone itself
      _a.set(0, 0, 1).applyQuaternion(_world);
      _c.fromArray(palm).applyQuaternion(_body);
      _c.addScaledVector(_b, -_c.dot(_b)).normalize();
      const roll = Math.atan2(_cross.crossVectors(_a, _c).dot(_b), _a.dot(_c));
      _world.premultiply(_q.setFromAxisAngle(_b, roll));
    }
    bone.quaternion.slerp(_world.premultiply(bone.parent.getWorldQuaternion(_parent).invert()), share);
    bone.updateWorldMatrix(false, true);
  }

  /** Arms close to the body, fingers a little bent, thumbs along the hand. */
  private hangArms(calm: number): void {
    if (calm < 0.01) return;
    for (const [side, out] of [['Left', -1], ['Right', 1]] as const) {
      this.turn(`${side}Arm`, _b.set(0, 0, -1), 0.13 * out * calm);
      this.bones.get(`${side}Arm`)?.updateWorldMatrix(false, true);
      this.curl(side, LOOSE, calm);
      this.point(`${side}HandThumb1`, [-0.3 * out, -0.86, -0.42], null, 0.75 * calm);
      this.point(`${side}HandThumb2`, [-0.22 * out, -0.95, -0.22], null, 0.6 * calm);
    }
  }

  private curl(side: Side, bend: readonly number[], share: number): void {
    for (const finger of FINGERS) {
      for (let j = 0; j < 3; j++) {
        const bone = this.bones.get(`${side}Hand${finger}${j + 1}`);
        bone?.quaternion.slerp(_q.setFromAxisAngle(X, bend[j]), share);
      }
    }
  }

  /** The head follows whoever they look at, as far as a neck goes. */
  private look(dt: number, calm: number): void {
    const head = this.bones.get('Head');
    if (!head) return;
    let yaw = 0;
    let pitch = 0;
    const glancing = this.now === 'glance' && this.glanceAt && this.at > 0.15 && this.at < 1.35;
    const to = glancing ? this.glanceAt : this.eyesOn;
    if (to) {
      _a.copy(to).sub(head.getWorldPosition(_c)).applyQuaternion(_q.copy(_body).invert());
      yaw = Math.atan2(-_a.x, -_a.z);
      // Someone behind them is out of reach, and their head comes back to the front
      yaw = Math.abs(yaw) > 2 ? 0 : THREE.MathUtils.clamp(yaw, -1.15, 1.15);
      pitch = THREE.MathUtils.clamp(Math.atan2(_a.y - 0.08, Math.hypot(_a.x, _a.z)), -0.4, 0.4);
    }
    const ease = 1 - Math.exp(-(glancing ? 7 : 5) * dt);
    this.yaw += (yaw * calm - this.yaw) * ease;
    this.pitch += (pitch * calm - this.pitch) * ease;
    // A nod starts with the chin going up
    const nod = this.now === 'nod' ? Math.sin(smooth(0, 0.32, this.at) * Math.PI) * 0.2 - Math.sin(smooth(0.26, 0.75, this.at) * Math.PI) * 0.1 : 0;
    for (const [name, share] of [['Spine2', 0.12], ['Neck', 0.36], ['Head', 0.52]] as const) {
      this.turn(name, _b.set(0, 1, 0), this.yaw * share);
      this.bones.get(name)?.updateWorldMatrix(false, true);
    }
    // Up and down is around their own left and right, wherever the head has turned to
    _b.set(1, 0, 0).applyAxisAngle(Y, this.yaw);
    this.turn('Neck', _b, (this.pitch + nod) * 0.4);
    this.turn('Head', _b, (this.pitch + nod) * 0.6);
    head.updateWorldMatrix(false, true);
  }

  private gesture(): void {
    const pose = this.now && ARMS[this.now];
    if (!pose || !this.now) return;
    const t = this.at;
    const share = smooth(0, 0.34, t) * (1 - smooth(LASTS[this.now] - 0.42, LASTS[this.now], t));
    const swing = this.now === 'wave' ? Math.sin((t - 0.2) * 14) * 0.3 * smooth(0.2, 0.4, t) : 0;
    this.point('RightArm', pose.upper, null, share);
    this.point('RightForeArm', [pose.fore[0] + swing, pose.fore[1], pose.fore[2]], pose.palm, share);
    this.point('RightHand', [pose.fingers[0] + swing * 1.5, pose.fingers[1], pose.fingers[2]], pose.palm, share);
    if (this.now === 'thumbs-up') {
      this.curl('Right', FIST, share);
      this.point('RightHandThumb1', [0.05, 1, -0.25], null, share);
      this.point('RightHandThumb2', [0, 1, -0.05], null, share);
      this.point('RightHandThumb3', [0, 1, 0.05], null, share);
    } else if (this.now === 'bring-it') {
      this.curl('Right', [0.95, 1.15, 0.7], share * (0.5 - 0.5 * Math.cos((t - 0.3) * 11)) * smooth(0.3, 0.45, t));
    } else {
      this.curl('Right', [0.06, 0.1, 0.06], share);
    }
  }
}
