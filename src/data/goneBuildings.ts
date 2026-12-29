/**
 * Buildings that are still on the city's map but have been torn down: Lee's Trailer Park off Revere Beach Parkway, about
 * a hundred trailers removed in 2023 and 2024, the grandstand of the Wonderland dog track, taken down in 2025, and homes
 * and garages all over the city where the state's 2025 aerial photo shows a lawn, a pool, parked cars or a building site.
 * The map file keeps them, since other files count buildings by their place in it; they are left out when it loads.
 */
import type { BuildingData } from './revereCity';

type Pt = [number, number];
const TRAILER_PARK = ['3 Pratt Court', '418 Revere Beach Parkway'];
/** First corners of those the map lists under other addresses, and of the grandstand. */
const CORNERS: Pt[] = [[-621.2, 1873.3], [-614.8, 1877.8], [-555.8, 1945.9], [-551.9, 1921.6], [-612, 1978.9], [-130.1, 685.9]];
/** First corners of the others. */
const NOTHING_THERE = new Set([
  '-1278.1,1769.2',
  '-125.8,1110.1',
  '-2899.3,385.7', '-2641.7,427.1', '-2347.5,-2635.8', '-2297.6,-2700.3', '-2296.6,562.1', '-2251.8,-3.9', '-2234.4,721.6', '-1927.9,781.4',
  '-1857.1,-3115.4', '-1809.2,-451.2', '-1651.2,696.6', '-1630,1559', '-1589.6,1634.9', '-1570.7,1212.9', '-1552.7,-337.9', '-1537.7,-351.3',
  '-1528.2,-470.2', '-1490.5,326.9', '-1297.6,-1027.4', '-1235.4,456.3', '-1229.6,1682.5', '-1179.8,-1044.8', '-1138.5,179.7', '-1063.2,475',
  '-992.4,-403.7', '-962.9,263.2', '-920.8,-388.4', '-911.7,-395.8', '-812.5,-60.9', '-802.3,1177.4', '-768.6,-45.9', '-697.5,908',
  '-525.4,1348.8', '-188.4,1518.9', '-168.6,2495.3', '-167.4,-69.8', '-165.9,2520.6', '-162,1902.2', '-126.2,352.5', '-88.8,261.7',
  '-46.5,1433.3', '-29.4,1614.3', '180.6,325.7', '213.8,134.1', '318.3,126.9', '390.1,57.1', '473.8,-775.4', '686.7,-827.7',
  '741.6,2107.7', '755.4,3000.6', '758.3,2501.3', '875.7,2371.9',
]);
/** Goes by the outline on the map, also for a building that has been trimmed to its street. */
export const isGone = (b: Pick<BuildingData, 'ad' | 'p' | 'was'>): boolean => {
  const [x, z] = (b.was ?? b).p[0];
  return TRAILER_PARK.includes(b.ad ?? '') || NOTHING_THERE.has(`${x},${z}`) || CORNERS.some((c) => Math.abs(x - c[0]) < 0.2 && Math.abs(z - c[1]) < 0.2);
};

/** The empty lot the trailers left. New apartments are approved there, but nothing had been built by the end of 2025. */
export const EMPTY_LOT: Pt[] = [
  [-645, 1846], [-646.5, 1857], [-661.2, 1866.2], [-663, 1887.5], [-668.5, 1896.8], [-665.8, 1916.5], [-658.2, 1935.2], [-622.2, 1974.8], [-600.5, 1986],
  [-592.2, 1985], [-583.8, 1975.8], [-571, 1973.2], [-565.8, 1958], [-555.2, 1950.5], [-541.2, 1925.2], [-517.5, 1893], [-500.8, 1877.2], [-482.2, 1848],
  [-482.8, 1843.5], [-497, 1832.2], [-502, 1819.5], [-507.8, 1819.5], [-523.5, 1835.8], [-531.2, 1853], [-546.8, 1847.8], [-557.2, 1854], [-573, 1853],
  [-582.5, 1860], [-588, 1856.2], [-589.2, 1845.2], [-610, 1825.5], [-620.8, 1821.5], [-627.8, 1836.2],
];
