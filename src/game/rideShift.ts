import { MONEY } from '../data/money';
import { PASSING } from '../data/rideStories';
import { getCoastXAtZ } from '../data/revereCity';
import { vehicleInfo } from '../data/vehicles';
import type { GpsPlace } from './gpsGuide';
import { RideParty, type Seat } from './rideParty';
import { fareFor, roomIn, type RideRequest, type RideRequests, type RideStop } from './rideRequests';
import { RideTalk, type Outside, type RideMood } from './rideTalk';

/**
 * A driver's shift on Midnight Ride: going online, answering requests, picking people up, driving them and getting
 * paid, and everything that can come in between. No three.js and no page, so `npm run verify:rides` can play it.
 */

export type RideStage = 'offline' | 'looking' | 'offer' | 'pickup' | 'riding';

/** What the player is doing, as the game tells it every frame. */
export interface DriverNow extends Outside {
  on: 'car' | 'foot' | 'train';
  /** The car, also while the player is not in it. */
  x: number;
  z: number;
  heading: number;
  speed: number;
  vehicle: string;
  /** Meters between the player and the car. */
  off: number;
  /** How many friends ride along. */
  friends: number;
  autopilot: boolean;
  /** Pedals or steering are in use. */
  hands: boolean;
  /** Where the GPS is going. */
  gps: GpsPlace | null;
  /** Something is going on that rides have to wait for, such as the race. */
  engaged: boolean;
  drifting: boolean;
  wet: boolean;
}

/** What the shift needs done. */
export interface RideGame {
  /** Sets the GPS, and the autopilot if asked. False when there is no way there. */
  go(place: GpsPlace, autopilot: boolean): boolean;
  /** Ends the GPS, if this is where it is going. */
  stopGoing(place: GpsPlace): void;
  /** Whether nobody can stand at this spot. */
  blocked(x: number, z: number): boolean;
  /** Keeps seats for so many passengers, in place of the ones kept before. Fewer when there are no more. */
  seats(people: number): readonly Seat[];
  /** Whoever the player looks like, so that no passenger does. */
  player(): string;
  /** `gift` is what a written ride pays instead of a fare. */
  earn(fare: number, tip: number, gift: boolean): void;
  sound(which: 'ping' | 'door' | 'cash'): void;
  /** A few words from the app. */
  note(text: string): void;
}

export interface Receipt {
  name: string;
  fare: number;
  tip: number;
  /** It was not a fare. */
  gift: boolean;
  /** What the passenger said last. */
  goodbye: string;
}

/** A ride that was written rather than found. Nobody loses patience in it. */
interface Guided {
  hello: string;
  goodbye: string;
  /** Null pays the usual fare. */
  pays: number | null;
  /** Hears each step, for whoever shows the player around. */
  hear: (step: GuideStep) => void;
}
/** 'accepted', 'aboard', the number of the stop just made, 'paid', or 'over' when it was given up. */
export type GuideStep = 'accepted' | 'aboard' | 'paid' | 'over' | number;

/** Seconds to answer a request, and before "Keep accepting rides" takes it. */
export const ANSWER = 15;
const TAKES_IT = 1.4;
/** After this many requests without an answer the player is taken offline. */
const IGNORED = 4;
/** Close enough to walk over to the car, and close enough to get out (m). */
const REACH = 15;
const DROP_REACH = 24;
/** They walk this far when the car has been standing there for this long (m, s). */
const FAR_REACH = 42;
const WAITED = 2.5;
/** Nobody has to find a better spot after circling this long (s), within this distance (m). */
const CIRCLED = 22;
const CIRCLE = 60;
/** The car counts as stopped below this speed (m/s), for this long (s). */
const STOPPED = 0.6;
const STOPPED_FOR = 0.35;
/** Passengers put up with this much of a driver on foot (s, m). */
const AWAY_TIME = 60;
const AWAY = 110;
/** Seconds a passenger's words stay up. */
const SPOKEN = 5.5;
/** At most this many remarks on the way, and seconds between them. */
const REMARKS = 2;
const REMARK_GAP = 10;
/** Losing this much speed at once is a crash (m/s). */
const CRASH = 2.6;

const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

