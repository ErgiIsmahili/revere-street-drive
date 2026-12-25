import * as THREE from 'three';

/**
 * Puts a person's joints into a sitting or riding position. There is no recorded motion in it: hips, back and
 * head are placed directly, and arms and legs reach for wherever the hands and feet should be. That way one
 * position fits every person and every vehicle.
 *
 * Everything here is in the vehicle's own space: meters, x to the right, y up, nose toward -Z. Angles are in
 * radians, and leaning forward, turning right and tilting right are positive.
 */

/** A hand on a bar, or flat on something. */
export interface Hand {
  /** The middle of the bar where the hand holds it, or the spot under the palm. */
  at: THREE.Vector3;
  /** Which way the thumb points: along the bar, or sideways off a flat hand. */
  thumb: THREE.Vector3;
  /** 1 around a bar, 0 flat, and anything between while letting go. */
  hold: number;
  /** How thick the bar is, from its middle. The hand turns around it by itself to suit the arm. */
  bar: number;
  /** Bends the wrist up while holding a bar. */
  wrist: number;
  /** Out of the palm of a flat hand. */
  palm: THREE.Vector3;
  /** Which way the elbow points. */
  elbow: THREE.Vector3;
}

export interface Foot {
  /** What the ball of the foot stands on: a pedal, a peg, the floor. */
  at: THREE.Vector3;
  /** Toes down is positive. */
  pitch: number;
  /** Toes outward. */
  out: number;
  /** Which way the knee points. */
  knee: THREE.Vector3;
}

export interface Posture {
  /** Midway between the hip joints. */
  hips: THREE.Vector3;
  /** Lean of the pelvis and of the chest. The back curves from one to the other. */
  pelvis: number;
  chest: number;
  /** The whole body from the hips up. */
  turn: number;
  tilt: number;
  /** The head on its own, against the vehicle and not against the chest. */
  look: number;
  nod: number;
  headTilt: number;
  /** Left, then right. */
  hands: [Hand, Hand];
  feet: [Foot, Foot];
}

export function newPosture(): Posture {
  const hand = (side: number): Hand => ({
    at: new THREE.Vector3(side * 0.2, 0.7, -0.3),
    thumb: new THREE.Vector3(-side, 0, 0),
    hold: 0,
    bar: 0.016,
    wrist: 0,
    palm: new THREE.Vector3(0, -1, 0),
    elbow: new THREE.Vector3(side * 0.5, -1, 0.2),
  });
  const foot = (side: number): Foot => ({
    at: new THREE.Vector3(side * 0.12, 0, -0.8),
    pitch: 0,
    out: 0,
    knee: new THREE.Vector3(side * 0.15, 1, -0.6),
  });
  return {
    hips: new THREE.Vector3(0, 0.5, 0),
    pelvis: 0,
    chest: 0,
    turn: 0,
    tilt: 0,
    look: 0,
    nod: 0,
    headTilt: 0,
    hands: [hand(-1), hand(1)],
    feet: [foot(-1), foot(1)],
  };
}

/** The joints that are posed, named as in the models. Fingers are extra. */
export enum Joint {
  Hips,
  Spine,
  Spine1,
  Spine2,
  Neck,
  Head,
  LeftShoulder,
  LeftArm,
  LeftForeArm,
  LeftHand,
  RightShoulder,
  RightArm,
  RightForeArm,
  RightHand,
  LeftUpLeg,
  LeftLeg,
  LeftFoot,
  LeftToeBase,
  RightUpLeg,
  RightLeg,
  RightFoot,
  RightToeBase,
}
const NAMES = Object.values(Joint).filter((name) => typeof name === 'string');
/** Which joint each of them hangs on. */
const PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];

/** How far each finger joint closes around a bar as thick as a handlebar grip. */
const FINGER_BEND = [0.95, 1.2, 0.7];
/** The thumb's three joints: around the finger direction, then sideways, then closing. */
const THUMB_BEND: readonly [number, number, number][] = [[0.35, 0.75, 0.1], [0.45, 0.1, 0.1], [0.5, 0, 0]];
/** Where a bar lies in the hand, from the wrist: along the fingers, and out of the palm to its surface. */
const PALM_ALONG = 0.082;
const PALM_OUT = 0.021;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

