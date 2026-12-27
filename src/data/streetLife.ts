import type { Season } from '../game/season';
import playgroundFile from './playgrounds.json';
import { SCHOOL_SITES } from './schoolSites';

/**
 * Where in Revere people are on the street, and when: estimates by what is there, not counts. No three.js, so that the
 * checks can load it.
 */

/** People on 100 meters of one sidewalk at noon in fair weather. */
const STREETS: Record<string, number> = {
  Broadway: 13,
  'Shirley Avenue': 15,
  'Beach Street': 6,
  'Revere Beach Boulevard': 13,
  'Revere Street': 4,
  'Ocean Avenue': 2.2,
  'Winthrop Avenue': 1.3,
  'Squire Road': 0.7,
  'Bennington Street': 0.8,
  'North Shore Road': 0.7,
  'Revere Beach Parkway': 0.3,
  'Park Avenue': 0.7,
  'Pleasant Street': 0.8,
  'Winthrop Parkway': 0.7,
  'Everard Street': 0.6,
};
const OTHERS = [0.5, 0.7, 0.38];

export function busyStreet(name: string | undefined, type: number): number {
  return STREETS[name ?? ''] ?? OTHERS[Math.min(2, type)];
}

type When = 'day' | 'late' | 'commute' | 'school';
interface Hub {
  x: number;
  z: number;
  /** Meters around it in which there are more people, and how many more on 100 meters of a main street's sidewalk right there. */
  reach: number;
  more: number;
  when: When;
}

/** The middle of an outline. */
const middle = (outline: number[][]): [number, number] => [0, 1].map((k) => outline.reduce((sum, p) => sum + p[k], 0) / outline.length) as [number, number];

const HUBS: Hub[] = [
  { x: -1490, z: 1300, reach: 170, more: 5, when: 'day' }, // Broadway by City Hall
  { x: -1130, z: 480, reach: 160, more: 2.5, when: 'day' }, // Broadway by Revere Street
  { x: -60, z: 1275, reach: 220, more: 3, when: 'late' }, // Shirley Avenue
  { x: 926, z: -445, reach: 90, more: 5, when: 'late' }, // Kelly's
  { x: 860, z: -326, reach: 60, more: 1.5, when: 'late' }, // Bianchi's
  { x: 468, z: 690, reach: 120, more: 2.4, when: 'late' }, // the clock and the bridge to Wonderland
  { x: 285, z: 700, reach: 130, more: 2.6, when: 'commute' }, // Wonderland
  { x: 233, z: 1290, reach: 110, more: 2.8, when: 'commute' }, // Revere Beach station
  { x: 220, z: 2480, reach: 110, more: 2.6, when: 'commute' }, // Beachmont
  { x: -1400, z: -970, reach: 150, more: 1.2, when: 'day' }, // Northgate
  ...Object.values(SCHOOL_SITES).filter((s) => !s.name.includes('former')).map((s): Hub => {
    const [u, v] = [s.at[0], s.at[1]];
    return { x: u, z: v, reach: 120, more: 4, when: 'school' };
  }),
];

/** Playgrounds, by their middle. */
export const PLAYGROUNDS: readonly { x: number; z: number }[] = playgroundFile.playgrounds.map((p) => {
  const [x, z] = middle(p.outline);
  return { x, z };
});

/** Reads a list of [hour, value] around the clock. */
function atHour(list: readonly (readonly [number, number])[], hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  let [a, b] = [list[list.length - 1], list[0]];
  let [from, to] = [a[0] - 24, b[0]];
  for (let i = 0; i < list.length; i++) {
    if (list[i][0] > h) break;
    a = list[i];
    b = list[(i + 1) % list.length];
    from = a[0];
    to = b[0] > a[0] ? b[0] : b[0] + 24;
  }
  return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (h - from) / (to - from)));
}
/** How many of the people of noon are out at an hour. */
const HOURS: Record<When, readonly (readonly [number, number])[]> = {
  day: [[0, 0.05], [2, 0.02], [5, 0.04], [6.5, 0.3], [8, 0.75], [10, 0.9], [12, 1], [17, 1], [19, 0.7], [21, 0.32], [23, 0.1]],
  late: [[0, 0.14], [2, 0.03], [5, 0.02], [7, 0.2], [9, 0.55], [12, 1], [18, 1.1], [20, 0.95], [22, 0.5]],
  commute: [[0, 0.12], [1.5, 0.02], [4.5, 0.06], [6.5, 0.8], [8, 1.3], [10, 0.6], [15, 0.8], [17.5, 1.4], [19.5, 0.7], [22, 0.3]],
  school: [[6.5, 0], [7.5, 1], [8.4, 0.9], [9, 0.1], [13.8, 0.12], [14.5, 1], [15.6, 0.7], [16.5, 0.1], [18, 0]],
};
/** Some go out less when it is cold, and the beach is for warm days. */
const COLD: Record<Season, { street: number; beach: number }> = {
  summer: { street: 1, beach: 1 },
  spring: { street: 0.85, beach: 0.45 },
  fall: { street: 0.85, beach: 0.4 },
  winter: { street: 0.88, beach: 0.16 },
};
const BY_THE_SEA = new Set(['Revere Beach Boulevard', 'Ocean Avenue']);

export interface Moment {
  /** 0 to 24 in Revere. */
  hour: number;
  season: Season;
  rain: boolean;
}

