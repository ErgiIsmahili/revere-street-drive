/**
 * Keeps one visitor from using up the day's free requests for everybody, and from trying PINs on many players. It
 * only counts in memory, for a few minutes, and writes down nobody's address. Cloudflare may run a few copies of the
 * server, each with its own count, so this is a rough limit.
 */

/** How long is counted (s). */
export const WINDOW = 600;
/** The most from one address in that time. A school class on one Wi-Fi stays below, and so do six friends whose connection keeps breaking. */
const MOST = { room: 300, newRoom: 15, ask: 900, try: 60, newPlayer: 20 };
const MOST_KNOWN = 5000;
/** The most PIN attempts from one address against one specific player name in a window. */
const MOST_TARGET_TRIES = 12;
const MOST_TARGET_KNOWN = 10_000;

export type Visit = keyof typeof MOST;

const visits = new Map<string, { since: number; count: Record<Visit, number> }>();
const targetTries = new Map<string, { since: number; count: number }>();

/** Removes expired entries first, then low-activity entries, then oldest if still full (never flushes all active limits). */
function makeSpace<V extends { since: number }>(map: Map<string, V>, limit: number, now: number, weight: (v: V) => number): void {
  if (map.size < limit) return;
  for (const [key, entry] of map) {
    if (now - entry.since > WINDOW) map.delete(key);
  }
  if (map.size >= limit) {
    for (const [key, entry] of map) {
      if (weight(entry) <= 2) {
        map.delete(key);
        if (map.size < limit) return;
      }
    }
  }
  while (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

const totalCount = ({ count }: { count: Record<Visit, number> }): number =>
  count.room + count.newRoom + count.ask + count.try + count.newPlayer;

/** Whether this visitor may do that. `now` is in seconds. */
export function welcome(address: string, visit: Visit, now: number): boolean {
  let visitor = visits.get(address);
  if (!visitor || now - visitor.since > WINDOW) {
    if (visitor) visits.delete(address);
    makeSpace(visits, MOST_KNOWN, now, totalCount);
    visitor = { since: now, count: { room: 0, newRoom: 0, ask: 0, try: 0, newPlayer: 0 } };
    visits.set(address, visitor);
  }
  const { count } = visitor;
  if (visit === 'newRoom') count.room++;
  return ++count[visit] <= MOST[visit] && count.room <= MOST.room;
}

/** Whether this visitor may try a PIN on this specific player name again in the current window. */
export function welcomeTarget(address: string, target: string, now: number): boolean {
  const key = `${address}\0${target}`;
  let entry = targetTries.get(key);
  if (!entry || now - entry.since > WINDOW) {
    if (entry) targetTries.delete(key);
    makeSpace(targetTries, MOST_TARGET_KNOWN, now, (e) => e.count);
    entry = { since: now, count: 0 };
    targetTries.set(key, entry);
  }
  return ++entry.count <= MOST_TARGET_TRIES;
}
