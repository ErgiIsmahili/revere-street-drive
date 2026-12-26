/**
 * Eliot Circle at the south end of Revere Beach, read off the state's 2025 aerial photo (MassGIS, 15 cm, free to use):
 * the pavement, the angled parking on the beach side, the walks, lawns and trees, and the promenade with its wall.
 * World meters. No three.js, so that the checks can load it. Drawn by `src/game/eliotCircle.ts`.
 */
type Pt = [number, number];

export const CIRCLE = { x: 463.35, z: 1912.2 };
/** Outside of the curb around the grass in the middle. */
export const ISLAND_R = 12.7;

/** A point on a ring around the middle, by degrees clockwise from north. */
export const around = (deg: number, r: number): Pt => {
  const a = (deg * Math.PI) / 180;
  return [CIRCLE.x + Math.sin(a) * r, CIRCLE.z - Math.cos(a) * r];
};

// ---------------------------------------------------------------- the edges of the pavement, clockwise

const CURB_NORTH: Pt[] = [[445.4, 1871.8], [445.7, 1875.9], [447.4, 1878.8], [449.3, 1881.8], [451.8, 1884.7], [454.3, 1886.8], [456.6, 1887.9], [457.9, 1887.6], [458.3, 1886.2], [457.9, 1881.9]];
const CURB_BAY: Pt[] = [[461, 1881.3], [464, 1880.9], [467, 1881.1], [470, 1881.7], [473, 1882.6], [476, 1883.7], [479, 1885.2], [482, 1887.2], [484.7, 1889.5], [487.2, 1892.3], [489.4, 1895.4], [491.2, 1898.8], [492.5, 1902.4], [493.3, 1906], [493.7, 1910], [493.7, 1914], [493.2, 1919.5]];
const CURB_EAST: Pt[] = [[486.7, 1918.8], [486.9, 1921.2], [488.2, 1924.2], [490.3, 1926.8], [493.2, 1929.1], [497.2, 1931.9]];
const CURB_SOUTH: Pt[] = [[486.8, 1938.2], [484, 1936.8], [480.5, 1936.9], [477, 1938], [473.5, 1939.6], [470, 1941.8], [467.3, 1944.6], [465, 1947.9]];
const CURB_NOSE: Pt[] = [[454, 1942.6], [451, 1940.6], [447.5, 1938.4], [444, 1936.8], [443, 1937.1], [441.9, 1939.2]];
const CURB_WEST: Pt[] = [[431.4, 1930], [433.2, 1927], [433.9, 1921], [433.3, 1916], [433.1, 1911], [433.6, 1906], [434.8, 1901.5], [436.8, 1897], [439.3, 1892.5], [439.9, 1889.5], [439.6, 1886.5], [438.6, 1883.5], [437.4, 1880.9], [435.0, 1878.3]];
/** Where the curb stands: everywhere but across the four streets. */
export const CURBS: Pt[][] = [[...CURB_NORTH, ...CURB_BAY, ...CURB_EAST], CURB_SOUTH, CURB_NOSE, CURB_WEST];

/** All the asphalt, a little way into each street. */
export const PAVEMENT: Pt[] = [
  [444.6, 1870.6], ...CURB_NORTH, ...CURB_BAY, ...CURB_EAST, [498.2, 1932.8], [491.2, 1941.2], ...CURB_SOUTH, [463.6, 1951.2], [453, 1946.6],
  ...CURB_NOSE, [438.2, 1945], [426.6, 1937.2], ...CURB_WEST, [434.2, 1877.0],
];

// ---------------------------------------------------------------- walks and lawns

