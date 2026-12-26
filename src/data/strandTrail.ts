/**
 * The Northern Strand Community Trail from Lynn Street to Salem Street, on the bed of the old Saugus Branch
 * Railroad, and Linden Creek where it runs beside it under the Samuel R. Cutler Highway.
 *
 * The line was read off public USGS aerial photos and lies in the middle of the rail bed on the USGS height map; the
 * creek's line and level come from the same map. The path's width is the usual ten feet, not measured.
 */
type Pt = [number, number];

const PATH: Pt[] = [
  [-2349.1, -1527.9], [-2330, -1537.3], [-2304.5, -1550], [-2279, -1564], [-2253.5, -1584], [-2228, -1602.5], [-2205, -1619.5],
  [-2181, -1638], [-2150.4, -1660.9], [-2119.8, -1685.2], [-2091.7, -1703], [-2063.7, -1724.7], [-2040.7, -1742.7], [-2020, -1760.5],
  [-1988.7, -1786.5], [-1970.8, -1800.5], [-1947.9, -1820], [-1924.9, -1837.5], [-1904.5, -1852.5], [-1881.5, -1872.5],
  [-1853.5, -1895], [-1828, -1916], [-1791, -1941.5], [-1765.5, -1962], [-1747.7, -1982], [-1717, -2009.4], [-1691.5, -2037.5],
  [-1668.6, -2066], [-1648, -2103], [-1635.3, -2135.4], [-1623.8, -2166], [-1613.6, -2191.5], [-1607.2, -2217], [-1603.4, -2242.6],
  [-1600.5, -2270.6], [-1601.3, -2301.2], [-1602, -2322.5], [-1601.3, -2368.4], [-1600, -2406.6], [-1600.6, -2447.2],
];

/** x, z and the level of the water. */
const CREEK: [number, number, number][] = [
  [-2043.8, -1694, 1.02], [-2037, -1699.8, 1.02], [-2028, -1708.5, 1.02], [-2019.2, -1717.5, 1.02], [-2015.2, -1726.5, 1.02],
  [-2015, -1735.5, 1.04], [-2014.5, -1744.5, 1.12], [-2009.3, -1753.3, 1.22], [-2000.5, -1761, 1.32], [-1991.5, -1767.7, 1.36],
  [-1982.5, -1773.5, 1.38], [-1973.5, -1780.8, 1.4], [-1964.5, -1788.8, 1.42], [-1953.5, -1798, 1.42], [-1946.5, -1804, 1.42],
  [-1939.5, -1810.5, 1.42], [-1932.5, -1816, 1.42], [-1928.5, -1821, 1.42],
];

/** Half the width of the pavement, and of the gravel along both sides of it. */
export const TRAIL_HALF = 1.525;
export const TRAIL_EDGE = 2.3;

/** Rounds the corners off a line: each is cut twice. */
function rounded<T extends number[]>(line: T[]): T[] {
  let out = line;
  for (let pass = 0; pass < 2; pass++) {
    const next: T[] = [out[0]];
    for (let i = 0; i + 1 < out.length; i++) {
      const [a, b] = [out[i], out[i + 1]];
      for (const t of [0.25, 0.75]) next.push(a.map((v, k) => v + (b[k] - v) * t) as T);
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

/** The same line with points `step` apart. */
function spaced<T extends number[]>(line: T[], step: number): T[] {
  const out: T[] = [line[0]];
  let left = step;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let at = left;
    for (; at < len; at += step) out.push(a.map((v, k) => v + ((b[k] - v) * at) / len) as T);
    left = at - len;
  }
  out.push(line[line.length - 1]);
  return out;
}

export const TRAIL_LINE: Pt[] = spaced(rounded(PATH), 1.2);
export const CREEK_LINE: [number, number, number][] = spaced(rounded(CREEK), 1.5);

const CELL = 16;
/** Points of a line by the square they are in. */
function squares(line: number[][]): Map<string, number[][]> {
  const map = new Map<string, number[][]>();
  for (const p of line) {
    const key = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
    const list = map.get(key);
    if (list) list.push(p);
    else map.set(key, [p]);
  }
  return map;
}
const [trailAt, creekAt] = [squares(TRAIL_LINE), squares(CREEK_LINE)];

/** Whether a circle comes within `reach` of a line. Reach is at most a square. */
function near(map: Map<string, number[][]>, x: number, z: number, reach: number): boolean {
  for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
    for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
      for (const p of map.get(`${i},${j}`) ?? []) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < reach * reach) return true;
    }
  }
  return false;
}

/** Whether something `r` wide stands on the path, its gravel or in the creek beside it. */
export const onStrandTrail = (x: number, z: number, r = 0): boolean => near(trailAt, x, z, TRAIL_EDGE + r) || near(creekAt, x, z, 1.6 + r);
