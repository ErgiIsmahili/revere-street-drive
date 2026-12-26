import { getStartHeight, getTerrainPitchRoll } from '../data/elevation';
import { type CarPose, type LookChoice, PLAYER_COLORS, type PlayerId } from '../net/protocol';
import type { OtherPlayer } from '../net/room';
import { CAR_SPECS } from './carController';
import { type Box, inside } from './carMath';
import type { GameContext, MapDot } from './context';
import { FriendOnFoot } from './friendOnFoot';
import { FriendVehicle } from './friendVehicle';
import type { Glimmer } from './glimmer';
import type { RiggedHumanActor } from './humanCharacter';
import type { NameTags } from './nameTags';
import { ALWAYS, ARROW_REACH } from './tagLayout';
import { type Vehicle, readVehicle } from './vehicleBody';

/** Models are loaded for friends within this distance, and let go of when they are a bit further (m). */
const REACH = 400;
const LET_GO = 460;
/** Not heard from for this long, something is wrong (s). They have rolled to a stop by then. */
const QUIET = 3.2;
/** How long somebody can be gone without anything to see of it, and when they disappear (s). */
const UNSEEN = 0.6;
const GONE = 24;
/** The name of somebody in the player's team. */
const TEAM = '#7cc4ff';
/** What is left of a car that stands inside the player's own, or around the camera. */
const INSIDE = 0.22;

/** Their game is in the background, or their connection is gone. */
export function absent(friend: OtherPlayer): boolean {
  return friend.away || ('lost' in friend && friend.lost === true) || friend.silence > QUIET;
}

/** What everyone's view shares. */
export interface Stage {
  ctx: GameContext;
  tags: NameTags;
  glimmer: Glimmer;
  /** Who sits in a player's vehicle, by seat. */
  peopleIn(driver: PlayerId): ReadonlyMap<number, LookChoice>;
  /** Whose car the player rides along in, or null. */
  ridingWith(): PlayerId | null;
  /** The player's own vehicle and the camera, as boxes that friends' cars may be inside of. */
  own: Box & { y: number };
  eye: Box & { y: number };
}

export interface Whereabouts {
  x: number;
  y: number;
  z: number;
  heading: number;
  on: 'car' | 'foot' | 'train';
}

