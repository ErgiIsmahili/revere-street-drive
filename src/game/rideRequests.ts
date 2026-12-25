import { MONEY } from '../data/money';
import { REVERE_CITY } from '../data/revereCity';
import { RIDERS, RIDE_PLACES, type PlaceKind, type RidePlace } from '../data/rideStories';
import type { VehicleInfo } from '../data/vehicles';
import type { LookChoice } from '../net/protocol';
import { Curbs, lanePast, type Curb } from './curbs';
import { shortStreetName, type GpsPlace } from './gpsGuide';
import type { Spot } from './rideParty';
import type { StreetSpot } from './streetNetwork';

/**
 * Who asks for a Midnight Ride: how many people, where from, where to, and what it pays. Plain logic without
 * three.js or a page, checked by `npm run verify:rides`.
 */

export interface RideStop extends GpsPlace {
  kind: PlaceKind;
  curb: Curb;
  /** Rides that were written also say what is said on reaching it, and where people go from there. */
  says?: string;
  goes?: readonly Spot[];
}

/** A stop as somebody writes it down. */
export interface WrittenStop extends GpsPlace {
  says?: string;
  goes?: readonly Spot[];
}

export interface RideRequest {
  /** First name of whoever asked. */
  name: string;
  /** Everybody who comes along, the one who asked first. */
  party: LookChoice[];
  from: RideStop;
  /** Stops on the way, then the last one. */
  to: RideStop[];
  /** Meters by road to them, and from there to the end. */
  away: number;
  length: number;
  /** What the vehicle earns against a plain sedan. */
  rate: number;
  fare: number;
}

/** What the GPS knows about the way there. */
export interface Streets {
  street(x: number, z: number): StreetSpot | null;
  /** `from` and `to` are the way the car faces as it sets off and as it arrives. */
  trip(from: { x: number; z: number; heading: number }, to: { x: number; z: number }): { length: number; from: number; to: number } | null;
}

/** Meters by road. A whole ride takes two to three minutes. */
const PICKUP = { least: 90, most: 620 };
const TRIP = { least: 1000, most: 2350 };
/** The way there and the trip together. Longer ones drag on when every light is red. */
const WHOLE = 2700;
/** Nobody goes far on the back of a motorcycle. */
const SHORT_TRIP = { least: 600, most: 1500 };
/** Homes further than this are a long way to go for a pickup (m). */
const HOME_NEAR = 330;
/** The names of this many places used last do not come up again so soon. */
const REMEMBERED = 14;

/** How many people fit besides the driver and friends who ride along. */
export function roomIn(vehicle: VehicleInfo | undefined, friends = 0): number {
  return vehicle && vehicle.fare > 0 ? Math.max(0, vehicle.seats - 1 - friends) : 0;
}

export const fareFor = (meters: number, rate: number): number => Math.round((MONEY.ride.start + (MONEY.ride.perKm * meters) / 1000) * rate);

/** How many people ask together. Vans and limousines get the big groups. */
export function partySize(room: number, roll: number): number {
  if (room <= 4) return Math.min(room, roll < 0.58 ? 1 : roll < 0.82 ? 2 : roll < 0.93 ? 3 : 4);
  return roll < 0.25 ? 1 + Math.floor(roll * 8) : 3 + Math.floor(((roll - 0.25) / 0.75) * (room - 2));
}

const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

export class RideRequests {
  private places: RideStop[] | null = null;
  private readonly recent: string[] = [];

  constructor(
    private readonly streets: Streets,
    /** Shirt colors a person can wear. */
    private readonly shirts: (person: string) => readonly string[] = () => [],
    private readonly random: () => number = Math.random,
    private pullOver: Curbs | null = null
  ) {}

  /** Where cars can pull over. */
  public get curbs(): Curbs {
    return (this.pullOver ??= new Curbs());
  }

  /** Works out the streets and the places on them. That takes a moment, so better not on the road. */
  public prepare(): RideStop[] {
    return (this.places ??= RIDE_PLACES.map((p) => this.stopAt(p)).filter((p) => p !== null));
  }

  /** A stop at a known place, or null if no car can pull over there. */
  public stopAt({ name, at: [x, z], street, kind }: RidePlace): RideStop | null {
    const curb = this.curbs.near(x, z, street);
    return curb && this.onStreet(curb) ? { name, kind, curb, x: curb.x, z: curb.z } : null;
  }

  /** The GPS goes to the closest street, so that has to be the one meant. */
  private onStreet(curb: Curb): boolean {
    const spot = this.streets.street(curb.x, curb.z);
    return spot !== null && spot.road === curb.road && spot.away < 1;
  }