export class RideShift {
  public stage: RideStage = 'offline';
  /** On offer or under way. */
  public ride: RideRequest | null = null;
  /** Which stop comes next. */
  public leg = 0;
  /** The way the car will come along to it, which says on what side of the street it is. */
  public facing = 0;
  /** Seconds left to answer. Infinity when there is no hurry. */
  public answer = 0;
  /** Takes every request by itself. */
  public keepGoing = false;
  /** Goes offline when this ride is over. */
  public lastOne = false;
  public guided: Guided | null = null;
  /** Was online before the written ride. */
  private before = false;
  public receipt: Receipt | null = null;
  /** What a passenger is saying right now. */
  public line = '';
  /** Whose ride it is, while they are waiting or aboard. */
  public party: RideParty | null = null;
  /** People of the ride before, on their way home. */
  public leaving: RideParty | null = null;

  private now!: DriverNow;
  private wait = 0;
  private tries = 0;
  private ignored = 0;
  private lineLeft = 0;
  /** The autopilot drives on by itself after each stop, until the player takes over. */
  private pilot = false;
  private wasPilot = false;
  /** The GPS has brought the car to the current stop. */
  private arrived = false;
  private strayed = 0;
  /** The vehicle the seats were given out for. */
  private vehicle = '';
  private placed = false;
  private still = 0;
  private close = 0;
  private away = 0;
  private since = 0;
  private pause = 0;
  // How the trip is going
  private byHand = 0;
  private byPilot = 0;
  private hits = 0;
  private sinceHit = 9;
  private fast = 0;
  private slid = 0;
  private remarks = 0;
  private sinceRemark = 0;
  /** Until they look out of the window again (s). */
  private glance = 0;
  private last = { x: 0, z: 0, speed: 0 };

  constructor(
    private readonly game: RideGame,
    private readonly requests: RideRequests,
    private readonly talk = new RideTalk(),
    private readonly random: () => number = Math.random
  ) {}

  /** Somebody is waiting for the player, or aboard. */
  public get busy(): boolean {
    return this.stage === 'pickup' || this.stage === 'riding';
  }

  /** Somebody is in the car, if only one of them. */
  public get aboard(): boolean {
    return this.party?.anyInside ?? false;
  }

  /** The stop the driver is on the way to. */
  public get next(): RideStop | null {
    return !this.ride || !this.busy ? null : this.stage === 'pickup' ? this.ride.from : this.ride.to[this.leg];
  }

  /** The car is close to the next stop, and only has to pull over. */
  public get atCurb(): boolean {
    const { next, now } = this;
    return next !== null && now.on === 'car' && apart(now, next) < (this.arrived ? 45 : 22) && Math.cos(now.heading - this.facing) > 0;
  }

  public get online(): boolean {
    return this.stage !== 'offline' && !this.lastOne;
  }

  /** What the ride pays, tip aside. */
  public get fare(): number {
    return this.guided?.pays ?? this.ride?.fare ?? 0;
  }

  public goOnline(): void {
    this.requests.prepare();
    this.lastOne = false;
    this.ignored = 0;
    if (this.stage === 'offline') this.look(2 + this.random() * 2);
  }

  /** At once, or after the ride under way. */
  public goOffline(): void {
    if (this.busy) this.lastOne = true;
    else if (!this.guided) this.rest();
  }

  /** Puts a written ride on offer, for as long as it takes. False while there is another, or no seat. */
  public guide(ride: RideRequest, guided: Guided): boolean {
    if (this.busy || this.guided || this.room() < ride.party.length) return false;
    ride.rate = vehicleInfo(this.now.vehicle)?.fare ?? 1;
    ride.fare = fareFor(ride.length, ride.rate);
    this.guided = guided;
    this.before = this.stage !== 'offline';
    this.offer(ride, Infinity);
    return true;
  }

  public accept(): void {
    if (this.stage !== 'offer' || !this.ride) return;
    const { from, party } = this.ride;
    if (!this.game.go(from, this.pilot)) {
      this.end('No way there from here.');
      return;
    }
    this.stage = 'pickup';
    this.ignored = 0;
    this.since = this.away = this.still = this.strayed = 0;
    this.arrived = this.placed = false;
    this.receipt = null;
    this.vehicle = '';
    this.facing = this.comingAlong(from);
    this.party = new RideParty(party, from.curb, this.facing, this.game.blocked);
    this.guided?.hear('accepted');
  }

  public pass(): void {
    if (this.stage !== 'offer' || this.guided) return;
    this.ignored = 0;
    this.look(1.5 + this.random() * 2);
  }

