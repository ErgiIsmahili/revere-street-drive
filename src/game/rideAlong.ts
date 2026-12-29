import { getHeightNear } from '../data/elevation';
import { snapToNearestRoad } from '../data/revereCity';
import { vehicleInfo } from '../data/vehicles';
import { isWater } from '../data/water';
import { isCity, type PlayerId } from '../net/protocol';
import { CAR_BODIES, type CarModelId } from './carModels';
import type { GameContext } from './context';
import { h, icon } from './dom';
import { absent } from './friendView';
import { readChoice, saveChoice } from './savedChoice';
import { SeatBook } from './seatBook';
import { readVehicle } from './vehicleBody';

const CHOICE = 'revere_ride_along';
const CITY_CHOICE = 'revere_ride_along_city';
/** How close to a car one has to stand to get in (m, from its side), and how slowly it may roll (m/s). */
const REACH = 2.5;
const ROLLING = 2.6;
/** The driver's side allows a little more, since both see each other a moment late. */
const REACH_THERE = 7;
/** How long to wait for the driver's game to answer (s). */
const ANSWER = 4;
/** A driver who has been gone for this long is not coming back soon (s). */
const LOST = 10;
/** Moving further than this at once is a jump to another part of town (m). */
const JUMP = 60;

const SEAT = 'M7 4v9a2 2 0 0 0 2 2h6a3 3 0 0 1 3 3v2M7 10h6M8 20h6';
const OUT = 'M13 4h-7v16h7M10 12h10M16 8l4 4-4 4';
const CAMERA = 'M3 8.5A2.5 2.5 0 0 1 5.5 6H7l1.6-2h6.8L17 6h1.5A2.5 2.5 0 0 1 21 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5zM12 9a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7z';

/** The friend's vehicle that the player sits in, for the camera, the map and the engine to follow. */
export interface Ridden {
  driver: PlayerId;
  seat: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  steer: number;
  drifting: boolean;
  boosting: boolean;
  car: CarModelId;
  /** The car from the street it looks and sounds like, if it is one. */
  street?: string;
}

/** Riding along in friends' cars, and friends riding along in the player's. */
export class RideAlong {
  /** Null while the player is not in a friend's car. */
  public aboard: Ridden | null = null;
  /** Which friend sits where in the player's own vehicle. */
  public readonly seats = new SeatBook();
  /** Seats of people the game itself puts there. Midnight Ride fills this in. */
  public otherSeats: () => readonly number[] = () => [];

  private readonly ridden: Ridden = { driver: '', seat: 1, x: 0, y: 0, z: 0, heading: 0, speed: 0, steer: 0, drifting: false, boosting: false, car: 'camry' };
  /** Free seats in friends' cars, as their games said. */
  private readonly free = new Map<PlayerId, number>();
  private saidFree = -1;
  private readonly guests = new Map<PlayerId, number>();
  private readonly known = new Set<PlayerId>();
  private offer: { id: PlayerId; distance: number } | null = null;
  private asked: { id: PlayerId; left: number } | null = null;
  private lookIn = 0;
  /** When the driver was last there, on the game's clock. */
  private driverAt = 0;
  /** Friends may get in unless the player says no, and people in the open city only if they say yes. */
  private readonly may = { friends: readChoice(CHOICE) !== 'off', city: readChoice(CITY_CHOICE) === 'on' };

  private readonly button = h('button', { class: 'ride-offer hidden', on: { click: () => this.getIn() } });
  private readonly withWhom = h('div', { class: 'hud-pill hidden' });
  /** On phones, where the steering and the pedals are otherwise. */
  private readonly bar = h(
    'div',
    { class: 'ride-bar hidden' },
    h('button', { class: 'ph-btn', on: { click: () => document.getElementById('btn-cam-cycle')?.click() } }, icon(CAMERA, 20), 'Camera'),
    h('button', { class: 'ph-btn main', on: { click: () => this.getOut() } }, icon(OUT, 20), 'Get out')
  );