// Used over and over, so that nothing is allocated while the game runs
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _pelvis = new THREE.Quaternion();
const _chest = new THREE.Quaternion();
const _head = new THREE.Quaternion();
const _step = new THREE.Quaternion();
const _hand = new THREE.Quaternion();
const _roll = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _to = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _end = new THREE.Vector3();
const _upper = new THREE.Vector3();
const _lower = new THREE.Vector3();
const _thumb = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _fingers = new THREE.Vector3();
const _target = new THREE.Vector3();

/** People face +Z in their own space and the vehicle's nose is -Z, so x and z change sign on the way in and out. */
const flip = (v: THREE.Vector3): THREE.Vector3 => v.set(-v.x, v.y, -v.z);

/** The turn that takes X, Y, Z to `x`, `y` and what is square to both. */
function frame(x: THREE.Vector3, y: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _c.crossVectors(x, y);
  return out.setFromRotationMatrix(_m.makeBasis(x, y, _c));
}

/** Rest positions of one arm or leg: upper joint, elbow or knee, and the turns that undo how they hang at rest. */
interface Limb {
  upper: number;
  long: [number, number];
  undo: [THREE.Quaternion, THREE.Quaternion];
}

export class Sitter {
  /** Hip joint to the floor with a straight leg and a flat foot, in meters. */
  public leg: number;
  /** Shoulder joint to the middle of a closed hand with a straight arm. */
  public arm: number;
  /** Joint between the shoulder blades to the outside of the clothes. */
  public back: number;

  private readonly bones: THREE.Object3D[];
  private scale: number;
  private readonly ownScale: number;
  /** From each joint's parent, in meters. */
  private readonly offset: THREE.Vector3[] = [];
  /** How each joint is turned while standing with the arms out, the way the models were made. */
  private readonly rest: THREE.Quaternion[] = [];
  private readonly pos: THREE.Vector3[] = [];
  private readonly rot: THREE.Quaternion[] = [];
  private readonly arms: [Limb, Limb];
  private readonly legs: [Limb, Limb];
  /** From the ankle to under the ball of the foot, standing. */
  private readonly ball: THREE.Vector3;
  private readonly headTop: THREE.Vector3;
  private readonly fingers: { bone: THREE.Object3D; rest: THREE.Quaternion; hand: number; joint: number; thumb: boolean }[] = [];
  private readonly closed: [number, number] = [-1, -1];

  /**
   * `person` is the model as loaded, before anything moved, and `size` the box around it. It is resized to
   * `height`. Add it to a vehicle without moving it: the hips go to their place inside it.
   */
  constructor(
    public readonly person: THREE.Object3D,
    height: number,
    size: THREE.Box3
  ) {
    this.scale = this.ownScale = height / (size.max.y - size.min.y);
    this.bones = NAMES.map((name) => {
      const bone = person.getObjectByName(name);
      if (!bone) throw new Error(`No ${name} joint`);
      return bone;
    });
    person.position.set(0, 0, 0);
    person.rotation.set(0, 0, 0);
    person.scale.setScalar(1);
    person.updateMatrixWorld(true);
    const undoRoot = person.matrixWorld.clone().invert();
    const place = this.bones.map((bone) => {
      const m = undoRoot.clone().multiply(bone.matrixWorld);
      const [p, q, s] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
      m.decompose(p, q, s);
      return { p, q };
    });
    place.forEach(({ p, q }, i) => {
      const from = PARENT[i];
      this.rest.push(q);
      this.offset.push(from < 0 ? new THREE.Vector3() : this.bones[i].position.clone().multiplyScalar(this.scale));
      this.pos.push(p.clone().multiplyScalar(this.scale));
      this.rot.push(q.clone());
    });

    // Turned to face the nose of the vehicle, with the hips free to go anywhere
    person.rotation.y = Math.PI;
    person.scale.setScalar(this.scale);

    // Elbows point backward in the pose the models were made in, and knees forward
    const limb = (upper: number, middle: 'back' | 'front'): Limb => {
      const [a, b, c] = [this.pos[upper], this.pos[upper + 1], this.pos[upper + 2]];
      const undo = ([from, to]: THREE.Vector3[]): THREE.Quaternion => {
        const along = to.clone().sub(from).normalize();
        const pole = Z.clone().multiplyScalar(middle === 'front' ? 1 : -1);
        const hinge = along.clone().cross(pole).normalize();
        return frame(hinge, along, new THREE.Quaternion()).invert();
      };
      return { upper, long: [a.distanceTo(b), b.distanceTo(c)], undo: [undo([a, b]), undo([b, c])] };
    };
    this.arms = [limb(Joint.LeftArm, 'back'), limb(Joint.RightArm, 'back')];
    this.legs = [limb(Joint.LeftUpLeg, 'front'), limb(Joint.RightUpLeg, 'front')];
    const floor = size.min.y * this.scale;
    const ankle = this.pos[Joint.LeftFoot];
    this.ball = new THREE.Vector3(0, floor - ankle.y, this.pos[Joint.LeftToeBase].z - ankle.z);
    this.headTop = new THREE.Vector3(0, floor + height - this.pos[Joint.Head].y, 0.01);
    this.leg = this.legs[0].long[0] + this.legs[0].long[1] - this.ball.y;
    this.arm = this.arms[0].long[0] + this.arms[0].long[1] + PALM_ALONG * this.scale;
    this.back = this.measureBack();

    person.traverse((bone) => {
      const found = /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(bone.name);
      if (!found) return;
      this.fingers.push({
        bone,
        rest: bone.quaternion.clone(),
        hand: found[1] === 'Left' ? 0 : 1,
        joint: Number(found[3]) - 1,
        thumb: found[2] === 'Thumb',
      });
    });
  }

