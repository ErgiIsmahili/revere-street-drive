/**
 * Revere's ball fields: where home plate is, which way each field faces, and what its infield is made of. Read from
 * public-domain USGS aerial photos and checked against the outlines on OpenStreetMap. McMackin Field was rebuilt after
 * those photos were taken and reopened in September 2026; its place and direction come from the map, its look from news
 * photos. No three.js here.
 */
export type Spot = [number, number];

export interface BallField {
  name: string;
  home: Spot;
  /** Direction from home plate to center field in degrees: 0 is east, 90 is south. */
  toCenter: number;
  /** Bases 90 feet apart, as for baseball from high school up; otherwise 60 feet. */
  big?: boolean;
  /** An infield of bare dirt: the middle and radius of the round patch. Without it, there is grass inside the bases. */
  dirt?: [number, number, number];
  /** Artificial turf, with a brown infield. */
  turf?: boolean;
  /** A fence round the outfield that shows in the photos. */
  fence?: Spot[];
  /** Edge of the mown grass. */
  grass: Spot[];
}

export const BALL_FIELDS: BallField[] = [
  { name: 'Garfield School baseball field', home: [183.2, 1926.6], toCenter: -50, big: true, grass: [[175.9, 1844.4], [186.2, 1842.4], [197.6, 1842.4], [214.8, 1846.1], [233.4, 1856], [244.9, 1863.6], [259.2, 1871.7], [268.9, 1876.4], [272.4, 1882.9], [273.5, 1894.3], [274.6, 1908.6], [269.9, 1917.2], [250.6, 1923.7], [224.8, 1927.4], [193.4, 1931], [180, 1932.6], [177.6, 1931], [176.9, 1905]] },
  { name: 'Revere High School baseball field', home: [-828.9, 790.2], toCenter: -45, big: true, fence: [[-836.8, 695.7], [-780.6, 695.7], [-740.0, 730.2], [-740.0, 791.0]], grass: [[-836.8, 696.2], [-781.1, 696.2], [-740.5, 730.7], [-740.5, 793.6], [-722.8, 801.6], [-724.1, 824.1], [-801.0, 808.2], [-819.6, 802.9], [-835.5, 794.9]] },
  { name: 'Erricola Park softball field', home: [-763.4, 497.4], toCenter: -137, dirt: [-776.6, 486.2, 17.8], grass: [[-800.0, 411.4], [-773.1, 423.8], [-756.2, 457.4], [-714.7, 468.7], [-719.2, 484.4], [-741.6, 502.3], [-746.1, 524.8], [-777.6, 545.0], [-806.7, 542.7], [-835.9, 527.0], [-856.1, 513.6], [-848.3, 493.3], [-849.4, 466.4], [-840.4, 444.0], [-822.4, 422.6]] },
  { name: "Frederick's Park baseball field", home: [254, 2881], toCenter: -45, big: true, grass: [[252.2, 2882.8], [250.7, 2805.1], [257.0, 2805.1], [263.3, 2805.6], [269.5, 2806.6], [275.6, 2808.1], [281.5, 2810.2], [287.3, 2812.7], [292.9, 2815.7], [298.1, 2819.1], [303.1, 2823.0], [307.7, 2827.3], [312.0, 2831.9], [315.9, 2836.9], [319.3, 2842.1], [322.3, 2847.7], [324.8, 2853.5], [326.9, 2859.4], [328.4, 2865.5], [329.4, 2871.7], [329.9, 2878.0], [329.9, 2884.3]] },
  { name: "Frederick's Park softball field", home: [165.3, 2896], toCenter: -17, dirt: [182.1, 2890.0, 14.6], grass: [[162.9, 2896.7], [189.4, 2845.5], [193.5, 2847.6], [197.4, 2850.1], [201.1, 2852.9], [204.6, 2856.1], [207.7, 2859.4], [210.6, 2863.1], [213.2, 2866.9], [215.4, 2871.0], [217.3, 2875.2], [218.9, 2879.6], [220.0, 2884.1], [220.8, 2888.7], [221.2, 2893.3], [221.3, 2898.0], [220.9, 2902.6], [220.2, 2907.2], [219.1, 2911.7], [217.6, 2916.1], [215.7, 2920.3], [213.6, 2924.4]] },
  { name: 'Gibson Park field', home: [2091.8, -2304.2], toCenter: -135, grass: [[2030.1, -2365.9], [2057.0, -2376.5], [2088.5, -2379.2], [2100.1, -2375.6], [2100.1, -2308.7], [2094.8, -2300.6], [2070.5, -2298.6], [2024.5, -2306.4], [2022.0, -2335.6]] },
  { name: 'Della Russo field at the Lincoln School', home: [-3.5, 209.4], toCenter: 45, grass: [[-9.1, 198.2], [18.8, 195.9], [43.5, 195.9], [46.2, 220.2], [45.3, 237.0], [25.5, 280.3], [14.3, 278.6], [-6.4, 265.5], [-9.1, 213.4]] },
  { name: 'Oak Island Park softball field', home: [854.4, -639.5], toCenter: -12, dirt: [870.3, -642.0, 16.8], grass: [[893.5, -698.1], [911.4, -690.3], [929.8, -677.3], [933.4, -661.6], [932.5, -634.6], [922.7, -612.2], [908.1, -602.7], [869.9, -624.5], [852.6, -638.0], [854.2, -652.6], [873.3, -661.6]] },
  { name: 'Curtis Park west softball field', home: [-2364.5, -1071.5], toCenter: 103, dirt: [-2368.3, -1055.8, 19], grass: [[-2402.6, -1057.6], [-2387.3, -1067.7], [-2384.0, -1072.8], [-2353.7, -1072.8], [-2333.5, -1044.1], [-2332.3, -1023.9], [-2344.7, -1017.2], [-2369.4, -1013.1], [-2389.6, -1019.4], [-2401.3, -1032.9]] },
  { name: 'Curtis Park north softball field', home: [-2287.4, -1111.8], toCenter: 113, dirt: [-2294.2, -1096.2, 18.4], grass: [[-2312.8, -1103.1], [-2275.1, -1107.6], [-2265.7, -1053.1], [-2288.6, -1051.7], [-2306.5, -1054.7], [-2324.5, -1062.1], [-2339.8, -1082.3], [-2335.7, -1090.8]] },
  { name: 'Curtis Park south field', home: [-2292.6, -984], toCenter: -68, grass: [[-2321.8, -1035.1], [-2306.5, -1040.5], [-2286.3, -1041.2], [-2268.4, -1032.9], [-2253.1, -1019.4], [-2247.7, -1009.3], [-2277.3, -989.1], [-2284.1, -979.0], [-2308.8, -979.0], [-2314.4, -1001.4]] },
  { name: 'Whelan School softball field', home: [-1996.1, -71.3], toCenter: 61, dirt: [-1987.3, -56.0, 19.9], grass: [[-2004.6, -85.4], [-1978.6, -84.1], [-1904.8, -54.9], [-1909.6, -36.9], [-1922.9, -13.0], [-1930.8, 36.1], [-1936.1, 42.2], [-2001.9, 12.2], [-2017.8, -9.0], [-2009.9, -42.2], [-2012.5, -66.1]] },
  { name: 'Whelan School little league field', home: [-1942.2, 20.9], toCenter: -111, grass: [] },
  { name: 'McMackin Field', home: [-996, 1525.2], toCenter: 65, turf: true, grass: [[-999.9, 1516.9], [-1021.5, 1580.6], [-1016.9, 1582.5], [-1010.8, 1584.4], [-1004.5, 1585.6], [-998.1, 1586.2], [-991.7, 1586.1], [-985.4, 1585.3], [-979.2, 1583.8], [-973.1, 1581.8], [-967.4, 1579.1], [-961.9, 1575.8], [-956.8, 1571.9], [-952.1, 1567.6], [-947.9, 1562.8], [-944.3, 1557.5], [-941.2, 1551.9], [-938.7, 1546.1], [-937.2, 1541.3]] },
];