/** The outer edge of the promenade: along the sand, around the circle and on toward Winthrop Parkway. */
const SHORE: Pt[] = [[422.5, 1789.2], [428, 1795.4], [434, 1803.6], [439.5, 1812], [447.5, 1824.5], [457, 1840], [464, 1851], [470.8, 1860.3]];
const BEND: Pt[] = [[470.8, 1860.3], [477.5, 1861.9], [485, 1865], [491.3, 1868.5], [497.5, 1873.1], [503.8, 1878.8], [508.1, 1884.4], [511.3, 1890.6], [513.5, 1897.5], [514.4, 1905], [514.4, 1914.4]];
const SOUTHWARD: Pt[] = [[514.4, 1914.4], [519.6, 1919.3], [526.3, 1925.6], [540, 1938.6], [550, 1948.6], [560.5, 1959.5], [565.3, 1964.4]];
/** A low wall holds back the sand around the bend; north of it the walk ends in a plain edge. */
export const WALL = BEND;

/** Its end at Ocean Pier Avenue, the short walk from there to Winthrop Parkway, and the way back along the brush. */
const PIER_END: Pt[] = [[562.6, 1967.8], [560.6, 1967.4], [551.5, 1977.3], [549.3, 1975.4], [557.4, 1964.6], [545.2, 1950.8], [535.2, 1940.6], [521.4, 1926.9]];
/** Between the boulevard, the beach and the parking. */
const PLAZA: Pt[] = [
  [412.2, 1796.4], ...SHORE, ...BEND.slice(1), ...SOUTHWARD.slice(1), ...PIER_END, [511.4, 1919.2],
  [502.4, 1930.4], [503.4, 1933.6], [500.6, 1935.6], ...[...CURB_EAST].reverse(), ...[...CURB_BAY].reverse(), ...[...CURB_NORTH].reverse(),
  // Its edge along the walk of the boulevard
  [446.9, 1870.9], [442.6, 1864.1], [438.4, 1857.3], [434.1, 1850.5], [429.9, 1843.8], [426.0, 1837.6], [422.4, 1830.5], [418.8, 1823.3], [415.2, 1816.2], [411.7, 1809.1], [407.2, 1800.1],
];
const WEST_WALK: Pt[] = [...CURB_WEST, [430.8, 1881.0], [431.3, 1883], [432.3, 1887.4], [431, 1893], [428.6, 1898], [426.7, 1903], [426, 1909], [426, 1915], [427, 1921], [428.6, 1927], [426.8, 1931.2]];
const NOSE_WALK: Pt[] = [...CURB_NOSE, [441, 1941.3], [446, 1942.6], [450.5, 1945], [453, 1946.3]];
const SOUTH_WALK: Pt[] = [...CURB_SOUTH, [464.2, 1951], [469.9, 1951], [471, 1948.2], [473, 1945.6], [476, 1943.5], [480, 1942.2], [484.5, 1940.8], [488.4, 1943.6], [491.6, 1941.6]];
/** Concrete, level with the top of the curb. */
export const WALKS: Pt[][] = [PLAZA, WEST_WALK, NOSE_WALK, SOUTH_WALK];
/** Edges of the walks that end above sand or grass, so their side shows. */
export const OPEN_EDGES: Pt[][] = [
  [[412.2, 1796.4], ...SHORE], BEND, SOUTHWARD, [...PIER_END.slice(3), [511.4, 1919.2], [502.4, 1930.4], [503.4, 1933.6]],
  WEST_WALK.slice(CURB_WEST.length + 1), NOSE_WALK.slice(CURB_NOSE.length), SOUTH_WALK.slice(CURB_SOUTH.length),
];

