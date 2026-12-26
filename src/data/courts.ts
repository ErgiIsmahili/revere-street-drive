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
    x: -1693.5,
    z: 826.0,
    length: 27.4,
    width: 15.3,
    angle: (111.1 * Math.PI) / 180,
    surfaceColor: '#4a6274',
    keyColor: '#3a5060',
    apronColor: '#47684b',
  },
  {
    id: 'hill-park-west',
    name: 'Hill Park Courts · West',
    neighborhood: 'Harry Della Russo · Hill Park',
    x: -1710.4,
    z: 819.5,
    length: 27.4,
    width: 15.3,
    angle: (111.0 * Math.PI) / 180,
    surfaceColor: '#4a6274',
    keyColor: '#3a5060',
    apronColor: '#47684b',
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
  /** Optional paired court slab overrides so adjacent courts sit flush without Z-fighting */
  slabLength?: number;
  slabWidth?: number;
}

// Exact ITF regulation doubles tennis court dimensions: 23.77m × 10.97m
export const REVERE_TENNIS_COURTS: TennisCourtDef[] = [
  // Gibson Park's 4 real waterfront tennis courts
  { id: 'gibson-tennis-1', name: 'Gibson Park Tennis · Court 1', neighborhood: 'Point of Pines · Gibson Park', x: 2103.3, z: -2405.6, length: 23.77, width: 10.97, angle: (88.1 * Math.PI) / 180, slabWidth: 14.5 },
  { id: 'gibson-tennis-2', name: 'Gibson Park Tennis · Court 2', neighborhood: 'Point of Pines · Gibson Park', x: 2118.0, z: -2406.1, length: 23.77, width: 10.97, angle: (87.8 * Math.PI) / 180, slabWidth: 14.5 },
  { id: 'gibson-tennis-3', name: 'Gibson Park Tennis · Court 3', neighborhood: 'Point of Pines · Gibson Park', x: 2114.5, z: -2359.2, length: 23.77, width: 10.97, angle: (91.9 * Math.PI) / 180 },
  { id: 'gibson-tennis-4', name: 'Gibson Park Tennis · Court 4', neighborhood: 'Point of Pines · Gibson Park', x: 2132.7, z: -2358.4, length: 23.77, width: 10.97, angle: (92.2 * Math.PI) / 180 },
  // Hill Park's 2 real lighted tennis courts right beside the basketball courts (14.6m center spacing)
  { id: 'hill-park-tennis-1', name: 'Hill Park Tennis · North', neighborhood: 'Harry Della Russo · Hill Park', x: -1664.0, z: 828.9, length: 23.77, width: 10.97, angle: (20.8 * Math.PI) / 180, slabLength: 31.6, slabWidth: 14.4 },
  { id: 'hill-park-tennis-2', name: 'Hill Park Tennis · South', neighborhood: 'Harry Della Russo · Hill Park', x: -1668.8, z: 842.7, length: 23.77, width: 10.97, angle: (20.8 * Math.PI) / 180, slabLength: 31.6, slabWidth: 14.4 },
  // North Revere's 2 tennis courts
  { id: 'north-revere-tennis-1', name: 'North Revere Tennis · West', neighborhood: 'North Revere · Curtis Park', x: -2169.6, z: -2323.5, length: 23.77, width: 10.97, angle: (127.2 * Math.PI) / 180, slabWidth: 14.4 },
  { id: 'north-revere-tennis-2', name: 'North Revere Tennis · East', neighborhood: 'North Revere · Curtis Park', x: -2157.8, z: -2314.8, length: 23.77, width: 10.97, angle: (127.0 * Math.PI) / 180, slabWidth: 14.4 },
];

type Pt = [number, number];

/** How far the paving of a basketball court goes beyond its lines, at both ends and at both sides together (m). */
export const APRON = { length: 4.4, width: 2.6 };

/**
 * The tall fences that stop the ball behind the baselines, from post to post. They are drawn with the courts, and are
 * no fences on the map: whoever looks for a way past a court has to know about them.
 */
export function ballStops(): [Pt, Pt][] {
  const behind = ({ x, z, angle }: { x: number; z: number; angle: number }, out: number, half: number): [Pt, Pt][] => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const at = (along: number, across: number): Pt => [x + along * cos - across * sin, z + along * sin + across * cos];
    return [-1, 1].map((end) => [at(end * out, -half), at(end * out, half)]);
  };
  return [
    ...REVERE_BASKETBALL_COURTS.flatMap((c) => behind(c, (c.length + APRON.length) / 2 + 0.35, (c.width + APRON.width) * 0.44)),
    ...REVERE_TENNIS_COURTS.filter(({ id }) => id.startsWith('hill-park-tennis')).flatMap((c) => behind(c, (c.slabLength ?? 31.6) / 2 - 0.15, (c.slabWidth ?? 15.8) / 2 - 0.2)),
  ];
}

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
  'central-broadway': [-1260.6, 261.6],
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
