import { MONEY } from '../data/money';
import { PAINTS } from '../data/paints';
import { topAt, tunePrice } from '../data/tuning';
import { STARTERS, VEHICLES, vehicleInfo, type VehicleInfo } from '../data/vehicles';
import type { CarModelId } from './carModels';
import { dollars } from './dom';
import { driveOf, grips, timeTo } from './drive';
import type { MoneyReason, Profile, ProfileStore } from './profile';

/** What the Garage sells and says, without the screen, so that scripts/verify-money.mjs can check it. */

/** The car everybody starts in. What the others earn is told against it. */
const FIRST = vehicleInfo(STARTERS[0])!;

/**
 * The player's own vehicles first, then what there is to buy, both in the order of the catalog. What is won and not
 * bought is a surprise, so it is only here once it is theirs.
 */
export function shelf(me: Readonly<Profile>): VehicleInfo[] {
  const mine = (v: VehicleInfo): boolean => me.owned.includes(v.id);
  return [...VEHICLES.filter(mine), ...VEHICLES.filter((v) => !mine(v) && !v.from)];
}

export function fareWords({ fare }: VehicleInfo): string {
  if (fare <= 0) return 'No rides, just you';
  const more = Math.round((fare / FIRST.fare - 1) * 100);
  if (more === 0) return 'Earns regular fares';
  return more > 0 ? `Earns ${more}% more per ride` : `Earns ${-more}% less per ride`;
}

export const seatWords = ({ seats }: VehicleInfo): string => (seats === 1 ? '1 seat' : `${seats} seats`);

const seconds = (s: number): string => (Number.isInteger(s) ? String(s) : s.toFixed(1));

/** How something drives after so many steps of tuning: what the Garage says about it, and how much of it there is, for its bars. */
export interface Skills {
  mph: number;
  /** Seconds from 0 to 60 mph. Infinity on a bicycle. */
  sixty: number;
  /** How hard it holds in turns. */
  holds: number;
  words: { speed: string; takeoff: string; turns: string; boost: string };
}

export function skills({ id, kind }: VehicleInfo, tune: number): Skills {
  const drive = driveOf(id, tune);
  const mph = Math.round(drive.top * 2.23694);
  const sixty = timeTo(drive, 60);
  const holds = kind === 'bicycle' ? 1 : grips(drive);
  const turns = holds >= 1.2 ? 'Glued to the road in turns' : kind === 'bicycle' ? 'Turns on a dime' : holds >= 1 ? 'Sharp in turns' : holds >= 0.9 ? 'Quick in turns' : holds >= 0.75 ? 'Steady in turns' : 'Wide in turns';
  return {
    ...{ mph, sixty, holds },
    words: {
      speed: `Goes up to ${mph} mph`,
      takeoff: sixty < 60 ? `0 to 60 in ${sixty.toFixed(1)} seconds` : 'Never sees 60 mph',
      turns,
      boost: drive.boost ? `${seconds(drive.boost.lasts)} s of boost, back in ${seconds(drive.boost.refills)} s` : 'No boost, all electric',
    },
  };
}

/** The next step of tuning for a vehicle of theirs, or null when there is none. */
export function tuneFor(me: Readonly<Profile>, { id }: VehicleInfo): { price: number; missing: number; tune: number } | null {
  if (!me.owned.includes(id)) return null;
  const tune = me.tunes[id] ?? 0;
  const price = tunePrice(id, tune);
  return price === null ? null : { price, missing: Math.max(0, price - me.cash), tune: tune + 1 };
}

/** What the Garage says about tuning it, or null for what cannot be tuned at all. No button when it is as fast as it gets. */
export function tuneWords(me: Readonly<Profile>, car: VehicleInfo): Words | null {
  const next = tuneFor(me, car);
  if (!next) return me.owned.includes(car.id) && me.tunes[car.id] ? { button: '', line: 'Fully tuned. Nothing goes faster.', saved: 1 } : null;
  const { price, missing, tune } = next;
  const top = car.id === 'bicycle' ? 0 : topAt(car.id, tune);
  return {
    button: `Tune for ${dollars(price)}`,
    line: missing ? `${ridesWords(ridesFor(me, missing))} to tune it up to ${top} mph` : `Tuning gets it up to ${top} mph.`,
    saved: me.cash >= price ? 1 : me.cash / price,
  };
}