  /** The two kinds of skeleton have their spine in different places, so the clothes have to say where the back is. */
  private measureBack(): number {
    const mesh = this.person.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
    const chest = _a.copy(this.pos[Joint.Spine2]).divideScalar(this.scale);
    let back = chest.z - 0.05;
    const at = mesh?.geometry.getAttribute('position');
    for (let i = 0; at && i < at.count; i++) {
      if (Math.abs(at.getY(i) - chest.y) < 0.07 && Math.abs(at.getX(i)) < 0.11) back = Math.min(back, at.getZ(i));
    }
    return (chest.z - back) * this.scale;
  }

  /** Back to their own size. */
  public realSize(): void {
    this.resize(this.ownScale / this.scale);
  }

  /** Makes this person larger or smaller than they are now. */
  public resize(by: number): void {
    this.scale *= by;
    this.leg *= by;
    this.arm *= by;
    this.back *= by;
    for (const v of [...this.offset, this.ball, this.headTop]) v.multiplyScalar(by);
    for (const { long } of [...this.arms, ...this.legs]) {
      long[0] *= by;
      long[1] *= by;
    }
    this.person.scale.setScalar(this.scale);
  }

  /** Where the top of the head ended up, in the vehicle's space. */
  public topOfHead(out: THREE.Vector3): THREE.Vector3 {
    return flip(out.copy(this.headTop).applyQuaternion(this.headTurn()).add(this.pos[Joint.Head]));
  }

  /** Where a joint ended up, in the vehicle's space. */
  public joint(i: Joint, out: THREE.Vector3): THREE.Vector3 {
    return flip(out.copy(this.pos[i]));
  }

  /** All of them, in the model's own units, for telling whether they are in view. */
  public around(out: THREE.Sphere): THREE.Sphere {
    out.center.copy(this.pos[Joint.Spine]).addScaledVector(this.pos[Joint.LeftLeg], 0.5).addScaledVector(this.pos[Joint.RightLeg], 0.5).divideScalar(2 * this.scale);
    out.radius = 1.05 / this.scale;
    return out;
  }

  public get headBone(): THREE.Object3D {
    return this.bones[Joint.Head];
  }

  /** Takes up a position. */
  public pose(p: Posture): void {
    this.sit(p);
    this.reach(p.hands[0], 0);
    this.reach(p.hands[1], 1);
    this.step(p.feet[0], 0);
    this.step(p.feet[1], 1);
  }

  /** Hips, back, shoulders and head. */
  public sit(p: Posture): void {
    const { pos, bones } = this;
    flip(pos[Joint.Hips].copy(p.hips));
    this.lean(p.pelvis, p.turn * 0.3, p.tilt * 0.4, _pelvis);
    this.lean(p.chest, p.turn, p.tilt, _chest);
    this.lean(p.nod, p.look, p.headTilt, _head);
    // The hips are held by the point between the hip joints, not by the Hips joint itself
    this.turnTo(Joint.Hips, _pelvis);
    _a.copy(this.offset[Joint.LeftUpLeg]).add(this.offset[Joint.RightUpLeg]).multiplyScalar(0.5).applyQuaternion(this.rot[Joint.Hips]);
    pos[Joint.Hips].sub(_a);
    bones[Joint.Hips].position.copy(pos[Joint.Hips]).divideScalar(this.scale);

    this.follow(Joint.Spine, _step.slerpQuaternions(_pelvis, _chest, 0.35));
    this.follow(Joint.Spine1, _step.slerpQuaternions(_pelvis, _chest, 0.7));
    this.follow(Joint.Spine2, _chest);
    this.follow(Joint.Neck, _step.slerpQuaternions(_chest, _head, 0.45));
    this.follow(Joint.Head, _head);
    this.follow(Joint.LeftShoulder, _chest);
    this.follow(Joint.RightShoulder, _chest);
    this.locate(Joint.LeftArm);
    this.locate(Joint.RightArm);
    this.locate(Joint.LeftUpLeg);
    this.locate(Joint.RightUpLeg);
  }

