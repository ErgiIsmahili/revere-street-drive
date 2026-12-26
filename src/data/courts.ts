/** Revere's basketball and tennis courts: where they are. What they look like is in src/game/parksAndCourts.ts. */
export interface BasketballCourtDef {
  id: string;
  name: string;
  neighborhood: string;
  x: number;
  z: number;
  /** Full court length (meters, baseline to baseline) */
  length: number;
  /** Full court width (meters, sideline to sideline) */
  width: number;
  /** Orientation angle (radians) of the court length axis in world XZ: dir = (cos(angle), sin(angle)) */
  angle: number;
  surfaceColor: string;
  keyColor: string;
  apronColor: string;
  /** Which long side the two benches stand on, seen from the middle along +length: 1 is to the right. */
  benches?: 1 | -1;
  /** The same for the two light poles. */
  lights?: 1 | -1;
}

/**
 * The 12 real public outdoor basketball courts in Revere, MA — verified directly against
 * OpenStreetMap leisure=pitch polygons and MassGIS 2023 aerial orthophotos. A 13th, in Consiglia Della Russo
 * Park, stood on the outline of that park's playground; the map has no court there, see playgrounds.json.
 */
export const REVERE_BASKETBALL_COURTS: BasketballCourtDef[] = [
  {
    id: 'hill-park-east',
    name: 'Hill Park Courts · East',
    neighborhood: 'Harry Della Russo · Hill Park',
    // The two courts lie in the middle of the level ground there, which the height map shows to the meter
    x: -1693.86,
    z: 826.93,
    length: 27.4,
    width: 15.3,
    angle: (111.1 * Math.PI) / 180,
    surfaceColor: '#4a6274',
    keyColor: '#3a5060',
    apronColor: '#47684b',
    // The other court begins right where this one ends, so nothing can stand between them
    benches: -1,
    lights: -1,
  },
  {
    id: 'hill-park-west',
    name: 'Hill Park Courts · West',
    neighborhood: 'Harry Della Russo · Hill Park',
    x: -1710.76,
    z: 820.43,
    length: 27.4,
    width: 15.3,
    angle: (111.0 * Math.PI) / 180,
    surfaceColor: '#4a6274',
    keyColor: '#3a5060',
    apronColor: '#47684b',
    benches: 1,
    lights: 1,
  },
  {
    id: 'fredericks-park',
    name: 'Fredericks Park Court',
    neighborhood: 'Beachmont · Everard St',
    x: 323.9,
    z: 2733.9,
    length: 28.5,
    width: 15.8,
    angle: (132.8 * Math.PI) / 180,
    surfaceColor: '#2f5a87',
    keyColor: '#a63932',
    apronColor: '#8d3e37',
  },
  {
    id: 'harmon-park',
    name: 'Oak Island · Harmon Park Court',
    neighborhood: 'Oak Island · Dashwood St',
    x: 893.6,
    z: -591.1,
    length: 28.0,
    width: 15.8,
    angle: (-58.3 * Math.PI) / 180,
    surfaceColor: '#2c6854',
    keyColor: '#2a5680',
    apronColor: '#455159',
  },
  {
    id: 'louis-pasteur-park',
    name: 'Louis Pasteur Park Court',
    neighborhood: 'Beachmont · George Ave',
    x: 686.8,
    z: 2317.5,
    length: 26.2,
    width: 15.2,
    angle: (-161.4 * Math.PI) / 180,
    surfaceColor: '#355c7d',
    keyColor: '#9b3c32',
    apronColor: '#4a525a',
    // Right behind the other side is the street
    benches: -1,
  },
  {
    id: 'gibson-park',
    name: 'Gibson Park Waterfront Court',
    neighborhood: 'Point of Pines · Hayes Ave',
    x: 2107.4,
    z: -2433.7,
    length: 26.0,
    width: 15.2,
    angle: (-2.6 * Math.PI) / 180,
    surfaceColor: '#2d6282',
    keyColor: '#2c6b4d',
    apronColor: '#4b5961',
  },
  {
    id: 'whelan-sba-park',
    name: 'Whelan / SBA School Court',
    neighborhood: 'West Revere · Newhall St',
    x: -1981.0,
    z: 41.8,
    length: 28.2,
    width: 15.8,
    angle: (26.8 * Math.PI) / 180,
    surfaceColor: '#2b5582',
    keyColor: '#1f3a5c',
    apronColor: '#4d535c',
  },
  {
    id: 'garfield-community',
    name: 'Garfield Ave Park Court',
    neighborhood: 'Beachmont · Garfield Ave',
    x: -245.0,
    z: 2049.0,
    length: 28.1,
    width: 15.8,
    angle: (-143.4 * Math.PI) / 180,
    surfaceColor: '#315285',
    keyColor: '#9b3a34',
    apronColor: '#474c58',
  },
  {
    id: 'garfield-school',
    name: 'Garfield School Yard Court',
    neighborhood: 'Beachmont · Garfield Ave',
    x: 162.5,
    z: 1855.4,
    length: 26.0,
    width: 15.2,
    angle: (84.7 * Math.PI) / 180,
    surfaceColor: '#305d7c',
    keyColor: '#2f6a4f',
    apronColor: '#555c63',
  },
  {
    id: 'central-broadway',
    name: 'Central Revere Park Court',
    neighborhood: 'Broadway · Central Revere',
    x: -1267.1,
    z: 280.6,
    length: 26.8,
    width: 15.2,
    angle: (-71.7 * Math.PI) / 180,
    surfaceColor: '#2d5885',
    keyColor: '#8d3c34',
    apronColor: '#4c545c',
  },
  {
    id: 'lincoln-park',
    name: 'Lincoln / West Revere Court',
    neighborhood: 'West Revere · Tuckerman St',
    x: -1660.3,
    z: 455.9,
    length: 26.8,
    width: 15.8,
    angle: (-74.2 * Math.PI) / 180,
    surfaceColor: '#2f684e',
    keyColor: '#963b32',
    apronColor: '#535a5e',
  },
  {
    id: 'north-revere-court',
    name: 'North Revere Park Court',
    neighborhood: 'North Revere · Salem St',
    x: -958.7,
    z: -762.4,
    length: 27.1,
    width: 15.2,
    angle: (134.4 * Math.PI) / 180,
    surfaceColor: '#2e5d84',
    keyColor: '#385168',
    apronColor: '#4f575d',
  },
];

