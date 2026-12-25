import type { CourtRecord, Profile } from '../game/profile';

/** One step of the ladder everybody climbs by winning at the courts, basketball and tennis together. */
export interface ParkRank {
  name: string;
  /** Points it takes. */
  from: number;
  /** Color of its badge. */
  color: string;
}

export const PARK_RANKS: readonly ParkRank[] = [
  { name: 'New in town', from: 0, color: '#94a3b8' },
  { name: 'Sandy sneakers', from: 2, color: '#d6b98c' },
  { name: 'Park regular', from: 7, color: '#4ade80' },
  { name: 'Known on Broadway', from: 16, color: '#38bdf8' },
  { name: 'Talk of Shirley Ave', from: 30, color: '#818cf8' },
  { name: 'Boulevard star', from: 55, color: '#e879f9' },
  { name: 'Runs the park', from: 90, color: '#fb923c' },
  { name: 'Legend of the beach', from: 140, color: '#facc15' },
];

/** What a win is worth on the ladder. */
const POINTS = { friend: 5, bot: 1 };
/** The bot alone takes nobody further than this, which is short of Boulevard star. */
const MOST_FROM_BOT = 40;

/** A streak this long shows as a flame. */
export const HOT_STREAK = 3;

type Records = Pick<Profile, 'hoops' | 'tennis'>;

export function parkPoints({ hoops, tennis }: Records): number {
  const friends = hoops.friends + tennis.friends;
  const bot = hoops.won + tennis.won - friends;
  return friends * POINTS.friend + Math.min(MOST_FROM_BOT, bot * POINTS.bot);
}

/** The place on the ladder, 0 for the first step. */
export function rankOf(points: number): number {
  return PARK_RANKS.filter((rank) => points >= rank.from).length - 1;
}

export interface Climb {
  rank: number;
  /** How far it is to the next step, 0 to 1. Always 1 at the top. */
  part: number;
  /** Wins against other players it takes to get there. */
  wins: number;
  /** Wins against the bot that do it as well, or null when the bot is not worth that much any more. */
  botWins: number | null;
}

/** Where somebody stands on the ladder and what it takes to move up. */
export function climbOf(records: Records): Climb {
  const points = parkPoints(records);
  const rank = rankOf(points);
  const next = PARK_RANKS[rank + 1];
  if (!next) return { rank, part: 1, wins: 0, botWins: null };
  const { from } = PARK_RANKS[rank];
  const missing = next.from - points;
  const { hoops, tennis } = records;
  const botLeft = MOST_FROM_BOT - (hoops.won + tennis.won - hoops.friends - tennis.friends) * POINTS.bot;
  return {
    rank,
    part: (points - from) / (next.from - from),
    wins: Math.ceil(missing / POINTS.friend),
    botWins: botLeft >= missing ? Math.ceil(missing / POINTS.bot) : null,
  };
}

/** The record after one more game. */
export function afterGame(record: CourtRecord, won: boolean, friend: boolean): CourtRecord {
  const streak = won ? record.streak + 1 : 0;
  return {
    won: record.won + (won ? 1 : 0),
    lost: record.lost + (won ? 0 : 1),
    streak,
    bestStreak: Math.max(record.bestStreak, streak),
    friends: record.friends + (won && friend ? 1 : 0),
  };
}
