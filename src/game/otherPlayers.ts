import { type LookChoice, PLAYER_COLORS, type PlayerId } from '../net/protocol';
import type { OtherPlayer } from '../net/room';
import { CAR_SPECS } from './carController';
import type { Feature, GameContext } from './context';
import { FriendView, type Stage, type Whereabouts } from './friendView';
import { Glimmer } from './glimmer';
import type { RiggedHumanActor } from './humanCharacter';
import { NameTags } from './nameTags';
import { ownPose } from './ownPose';
import { RideAlong } from './rideAlong';
import { Seating } from './seating';

/** Draws everyone else in the room, and tells the room what the player is doing. */
export interface OtherPlayers extends Feature {
  /** Where someone is drawn right now, or null while there is nothing to draw. */
  positionOf(id: PlayerId): { x: number; y: number; z: number; heading: number; on: 'car' | 'foot' | 'train' } | null;
  /** Their body while they are on foot, for whoever needs their hands: the ball at the courts. */
  actorOf(id: PlayerId): RiggedHumanActor | null;
  /** Shows a few words over someone's head or car for a moment. Also over the player's own. */
  say(id: PlayerId, text: string): void;
  /** Cars that others are driving, for traffic and the autopilot to stop behind. */
  readonly cars: readonly { x: number; y: number; z: number; heading: number; speed: number; currentSpeed: number; radius: number }[];
  /** Riding along in friends' cars, and friends in the player's own. */
  readonly along: RideAlong;
}

/** How long the player's own words stay up (s). A bit longer than nameTags.ts shows them. */
const SAYING = 4.5;

class Others implements OtherPlayers {
  public readonly cars: FriendView['car'][] = [];
  public readonly along: RideAlong;
  private readonly views = new Map<PlayerId, FriendView>();
  /** Friends who have left, on their way out. */
  private readonly leaving = new Set<FriendView>();
  /** Made when the first friend turns up: nothing of this is needed when playing alone. */
  private stage: Stage | null = null;
  private readonly guests = new Seating();
  private readonly people = new Map<number, LookChoice>();
  private guestsIn = 0;
  private saying = 0;
  private readonly here: Whereabouts = { x: 0, y: 0, z: 0, heading: 0, on: 'car' };

  constructor(private readonly ctx: GameContext) {
    this.along = new RideAlong(ctx);
    ctx.room.onChange((change) => {
      // Those who were here before the player do not make an entrance
      if (change.type === 'joined') this.meet(change.player, !('already' in change && change.already === true));
      if (change.type === 'left') this.part(change.player.id);
    });
    ctx.room.on('ride', (msg, from) => {
      const { x, z, heading } = msg;
      if (msg.type === 'parked' && from !== null && [x, z, heading].every((n) => typeof n === 'number' && Math.abs(n) < 20000)) {
        this.views.get(from)?.parkedAt(x as number, z as number, heading as number);
      }
    });
  }

  private meet(friend: OtherPlayer, fresh: boolean): void {
    const { ctx } = this;
    this.stage ??= this.setStage();
    this.views.get(friend.id)?.dispose();
    this.views.set(friend.id, new FriendView(this.stage, friend, fresh));
    // They cannot see a car that nobody drives, so they have to be told
    const { on } = ctx.focus();
    const { x, z, heading } = ctx.car;
    if (on !== 'car') ctx.room.send({ part: 'ride', type: 'parked', x, z, heading }, friend.id);
  }

  private part(id: PlayerId): void {
    const view = this.views.get(id);
    if (!view) return;
    this.views.delete(id);
    this.leaving.add(view);
  }

  private setStage(): Stage {
    const { ctx } = this;
    return {
      ctx,
      tags: new NameTags(ctx.camera, ctx.renderer),
      glimmer: new Glimmer(ctx.scene, ctx.camera, ctx.renderer.domElement),
      peopleIn: (driver) => this.peopleIn(driver),
      ridingWith: () => this.along.aboard?.driver ?? null,
      own: { x: 0, y: 0, z: 0, heading: 0, length: 0, width: 0 },
      eye: { x: 0, y: 0, z: 0, heading: 0, length: 1.4, width: 1 },
    };
  }

