import { MONEY } from './money';

/** What a time on a race course earns, the least first. */
export const MEDALS = ['bronze', 'silver', 'gold'] as const;
export type Medal = (typeof MEDALS)[number];

/**
 * The time to beat for each medal (s), by course. They come from how long the player's cars take there without traffic, driven by
 * scripts/verify-races.mjs, which also checks them:
 *
 * - bronze: a careful driver in the Camry, and 15 % on top
 * - silver: the Camry all out, with nitro and late on the brakes, and 5 % on top
 * - gold: a careful driver in the Ferrari, and 3 % on top. It takes a fast car, and one that is driven well
 *
 * They are the same for every vehicle, so a better one is worth its money.
 */
export const MEDAL_TIMES: Readonly<Record<string, Readonly<Record<Medal, number>>>> = {
  'beach-sprint': { bronze: 120, silver: 110, gold: 85 },
  'shirley-circuit': { bronze: 195, silver: 170, gold: 155 },
  'broadway-run': { bronze: 165, silver: 140, gold: 125 },
  'squire-road': { bronze: 250, silver: 230, gold: 200 },
  'beachmont-hill': { bronze: 205, silver: 175, gold: 155 },
  'route-one': { bronze: 275, silver: 240, gold: 210 },
};

/** Medals somebody has, by course. */
export type MedalCase = Readonly<Partial<Record<string, Medal>>>;

export const isMedal = (what: unknown): what is Medal => (MEDALS as readonly unknown[]).includes(what);
export const medalName = (medal: Medal): string => medal[0].toUpperCase() + medal.slice(1);

/** The best medal a time is good for, or null. */
export function medalFor(course: string, time: number): Medal | null {
  const times = MEDAL_TIMES[course];
  return (times && [...MEDALS].reverse().find((medal) => time <= times[medal])) || null;
}

/** The medals somebody gets who has `had` and now drove for `won`: each one only once, and those below it too. */
export function newMedals(had: Medal | undefined, won: Medal | null): Medal[] {
  return won ? MEDALS.slice(had ? MEDALS.indexOf(had) + 1 : 0, MEDALS.indexOf(won) + 1) : [];
}

export const medalMoney = (medals: readonly Medal[]): number => medals.reduce((sum, medal) => sum + MONEY.race.medals[medal], 0);