/** Asked once before it is tuned. */
export function askTuneWords(me: Readonly<Profile>, car: VehicleInfo): { question: string; after: string } {
  const { price, tune } = tuneFor(me, car)!;
  const { mph, sixty } = skills(car, tune);
  return { question: `Tune it for ${dollars(price)}?`, after: `${mph} mph, 0 to 60 in ${sixty.toFixed(1)} s. You'll have ${dollars(me.cash - price)} left.` };
}

/** Pays for the next step. False, with nothing changed, when there is none or not enough money. */
export function payTune(store: ProfileStore, id: CarModelId): boolean {
  const car = vehicleInfo(id);
  const next = car && tuneFor(store.me, car);
  if (!next || next.missing || !store.spend(next.price, 'tune')) return false;
  store.tune(id);
  return true;
}

/** A usual trip, for telling how many rides something costs (km). */
export const USUAL_TRIP = 1.7;

/** About how many rides away an amount is: going by the player's own, once there are a few, and by a usual trip until then. */
export function ridesFor(me: Readonly<Profile>, amount: number): number {
  const { count, earned } = me.rides;
  const best = Math.max(FIRST.fare, ...me.owned.map((id) => vehicleInfo(id)?.fare ?? 0));
  const usual = (MONEY.ride.start + MONEY.ride.perKm * USUAL_TRIP) * best;
  return Math.max(1, Math.ceil(amount / Math.max(1, count >= 3 ? earned / count : usual)));
}

export function ridesWords(rides: number): string {
  if (rides === 1) return 'About 1 more ride';
  const step = rides > 100 ? 10 : rides > 20 ? 5 : 1;
  return `About ${(Math.round(rides / step) * step).toLocaleString('en-US')} more rides`;
}

/** What the Garage's button does for the vehicle being looked at, in the color it is shown in. */
export type Offer =
  | { do: 'drive' }
  | { do: 'paint'; price: number }
  | { do: 'buy'; price: number }
  /** Not enough money yet. */
  | { do: 'save'; price: number; missing: number }
  /** Not for sale at all. */
  | { do: 'win' };

export function offerFor(me: Readonly<Profile>, car: VehicleInfo, paint: number | null): Offer {
  const mine = me.owned.includes(car.id);
  if (mine && paint === (me.paints[car.id] ?? null)) return { do: 'drive' };
  if (!mine && car.from) return { do: 'win' };
  const price = (mine ? 0 : car.price) + (paint === null ? 0 : MONEY.paint);
  if (price > me.cash) return { do: 'save', price, missing: price - me.cash };
  return { do: mine ? 'paint' : 'buy', price };
}

export interface Words {
  /** On the button. */
  button: string;
  /** Above it. */
  line: string;
  /** How much of the price the player has, from 0 to 1. */
  saved: number;
}

const paintName = (paint: number): string => PAINTS.find((p) => p.color === paint)?.name ?? 'another color';
export const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** What the Garage says about an offer. */
export function offerWords(me: Readonly<Profile>, car: VehicleInfo, paint: number | null): Words {
  const offer = offerFor(me, car, paint);
  switch (offer.do) {
    case 'drive':
      return { button: 'Drive', line: '', saved: 1 };
    case 'paint':
      return paint === null
        ? { button: 'Put its own color back', line: 'This one is free.', saved: 1 }
        : { button: `Paint it for ${dollars(offer.price)}`, line: `${sentence(paintName(paint))}. Trying it costs nothing.`, saved: 1 };
    case 'buy':
      return { button: `Buy for ${dollars(offer.price)}`, line: paint === null ? '' : `${dollars(car.price)}, and ${dollars(MONEY.paint)} for the paint`, saved: 1 };
    case 'save': {
      const rides = ridesWords(ridesFor(me, offer.missing));
      return { button: `${dollars(offer.missing)} to go`, line: paint === null ? rides : `${rides}, with the paint`, saved: me.cash / offer.price };
    }
    case 'win':
      // The Garage does not show these, see shelf()
      return { button: 'Not for sale', line: '', saved: 0 };
  }
}