export interface TennisCourtDef {
  id: string;
  name: string;
  neighborhood: string;
  x: number;
  z: number;
  length: number;
  width: number;
  angle: number;
  surfaceColor: string;
  apronColor: string;
  /** Optional paired court slab overrides so adjacent courts sit flush without Z-fighting */
  slabLength?: number;
  slabWidth?: number;
}

// Colors as in the aerial photo
const RED_AND_GREEN = { surfaceColor: '#6d8f7a', apronColor: '#a35a4e' };
const BLUE_AND_GREEN = { surfaceColor: '#486c86', apronColor: '#43694a' };
const ALL_GREEN = { surfaceColor: '#5b8573', apronColor: '#4a7560' };

// Exact ITF regulation doubles tennis court dimensions: 23.77m × 10.97m. The paving of two that lie side by side meets
export const REVERE_TENNIS_COURTS: TennisCourtDef[] = [
  // Gibson Park's 4 real waterfront tennis courts
  { id: 'gibson-tennis-1', name: 'Gibson Park Tennis · Court 1', neighborhood: 'Point of Pines · Gibson Park', x: 2103.3, z: -2405.6, length: 23.77, width: 10.97, angle: (88.1 * Math.PI) / 180, slabWidth: 14.84, ...RED_AND_GREEN },
  { id: 'gibson-tennis-2', name: 'Gibson Park Tennis · Court 2', neighborhood: 'Point of Pines · Gibson Park', x: 2118.0, z: -2406.1, length: 23.77, width: 10.97, angle: (87.8 * Math.PI) / 180, slabWidth: 14.84, ...RED_AND_GREEN },
  { id: 'gibson-tennis-3', name: 'Gibson Park Tennis · Court 3', neighborhood: 'Point of Pines · Gibson Park', x: 2114.5, z: -2359.2, length: 23.77, width: 10.97, angle: (91.9 * Math.PI) / 180, slabWidth: 18.34, ...RED_AND_GREEN },
  { id: 'gibson-tennis-4', name: 'Gibson Park Tennis · Court 4', neighborhood: 'Point of Pines · Gibson Park', x: 2132.7, z: -2358.4, length: 23.77, width: 10.97, angle: (92.2 * Math.PI) / 180, slabWidth: 18.34, ...RED_AND_GREEN },
  // Hill Park's 2 real lighted tennis courts right beside the basketball courts (14.6m center spacing)
  { id: 'hill-park-tennis-1', name: 'Hill Park Tennis · North', neighborhood: 'Harry Della Russo · Hill Park', x: -1664.0, z: 828.9, length: 23.77, width: 10.97, angle: (20.8 * Math.PI) / 180, slabLength: 31.6, slabWidth: 14.62, ...BLUE_AND_GREEN },
  { id: 'hill-park-tennis-2', name: 'Hill Park Tennis · South', neighborhood: 'Harry Della Russo · Hill Park', x: -1668.8, z: 842.7, length: 23.77, width: 10.97, angle: (20.8 * Math.PI) / 180, slabLength: 31.6, slabWidth: 14.62, ...BLUE_AND_GREEN },
  // North Revere's 2 tennis courts
  { id: 'north-revere-tennis-1', name: 'North Revere Tennis · West', neighborhood: 'North Revere · Curtis Park', x: -2169.6, z: -2323.5, length: 23.77, width: 10.97, angle: (127.2 * Math.PI) / 180, slabWidth: 14.74, ...ALL_GREEN },
  { id: 'north-revere-tennis-2', name: 'North Revere Tennis · East', neighborhood: 'North Revere · Curtis Park', x: -2157.8, z: -2314.8, length: 23.77, width: 10.97, angle: (127.0 * Math.PI) / 180, slabWidth: 14.74, ...ALL_GREEN },
];