  /** Brings a hand to where it should be, elbow and wrist with it. */
  private reach(hand: Hand, side: number): void {
    const limb = this.arms[side];
    const { upper } = limb;
    const { pos, rot, scale } = this;
    const left = side === 0 ? 1 : -1;
    flip(_target.copy(hand.at));
    flip(_pole.copy(hand.elbow));
    flip(_thumb.copy(hand.thumb)).normalize();

    // Shoulders come forward and up when the arm has to stretch
    const shoulder = upper - 1;
    _to.subVectors(_target, pos[upper]);
    const stretch = THREE.MathUtils.clamp(_to.length() / this.arm - 0.72, 0, 0.35);
    if (stretch > 0) {
      _q.setFromAxisAngle(_a.copy(Y).applyQuaternion(_chest), -left * stretch * 0.9);
      this.follow(shoulder, _q.multiply(_chest));
      this.locate(upper);
    }

    // Twice, because the hand turns to suit the arm, and the arm ends where the hand begins
    for (let round = 0; round < 2; round++) {
      if (hand.hold < 1) {
        flip(_palm.copy(hand.palm)).normalize();
        this.aimHand(_fingers.crossVectors(_thumb, _palm).multiplyScalar(left).normalize(), _palm, _hand);
      }
      if (hand.hold > 0) {
        // The fingers go on where the forearm points. Some of the way from the shoulder is mixed in, because a
        // forearm along the bar says nothing about which side of it the fingers are on
        _fingers.subVectors(_target, pos[upper]).normalize();
        if (round > 0) _fingers.multiplyScalar(0.5).add(_lower);
        _fingers.addScaledVector(_thumb, -_fingers.dot(_thumb)).normalize().applyAxisAngle(_thumb, left * hand.wrist);
        this.aimHand(_fingers, _palm.crossVectors(_fingers, _thumb).multiplyScalar(left), _q);
        if (hand.hold < 1) _hand.slerp(_q, hand.hold);
        else _hand.copy(_q);
      }
      _end
        .copy(_target)
        .addScaledVector(_fingers.copy(Y).applyQuaternion(_hand), -PALM_ALONG * scale)
        .addScaledVector(_palm.copy(Z).applyQuaternion(_hand), -(PALM_OUT * scale + hand.bar * hand.hold));
      this.bend(limb, _end, _pole);
    }

    // A forearm turns along its length to help the hand. The rest of the turn is in the wrist
    const fore = upper + 1;
    const end = upper + 2;
    _roll.copy(rot[fore]).multiply(_q.copy(this.rest[fore]).invert()).multiply(this.rest[end]).invert().premultiply(_hand);
    let twist = 2 * Math.atan2(_a.set(_roll.x, _roll.y, _roll.z).dot(_lower), _roll.w);
    if (twist > Math.PI) twist -= Math.PI * 2;
    else if (twist < -Math.PI) twist += Math.PI * 2;
    rot[fore].premultiply(_q.setFromAxisAngle(_lower, twist * 0.55));
    this.write(fore);
    this.locate(end);
    rot[end].copy(_hand);
    this.write(end);
    this.close(side, 0.18 + 0.82 * hand.hold);
  }

  /** The turn of a hand whose fingers and palm point these ways, which are square to each other. */
  private aimHand(fingers: THREE.Vector3, palm: THREE.Vector3, out: THREE.Quaternion): void {
    // Fingers are the hand's own Y, and the palm its Z
    _a.crossVectors(fingers, palm);
    out.setFromRotationMatrix(_m.makeBasis(_a, fingers, palm));
  }