/** The artificial-turf field between the high school's baseball field and American Legion Highway. */
export const TURF_FIELD: Spot[] = [[-732.0, 731.3], [-672.3, 714.0], [-647.1, 816.2], [-710.8, 830.8]];

/** The map has the outlines of these fields as if they were tall fences. First corner of each. */
const OUTLINES: Spot[] = [[-8.0, 265.1], [-1945.7, 27.5], [-847.8, 782.4], [157.8, 2894.3], [249.0, 2879.9], [-2002.3, -71.0], [-761.4, 498.9], [-777.0, 421.2], [-2359.8, -1074.6], [-2292.3, -1115.8], [-2300.2, -975.5], [850.8, -641.9], [2092.2, -2297.7], [-995.2, 1528.2], [221.2, 1924.5]];
export const isFieldOutline = (p: [number, number][]): boolean => OUTLINES.some(([x, z]) => Math.abs(p[0][0] - x) < 0.2 && Math.abs(p[0][1] - z) < 0.2);

export function insideRing(ring: Spot[], x: number, z: number): boolean {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, zi], [xj, zj]] = [ring[i], ring[j]];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) is = !is;
  }
  return is;
}

const near = (ring: Spot[], x: number, z: number, pad: number): boolean =>
  [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, b]) => insideRing(ring, x + a, z + b));

/** Whether a spot is on a ball field or within `pad` of it, so nothing grows or parks there. */
export function onBallField(x: number, z: number, pad = 0): boolean {
  for (const f of BALL_FIELDS) {
    const [dx, dz] = [x - f.home[0], z - f.home[1]];
    const d = Math.hypot(dx, dz);
    if (d > 130 + pad) continue;
    if (d < 7 + pad || near(f.grass, x, z, pad)) return true;
    if (f.dirt && Math.hypot(x - f.dirt[0], z - f.dirt[1]) < f.dirt[2] + pad) return true;
    const [r, c] = [f.big ? 46 : 27, (f.toCenter * Math.PI) / 180];
    if (d < r + pad && (dx * Math.cos(c) + dz * Math.sin(c)) / Math.max(d, 0.1) > 0.66) return true;
  }
  return Math.hypot(x + 690, z - 773) < 75 + pad && near(TURF_FIELD, x, z, pad);
}