  /** Gives the ride up. Costs nothing but the fare. */
  public giveUp(): void {
    if (this.busy || this.stage === 'offer') this.end('');
  }

  /** The player was moved somewhere else all at once. */
  public jumped(): void {
    if (this.stage === 'looking') this.wait = Math.max(this.wait, 2);
    else if (this.stage === 'offer' && !this.guided) this.look(2);
    else if (this.aboard || (this.stage === 'pickup' && !this.guided)) this.lose();
    // A written ride waits where it is, as long as nobody is aboard
    else this.placed = this.arrived = false;
  }

  /** The GPS says the car is there. */
  public reached(place: GpsPlace): void {
    if (this.next && apart(place, this.next) < 1) this.arrived = true;
  }

  public update(dt: number, now: DriverNow): void {
    this.now = now;
    if (now.autopilot) this.pilot = true;
    // Took the wheel, or switched the autopilot off on the way
    else if (now.hands || (this.wasPilot && now.gps)) this.pilot = false;
    this.wasPilot = now.autopilot;
    if (this.line && (this.lineLeft -= dt) <= 0) this.line = '';
    if (this.leaving) {
      if (this.leaving.goOff(dt, now) > 0) this.game.sound('door');
      if (this.leaving.allGone) this.leaving = null;
    }
    if (this.stage === 'looking') this.looking(dt);
    else if (this.stage === 'offer') this.offered(dt);
    else if (this.busy && !this.lost(dt)) {
      if (this.stage === 'pickup') this.pickup(dt);
      else this.riding(dt);
    }
    this.last.x = now.x;
    this.last.z = now.z;
    this.last.speed = Math.abs(now.speed);
  }

  // ------------------------------------------------------------ requests

  private look(wait: number): void {
    this.stage = 'looking';
    this.ride = this.party = null;
    this.wait = wait;
    this.tries = 0;
  }

  private rest(): void {
    this.stage = 'offline';
    this.ride = this.party = null;
    this.lastOne = false;
  }

  /** How many people the vehicle can take right now. */
  private room(): number {
    return roomIn(vehicleInfo(this.now.vehicle), this.now.friends);
  }

  private canDrive(): boolean {
    return this.now.on === 'car' && !this.now.engaged && this.room() > 0;
  }