export const LAWNS: Pt[][] = [
  [[413.4, 1799], [421, 1795.6], [429.6, 1808], [436, 1818.4], [441.5, 1828], [450, 1841.4], [455, 1848], [461, 1856.5], [464.5, 1861], [464.2, 1863.3], [456, 1868.4], [451.6, 1870.2], [449, 1866.4], [447, 1862], [444, 1856.6], [440, 1853.4], [436, 1844], [431, 1836], [425.5, 1826], [421, 1815], [417, 1807]],
  [[453.1, 1875.6], [465, 1866.9], [468.8, 1865.6], [475, 1865.9], [482.5, 1867.8], [488.8, 1870.4], [492.8, 1874], [492.5, 1876.3], [485.6, 1883.1], [484.4, 1883.1], [477.5, 1880.2], [470, 1878.2], [462.5, 1877.6], [456.9, 1877.6], [453.8, 1876.9]],
  [[490.6, 1886.9], [495, 1881.3], [498.1, 1880], [502.5, 1884.4], [506.3, 1890], [509, 1897.5], [510.4, 1905], [510.4, 1912.5], [508.1, 1916.3], [499.2, 1929], [497.2, 1928.2], [496.3, 1922.5], [496.9, 1915], [497.1, 1907.5], [496.3, 1901.3], [494.4, 1895], [492.3, 1890]],
  [[474, 1941.3], [478, 1939.2], [482, 1938.4], [482.2, 1939.6], [478.6, 1940.9], [474.8, 1942.4], [471.4, 1945], [469.4, 1948.4], [467, 1948.4], [468.4, 1945.8], [470.8, 1943.4]],
];
/** Planted wedges at both ends of the parking. */
export const BEDS: Pt[][] = [
  [[447.9, 1877.9], [449.8, 1881.3], [452.2, 1884.2], [454.6, 1886.2], [456.6, 1887.2], [457.5, 1886.9], [457.7, 1886.1], [457.4, 1882.2], [455, 1881.2], [451.4, 1879.2], [449, 1876.8]],
  [[487.3, 1919.4], [492.6, 1919.9], [491.8, 1923], [492, 1927.2], [490.7, 1926.3], [488.8, 1923.9], [487.6, 1921.1]],
];
/** A ring of low planting around a stone, on the lawn by the boulevard. */
export const STONE = { x: 452.4, z: 1866.2, r: 2.9 };

// ---------------------------------------------------------------- parking, crosswalks, things that stand there

/** Parking spaces, by degrees around the circle. The two accessible ones share the hatched strip between them. */
export const STALLS = { from: -4.3, count: 15, step: 5.87, deep: 5.3, accessible: [83.75, 89.8, 96.7, 103.2] };
/** Spaces with a car in the photo. */
const TAKEN = [0, 1, 3, 5, 6, 9, 10, 11, 12];
/** The curb is not quite a circle, so the row of spaces follows it. */
export const curbAt = (deg: number): number => {
  const [ux, uz] = [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)];
  for (let i = 0; i + 1 < CURB_BAY.length; i++) {
    const [a, b] = [CURB_BAY[i], CURB_BAY[i + 1]];
    const [ax, az, ex, ez] = [a[0] - CIRCLE.x, a[1] - CIRCLE.z, b[0] - a[0], b[1] - a[1]];
    const cross = ux * ez - uz * ex;
    const r = (ax * ez - az * ex) / cross;
    const t = (ax * uz - az * ux) / cross;
    if (r > 0 && t >= -0.02 && t <= 1.02) return r;
  }
  return 30.6;
};
/** Parked nose to the curb: x, z and compass heading. */
export const CIRCLE_CARS: [number, number, number][] = TAKEN.map((s) => {
  const deg = STALLS.from + (s + 0.5) * STALLS.step;
  return [...around(deg, curbAt(deg) - 2.75), (deg * Math.PI) / 180];
});

/** Each crosswalk by its four corners: along one line and back along the other. The bars run between the lines. */
export const CROSSWALKS: { a: [Pt, Pt]; b: [Pt, Pt]; bars: number }[] = [
  { a: [[437.2, 1880.6], [444.8, 1875.8]], b: [[439, 1884], [447, 1879.2]], bars: 5 },
  { a: [[433.3, 1928.5], [443, 1936.2]], b: [[431.6, 1931.2], [441.4, 1938.6]], bars: 6 },
  { a: [[455.2, 1942.4], [465.2, 1948.2]], b: [[454, 1945.2], [463.6, 1950.8]], bars: 5 },
  { a: [[486.2, 1936.9], [498, 1932.6]], b: [[488.8, 1938.9], [499.4, 1935]], bars: 7 },
];

