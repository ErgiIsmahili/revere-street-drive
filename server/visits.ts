/**
 * Keeps one visitor from using up the day's free requests for everybody, and from trying PINs on many players. It
 * only counts in memory, for a few minutes, and writes down nobody's address. Cloudflare may run a few copies of the
 * server, each with its own count, so this is a rough limit.
 */

/** How long is counted (s). */
export const WINDOW = 600;
/** The most from one address in that time. A school class on one Wi-Fi stays below, and so do six friends whose connection keeps breaking. */
const MOST = { room: 300, newRoom: 20, ask: 900, try: 60, newPlayer: 60 };
const MOST_KNOWN = 5000;

export type Visit = keyof typeof MOST;

const visits = new Map<string, { since: number; count: Record<Visit, number> }>();

/** Whether this visitor may do that. `now` is in seconds. */
export function welcome(address: string, visit: Visit, now: number): boolean {
  let visitor = visits.get(address);
  if (!visitor || now - visitor.since > WINDOW) {
    if (visits.size >= MOST_KNOWN) visits.clear();
    visitor = { since: now, count: { room: 0, newRoom: 0, ask: 0, try: 0, newPlayer: 0 } };
    visits.set(address, visitor);
  }
  const { count } = visitor;
  if (visit === 'newRoom') count.room++;
  return ++count[visit] <= MOST[visit] && count.room <= MOST.room;
}
