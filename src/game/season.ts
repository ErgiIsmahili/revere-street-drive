/**
 * The season in Revere: what the calendar says, or the one the player picked. Trees, snow, what people wear and what stands on
 * the beach all ask here, so that they never disagree.
 */
import { readChoice, saveChoice } from './savedChoice';

export const SEASONS = ['spring', 'summer', 'fall', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

const KEY = 'revere_season';
const isSeason = (s: string | null): s is Season => SEASONS.includes(s as Season);
const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric' });

/** By what the trees in Revere look like: green from May, turning in October, bare from the middle of November to the middle of April. */
export function seasonOn(date = new Date()): Season {
  const part = Object.fromEntries(day.formatToParts(date).map((p) => [p.type, Number(p.value)]));
  const at = part.month * 100 + part.day;
  if (at < 415 || at >= 1115) return 'winter';
  return at < 601 ? 'spring' : at < 1001 ? 'summer' : 'fall';
}

/** `?season=winter` in the address, for tests and pictures. Tests get the summer otherwise, whatever day they run on. */
const address = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const asked = address.get('season') ?? (address.has('bench') ? 'summer' : null);
let picked: Season | null = isSeason(asked) ? asked : isSeason(readChoice(KEY)) ? (readChoice(KEY) as Season) : null;
const ears = new Set<(season: Season) => void>();

/** Stays the one from when the page was opened: past midnight, people in winter coats would walk under trees that are still red. */
const byCalendar = seasonOn();
export const season = (): Season => picked ?? byCalendar;
/** The season the player picked, or null when it follows the calendar. */
export const pickedSeason = (): Season | null => picked;

/** Another season from now on, or the one on the calendar with null. */
export function pickSeason(to: Season | null, remember = true): void {
  const before = season();
  picked = to;
  if (remember) saveChoice(KEY, to ?? 'auto');
  if (season() !== before) for (const hear of ears) hear(season());
}

/** Calls back whenever the season changes while the game runs. What is built once can read `season()` instead. */
export function onSeason(hear: (season: Season) => void): void {
  ears.add(hear);
}

/** Shows something only in some seasons, such as flowers and beach umbrellas. */
export function inSeason(thing: { visible: boolean }, seasons: readonly Season[]): void {
  const show = (): void => {
    thing.visible = seasons.includes(season());
  };
  show();
  onSeason(show);
}