  constructor(private readonly ctx: GameContext) {
    ctx.hud.add('cards', 30, this.button);
    ctx.hud.add('side', 30, this.withWhom);
    document.getElementById('app')!.append(this.bar);
    ctx.room.on('ride', (msg, from) => {
      if (from === null) return;
      if (msg.type === 'ask') this.answer(from);
      else if (msg.type === 'seat') this.sit(from, msg.seat);
      else if (msg.type === 'no') this.refused(from, msg.why);
      else if (msg.type === 'out') this.seats.leave(from);
      else if (msg.type === 'free' && typeof msg.seats === 'number') this.free.set(from, msg.seats);
    });
    ctx.room.onChange((change) => {
      if (change.type === 'joined') this.saidFree = -1;
      if (change.type === 'left') this.forget(change.player.id);
    });
    ctx.onJump(() => this.leave());
  }

  /** A switch for whether friends may get into the player's vehicle, for the Friends app. */
  public welcomeSwitch(): HTMLElement {
    const box = h('input', { type: 'checkbox', checked: this.welcome, on: { change: () => this.setWelcome(box.checked) } });
    return h('label', { class: 'toggle-row' }, this.where === 'city' ? 'Anybody can ride with me' : 'Friends can ride with me', box);
  }

  private setWelcome(on: boolean): void {
    this.may[this.where] = on;
    saveChoice(this.where === 'city' ? CITY_CHOICE : CHOICE, on ? 'on' : 'off');
    if (!on) for (const id of this.guests.keys()) this.ctx.room.send({ part: 'ride', type: 'no', why: 'off' }, id);
  }

  /** Friends in the player's own vehicle, and their seats. */
  public get passengers(): ReadonlyMap<PlayerId, number> {
    return this.guests;
  }

  /** They have left the room. */
  private forget(id: PlayerId): void {
    this.free.delete(id);
    this.seats.leave(id);
    this.guests.delete(id);
    this.known.delete(id);
    if (this.asked?.id === id) this.asked = null;
    if (this.offer?.id === id) this.offer = null;
    this.showOffer();
  }

  private nameOf(id: PlayerId): string {
    return this.ctx.room.others.get(id)?.card.name ?? 'your friend';
  }

  // ---------------------------------------------------------------- in a friend's car

  /**
   * Gets into the friend's car that is on offer, unless the player's own is closer than that. False when
   * there is none.
   */
  public getIn(ownCar = Infinity): boolean {
    const { offer } = this;
    if (!offer || offer.distance > ownCar) return false;
    if (this.asked) return true;
    this.asked = { id: offer.id, left: ANSWER };
    this.ctx.room.send({ part: 'ride', type: 'ask' }, offer.id);
    this.showOffer();
    return true;
  }

  private sit(driver: PlayerId, seat: unknown): void {
    if (this.asked?.id !== driver || typeof seat !== 'number' || !Number.isInteger(seat) || seat < 1 || seat > 12) return;
    this.asked = null;
    this.offer = null;
    if (this.ctx.focus().on !== 'foot') return this.ctx.room.send({ part: 'ride', type: 'out' }, driver);
    Object.assign(this.ridden, { driver, seat });
    this.driverAt = this.ctx.clock();
    if (this.readDriver() !== null) return this.ctx.room.send({ part: 'ride', type: 'out' }, driver);
    this.aboard = this.ridden;
    this.ctx.player.setAvatarVisible(false);
    this.ctx.audio.playDoor();
    this.showOffer();
    this.withWhom.textContent = `Riding with ${this.nameOf(driver)}`;
    this.showAboard();
  }

  private refused(driver: PlayerId, why: unknown): void {
    const name = this.nameOf(driver);
    if (this.asked?.id === driver) {
      this.asked = null;
      this.ctx.toast(why === 'full' ? `${name}'s car is full.` : why === 'off' ? `${name} is not taking anyone along right now.` : `${name} drove off.`, 2.4);
      this.showOffer();
    } else if (this.aboard?.driver === driver) this.getOut(why === 'off' ? `${name} is not taking anyone along right now.` : `No seat left in ${name}'s car.`);
  }

  /** Puts the player on the sidewalk next to the car. */
  public getOut(why = ''): void {
    const { aboard, ctx } = this;
    if (!aboard) return;
    this.leave();
    const spot = this.beside(aboard);
    ctx.player.placeAt(spot.x, spot.y, spot.z, aboard.heading);
    ctx.audio.playDoor();
    if (why) ctx.toast(why, 3);
  }