/** Trunks: x, z, reach of the crown, and 1 for the one evergreen. */
export const CIRCLE_TREES = ([
  [458.7, 1909, 2.6, 0], [471.4, 1916.2, 2.4, 0], [446, 1855.4, 3, 0], [457.4, 1853.4, 3.2, 0], [467, 1874.4, 2.6, 0], [477.6, 1876.6, 2.9, 0], [500.6, 1887.4, 2.4, 0],
  [499.6, 1913, 2.2, 0], [500, 1923.4, 2.4, 0], [456, 1885.6, 2.2, 0], [491, 1922.8, 2.2, 0], [508.6, 1928.4, 3.6, 0], [513.6, 1927, 4.4, 1], [480.4, 1939.6, 2.3, 0],
] as number[][]).map(([x, z, r, e]) => ({ x, z, r, evergreen: e === 1 }));

/** Street lights with one long arm over the pavement: where their shadows start in the photo. */
export const CIRCLE_LAMPS: Pt[] = [[449.1, 1939.9], [477, 1883.6], [438, 1885.6]];
/** Two small signs in the grass, their faces toward the street. What they say cannot be read. */
export const CIRCLE_SIGNS: Pt[] = [[463.8, 1922.2], [472, 1919]];
/** Benches along the promenade, their backs to the grass: x, z and which way they face, in degrees from north. */
export const CIRCLE_BENCHES: [number, number, number][] = [[501.9, 1885.8, 55], [508, 1899.6, 75], [487.6, 1868.3, 25]];

// ---------------------------------------------------------------- asked by the rest of the game

function inside(x: number, z: number, ring: Pt[]): boolean {
  let k = false;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) if (ring[a][1] > z !== ring[b][1] > z && x < ((ring[b][0] - ring[a][0]) * (z - ring[a][1])) / (ring[b][1] - ring[a][1]) + ring[a][0]) k = !k;
  return k;
}
function within(x: number, z: number, ring: Pt[], r: number): boolean {
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [ex, ez] = [ring[b][0] - ring[a][0], ring[b][1] - ring[a][1]];
    const t = Math.max(0, Math.min(1, ((x - ring[a][0]) * ex + (z - ring[a][1]) * ez) / (ex * ex + ez * ez || 1)));
    if (Math.hypot(x - ring[a][0] - ex * t, z - ring[a][1] - ez * t) < r) return true;
  }
  return false;
}
const far = (x: number, z: number, r: number): boolean => x < 407 - r || x > 566 + r || z < 1789 - r || z > 1978 + r;

/** Anywhere on the circle, its walks or its lawns. Nothing else is placed here. */
export const onEliotCircle = (x: number, z: number, r = 0): boolean => !far(x, z, r) && [PAVEMENT, ...WALKS].some((ring) => inside(x, z, ring) || (r > 0 && within(x, z, ring, r)));

/** On the asphalt of the circle, or on its island. */
export const onCircleAsphalt = (x: number, z: number): boolean => !far(x, z, 0) && inside(x, z, PAVEMENT);

/** How far above the ground people and cars stand here, or null elsewhere. */
export function circleRise(x: number, z: number): number | null {
  if (far(x, z, 0)) return null;
  if (Math.hypot(x - CIRCLE.x, z - CIRCLE.z) < ISLAND_R) return 0.24;
  if (onCircleAsphalt(x, z)) return 0.1;
  return WALKS.some((ring) => inside(x, z, ring)) ? 0.24 : null;
}

/** The beach wall of the rest of the beach stops where this promenade begins; what follows is drawn here. */
export const pastBeachWall = (x: number, z: number): boolean => z > 1781 && z < 1899 && x > 394 && x < 610;