  private looking(dt: number): void {
    if (!this.canDrive()) {
      this.wait = Math.max(this.wait, 1.5);
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    const ride = this.requests.find(this.now, vehicleInfo(this.now.vehicle)!, this.room(), this.tries++, this.game.player());
    if (ride) this.offer(ride, ANSWER);
  }

  private offer(ride: RideRequest, seconds: number): void {
    this.stage = 'offer';
    this.ride = ride;
    this.leg = 0;
    this.answer = seconds;
    this.game.sound('ping');
  }

  private offered(dt: number): void {
    if (this.guided) return;
    if (!this.canDrive() || this.room() < this.ride!.party.length) {
      this.look(2);
      return;
    }
    this.answer -= dt;
    if (this.keepGoing && this.answer < ANSWER - TAKES_IT) this.accept();
    else if (this.answer <= 0) {
      if (++this.ignored < IGNORED) this.look(3 + this.random() * 3);
      else {
        this.rest();
        this.game.note(`No answer to ${IGNORED} requests, so you are offline.`);
      }
    }
  }

  // ------------------------------------------------------------ under way

  /** Seats in the vehicle, which may be another one than before, and its pay if that is less. False when they do not fit. */
  private sit(): boolean {
    const { now, ride } = this;
    if (now.vehicle === this.vehicle) return true;
    this.vehicle = now.vehicle;
    const { people } = this.party!;
    const rate = vehicleInfo(now.vehicle)?.fare ?? 0;
    const seats = rate > 0 ? this.game.seats(people.length) : [];
    if (seats.length < people.length) return false;
    this.party!.sit(seats);
    if (rate < ride!.rate) Object.assign(ride!, { rate, fare: fareFor(ride!.length, rate) });
    return true;
  }

  private pickup(dt: number): void {
    const { now, ride } = this;
    const party = this.party!;
    const { from } = ride!;
    this.since += dt;
    if (this.comesClose(from)) party.stand(from.curb, this.facing);
    // They come over from further off when the driver keeps standing there
    const stopped = this.stopped(dt);
    const here = now.on === 'car' && stopped && party.away(now) < (this.still > WAITED ? FAR_REACH : REACH);
    if (here) {
      if (party.board(dt, now) > 0) this.game.sound('door');
      if (party.allInside) this.setOut();
    } else {
      party.wait(dt, now);
      this.keepGoingTo(from, dt);
    }
  }

  /** The way the car will face when it gets to a stop. */
  private comingAlong(stop: RideStop): number {
    return this.requests.arrival(this.now, stop) ?? this.now.heading;
  }

  /** True once, when the stop comes into sight: drivers do not always take the way they were shown. */
  private comesClose(stop: RideStop): boolean {
    if (this.placed || apart(this.now, stop) > 140) return false;
    this.placed = true;
    this.facing = this.comingAlong(stop);
    return true;
  }

  /** Everybody is in. */
  private setOut(): void {
    this.stage = 'riding';
    this.leg = 0;
    this.since = this.byHand = this.byPilot = this.hits = this.remarks = this.fast = this.slid = this.pause = 0;
    this.sinceHit = this.sinceRemark = 0;
    this.say(this.guided?.hello ?? this.talk.hello(this.ride!, this.now.vehicle, this.now));
    this.headFor(this.ride!.to[0]);
    this.guided?.hear('aboard');
  }

  private headFor(stop: RideStop): void {
    this.arrived = this.placed = false;
    this.facing = this.comingAlong(stop);
    this.still = this.close = this.strayed = 0;
    this.game.go(stop, this.pilot);
  }

  private riding(dt: number): void {
    const { now } = this;
    const stop = this.next!;
    this.since += dt;
    this.sinceRemark += dt;
    if (this.pause > 0) {
      if ((this.pause -= dt) <= 0) this.headFor(stop);
      return;
    }
    this.watch(dt);
    this.comesClose(stop);
    const d = apart(now, stop);
    this.close = d < CIRCLE ? this.close + dt : 0;
    if (this.stopped(dt) && now.on === 'car' && d < (this.close > CIRCLED ? CIRCLE : DROP_REACH)) this.atStop(stop);
    else this.keepGoingTo(stop, dt);
  }

  private atStop(stop: RideStop): void {
    this.game.stopGoing(stop);
    if (this.leg < this.ride!.to.length - 1) {
      if (stop.says) this.say(stop.says);
      this.guided?.hear(this.leg++);
      this.still = 0;
      this.pause = 2.5;
    } else this.finish();
  }

  /** Standing still for a moment, not just turning around. */
  private stopped(dt: number): boolean {
    this.still = Math.abs(this.now.speed) < STOPPED ? this.still + dt : 0;
    return this.still > STOPPED_FOR;
  }

  /** Sets the GPS again when the car went past its stop. Not when the player ended the route. */
  private keepGoingTo(stop: RideStop, dt: number): void {
    const { now } = this;
    if (now.gps || now.on !== 'car' || (!this.arrived && !this.pilot && !this.guided) || apart(now, stop) < 50) this.strayed = 0;
    else if ((this.strayed += dt) > 1.5) {
      this.arrived = false;
      this.strayed = 0;
      this.game.go(stop, this.pilot);
    }
  }

  // ------------------------------------------------------------ the end of a ride

  private finish(): void {
    const { ride, guided } = this;
    const { fare } = this;
    const total = this.byHand + this.byPilot;
    const byHand = total > 1 ? this.byHand / total : 0;
    // Half again the time it takes at an easy pace costs half the tip, twice as long all of it
    const late = Math.min(1, Math.max(0, this.since / (20 + ride!.length / 10) - 1));
    const manners = Math.max(0, 1 - this.hits * 0.3 - late);
    const tip = guided ? 0 : Math.round(fare * MONEY.ride.tip * byHand * manners);
    const mood: RideMood = byHand < 0.5 ? 'autopilot' : this.hits > 1 ? 'rough' : late > 0.4 ? 'late' : this.hits || late > 0.1 ? 'fine' : 'great';
    const gift = guided?.pays != null;
    this.receipt = { name: ride!.name, fare, tip, gift, goodbye: guided?.goodbye ?? this.talk.goodbye(ride!, mood, this.now) };
    this.line = '';
    this.game.earn(fare, tip, gift);
    this.game.sound('cash');
    this.letOut(ride!.to[this.leg]);
    this.close = 0;
    this.after(guided ? 20 : 4 + this.random() * 2);
    guided?.hear('paid');
  }

  /** Everybody goes their own way. */
  private letOut(at: RideStop | null): void {
    if (!this.party) return;
    const close = at && apart(this.now, at) < 40 ? at : null;
    this.party.leave(this.now, close?.curb ?? null, close?.goes);
    this.leaving = this.party;
    this.party = null;
    this.game.seats(0);
  }

  private after(wait: number): void {
    this.guided = null;
    if (this.lastOne) this.rest();
    else this.look(wait);
  }

  /** The ride is off, without pay. */
  private end(why: string): void {
    const { guided, next } = this;
    if (next) this.game.stopGoing(next);
    this.letOut(next);
    this.line = '';
    if (why) this.game.note(why);
    if (guided && !this.before) this.lastOne = true;
    this.after(3 + this.random() * 2);
    guided?.hear('over');
  }

  private lose(): void {
    this.end(this.aboard ? `${this.ride!.name} got out. No fare.` : `${this.ride!.name} found another ride.`);
  }

  /** Whether the ride is over because of something the player did instead. */
  private lost(dt: number): boolean {
    const { now, guided } = this;
    const { name, party } = this.ride!;
    if (!this.sit()) {
      this.end(party.length > 1 ? `Not enough seats for ${name} and friends.` : `No seat for ${name} in this one.`);
      return true;
    }
    if (guided) return false;
    this.away = now.on === 'car' ? 0 : this.away + dt;
    if (this.aboard && now.on === 'foot' && this.away > 5 && this.away - dt <= 5) this.remark('walk');
    // People who wait at the curb look at the clock too
    const patience = 100 + this.ride!.away / 3;
    if (now.on === 'train' || this.away > AWAY_TIME || (this.away > 0 && now.off > AWAY) || (this.stage === 'pickup' && !this.aboard && this.since > patience)) {
      this.lose();
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ talk

  /** Puts words in the passenger's mouth. */
  public say(text: string): void {
    this.line = text;
    this.lineLeft = SPOKEN;
  }

  private remark(...topics: string[]): void {
    if (this.guided) return;
    const line = this.talk.remark(...topics);
    if (!line) return;
    this.say(line);
    this.remarks++;
    this.sinceRemark = 0;
  }

  /** Keeps an eye on how the car is driven, for the tip and for something to talk about. */
  private watch(dt: number): void {
    const { now, last } = this;
    const speed = Math.abs(now.speed);
    const moved = Math.hypot(now.x - last.x, now.z - last.z);
    // Being put back on the road is neither driving nor a crash
    const driven = moved < 5 + speed * dt * 2;
    if (driven && now.autopilot) this.byPilot += moved;
    else if (driven) this.byHand += moved;
    this.sinceHit += dt;
    const hit = driven && this.sinceHit > 2 && last.speed - speed > CRASH + 40 * dt;
    if (hit) {
      this.hits++;
      this.sinceHit = 0;
    }
    this.fast = speed > 31 ? this.fast + dt : 0;
    this.slid = now.drifting ? this.slid + dt : 0;

    if (now.on !== 'car') return;
    // A crash gets a remark sooner, and even after the others
    if (hit && this.sinceRemark > 3 && this.remarks <= REMARKS) this.remark('bump');
    if (this.remarks >= REMARKS || this.sinceRemark < REMARK_GAP) return;
    if (now.wet) this.remark('water');
    else if (this.slid > 0.7) this.remark('drift');
    else if (this.fast > 1.5) this.remark('fast');
    else if (this.still > 13) this.remark('slow');
    else if (this.remarks === 0 && this.since > 14 && speed > 4 && (this.glance -= dt) <= 0) this.pointOut();
  }

  /** Nothing much has happened yet, so they talk about what is outside. */
  private pointOut(): void {
    const { now } = this;
    this.glance = 0.5;
    const passing = PASSING.find((p) => Math.hypot(p.at[0] - now.x, p.at[1] - now.z) < 90);
    if (passing && this.ride!.from.name !== passing.name && this.next!.name !== passing.name) this.remark(`past ${passing.name}`);
    else if (getCoastXAtZ(now.z) - now.x < 110) this.remark('beach');
    else if (this.since > 28) this.remark(now.weather, now.time, 'talk', now.autopilot ? 'autopilot' : '');
  }
}
