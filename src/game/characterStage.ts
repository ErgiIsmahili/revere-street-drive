import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import type { CameraRig } from './cameraRig';
import { CAR_BODIES } from './carModels';
import type { TimeOfDay } from './cityBuilder';
import type { GameContext } from './context';
import type { ShaderWarmUp } from './frameSavers';
import type { Gesture } from './gestures';
import { characterOf } from './looks';
import { AWAY, findPlace, headingTo, nextToCar, type Mark, type Spot } from './stagePlace';
import { Visitor, type StageLight } from './stageVisitor';

/** What only main.ts has. */
export interface Studio {
  rig: CameraRig;
  shaders: ShaderWarmUp;
  /** Draws finer than driving can afford, for a picture that hardly moves. */
  sharpen(on: boolean): void;
}

/** The part of the screen that is free for the person, from 0 at the top left to 1 at the bottom right. */
export interface Frame {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** From how far up the person fills it: 0 shows them from head to toe, 0.45 from the thighs. */
  from: number;
}

/** Seconds the camera takes to the person, and back. */
const ENTER = 2.1;
const LEAVE = 1.7;
/** Meters to the side that somebody starts walking in from, and seconds that takes. */
const ASIDE = 0.9;
const WALK_IN = 0.75;
const WALK_OUT = 0.6;
/** Seconds until they have reached the car door and are gone. */
const TO_DOOR = 0.9;
/** Seconds between two small movements of somebody who is just standing there. */
const RESTLESS = 6.5;

/** What people do when they step up, in turn. */
const HELLOS: readonly Gesture[] = ['wave', 'nod', 'thumbs-up', 'nod'];

/** Light for the person, like that of a photographer next to the camera, and a street lamp for the car and the street around them. */
export const LIGHT: Record<TimeOfDay, { key: number; keyColor: number; rim: number; rimColor: number; lamp: number }> = {
  day: { key: 0.42, keyColor: 0xfff4e6, rim: 0.3, rimColor: 0xe6f1ff, lamp: 0 },
  golden: { key: 0.5, keyColor: 0xffe3c4, rim: 0.7, rimColor: 0xffa565, lamp: 26 },
  night: { key: 0.3, keyColor: 0xffead0, rim: 0.75, rimColor: 0x8fb4ff, lamp: 60 },
};

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const easeOut = (x: number): number => 1 - (1 - x) ** 3;
const easeInOut = (x: number): number => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
/** 0 at `from`, 1 at `to`, and an even start and stop between them. */
const smooth = (from: number, to: number, x: number): number => {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};
/** The short way round from one heading to another. */
const turnTo = (from: number, to: number): number => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * Where the player meets their character: next to the car, or wherever they stand, with the camera in front
 * and one person at a time stepping up. It is the game's own street, camera and light; nothing is loaded for
 * it but the people, and only those next in line.
 */
export class CharacterStage {
  public frame: Frame = { left: 0, right: 1, top: 0.1, bottom: 0.7, from: 0.36 };

  private readonly group = new THREE.Group();
  private readonly light: StageLight = { uKey: { value: new THREE.Color() }, uRim: { value: new THREE.Color() } };
  /** Everyone loaded or loading, by who they are. */
  private readonly people = new Map<string, Visitor>();
  private wanted: string | null = null;
  private wantedWay = 1;
  private mark: Mark | null = null;
  /** 0 while the camera is where the game has it, 1 when it is with the person. */
  private near = 0;
  private entering = false;
  /** Seconds before the camera sets off. */
  private pause = 0;
  private time = 0;
  private onBack: (() => void) | null = null;
  private onDoor: (() => void) | null = null;
  private readonly door = new THREE.Vector3();
  /** How many have said hello since the camera came. */
  private hellos = 0;
  /** Seconds since the last one stepped up. */
  private standing = 0;
  /** How far the player has turned the person, and how fast that is still going. */
  private turned = 0;
  private spin = 0;
  /** The car's headlight, on loan as a street lamp, and how it was. */
  private lamp: { light: THREE.SpotLight; from: THREE.Vector3; to: THREE.Vector3; usual: number; now: number } | null = null;
  /** Some people get sick from cameras that fly around, and have told their device. */
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  /** Which side the camera goes around the person on. */
  private round = 1;
  private height = 1.8;

  constructor(
    private readonly ctx: GameContext,
    private readonly studio: Studio
  ) {
    ctx.scene.add(this.group);
  }

  /** The camera has all but arrived, and the screen can come up. */
  public get arrived(): boolean {
    return this.entering && this.near > 0.72;
  }

  /** True while the person who should be there is still on their way over the network. */
  public get waiting(): boolean {
    return this.wanted !== null && !this.people.get(this.wanted)?.ready;
  }

