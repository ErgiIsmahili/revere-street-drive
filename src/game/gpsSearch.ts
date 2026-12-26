import { REVERE_CITY, REVERE_LANDMARKS, RevereCityData } from '../data/revereCity';
import type { GpsPlace } from './gpsGuide';
import { LOCAL_NAMES, shortStreetName } from './gpsGuide';
import { stopPlace } from './gpsMap';
import { joinStreets } from './streetNetwork';

/**
 * Finds places by what people type: stops, shops and other named buildings, streets, and corners such as
 * "broadway and revere". Plain logic, checked by `npm run verify:gps`.
 */

export type FoundKind = 'stop' | 'place' | 'street' | 'corner';

export interface FoundPlace extends GpsPlace {
  kind: FoundKind;
  /** "Pizza", "Gas station", "Street"... */
  what: string;
  /** Straight-line meters from the car. */
  away: number;
}

interface Entry {
  name: string;
  /** What is searched: the name, cleaned up, and other words that should find it. */
  words: string[];
  /** The words of the name alone; these count for more. */
  own: number;
  kind: FoundKind;
  what: string;
  /** The kind of place, cleaned up like the words; empty when `what` is only the part of town. */
  isA: string;
  x: number;
  z: number;
}

/** What each kind of building is called, and other words people use for it. */
const KINDS: Record<string, [string, string]> = {
  fuel: ['Gas station', 'gas station fuel petrol'],
  cafe: ['Café', 'coffee cafe'],
  fast_food: ['Fast food', 'food burger eat'],
  restaurant: ['Restaurant', 'food eat dinner'],
  supermarket: ['Supermarket', 'groceries grocery food store'],
  pharmacy: ['Pharmacy', 'drugstore medicine'],
  bank: ['Bank', 'atm money'],
  hotel: ['Hotel', 'motel stay'],
  school: ['School', 'school'],
  church: ['Church', 'church'],
  fire: ['Fire station', 'fire station firehouse'],
  police: ['Police', 'police station cops'],
  retail: ['Store', 'shop store'],
  station: ['T station', 'mbta t station blue line train subway'],
  court: ['Basketball court', 'basketball court hoops'],
};
/** Words in a name that say more about a place than its kind does. */
const ALSO: [RegExp, string, string][] = [
  [/\(former\)/i, 'Historic building', 'historic landmark'],
  [/pizza|pizzeria/i, 'Pizza', 'pizza food'],
  [/dunkin/i, 'Coffee', 'coffee donuts dunkin'],
  [/starbucks/i, 'Coffee', 'coffee'],
  [/roast beef/i, 'Roast beef', 'food seafood beach'],
  [/liquor|wines|spirits|package/i, 'Liquor store', 'packie liquor beer wine'],
  [/bakery|pastry/i, 'Bakery', 'bakery bread pastry'],
  [/nail|barber|salon/i, 'Salon', 'haircut barber nails'],
  [/skating|arena/i, 'Rink', 'hockey ice skating rink'],
  [/tennis/i, 'Tennis courts', 'tennis'],
  [/courts?\b(?!.*tennis)/i, 'Basketball courts', 'basketball hoops court'],
  [/library/i, 'Library', 'books'],
  [/pharmacy|\bcvs\b|walgreens/i, 'Pharmacy', 'drugstore medicine'],
  [/\bbank\b|credit union|rockland trust/i, 'Bank', 'atm money'],
  [/dental|dentist|orthodon/i, 'Dentist', 'teeth'],
  [/funeral/i, 'Funeral home', ''],
  [/primary care|medical|health|clinic|physical therapy/i, 'Doctor', 'health clinic medical'],
  [/fitness|\bgym\b/i, 'Gym', 'workout'],
  [/espresso|coffee|\bcaf[eé]\b/i, 'Café', 'coffee'],
  [/post office/i, 'Post office', 'mail usps'],
  [/registry of motor/i, 'Registry', 'rmv dmv license'],
  [/restaurant|grill|buffet|\bdiner\b|^subway$|^ninety nine$|halal|happy garden/i, 'Restaurant', 'food eat dinner'],
  [/\bauto\b|\btires?\b|collision/i, 'Auto shop', 'mechanic garage car'],
  [/convenient|convenience|food mart|7-eleven/i, 'Convenience store', 'store corner'],
  [/stadium/i, 'Stadium', 'football track'],
];
/** Numbered routes, by the streets they run along. */
const ROUTES: Record<string, string> = {
  'Northeast Expressway': 'route 1', 'Samuel R. Cutler Highway': 'route 1',
  'Lee Burbank Highway': 'route 1a', 'William F. McClellan Highway': 'route 1a', 'Veterans of Foreign Wars Parkway': 'route 1a', 'North Shore Road': 'route 1a',
  'Revere Beach Parkway': 'route 16', 'Squire Road': 'route 60', 'American Legion Highway': 'route 60', 'Salem Turnpike': 'route 107',
};
const SHORT_WORDS: Record<string, string> = {
  street: 'st', avenue: 'ave', boulevard: 'blvd', parkway: 'pkwy', highway: 'hwy', road: 'rd', drive: 'dr', saint: 'st',
  court: 'ct', square: 'sq', place: 'pl', terrace: 'ter', lane: 'ln', extension: 'ext', mount: 'mt', expressway: 'expy',
  turnpike: 'tpke', rt: 'route', rte: 'route',
};
const STREET_WORDS = new Set(['st', 'ave', 'blvd', 'pkwy', 'hwy', 'rd', 'dr', 'ct', 'sq', 'pl', 'ter', 'ln', 'ext', 'expy', 'tpke']);