/** Asked once before a vehicle is bought. */
export function askWords(me: Readonly<Profile>, car: VehicleInfo, paint: number | null): { question: string; after: string } {
  const price = car.price + (paint === null ? 0 : MONEY.paint);
  return {
    question: `Buy the ${car.name} for ${dollars(price)}?`,
    after: `${paint === null ? '' : `In ${paintName(paint)}. `}You'll have ${dollars(me.cash - price)} left.`,
  };
}

/** Pays for what offerFor() offers. False, with nothing changed, when there is nothing to pay for (any more). */
export function pay(store: ProfileStore, id: CarModelId, paint: number | null): boolean {
  const car = vehicleInfo(id);
  if (!car || (paint !== null && !PAINTS.some((p) => p.color === paint))) return false;
  const offer = offerFor(store.me, car, paint);
  if (offer.do !== 'buy' && offer.do !== 'paint') return false;
  if (offer.do === 'buy') {
    if (!store.spend(car.price, 'car')) return false;
    store.unlock(id);
  }
  if (paint !== null) store.spend(MONEY.paint, 'paint');
  store.paint(id, paint);
  return true;
}

/** The most expensive vehicle the player has enough for now and did not have enough for with `before`. */
export function newlyAffordable(me: Readonly<Profile>, before: number): VehicleInfo | null {
  const tempting = VEHICLES.filter((v) => !me.owned.includes(v.id) && v.price > before && v.price <= me.cash);
  return tempting.reduce<VehicleInfo | null>((best, v) => (best && best.price >= v.price ? best : v), null);
}

/** What there is to save for, for players who have only what everybody starts with. Null for all others. */
export function firstWish(me: Readonly<Profile>): VehicleInfo | null {
  const forSale = VEHICLES.filter((v) => v.price > 0);
  return forSale.some((v) => me.owned.includes(v.id)) ? null : forSale[0];
}

/** What the money was for, in a word or two after the amount. Buying a vehicle or a gun needs none: there it is. */
const FOR: Record<MoneyReason, string> = {
  tutorial: 'to start',
  ride: 'ride',
  tip: 'tip',
  dispatch: 'bust',
  bot: 'win',
  bet: 'bet',
  race: 'race',
  car: '',
  paint: 'paint',
  tune: 'tuning',
  gun: '',
  refund: 'back',
  test: 'test',
};

/** Several quick changes in one line: "+$370 ride and tip". Those the other way start a new one. */
export class MoneyLine {
  private readonly parts = new Map<MoneyReason, number>();

  public add(amount: number, why: MoneyReason): string {
    if (Math.sign(amount) !== Math.sign(this.sum())) this.parts.clear();
    this.parts.set(why, (this.parts.get(why) ?? 0) + amount);
    const words = [...this.parts.keys()].map((reason) => FOR[reason]);
    const what = words.every(Boolean) && words.length < 3 ? ` ${words.join(' and ')}` : '';
    const sum = this.sum();
    return `${sum < 0 ? '-' : '+'}${dollars(Math.abs(sum))}${what}`;
  }

  /** The next change starts a new line. */
  public end(): void {
    this.parts.clear();
  }

  private sum(): number {
    let sum = 0;
    for (const amount of this.parts.values()) sum += amount;
    return sum;
  }
}

/** The vehicle picked before they had to be bought, from the save of that time. Null for the ones everybody has. */
export function oldPick(saved: string | null): VehicleInfo | null {
  const car = saved ? vehicleInfo(saved) : undefined;
  return car && car.price > 0 ? car : null;
}
