/**
 * Keeps one visitor from using up the day's free requests for everybody. It only counts in memory, for a few
 * minutes, and writes down nobody's address. Cloudflare may run a few copies of the server, each with its own
 * count, so this is a rough limit.
 */
const MINUTES = 10;
/** Six friends on one Wi-Fi whose connection keeps breaking stay well below this. */
const MOST_VISITS = 300;
const MOST_ROOMS = 20;
const MOST_KNOWN = 5000;

const visits = new Map<string, { since: number; came: number; made: number }>();

/** Whether this visitor may connect. `makes`: to open a new room. `now` is in seconds. */
export function welcome(address: string, makes: boolean, now: number): boolean {
  let visitor = visits.get(address);
  if (!visitor || now - visitor.since > MINUTES * 60) {
    if (visits.size >= MOST_KNOWN) visits.clear();
    visitor = { since: now, came: 0, made: 0 };
    visits.set(address, visitor);
  }
  visitor.came++;
  if (makes) visitor.made++;
  return visitor.came <= MOST_VISITS && visitor.made <= MOST_ROOMS;
}