type Pt = [number, number];

/** How far the paving of a basketball court goes beyond its lines, at both ends and at both sides together (m). */
export const APRON = { length: 4.4, width: 2.6 };

/** The paving of a court with everything around its lines: length and width (m). */
export const slabOf = (c: BasketballCourtDef | TennisCourtDef): [length: number, width: number] =>
  'keyColor' in c ? [c.length + APRON.length, c.width + APRON.width] : [c.slabLength ?? 31.6, c.slabWidth ?? 15.8];

/**
 * The stretches of the line from `a` to `b` that run over the paving of a court, as distances from `a` (m). Curbs and
 * the like on the map stop there.
 */
export function acrossCourts([ax, az]: Pt, [bx, bz]: Pt, around = 0.2): [from: number, to: number][] {
  const far = Math.hypot(bx - ax, bz - az);
  const stretches: [number, number][] = [];
  for (const c of [...REVERE_BASKETBALL_COURTS, ...REVERE_TENNIS_COURTS]) {
    const [cos, sin] = [Math.cos(c.angle), Math.sin(c.angle)];
    const [length, width] = slabOf(c);
    let [from, to] = [0, far];
    // Where the line is between the two long sides, and between the two ends
    for (const [half, ux, uz] of [[length / 2 + around, cos, sin], [width / 2 + around, -sin, cos]]) {
      const start = (ax - c.x) * ux + (az - c.z) * uz;
      const step = ((bx - ax) * ux + (bz - az) * uz) / far;
      if (Math.abs(step) < 1e-6) {
        if (Math.abs(start) > half) to = -1;
        continue;
      }
      const [s, t] = [(-half - start) / step, (half - start) / step];
      [from, to] = [Math.max(from, Math.min(s, t)), Math.min(to, Math.max(s, t))];
    }
    if (to > from) stretches.push([from, to]);
  }
  return stretches;
}

/** Courts of a pair lie on one level: this one, and the one next to it. */
export const tennisNeighbors = (c: TennisCourtDef): TennisCourtDef[] => REVERE_TENNIS_COURTS.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) < 20);

/** Whether a tennis court has lights and fences of its own. */
export const isLitTennis = ({ id }: TennisCourtDef): boolean => id.startsWith('hill-park-tennis');

/**
 * What stands at a basketball court, from its middle: meters along its length, and across to its right. `side` is the
 * long side it is on, 1 for the right one.
 */
export function courtFurniture(c: BasketballCourtDef): { hoops: Pt[]; benches: Pt[]; lights: Pt[]; benchSide: 1 | -1; lightSide: 1 | -1 } {
  const { benches: benchSide = 1, lights: lightSide = -1 } = c;
  const half = slabOf(c)[1] / 2;
  const bench = benchSide * (half + 1.05);
  const light = lightSide * (half + 0.85);
  return {
    hoops: [[-(c.length / 2 + 0.78), 0], [c.length / 2 + 0.78, 0]],
    benches: [[-4.2, bench], [4.2, bench]],
    lights: [[-c.length * 0.35, light], [c.length * 0.35, light]],
    benchSide,
    lightSide,
  };
}

/** The light poles of the tennis courts at Hill Park, on the side away from the other court. */
export function tennisLights(c: TennisCourtDef): Pt[] {
  const [length, width] = slabOf(c);
  const across = (c.id === 'hill-park-tennis-1' ? -1 : 1) * (width / 2 - 0.35);
  return [-length * 0.36, 0, length * 0.36].map((along) => [along, across]);
}