/** "St. Anthony's" and "saint anthonys" are the same thing. */
export function searchWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && w !== 'and' && w !== 'the')
    .map((w) => SHORT_WORDS[w] ?? w);
}

/** Whether two words are the same but for one letter wrong, missing, extra, or swapped with the next. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const rest = (s: string, from: number) => s.slice(from);
  return (
    rest(a, i + 1) === rest(b, i + 1) ||
    rest(a, i + 1) === rest(b, i) ||
    rest(a, i) === rest(b, i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, i + 2) === rest(b, i + 2))
  );
}

/** What a place scores when its kind is what was typed. */
const KIND_ITSELF = 15.5;

/** How well a place fits what was typed; 0 = not at all. Every word typed has to be found. `spelling` allows a wrong letter. */
function fit(entry: Entry, typed: string[], spelling = true): number {
  // A kind of place: they are all as good, so the nearest comes first. "library" is the library before it is Library Street.
  if (entry.isA === typed.join(' ')) return KIND_ITSELF;
  let score = 0;
  for (let t = 0; t < typed.length; t++) {
    const w = typed[t];
    let best = 0;
    for (let i = 0; i < entry.words.length; i++) {
      const e = entry.words[i];
      const own = i < entry.own;
      let s = 0;
      if (e === w) s = 10;
      else if (e.startsWith(w)) s = t === typed.length - 1 ? 8 : 6; // the last word is still being typed
      else if (spelling && w.length >= 4 && nearly(w, e.length > w.length + 1 ? e.slice(0, w.length) : e)) s = 5;
      else if (w.length >= 4 && e.includes(w)) s = 3;
      if (!s) continue;
      if (!own) s *= 0.6;
      else if (i === t) s += 3; // the words in the same order as in the name
      best = Math.max(best, s);
    }
    if (!best) return 0;
    score += best;
  }
  // The whole name rather than part of a longer one
  const whole = typed.length === entry.own && typed.every((w, i) => w === entry.words[i]);
  return score / typed.length + (typed.length / Math.max(1, entry.own)) * 2 + (whole ? 2 : 0);
}

export class GpsSearch {
  private readonly entries: Entry[] = [];
  private readonly corners = new Map<string, { x: number; z: number }[]>();