  /** Gets people ready who may be next. Everyone else is let go. */
  public expect(looks: readonly LookChoice[]): void {
    for (const look of looks) this.fetch(look);
    for (const [person, visitor] of this.people) {
      if (person === this.wanted || visitor.state === 'going' || looks.some((l) => l.person === person)) continue;
      visitor.dispose();
      this.people.delete(person);
    }
  }

  private fetch(look: LookChoice): Visitor {
    let visitor = this.people.get(look.person);
    if (!visitor) {
      visitor = new Visitor(look, this.light);
      this.people.set(look.person, visitor);
      this.group.add(visitor.root);
    }
    return visitor;
  }

  /**
   * Takes the camera to somebody, who is standing there already. `pause` is how many seconds it holds still first.
   * Without a `spot` next to the car it finds a place itself.
   */
  public enter(look: LookChoice, pause = 0, spot?: Spot): void {
    const { car, npcs, player, sky } = this.ctx;
    const { key, keyColor, rim, rimColor } = LIGHT[sky.time];
    this.light.uKey.value.setHex(keyColor).multiplyScalar(key);
    this.light.uRim.value.setHex(rimColor).multiplyScalar(rim);
    this.wanted = look.person;
    const first = this.fetch(look);
    first.wear(look);
    first.enter('here');
    this.height = characterOf(look).height;
    this.mark = spot ? nextToCar(this.ctx, spot) : findPlace(this.ctx, this.group);
    this.round = 0;
    this.turned = this.spin = this.standing = this.hellos = 0;
    this.entering = true;
    this.pause = pause;
    car.cabin.visible = false;
    npcs.keepClear = { x: this.mark.x, z: this.mark.z, radius: 3.4 };
    if (player.active) player.setAvatarVisible(false);
    this.studio.rig.director = this.direct;
    if (this.calm) this.near = 1;
  }

  /** Somebody else steps up, from the right (1) or from the left (-1), or the same person changes their shirt. */
  public show(look: LookChoice, way: -1 | 1): void {
    if (look.person !== this.wanted) this.wantedWay = way;
    this.wanted = look.person;
    this.fetch(look).wear(look);
  }

  /** Turns the person by some radians, which took `dt` seconds. They keep turning for a moment. */
  public turn(by: number, dt: number): void {
    this.turned += by;
    this.spin = THREE.MathUtils.clamp(by / dt, -9, 9);
  }

  /**
   * The person gets in the car, or stays where they are, and the camera goes back. Settles when it is all but
   * there. `onDoor` is called when they are in the car.
   */
  public leave(onDoor: () => void): Promise<void> {
    const { car, player } = this.ctx;
    this.entering = false;
    if (this.calm) this.near = 0;
    const person = this.people.get(this.wanted!);
    if (!player.active && this.mark) {
      this.onDoor = onDoor;
      person?.enter('driving');
      // The door on their side of the car, so that they do not walk through it
      const [fx, fz] = [Math.sin(car.heading), -Math.cos(car.heading)];
      const left = (this.mark.x - car.x) * fz - (this.mark.z - car.z) * fx;
      const out = (CAR_BODIES[car.getModelId()].width / 2 + 0.42) * Math.sign(left);
      this.door.set(car.x + fx * 0.35 + fz * out, 0, car.z + fz * 0.35 - fx * out);
    }
    return new Promise((resolve) => (this.onBack = resolve));
  }

  public update(dt: number): void {
    for (const visitor of this.people.values()) if (visitor.arrive()) void this.studio.shaders.prepare(visitor.root).catch(() => {});
    if (!this.mark) return;
    this.time += dt;
    this.pause -= dt;
    if (!this.entering) this.near = Math.max(0, this.near - dt / LEAVE);
    else if (this.pause <= 0) this.near = Math.min(1, this.near + dt / ENTER);
    this.studio.sharpen(this.entering ? this.near > 0 : this.near > 0.55);
    this.movePeople(dt, this.mark);
    this.lightStreet(this.mark);
    if (this.entering) return;
    if (this.near < 0.1) {
      this.onBack?.();
      this.onBack = null;
    }
    if (this.near === 0) this.close();
  }

  private close(): void {
    const { npcs, player } = this.ctx;
    this.seatDriver();
    this.studio.rig.director = null;
    npcs.keepClear = null;
    if (player.active) player.setAvatarVisible(true);
    this.lamp = this.mark = this.wanted = null;
    for (const visitor of this.people.values()) visitor.dispose();
    this.people.clear();
  }

  private seatDriver(): void {
    this.ctx.car.cabin.visible = true;
    this.onDoor?.();
    this.onDoor = null;
  }

  // ---- The people ----