/** One friend, as this player sees them: vehicle, body, name tag and place on the map. */
export class FriendView {
  /** Where they are drawn, or null while there is nothing to draw. */
  public where: Whereabouts | null = null;
  /** For traffic and the autopilot. Has the names both of them use. */
  public readonly car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, currentSpeed: 0, radius: 1.7 };
  /** They are at the wheel of something. */
  public driving = false;
  private readonly place: Whereabouts = { x: 0, y: 0, z: 0, heading: 0, on: 'foot' };
  private readonly dot: MapDot;
  private readonly color: string;
  private vehicle: FriendVehicle | null = null;
  private foot: FriendOnFoot | null = null;
  private card: OtherPlayer['card'];
  private drives: Vehicle;
  /** Changes when their body has to be drawn differently. */
  private looks: string;
  private wearing = '';
  /** Where they last were with their vehicle, which stays there when they get out. */
  private left: CarPose | null = null;
  private absentFor = 0;
  /** How much of them should be seen, 0 to 1. */
  private want = 1;
  /** Some things are only looked at a few times a second. `look` is true on those frames. */
  private look = true;
  private lookIn = Math.random() * 0.3;
  private hidden = false;

  constructor(
    private readonly stage: Stage,
    private readonly friend: OtherPlayer,
    /** They have just come in, and are about to appear with an effect. */
    private fresh: boolean
  ) {
    this.color = PLAYER_COLORS[friend.slot % PLAYER_COLORS.length];
    this.dot = { x: 0, z: 0, color: this.color, rim: true };
    this.card = friend.card;
    this.drives = readVehicle(friend.card.vehicle);
    this.looks = JSON.stringify(friend.card.look);
  }

  /** Their body while they are on foot and here. */
  public get actor(): RiggedHumanActor | null {
    return this.friend.pose?.kind === 'foot' ? (this.foot?.actor ?? null) : null;
  }

  /** Their car stands somewhere, although this player has not seen them drive it there. */
  public parkedAt(x: number, z: number, heading: number): void {
    if (this.left) return;
    const y = getStartHeight(x, z, heading);
    const { pitch, roll } = getTerrainPitchRoll(x, z, heading, 2.2, y);
    this.left = { kind: 'car', x, y, z, heading, speed: 0, steer: 0, pitch, roll: -roll, braking: false, drifting: false, boosting: false, siren: false };
  }

  /** `leaving`: they are not in the room any more. Returns false once there is nothing left of them. */
  public update(dt: number, leaving: boolean): boolean {
    const { friend, stage, place } = this;
    if (friend.card !== this.card) {
      this.card = friend.card;
      this.drives = readVehicle(friend.card.vehicle);
      this.looks = JSON.stringify(friend.card.look);
    }
    const { pose } = friend;
    this.driving = pose?.kind === 'car';
    if (pose?.kind === 'car') this.left = pose;
    else if (this.left && (this.left.speed !== 0 || this.left.braking || this.left.siren)) {
      // Nobody at the wheel any more
      this.left = { ...this.left, speed: 0, braking: false, drifting: false, boosting: false, siren: false };
    }

    this.absentFor = absent(friend) ? this.absentFor + dt : 0;
    this.want = leaving || this.absentFor > GONE ? 0 : this.absentFor > UNSEEN ? 0.5 : 1;
    this.lookIn -= dt;
    this.look = this.lookIn < 0;
    if (this.look) this.lookIn = 0.3;

    const { x, z } = stage.ctx.focus();
    this.showVehicle(dt, x, z);
    this.showBody(dt, x, z);
    if (this.vehicle || this.foot) this.fresh = false;

    if (!pose) this.where = null;
    else if (pose.kind !== 'passenger') {
      place.x = pose.x;
      place.y = this.driving && this.vehicle ? this.vehicle.y : pose.y;
      place.z = pose.z;
      place.heading = pose.heading;
      place.on = pose.kind;
      this.where = place;
    }
    if (pose?.kind === 'car') {
      const { car } = this;
      car.x = place.x;
      car.y = place.y;
      car.z = place.z;
      car.heading = place.heading;
      car.speed = car.currentSpeed = pose.speed;
    }
    return !leaving || (this.vehicle?.presence.shown ?? 0) > 0.01 || (this.foot?.presence.shown ?? 0) > 0.01;
  }

  /** Rides along in another player's vehicle, which is then where they are. */
  public rides(where: Whereabouts | null): void {
    const { place } = this;
    this.where = where && place;
    if (!where) return;
    place.x = where.x;
    place.y = where.y;
    place.z = where.z;
    place.heading = where.heading;
    place.on = 'car';
  }

  private showVehicle(dt: number, x: number, z: number): void {
    const { left, stage, friend, want } = this;
    if (!left) return;
    const far = Math.hypot(left.x - x, left.z - z);
    const another = this.vehicle !== null && this.vehicle.vehicle.key !== this.drives.key;
    if (this.vehicle && (far > LET_GO || another)) {
      this.vehicle.dispose();
      this.vehicle = null;
    }
    if (!this.vehicle && far < REACH && want > 0) this.vehicle = new FriendVehicle(stage.ctx, this.drives, this.color, stage.glimmer, far < 150, this.fresh || another);
    const { vehicle } = this;
    if (!vehicle) return;
    if (this.look) vehicle.carry(stage.peopleIn(friend.id), far);
    vehicle.update(dt, left, this.driving, far, want * (stage.ridingWith() === friend.id ? 1 : this.clear(vehicle)));
  }

  /** How solid a vehicle is drawn: less when it stands inside the player's own, or when the camera is in it. */
  private clear(vehicle: FriendVehicle): number {
    const { own, eye } = this.stage;
    if (Math.abs(own.y - vehicle.y) < 3 && inside(own, vehicle) > 0.08) return INSIDE;
    const level = eye.y > vehicle.y && eye.y < vehicle.y + vehicle.height + 0.9;
    return level && inside(vehicle, eye) > 0 ? INSIDE : 1;
  }

  private showBody(dt: number, x: number, z: number): void {
    const { friend, stage, want } = this;
    const pose = friend.pose?.kind === 'foot' ? friend.pose : null;
    const far = pose ? Math.hypot(pose.x - x, pose.z - z) : Infinity;
    if (this.foot && (this.looks !== this.wearing || (pose && far > LET_GO))) {
      this.foot.dispose();
      this.foot = null;
    }
    if (!this.foot && pose && far < REACH && want > 0) {
      this.foot = new FriendOnFoot(stage.ctx, friend.card.look, this.color, this.fresh);
      this.wearing = this.looks;
    }
    // Kept while they drive, so that they are there at once when they get out
    if (pose) this.foot?.update(dt, pose, far, want, this.inGame());
    else this.foot?.hide(dt);
  }

  /** The player is in a game with them, or against them. */
  private inGame(): boolean {
    return this.stage.ctx.sports.basketball.match?.opponent.id === this.friend.id || this.isMate();
  }

  /** They play with the player right now, in the same team. */
  private isMate(): boolean {
    const match = this.stage.ctx.sports.basketball.match;
    return Boolean(match?.crew && match.team?.mates.some((mate) => mate.id === this.friend.id));
  }

  /** Name tag and map. Call when it is known where everyone is. */
  public mark(): void {
    const { stage, friend, where, color, want, dot } = this;
    const { ctx, tags } = stage;
    const together = this.together();
    const shown = where !== null && want > 0;
    // Whoever is in the same car is where the player is, and passengers are where their driver is
    ctx.dots.set(`friend ${friend.id}`, shown && !together && friend.pose?.kind !== 'passenger' ? dot : null);
    if (!shown) return;
    const { x, z } = where;
    dot.x = x;
    dot.z = z;
    dot.heading = where.heading;
    dot.label = friend.card.name;
    const y = where.y + (where.on === 'car' ? this.roof() : where.on === 'foot' ? this.head() : 3.6);
    const { position: eye } = ctx.camera;
    if (this.look) {
      const far = Math.hypot(eye.x - x, eye.z - z);
      this.hidden = far > ALWAYS && far < ARROW_REACH && ctx.world.collider.between(eye.x, eye.y, eye.z, x, y, z);
    }
    // In the same team they have its color, so that nobody takes them for the other side
    tags.place(friend.id, friend.card.name, this.isMate() ? TEAM : color, x, y, z, this.hidden, together, want);
  }

  /** In the same vehicle as the player. */
  private together(): boolean {
    const { friend, stage } = this;
    const { pose } = friend;
    const driver = pose?.kind === 'passenger' ? pose.driver : friend.id;
    return driver === stage.ctx.room.me || driver === stage.ridingWith();
  }

  /** How high above the ground a tag hangs. */
  private roof(): number {
    const two = CAR_SPECS[this.drives.id].body.isTwoWheeler;
    return 0.5 + Math.max(this.vehicle?.height ?? 1.45, two ? 1.65 : 0);
  }

  private head(): number {
    const { pose } = this.friend;
    return (this.foot?.height ?? 1.8) + (pose?.kind === 'foot' ? pose.jump : 0) + 0.28;
  }

  public dispose(): void {
    this.vehicle?.dispose();
    this.foot?.dispose();
    this.stage.ctx.dots.set(`friend ${this.friend.id}`, null);
  }
}
