import { KINGS } from '../data/kings';
import { MONEY } from '../data/money';
import { PAINTS } from '../data/paints';
import { STARTERS, VEHICLES, vehicleInfo, type VehicleInfo } from '../data/vehicles';
import type { CarModelId } from './carModels';
import { dollars } from './dom';
import type { MoneyReason, Profile, ProfileStore } from './profile';

/** What the Garage sells and says, without the screen, so that scripts/verify-money.mjs can check it. */

/** The car everybody starts in. What the others earn is told against it. */
const FIRST = vehicleInfo(STARTERS[0])!;

/** The player's own vehicles first, then what there is to buy, both in the order of the catalog. */
export function shelf(me: Readonly<Profile>): VehicleInfo[] {
  const mine = (v: VehicleInfo): boolean => me.owned.includes(v.id);
  return [...VEHICLES.filter(mine), ...VEHICLES.filter((v) => !mine(v))];
}

export function fareWords({ fare }: VehicleInfo): string {
  if (fare <= 0) return 'No rides, just you';
  const more = Math.round((fare / FIRST.fare - 1) * 100);
  if (more === 0) return 'Earns regular fares';
  return more > 0 ? `Earns ${more}% more per ride` : `Earns ${-more}% less per ride`;
}

export const seatWords = ({ seats }: VehicleInfo): string => (seats === 1 ? '1 seat' : `${seats} seats`);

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
  | { do: 'win'; from: string };

export function offerFor(me: Readonly<Profile>, car: VehicleInfo, paint: number | null): Offer {
  const mine = me.owned.includes(car.id);
  if (mine && paint === (me.paints[car.id] ?? null)) return { do: 'drive' };
  if (!mine && car.from) return { do: 'win', from: car.from };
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
    case 'win': {
      const at = KINGS.findIndex((k) => k.gives === car.id);
      const { stop } = KINGS[at];
      const line = me.kings === at ? `He is waiting at ${stop.name}.` : `Not for sale. ${at - me.kings === 1 ? 'One more' : `${at - me.kings} more`} to beat before he plays you.`;
      return { button: `Win it from ${offer.from}`, line, saved: me.kings / (at + 1) };
    }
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

/** What the money was for, in a word or two after the amount. Buying a vehicle needs none: there it stands. */
const FOR: Record<MoneyReason, string> = {
  tutorial: 'to start',
  ride: 'ride',
  tip: 'tip',
  bot: 'win',
  bet: 'bet',
  car: '',
  paint: 'paint',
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