  private movePeople(dt: number, mark: Mark): void {
    this.spin *= Math.exp(-3.2 * dt);
    if (Math.abs(this.spin) > 0.02) this.turned += this.spin * dt;
    this.eye.set(mark.x + Math.sin(mark.toCamera) * AWAY, mark.y + 1.35, mark.z - Math.cos(mark.toCamera) * AWAY);

    const next = this.people.get(this.wanted!);
    if (this.entering && next?.ready && (next.state === 'waiting' || next.state === 'going')) {
      for (const v of this.people.values()) if (v.state === 'here' || v.state === 'coming') v.enter('going', -this.wantedWay);
      next.enter('coming', this.wantedWay);
      next.side = this.wantedWay * ASIDE;
      this.turned = this.spin = this.standing = 0;
    }
    for (const v of this.people.values()) {
      if (v.state === 'waiting' || !v.ready) continue;
      v.age += dt;
      v.gestures.eyesOn = this.near > 0.35 && v.state !== 'driving' ? this.eye : null;
      if (v.state === 'driving') this.walkToDoor(v, dt);
      else this.place(v, dt, mark);
    }
  }

  /** Somebody at the mark, or stepping up to it or away from it. */
  private place(v: Visitor, dt: number, mark: Mark): void {
    // The right of the picture, seen from the camera
    const across = mark.toCamera - Math.PI / 2;
    const { player } = this.ctx;
    const before = v.side;
    let heading = mark.toCamera + this.turned;
    let shown = 1;
    /** A step further from the camera on the way in and out, so that two people do not walk into each other. */
    let back = 0;
    if (v.state === 'coming') {
      const t = clamp01(v.age / WALK_IN);
      v.side = v.way * ASIDE * (1 - t) ** 2;
      const walking = across + (v.way > 0 ? Math.PI : 0);
      heading = walking + turnTo(walking, heading) * smooth(0.35, 1, t);
      shown = smooth(0, 0.35, t);
      back = 0.3 * (1 - t);
      if (t === 1) {
        v.enter('here');
        this.greet(v);
      }
    } else if (v.state === 'going') {
      const t = clamp01(v.age / WALK_OUT);
      v.side = v.way * ASIDE * t * t;
      const walking = across + (v.way > 0 ? 0 : Math.PI);
      heading += turnTo(heading, walking) * smooth(0, 0.6, t);
      shown = 1 - smooth(0.4, 1, t);
      back = 0.35 * t;
      if (t === 1) v.enter('waiting');
    } else {
      v.side = 0;
      // The first one may only arrive after the camera, and does not pop up out of nowhere
      if (this.hellos === 0) shown = smooth(0, 0.4, v.age);
      // On foot, they turn to the camera from where they were facing, and back
      if (player.active) heading += turnTo(heading, player.heading) * (1 - smooth(0.2, 0.8, this.near));
      this.fidget(v, dt);
    }
    const speed = dt > 0 ? Math.abs(v.side - before) / dt : 0;
    const x = mark.x + Math.sin(across) * v.side - Math.sin(mark.toCamera) * back;
    const z = mark.z - Math.cos(across) * v.side + Math.cos(mark.toCamera) * back;
    v.pose(dt, x, mark.y, z, heading, shown, speed);
  }

  /** On the way to drive: a few quick steps to the car door. */
  private walkToDoor(v: Visitor, dt: number): void {
    const { x, y, z } = v.root.position;
    const [dx, dz] = [this.door.x - x, this.door.z - z];
    const left = Math.max(0.01, Math.hypot(dx, dz));
    const facing = -v.root.rotation.y;
    const heading = facing + turnTo(facing, headingTo(dx, dz)) * (1 - Math.exp(-9 * dt));
    const speed = Math.min(3.4 * smooth(0.05, 0.3, v.age), left / Math.max(dt, 0.001));
    const step = (speed * dt) / left;
    v.pose(dt, x + dx * step, y, z + dz * step, heading, 1 - smooth(TO_DOOR - 0.28, TO_DOOR, v.age), speed);
    if (v.age < TO_DOOR) return;
    v.enter('waiting');
    this.seatDriver();
  }

  private greet(v: Visitor): void {
    v.gestures.make(HELLOS[this.hellos++ % HELLOS.length]);
  }

  /** A greeting for the camera when it arrives, then now and then a look at the car, or a nod. */
  private fidget(v: Visitor, dt: number): void {
    if (this.near < 0.9 || !this.entering) return;
    const before = Math.floor(this.standing / RESTLESS);
    if (this.hellos === 0) this.greet(v);
    this.standing += dt;
    const now = Math.floor(this.standing / RESTLESS);
    if (now === before) return;
    const { car, player } = this.ctx;
    v.gestures.glanceAt = new THREE.Vector3(car.x, car.y + 1, car.z);
    v.gestures.make(now % 2 && !player.active ? 'glance' : 'nod');
  }