  /**
   * Looks for somebody close to the car. Each call tries once and may find nobody, so that no frame has to wait
   * for a long search. `tries` is how often it has been called in vain: the longer it takes, the further it looks.
   * `avoid` is whoever the player looks like.
   */
  public find(car: { x: number; z: number; heading: number }, vehicle: VehicleInfo, room: number, tries = 0, avoid = ''): RideRequest | null {
    if (room < 1) return null;
    const { random, streets } = this;
    const wider = 1 + Math.min(8, Math.max(0, tries - 15) / 25);
    /** Far out, a long ride is better than none. */
    const longest = tries < 90 ? 1.2 : 1.5;
    const near = PICKUP.most * wider;
    const from = random() < 0.7 ? this.known(car, PICKUP.least * 0.8, near * 0.8, tries) : this.home(car, PICKUP.least * 0.8, HOME_NEAR * wider, tries);
    if (!from) return null;
    const there = streets.trip(car, from);
    if (!there || there.length < PICKUP.least || there.length > near) return null;
    // Turning around first is a nuisance, so ask somebody ahead if there is anybody
    if (Math.cos(there.from - car.heading) < 0 && random() < 0.9 / wider) return null;

    const trip = vehicle.kind === 'motorcycle' ? SHORT_TRIP : TRIP;
    const to = random() < 0.8 ? this.known(from, trip.least * 0.6, trip.most * 0.95, tries) : this.home(from, trip.least * 0.6, trip.most * 0.8, tries);
    if (!to || to.name === from.name) return null;
    const lane = lanePast(from.curb, there.to);
    const way = streets.trip({ x: from.x, z: from.z, heading: lane }, to);
    if (!way || way.length < trip.least || way.length > trip.most * Math.min(longest, wider) || there.length + way.length > WHOLE * wider) return null;
    // Not somewhere across a divided road that takes a tour of the city to reach
    if (way.length > apart(from, to) * 2.4 * wider) return null;
    if (Math.cos(way.from - lane) < 0 && random() < 0.9 / wider) return null;

    this.recent.push(from.name, to.name);
    if (this.recent.length > REMEMBERED) this.recent.splice(0, 2);
    const { name, party } = this.people(partySize(room, random()), avoid);
    return { name, party, from, to: [to], away: there.length, length: way.length, rate: vehicle.fare, fare: fareFor(way.length, vehicle.fare) };
  }

  /** A ride with the people and places somebody wrote down. Null if a car cannot get there or stop there. */
  public written(car: { x: number; z: number; heading: number }, who: { name: string } & LookChoice, stops: readonly WrittenStop[]): RideRequest | null {
    const [from, ...to] = stops.map(({ name, x, z, says, goes }) => {
      const stop = this.stopAt({ name, at: [x, z], kind: 'corner' });
      return stop && { ...stop, says, goes };
    });
    const there = from && this.streets.trip(car, from);
    if (!there || to.length === 0) return null;
    let length = 0;
    let last = { x: from.x, z: from.z, heading: lanePast(from.curb, there.to) };
    for (const stop of to) {
      const way = stop && this.streets.trip(last, stop);
      if (!way) return null;
      length += way.length;
      last = { x: stop.x, z: stop.z, heading: way.to };
    }
    const { name, ...look } = who;
    return { name, party: [look], from, to: to as RideStop[], away: there.length, length, rate: 0, fare: 0 };
  }

  /** The way a car faces when it gets to a stop. */
  public arrival(car: { x: number; z: number; heading: number }, stop: RideStop): number | null {
    return this.streets.trip(car, stop)?.to ?? null;
  }

  /** Used lately. Forgotten when there is little else around. */
  private stale(name: string, tries: number): boolean {
    return this.recent.slice(Math.floor(tries / 10)).includes(name);
  }

  /** One of the places everybody knows. */
  private known(near: { x: number; z: number }, least: number, most: number, tries: number): RideStop | null {
    const fits = this.prepare().filter((p) => {
      const d = apart(p, near);
      return d > least && d < most && !this.stale(p.name, tries);
    });
    return fits[Math.floor(this.random() * fits.length)] ?? null;
  }

  /** An ordinary address. */
  private home(near: { x: number; z: number }, least: number, most: number, tries: number): RideStop | null {
    const { buildings } = REVERE_CITY;
    for (let i = 0; i < 60; i++) {
      const b = buildings[Math.floor(this.random() * buildings.length)];
      const address = /^(\d+)\S* (.+)$/.exec(b.ad ?? '');
      // Triple-deckers, houses, apartments: no garages or shops
      if (!address || ![2, 3, 4, 5, 7].includes(b.a ?? -1)) continue;
      const [x, z] = b.ob ?? b.p[0];
      const d = apart({ x, z }, near);
      if (d < least || d > most) continue;
      const stop = this.stopAt({ name: `${address[1]} ${shortStreetName(address[2])}`, at: [x, z], street: address[2], kind: 'home' });
      if (stop && !this.stale(stop.name, tries)) return stop;
    }
    return null;
  }

  private people(size: number, avoid: string): { name: string; party: LookChoice[] } {
    const pool = RIDERS.filter((r) => r.person !== avoid);
    const party: LookChoice[] = [];
    let name = '';
    for (let i = 0; i < size && pool.length > 0; i++) {
      const [{ person, names }] = pool.splice(Math.floor(this.random() * pool.length), 1);
      name ||= names[Math.floor(this.random() * names.length)];
      const shirts = this.shirts(person);
      party.push(shirts.length ? { person, shirt: shirts[Math.floor(this.random() * shirts.length)] } : { person });
    }
    return { name, party };
  }
}