  /** Not aboard any more, wherever that leaves the player. */
  private leave(): void {
    if (!this.aboard) return;
    this.ctx.room.send({ part: 'ride', type: 'out' }, this.aboard.driver);
    this.aboard = null;
    this.ctx.audio.silenceEngine();
    this.showAboard();
  }

  private showAboard(): void {
    const aboard = this.aboard !== null;
    document.body.classList.toggle('riding-along', aboard);
    this.bar.classList.toggle('hidden', !aboard);
    this.withWhom.classList.toggle('hidden', !aboard);
  }

  /** Call every frame before anything asks where the player is. */
  public follow(): void {
    const { aboard } = this;
    if (!aboard) return;
    const { x, z } = aboard;
    const why = this.readDriver();
    if (why !== null) return this.getOut(why);
    if (Math.hypot(aboard.x - x, aboard.z - z) > JUMP) {
      this.ctx.npcs.initAround(aboard.x, aboard.z);
      this.ctx.world.update(0, 0, aboard.x, aboard.z);
    }
  }

  /** Brings `ridden` up to date. Says why when the ride is over, and null while it goes on. */
  private readDriver(): string | null {
    const { ridden, ctx } = this;
    const driver = ctx.room.others.get(ridden.driver);
    if (!driver) return ctx.room.state === 'solo' ? '' : 'Your driver has left.';
    const { pose, card } = driver;
    if (pose?.kind !== 'car') return `${card.name} stopped here.`;
    if (!absent(driver)) this.driverAt = ctx.clock();
    else if (ctx.clock() - this.driverAt > LOST) return driver.away ? `${card.name} is away right now.` : `${card.name} lost the connection.`;
    const { id, seats, street } = readVehicle(card.vehicle);
    if (ridden.seat >= seats) return 'No room for you in this one.';
    if (isWater(pose.x, pose.z)) return 'Too wet in there.';
    ridden.x = pose.x;
    ridden.y = getHeightNear(pose.x, pose.z, pose.y);
    ridden.z = pose.z;
    ridden.heading = pose.heading;
    ridden.speed = pose.speed;
    ridden.steer = pose.steer;
    ridden.drifting = pose.drifting;
    ridden.boosting = pose.boosting;
    ridden.car = id;
    ridden.street = street?.id;
    return null;
  }