/** People on 100 meters of a sidewalk at a place and time. `base` is busyStreet() of its street. */
export function howBusy(base: number, name: string | undefined, x: number, z: number, { hour, season, rain }: Moment): number {
  const cold = COLD[season];
  const sea = BY_THE_SEA.has(name ?? '');
  // A side street next to them is still a side street
  const main = 0.25 + 0.75 * Math.min(1, base / 4);
  let sum = base * atHour(HOURS[sea ? 'late' : 'day'], hour) * (sea ? cold.beach : cold.street);
  for (const h of HUBS) {
    const d2 = ((x - h.x) ** 2 + (z - h.z) ** 2) / (h.reach * h.reach);
    if (d2 < 4) sum += h.more * (h.when === 'day' || h.when === 'late' ? main : 1) * Math.exp(-d2 * 1.5) * atHour(HOURS[h.when], hour) * (h.when === 'late' && sea ? Math.max(0.3, cold.beach) : cold.street);
  }
  return sum * (rain ? 0.45 : 1);
}

/** People on 100 meters of the beach itself. */
export const howBusyBeach = ({ hour, season, rain }: Moment): number =>
  ({ summer: 12, spring: 1.4, fall: 1, winter: 0.5 })[season] * atHour([[5, 0.05], [7, 0.3], [10, 0.8], [13, 1], [17, 0.8], [19.5, 0.4], [21, 0.12], [23, 0.03]], hour) * (rain ? 0.2 : 1);

/** Whether anybody would go for a run. */
export const joggersOut = ({ hour, rain }: Moment): boolean => hour > 5.6 && hour < 20.5 && !rain;

/** From 0 to 1: how many of those who usually wait, sit or stand somewhere are there. */
export function howMany(what: 'bus' | 'train' | 'bench' | 'kellys' | 'play' | 'talk', { hour, season, rain }: Moment): number {
  const warm = COLD[season];
  if (what === 'bus') return Math.min(1, atHour(HOURS.commute, hour) * 0.9);
  if (what === 'train') return Math.min(1, atHour(HOURS.commute, hour) * 0.85);
  if (what === 'bench') return rain ? 0 : atHour(HOURS.late, hour) * (season === 'winter' ? 0.12 : season === 'summer' ? 0.65 : 0.35);
  if (what === 'kellys') return atHour([[4, 0], [10, 0], [11.5, 0.7], [13, 1], [15, 0.55], [18, 1], [20.5, 0.8], [23, 0.35], [24, 0.1]], hour) * (season === 'winter' ? 0.3 : season === 'summer' ? 1 : 0.6) * (rain ? 0.5 : 1);
  if (what === 'play') return rain ? 0 : atHour([[7, 0], [9, 0.3], [11, 0.7], [15, 1], [18, 0.8], [19.5, 0.2], [20.5, 0]], hour) * (season === 'winter' ? 0.2 : warm.street);
  return atHour(HOURS.day, hour) * warm.street * (rain ? 0.2 : 1);
}

/**
 * Where people wait on the platforms of the Blue Line, from the middle of the tracks and along them (m): well back from
 * the edge, so that the way to the doors stays free, and not where stairs, benches and fare machines are.
 */
export const PLATFORMS: Record<string, { out: readonly [number, number]; along: readonly (readonly [number, number])[]; seats: readonly (readonly [number, number])[]; level?: number }> = {
  wonderland: { out: [5.5, 6.2], along: [[-30, -17], [-11, -5.5], [5.5, 11], [22, 30]], seats: [[5.9, -14.6], [5.9, -13.3], [5.9, 14.6], [-5.9, -14.4], [-5.9, 13.4], [-5.9, 14.7]] },
  'suffolk-downs': { out: [5.5, 6.2], along: [[-25, -17], [-11, -5.5], [5.5, 11]], seats: [[5.9, -14.6], [-5.9, 13.4]] },
  // The street is below this one
  beachmont: { out: [5.5, 6.8], along: [[-35, -31], [-26, -13], [14, 34]], seats: [[7.85, -29.6], [7.85, -10.4], [-7.85, -28.4], [-7.85, -9.6]], level: 99 },
  'revere-beach': { out: [5.4, 6.2], along: [[-45, -31], [-27, -22], [22, 45]], seats: [[7.6, -29.5], [7.6, -19.6], [-6.8, 19.5], [-6.8, -20.5]] },
};

/** The line in front of the order windows of Kelly's: where the first one stands, and which way it goes on. */
export const KELLYS_LINE = { x: 0, z: 0, ux: 0, uz: 0 };
{
  // The stand is turned so that its long side faces the boulevard, see buildKellys()
  const [cx, cz] = [925.8, -445.2];
  const [fx, fz] = [0.882, 0.471];
  const at = (right: number, front: number): [number, number] => [cx + fz * right + fx * front, cz - fx * right + fz * front];
  const [a, b] = [at(-2.6, 10.4), at(7, 10.4)];
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  Object.assign(KELLYS_LINE, { x: a[0], z: a[1], ux: (b[0] - a[0]) / long, uz: (b[1] - a[1]) / long });
}

/** The walk in front of the shops at Northgate, from end to end (see northgate.ts). */
export const NORTHGATE_WALK: [number, number][] = [[-1467.4, -1043], [-1339, -903.4]];