/** Everything solid at a court, as lines from end to end: see `courtSolids`. */
export function solidsOf(c: BasketballCourtDef | TennisCourtDef): [Pt, Pt][] {
  const [cos, sin] = [Math.cos(c.angle), Math.sin(c.angle)];
  const at = ([along, across]: Pt): Pt => [c.x + along * cos - across * sin, c.z + along * sin + across * cos];
  const [length, width] = slabOf(c);
  const behind = (out: number, half: number): [Pt, Pt][] => [-out, out].map((end) => [[end, -half], [end, half]]);
  const lines: [Pt, Pt][] = [];
  if ('keyColor' in c) {
    const { hoops, benches, lights } = courtFurniture(c);
    lines.push(...behind(length / 2 + 0.35, width * 0.44));
    for (const [u, v] of hoops) lines.push([[u, v - 0.12], [u, v + 0.12]]);
    for (const [u, v] of benches) lines.push([[u - 0.95, v], [u + 0.95, v]]);
    for (const [u, v] of lights) lines.push([[u - 0.08, v], [u + 0.08, v]]);
  } else {
    lines.push([[0, -(c.width + 0.6) / 2], [0, (c.width + 0.6) / 2]]);
    if (isLitTennis(c)) {
      lines.push(...behind(length / 2 - 0.15, width / 2 - 0.2));
      for (const [u, v] of tennisLights(c)) lines.push([[u - 0.08, v], [u + 0.08, v]]);
    }
  }
  return lines.map(([a, b]) => [at(a), at(b)]);
}

/**
 * Everything solid at the courts: the tall fences that stop the ball behind the baselines, hoops, light poles, benches and
 * tennis nets. They are drawn with the courts, and are not on the map: whoever looks for a way past a court has to know
 * about them.
 */
export const courtSolids = (): [Pt, Pt][] => [...REVERE_BASKETBALL_COURTS, ...REVERE_TENNIS_COURTS].flatMap(solidsOf);

/**
 * Returns true if (x, z) is on or immediately bordering any of Revere's 12 playable basketball courts
 * (used to prevent legacy closed OSM fence cages from blocking pedestrian walk-on access!).
 */
export function isNearBasketballCourt(x: number, z: number, pad = 5.5): boolean {
  for (const c of REVERE_BASKETBALL_COURTS) {
    const dx = x - c.x;
    const dz = z - c.z;
    const ca = Math.cos(-c.angle);
    const sa = Math.sin(-c.angle);
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    if (Math.abs(lx) < c.length * 0.5 + pad + 2.5 && Math.abs(lz) < c.width * 0.5 + pad + 2.0) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if (x, z) is on or immediately bordering any of Revere's 8 playable tennis courts.
 */
export function isNearTennisCourt(x: number, z: number, pad = 4.5): boolean {
  for (const t of REVERE_TENNIS_COURTS) {
    const dx = x - t.x;
    const dz = z - t.z;
    const ca = Math.cos(-t.angle);
    const sa = Math.sin(-t.angle);
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    const hl = (t.slabLength ?? 31.6) * 0.5;
    const hw = (t.slabWidth ?? 15.8) * 0.5;
    if (Math.abs(lx) < hl + pad && Math.abs(lz) < hw + pad) {
      return true;
    }
  }
  return false;
}

/**
 * Where the GPS leads for each court: on the street or in a parking lot, with an open way on foot from there to the spot
 * where players call next. The street nearest to a court can be a highway ramp, or a dead end behind the fence.
 * `npm run verify:gps` goes from each of these to its court on foot.
 */
export const COURT_STOPS: Record<string, readonly [x: number, z: number]> = {
  'hill-park-east': [-1685, 803],
  'hill-park-west': [-1737.6, 809.3],
  'fredericks-park': [356.6, 2700.5],
  'harmon-park': [913.6, -580.6],
  'louis-pasteur-park': [678.8, 2300.4],
  // The lot at the end of Gibson Way runs along the fence of the ramp, up to the courts
  'gibson-park': [2114.8, -2450],
  'whelan-sba-park': [-1999.6, 66.6],
  'garfield-community': [-230.1, 2035.8],
  'garfield-school': [145.2, 1856.1],
  // In the schoolyard, which is fenced off from Fenley Street
  'central-broadway': [-1258.5, 252],
  'lincoln-park': [-1615.1, 463.3],
  'north-revere-court': [-954.3, -782.8],
  'gibson-tennis-1': [2136.4, -2410.4],
  'gibson-tennis-2': [2136.4, -2410.4],
  'gibson-tennis-3': [2141.2, -2399.6],
  'gibson-tennis-4': [2141.2, -2399.6],
  'hill-park-tennis-1': [-1658.6, 813],
  'hill-park-tennis-2': [-1637.9, 820.7],
  'north-revere-tennis-1': [-2153.9, -2351.4],
  'north-revere-tennis-2': [-2140.3, -2300],
};