  /** A spot to stand next to a car: the sidewalk on its right if there is one within a few steps. */
  private beside(car: Ridden): { x: number; y: number; z: number } {
    const { world } = this.ctx;
    let { x, z, heading } = car;
    let y = getHeightNear(x, z, car.y);
    if (isWater(x, z)) {
      const shore = snapToNearestRoad(x, z);
      ({ x, z, heading } = shore);
      y = getHeightNear(x, z, y);
    }
    const door = CAR_BODIES[car.car].width / 2 + 0.75;
    const at = (side: number, steps: number) => {
      const [px, pz] = [x + Math.cos(heading) * side * steps, z + Math.sin(heading) * side * steps];
      return { x: px, y: world.getWalkSurfaceY(px, pz, y), z: pz };
    };
    const blocked = (spot: { x: number; z: number }) => world.collider.touches(spot.x, spot.z, 0.45) || isWater(spot.x, spot.z);
    for (const side of [1, -1]) {
      for (let steps = door; steps < 7.5; steps += 0.4) {
        const spot = at(side, steps);
        if (blocked(spot)) break;
        // Sidewalks are a hand higher than the street
        if (spot.y - getHeightNear(spot.x, spot.z, y) > 0.125 && !world.parkedCars.some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 1.7)) return spot;
      }
    }
    const next = [at(1, door), at(-1, door)].find((spot) => !blocked(spot)) ?? at(1, door);
    const { x: px, z: pz } = world.collider.resolveCircle(next.x, next.z, 0.45, y);
    return { x: px, y: world.getWalkSurfaceY(px, pz, y), z: pz };
  }

  // ---------------------------------------------------------------- in the player's own car

  private get where(): 'friends' | 'city' {
    return isCity(this.ctx.room.code) ? 'city' : 'friends';
  }

  private get welcome(): boolean {
    return this.may[this.where];
  }

  private get ownSeats(): number {
    return vehicleInfo(this.ctx.car.getModelId())?.seats ?? 1;
  }

  /** Somebody would like to get in. */
  private answer(who: PlayerId): void {
    const { ctx } = this;
    const { car, room } = ctx;
    const pose = room.others.get(who)?.pose;
    const here = pose?.kind === 'foot' && Math.hypot(pose.x - car.x, pose.z - car.z) < REACH_THERE;
    const refuse = (why: string) => room.send({ part: 'ride', type: 'no', why }, who);
    if (!this.welcome) return refuse('off');
    if (!here || ctx.focus().on !== 'car' || Math.abs(car.speed) > ROLLING * 1.8) return refuse('gone');
    const seat = this.seats.give(who, this.ownSeats, ctx.clock(), this.otherSeats());
    if (seat === null) return refuse('full');
    room.send({ part: 'ride', type: 'seat', seat }, who);
  }

  private updateGuests(): void {
    const { ctx, guests, seats, known } = this;
    const { room } = ctx;
    guests.clear();
    const driving = ctx.focus().on === 'car';
    for (const { id, pose } of room.others.values()) if (pose?.kind === 'passenger' && pose.driver === room.me) guests.set(id, pose.seat);
    for (const id of seats.check(guests, this.ownSeats, ctx.clock(), this.otherSeats())) {
      guests.delete(id);
      room.send({ part: 'ride', type: 'no', why: 'full' }, id);
    }
    for (const id of guests.keys()) {
      if (known.has(id)) continue;
      known.add(id);
      ctx.audio.playDoor();
      ctx.toast(`${this.nameOf(id)} is riding with you.`, 2.4);
    }
    for (const id of known) {
      if (guests.has(id)) continue;
      known.delete(id);
      ctx.audio.playDoor();
      ctx.toast(`${this.nameOf(id)} got out.`, 2);
    }
    const free = driving && this.welcome ? seats.free(this.ownSeats, this.otherSeats()) : 0;
    if (free === this.saidFree) return;
    this.saidFree = free;
    for (const id of room.others.keys()) room.send({ part: 'ride', type: 'free', seats: free }, id);
  }

  // ---------------------------------------------------------------- the offer

  public update(dt: number): void {
    const { asked } = this;
    if (asked && (asked.left -= dt) < 0) {
      this.asked = null;
      this.ctx.toast(`${this.nameOf(asked.id)} did not hear you. Try again.`, 2.4);
      this.showOffer();
    }
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = 0.2;
    this.updateGuests();
    const before = this.offer?.id;
    this.offer = this.find();
    if (this.offer?.id !== before) this.showOffer();
  }

  /** The closest friend's car to get into. */
  private find(): { id: PlayerId; distance: number } | null {
    const { ctx } = this;
    const { x, z, on } = ctx.focus();
    if (on !== 'foot' || ctx.player.activeCourt || ctx.tennis.activeCourt) return null;
    let best: { id: PlayerId; distance: number } | null = null;
    for (const friend of ctx.room.others.values()) {
      const { id, pose, card } = friend;
      if (pose?.kind !== 'car' || absent(friend) || Math.abs(pose.speed) > ROLLING) continue;
      const [dx, dz] = [x - pose.x, z - pose.z];
      const [sin, cos] = [Math.sin(pose.heading), Math.cos(pose.heading)];
      const vehicle = readVehicle(card.vehicle);
      const { length, width } = CAR_BODIES[vehicle.id];
      const gap = Math.hypot(Math.max(0, Math.abs(dx * sin - dz * cos) - length / 2), Math.max(0, Math.abs(dx * cos + dz * sin) - width / 2));
      if (gap > REACH || (this.free.get(id) ?? vehicle.seats - 1) < 1) continue;
      const distance = Math.hypot(dx, dz);
      if (!best || distance < best.distance) best = { id, distance };
    }
    return best;
  }

  private showOffer(): void {
    const id = this.asked?.id ?? this.offer?.id;
    this.button.classList.toggle('hidden', !id || this.aboard !== null);
    if (!id) return;
    this.button.disabled = this.asked !== null;
    this.button.replaceChildren(
      icon(SEAT, 20),
      h('span', {}, this.asked ? 'Getting in…' : `Ride with ${this.nameOf(id)}`),
      ...(this.ctx.touch || this.asked ? [] : [h('kbd', {}, 'E')])
    );
  }
}
