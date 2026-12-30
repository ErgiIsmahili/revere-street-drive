import { GUNS, gunInfo, type GunId, type GunInfo } from '../data/guns';
import { dollars } from './dom';
import type { Profile, ProfileStore } from './profile';
import { TAKES } from './rangeRound';
import { ridesFor, ridesWords, type Words } from './shopRules';

/** What the Armory sells and says, without the screen, so that scripts/verify-money.mjs can check it. The Garage's is in shopRules.ts. */

/** What the Armory's button does for the gun being looked at. */
export type GunOffer =
  /** It is theirs. */
  | { do: 'take' }
  | { do: 'buy'; price: number }
  /** Not enough money yet. */
  | { do: 'save'; price: number; missing: number };

export function gunOffer(me: Readonly<Profile>, { id, price }: GunInfo): GunOffer {
  if (me.guns.includes(id)) return { do: 'take' };
  return price > me.cash ? { do: 'save', price, missing: price - me.cash } : { do: 'buy', price };
}

export function gunWords(me: Readonly<Profile>, gun: GunInfo): Words {
  const offer = gunOffer(me, gun);
  const free = gun.from ? `Or beat ${gun.from}, and he gives you his.` : '';
  switch (offer.do) {
    case 'take':
      return { button: 'Take it out', line: '', saved: 1 };
    case 'buy':
      return { button: `Buy for ${dollars(offer.price)}`, line: free, saved: 1 };
    case 'save':
      return { button: `${dollars(offer.missing)} to go`, line: free || ridesWords(ridesFor(me, offer.missing)), saved: me.cash / offer.price };
  }
}

/** Asked once before a gun is bought. */
export function askGun(me: Readonly<Profile>, { name, price }: GunInfo): { question: string; after: string } {
  return { question: `Buy the ${name} for ${dollars(price)}?`, after: `You'll have ${dollars(me.cash - price)} left.` };
}

/** Pays for a gun and hands it over. False, with nothing changed, when it is not for sale to them. */
export function payGun(store: ProfileStore, id: GunId): boolean {
  const gun = gunInfo(id);
  if (!gun || gunOffer(store.me, gun).do !== 'buy' || !store.spend(gun.price, 'gun')) return false;
  store.arm(id);
  return true;
}

/** The most expensive gun the player has enough for now and did not have enough for with `before`. */
export function newGun(me: Readonly<Profile>, before: number): GunInfo | null {
  return GUNS.filter((g) => !me.guns.includes(g.id) && g.price > before && g.price <= me.cash).sort((a, b) => b.price - a.price)[0] ?? null;
}

/** What there is to compare, each with how it is said and how much of it the gun has. */
export const GUN_FACTS: readonly { value(gun: GunInfo): number; words(gun: GunInfo): string }[] = [
  {
    value: (g) => g.damage * g.pellets,
    words: (g) => {
      const hits = Math.ceil(TAKES / (g.damage * g.pellets));
      return hits === 1 ? '1 hit drops a target' : `${hits} hits drop a target`;
    },
  },
  {
    value: (g) => 1 / g.held,
    words: (g) => {
      if (g.held > 0.9) return `A shot every ${g.held.toFixed(1)} seconds`;
      const shots = Math.round(1 / g.held);
      return `${shots} ${shots === 1 ? 'shot' : 'shots'} a second`;
    },
  },
  { value: (g) => g.full, words: (g) => `Full power up to ${Math.round((g.full * 3.2808) / 5) * 5} feet` },
  { value: (g) => g.rounds, words: (g) => `${g.rounds} ${g.pellets > 1 ? 'shells' : 'rounds'}, ${g.reload.toFixed(1)} s to load` },
];