  /**
   * Nights are too dark for a picture, and another light would have every shader in the city made again. The
   * car's headlight lights nothing the camera sees from here, so it hangs over the person like a street lamp.
   */
  private lightStreet(mark: Mark): void {
    const { car, sky } = this.ctx;
    if (!this.lamp) {
      const light = car.group.children.find((o): o is THREE.SpotLight => (o as THREE.SpotLight).isSpotLight);
      if (!light) return;
      this.lamp = { light, from: light.position.clone(), to: light.target.position.clone(), usual: light.intensity, now: light.intensity };
    }
    const { lamp } = this;
    if (lamp.light.intensity !== lamp.now) lamp.usual = lamp.light.intensity; // the time of day changed
    const share = smooth(0.1, 0.6, this.near);
    lamp.now = lamp.light.intensity = lamp.usual + (LIGHT[sky.time].lamp - lamp.usual) * share;
    car.group.updateWorldMatrix(true, false);
    const [ux, uz] = [Math.sin(mark.toCamera + 0.5), -Math.cos(mark.toCamera + 0.5)];
    car.group.worldToLocal(_a.set(mark.x + ux * 5, mark.y + 4.6, mark.z + uz * 5));
    car.group.worldToLocal(_b.set(mark.x - ux * 0.8, mark.y + 0.8, mark.z - uz * 0.8));
    lamp.light.position.lerpVectors(lamp.from, _a, share);
    lamp.light.target.position.lerpVectors(lamp.to, _b, share);
  }

  // ---- The camera ----

  /** Moves the camera from where the game has it to the person, or back, along an arc around them. */
  private readonly direct = (camera: THREE.PerspectiveCamera): void => {
    const { mark, near, look } = this;
    if (!mark || near === 0) return;
    const { car, player } = this.ctx;
    const wanted = this.people.get(this.wanted!);
    if (wanted?.ready) this.height += (characterOf(wanted.look).height - this.height) * 0.06;

    // The person fills the free part of the screen. Drifting a little makes the street behind them move
    const { top, bottom, left, right, from } = this.frame;
    const head = this.height + 0.11;
    const span = head - this.height * from;
    const middle = mark.y + head - span / 2;
    const tan = Math.min(0.55, span / Math.max(0.2, bottom - top) / 2 / AWAY);
    const toCamera = mark.toCamera + (this.calm ? 0 : Math.sin(this.time * 0.3) * 0.11);
    const away = AWAY - (this.calm ? 0 : Math.sin(this.time * 0.17) * 0.18);
    const eyeY = mark.y + this.height * 0.6;
    const yaw = toCamera + Math.PI - Math.atan((left + right - 1) * tan * camera.aspect);
    const pitch = Math.atan2(middle - eyeY, away) - Math.atan((1 - top - bottom) * tan);

    // From the game's own view, around the person
    const { x: gx, y: gy, z: gz } = camera.position;
    const reach = Math.hypot(gx - mark.x, gz - mark.z);
    const start = headingTo(gx - mark.x, gz - mark.z);
    this.round ||= this.wayRound(mark, start, toCamera);
    let sweep = turnTo(start, toCamera);
    if (Math.sign(sweep) !== this.round && Math.abs(sweep) > 1.2) sweep += this.round * Math.PI * 2;
    const eased = easeInOut(near);
    const at = start + sweep * eased;
    const r = reach + (away - reach) * easeOut(near);
    const over = Math.sin(Math.PI * clamp01(near * 1.15)) * 0.5;
    camera.getWorldDirection(look).multiplyScalar(Math.max(6, reach)).add(camera.position);
    camera.position.set(mark.x + Math.sin(at) * r, gy + (eyeY - gy) * eased * eased + over, mark.z - Math.cos(at) * r);

    // On the way in it looks at the person, on the way out at the car they are getting into
    _a.set(mark.x, middle, mark.z);
    if (!this.entering && !player.active) _a.lerp(_b.set(car.x, car.y + 0.8, car.z), smooth(1, 0.7, near));
    _b.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(away).add(camera.position);
    _a.lerp(_b, smooth(0.55, 1, near));
    camera.lookAt(look.lerp(_a, smooth(0, 0.6, near)));
    camera.fov += (THREE.MathUtils.radToDeg(Math.atan(tan) * 2) - camera.fov) * smooth(0.15, 1, near);
    camera.updateProjectionMatrix();
  };

  /** The short way around, or the one with room if both are about as long. */
  private wayRound({ x, z }: Mark, from: number, to: number): number {
    const sweep = turnTo(from, to);
    const short = Math.sign(sweep) || 1;
    if (Math.abs(sweep) < 2.6) return short;
    const { collider } = this.ctx.world;
    const free = (side: number): boolean => !collider.touches(x + Math.sin(from + side * 1.6) * 3, z - Math.cos(from + side * 1.6) * 3, 0.4);
    return free(short) || !free(-short) ? short : -short;
  }
}