  constructor(city: RevereCityData = REVERE_CITY) {
    const areas = new Set(REVERE_LANDMARKS.map((lm) => lm.district.split(' · ')[0]));
    const add = (name: string, kind: FoundKind, what: string, x: number, z: number, more = '') => {
      const own = searchWords(name);
      if (own.length === 0) return;
      // The same place can be a stop, a building and a point on the map
      const same =
        kind === 'place' &&
        this.entries.some((e) => {
          const away = Math.hypot(e.x - x, e.z - z);
          const theirs = e.words.slice(0, e.own);
          if (e.kind === 'street' || away > 160) return false;
          if (theirs.join(' ') === own.join(' ')) return true;
          return away < 90 && (own.every((w) => theirs.includes(w)) || theirs.every((w) => own.includes(w)));
        });
      if (same) return;
      const type = kind === 'street' || areas.has(what) || what === 'Place' || what === 'Area' ? [] : searchWords(what);
      this.entries.push({ name, words: [...own, ...type, ...searchWords(more)], own: own.length, kind, what, isA: type.join(' '), x, z });
    };
    const describe = (name: string, kind: string | undefined): [string, string] => {
      const [what, more] = KINDS[kind ?? ''] ?? ['', ''];
      const also = ALSO.find(([has]) => has.test(name));
      return also ? [also[1], `${also[2]} ${more}`] : [what || 'Place', more];
    };

    for (const lm of REVERE_LANDMARKS) {
      const { name, x, z } = stopPlace(lm);
      const [what, more] = describe(lm.name, lm.name.includes('🚇') ? 'station' : lm.name.includes('🏀') ? 'court' : undefined);
      const area = lm.district.split(' · ')[0];
      add(name, 'stop', what !== 'Place' ? what : area === name ? 'Area' : area, x, z, `${lm.name} ${more}`);
    }
    for (const b of city.buildings) {
      if (b.n) {
        let [x, z] = [0, 0];
        for (const p of b.p) [x, z] = [x + p[0] / b.p.length, z + p[1] / b.p.length];
        add(b.n, 'place', ...this.reorder(describe(b.n, b.bk), x, z));
      }
      for (const t of b.tn ?? []) add(t.n, 'place', ...this.reorder(describe(t.n, 'retail'), t.x, t.z));
    }
    for (const p of city.pois) add(p.name, 'place', ...this.reorder(describe(p.name, p.kind), p.x, p.z));

    // A street is found in the middle of its longest part
    const longest = new Map<string, { length: number; x: number; z: number }>();
    const at = new Map<string, Set<string>>();
    const spots = new Map<string, [number, number]>();
    for (const r of joinStreets(city.roads)) {
      if (!r.n) continue;
      let length = 0;
      for (let i = 1; i < r.p.length; i++) length += Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]);
      if (length > (longest.get(r.n)?.length ?? 0)) {
        let left = length / 2;
        let i = 1;
        const step = () => Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]);
        while (i < r.p.length - 1 && left > step()) left -= step(), i++;
        const f = Math.min(1, left / (step() || 1));
        longest.set(r.n, { length, x: r.p[i - 1][0] + (r.p[i][0] - r.p[i - 1][0]) * f, z: r.p[i - 1][1] + (r.p[i][1] - r.p[i - 1][1]) * f });
      }
      for (const p of r.p) {
        const k = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
        const names = at.get(k);
        if (names) names.add(r.n);
        else at.set(k, new Set([r.n]));
        spots.set(k, p);
      }
    }
    for (const [name, { x, z }] of longest) {
      add(LOCAL_NAMES[name] ?? name, 'street', 'Street', x, z, `${LOCAL_NAMES[name] ? name : ''} ${shortStreetName(name)} ${ROUTES[name] ?? ''}`);
    }
    for (const [k, names] of at) {
      if (names.size < 2) continue;
      const [x, z] = spots.get(k)!;
      for (const a of names) {
        for (const b of names) {
          if (a >= b) continue;
          const key = `${a}|${b}`;
          const list = this.corners.get(key);
          if (list) list.push({ x, z });
          else this.corners.set(key, [{ x, z }]);
        }
      }
    }
  }

  private reorder([what, more]: [string, string], x: number, z: number): [string, number, number, string] {
    return [what, x, z, more];
  }

  /** Everything that can be found. */
  public all(): (GpsPlace & { kind: FoundKind })[] {
    return this.entries.map(({ name, kind, x, z }) => ({ name, kind, x, z }));
  }

  /** The best matches for what was typed, for a car at (x, z). */
  public find(text: string, x: number, z: number, most = 7): FoundPlace[] {
    const corner = this.findCorner(text, x, z);
    let typed = searchWords(text);
    // House numbers mean nothing here: "123 Broadway" is Broadway
    if (typed.length > 1 && /^\d+[a-z]?$/.test(typed[0])) typed = typed.slice(1);
    if (typed.length === 0) return corner;
    const all = (spelling: boolean) =>
      this.entries.map((e) => ({ e, away: Math.hypot(e.x - x, e.z - z), score: fit(e, typed, spelling) })).filter((f) => f.score > 0);
    // Guess at the spelling only when nothing is spelled that way
    const exact = all(false);
    const found = (exact.length > 0 ? exact : all(true))
      .map((f) => ({ ...f, score: f.score + (f.e.kind === 'stop' && f.score !== KIND_ITSELF ? 1 : 0) - Math.min(2.5, f.away / 2200) }))
      .sort((a, b) => b.score - a.score);
    // One good match makes the poor ones noise, but "coffee" is also what a café is for
    const enough = found.length > 0 ? found[0].score * (found[0].e.isA === typed.join(' ') ? 0.4 : 0.55) : 0;
    const good = found.filter((f) => f.score > enough);
    return [...corner, ...good.map(({ e, away }) => ({ name: e.kind === 'street' ? shortStreetName(e.name) : e.name, kind: e.kind, what: e.what, x: e.x, z: e.z, away }))].slice(0, most);
  }

  /** "broadway and revere", "shirley & ocean", "squire rd at broadway" */
  private findCorner(text: string, x: number, z: number): FoundPlace[] {
    const parts = text.split(/\s*(?:&|\/|\+|\band\b|\bat\b)\s*/i).filter((p) => p.trim());
    if (parts.length !== 2) return [];
    const streets = (part: string) => {
      const typed = searchWords(part).filter((w) => !/^\d+$/.test(w));
      if (typed.length === 0) return [];
      return this.entries
        .filter((e) => e.kind === 'street')
        .map((e) => ({ name: e.name, score: fit(e, typed) - (typed.every((w) => STREET_WORDS.has(w)) ? 9 : 0) }))
        .filter((s) => s.score > 4)
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);
    };
    let best: FoundPlace | null = null;
    let least = -Infinity;
    for (const a of streets(parts[0])) {
      for (const b of streets(parts[1])) {
        const spots = this.corners.get(a.name < b.name ? `${a.name}|${b.name}` : `${b.name}|${a.name}`);
        if (!spots || a.score + b.score <= least) continue;
        const near = spots.reduce((p, q) => (Math.hypot(p.x - x, p.z - z) <= Math.hypot(q.x - x, q.z - z) ? p : q));
        least = a.score + b.score;
        best = { name: `${shortStreetName(a.name)} & ${shortStreetName(b.name)}`, kind: 'corner', what: 'Corner', x: near.x, z: near.z, away: Math.hypot(near.x - x, near.z - z) };
      }
    }
    return best ? [best] : [];
  }
}