  /** Puts a foot on what it stands on, knee and ankle with it. */
  private step(foot: Foot, side: number): void {
    const limb = this.legs[side];
    const { upper } = limb;
    const left = side === 0 ? -1 : 1;
    const reach = (limb.long[0] + limb.long[1]) * 0.992;
    flip(_target.copy(foot.at));
    flip(_pole.copy(foot.knee));
    let pitch = foot.pitch;
    // Short legs point the toes to get there
    for (let round = 0; ; round++) {
      this.lean(pitch, left * foot.out, 0, _step);
      _end.copy(this.ball).applyQuaternion(_step);
      _end.subVectors(_target, _end);
      if (round === 6 || pitch > 0.75 || _end.distanceTo(this.pos[upper]) < reach) break;
      pitch += 0.11;
    }
    this.bend(limb, _end, _pole);
    this.follow(upper + 2, _step);
    // Toes stay flat on a pedal while the heel comes up
    _q.setFromAxisAngle(X, -Math.max(0, pitch - 0.25) * 0.6).premultiply(_step);
    this.follow(upper + 3, _q);
  }

  /** Two bones and a hinge: turns both so that the limb ends at `end`, with the elbow or knee toward `pole`. */
  private bend(limb: Limb, end: THREE.Vector3, pole: THREE.Vector3): void {
    const { upper, long, undo } = limb;
    const from = this.pos[upper];
    _to.subVectors(end, from);
    let far = Math.max(_to.length(), Math.abs(long[0] - long[1]) + 0.02);
    // Slower and slower toward straight, because an elbow that gets there at full speed snaps
    const most = (long[0] + long[1]) * 0.997;
    const easy = most * 0.97;
    if (far > easy) far = most - (most - easy) * Math.exp((easy - far) / (most - easy));
    _to.normalize();
    _hinge.crossVectors(_to, pole);
    if (_hinge.lengthSq() < 1e-6) _hinge.crossVectors(_to, X);
    _hinge.normalize();
    _b.crossVectors(_hinge, _to);
    const along = (long[0] * long[0] + far * far - long[1] * long[1]) / (2 * far);
    const aside = Math.sqrt(Math.max(0, long[0] * long[0] - along * along));
    _mid.copy(from).addScaledVector(_to, along).addScaledVector(_b, aside);
    end.copy(from).addScaledVector(_to, far);
    _upper.subVectors(_mid, from).normalize();
    _lower.subVectors(end, _mid).normalize();
    this.turnTo(upper, frame(_hinge, _upper, _q).multiply(undo[0]));
    this.locate(upper + 1);
    this.turnTo(upper + 1, frame(_hinge, _lower, _q).multiply(undo[1]));
    this.locate(upper + 2);
  }

  /** A turn from leaning, turning and tilting. */
  private lean(forward: number, right: number, tilt: number, out: THREE.Quaternion): THREE.Quaternion {
    return out.setFromEuler(_e.set(forward, -right, tilt, 'YXZ'));
  }

  /** Works out where a joint is from the one before it. */
  private locate(i: number): void {
    const from = PARENT[i];
    this.pos[i].copy(this.offset[i]).applyQuaternion(this.rot[from]).add(this.pos[from]);
  }

  /** Turns a joint away from how it is at rest. */
  private turnTo(i: number, turn: THREE.Quaternion): void {
    this.rot[i].multiplyQuaternions(turn, this.rest[i]);
    this.write(i);
  }

  private follow(i: number, turn: THREE.Quaternion): void {
    this.locate(i);
    this.turnTo(i, turn);
  }

  private headTurn(): THREE.Quaternion {
    return _q.copy(this.rest[Joint.Head]).invert().premultiply(this.rot[Joint.Head]);
  }

  /** Hands a joint's turn to the model, where it counts from the joint before it. */
  private write(i: number): void {
    const from = PARENT[i];
    const bone = this.bones[i];
    if (from < 0) bone.quaternion.copy(this.rot[i]);
    else bone.quaternion.copy(this.rot[from]).invert().multiply(this.rot[i]);
  }

  /** Closes a hand: 0 is flat, 1 is around a bar. */
  private close(side: number, how: number): void {
    if (Math.abs(this.closed[side] - how) < 0.004) return;
    this.closed[side] = how;
    const left = side === 0 ? 1 : -1;
    for (const f of this.fingers) {
      if (f.hand !== side) continue;
      f.bone.quaternion.copy(f.rest);
      if (f.thumb) {
        const [close, across, along] = THUMB_BEND[f.joint];
        f.bone.quaternion.multiply(_q.setFromEuler(_e.set(close * how, left * across * how, left * along * how, 'YXZ')));
      } else {
        f.bone.quaternion.multiply(_q.setFromAxisAngle(X, FINGER_BEND[f.joint] * how));
      }
    }
  }
}