  /** Who sits in a friend's vehicle. */
  private peopleIn(driver: PlayerId): ReadonlyMap<number, LookChoice> {
    const { ctx, people } = this;
    people.clear();
    const { others } = ctx.room;
    const friend = others.get(driver);
    if (friend?.pose?.kind === 'car') people.set(0, friend.card.look);
    for (const { pose, card } of others.values()) if (pose?.kind === 'passenger' && pose.driver === driver) people.set(pose.seat, card.look);
    const { aboard } = this.along;
    if (aboard?.driver === driver) people.set(aboard.seat, ctx.profile.me.look);
    return people;
  }

  public positionOf(id: PlayerId): Whereabouts | null {
    return this.views.get(id)?.where ?? null;
  }

  public actorOf(id: PlayerId): RiggedHumanActor | null {
    return this.views.get(id)?.actor ?? null;
  }

  public say(id: PlayerId, text: string): void {
    this.stage ??= this.setStage();
    if (id === this.ctx.room.me) {
      this.saying = SAYING;
      this.placeOwnTag();
    }
    this.stage.tags.say(id, text);
  }

  public update(dt: number): void {
    const { ctx, stage, views, leaving, cars } = this;
    ctx.room.move(ownPose(ctx));
    if (!stage || (views.size === 0 && leaving.size === 0 && this.guests.size === 0 && this.saying <= 0 && !stage.glimmer.busy)) return;

    const { car, camera } = ctx;
    const { length, width } = CAR_SPECS[car.getModelId()].body;
    Object.assign(stage.own, { x: car.x, y: car.y, z: car.z, heading: car.heading, length, width });
    Object.assign(stage.eye, { x: camera.position.x, y: camera.position.y, z: camera.position.z });
    cars.length = 0;
    for (const view of views.values()) {
      view.update(dt, false);
      if (view.driving) cars.push(view.car);
    }
    for (const [id, view] of views) {
      const pose = ctx.room.others.get(id)?.pose;
      if (pose?.kind === 'passenger') view.rides(this.vehicleOf(pose.driver));
      view.mark();
    }
    for (const view of leaving) {
      if (view.update(dt, true)) continue;
      view.dispose();
      leaving.delete(view);
    }
    this.along.update(dt);
    this.seatGuests(dt);
    if (this.saying > 0) {
      this.saying -= dt;
      this.placeOwnTag();
    }
    stage.glimmer.daylight = 1 - car.headlights;
    stage.glimmer.update(dt);
    stage.tags.update(dt);
  }

  /** Where somebody's vehicle is, with them in it. */
  private vehicleOf(driver: PlayerId): Whereabouts | null {
    const { ctx, here } = this;
    if (driver === ctx.room.me) {
      const { x, y, z, heading } = ctx.car;
      return Object.assign(here, { x, y, z, heading });
    }
    const view = this.views.get(driver);
    return view?.driving ? view.where : null;
  }

  /** Friends in the player's own vehicle. */
  private seatGuests(dt: number): void {
    const { ctx, guests, along, people } = this;
    if (along.passengers.size === 0 && guests.size === 0) return;
    const { car } = ctx;
    this.guestsIn -= dt;
    if (this.guestsIn < 0) {
      this.guestsIn = 0.2;
      people.clear();
      for (const [id, seat] of along.passengers) {
        const friend = ctx.room.others.get(id);
        if (friend) people.set(seat, friend.card.look);
      }
      guests.seat({ car: car.getModelId(), cabin: car.cabin, body: car.body }, people);
    }
    guests.update(dt, { speed: car.speed, steer: car.steerAngle, braking: car.isBraking, pedal: car.pedal });
  }

  private placeOwnTag(): void {
    const { ctx } = this;
    const { x, y, z, on } = ctx.focus();
    const top = on === 'foot' ? 2.15 + ctx.player.jump : 2.1;
    this.stage!.tags.place(ctx.room.me, '', PLAYER_COLORS[ctx.room.slot % PLAYER_COLORS.length], x, y + top, z, false, true, 1);
  }
}

export function mountOtherPlayers(ctx: GameContext): OtherPlayers {
  return new Others(ctx);
}
