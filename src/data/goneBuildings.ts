/**
 * Buildings that are still on the city's map but have been torn down: Lee's Trailer Park off Revere Beach Parkway, about
 * a hundred trailers removed in 2023 and 2024, and the grandstand of the Wonderland dog track, taken down in 2025.
 * The map file keeps them, since other files count buildings by their place in it; they are left out when it loads.
 */
import type { BuildingData } from './revereCity';

type Pt = [number, number];
const TRAILER_PARK = ['3 Pratt Court', '418 Revere Beach Parkway'];
/** First corners of those the map lists under other addresses, and of the grandstand. */
const CORNERS: Pt[] = [[-621.2, 1873.3], [-614.8, 1877.8], [-555.8, 1945.9], [-551.9, 1921.6], [-612, 1978.9], [-130.1, 685.9]];
export const isGone = (b: Pick<BuildingData, 'ad' | 'p'>): boolean =>
  TRAILER_PARK.includes(b.ad ?? '') || CORNERS.some(([x, z]) => Math.abs(b.p[0][0] - x) < 0.2 && Math.abs(b.p[0][1] - z) < 0.2);

/** The empty lot the trailers left. New apartments are approved there, but nothing had been built by the end of 2025. */
export const EMPTY_LOT: Pt[] = [
  [-645, 1846], [-646.5, 1857], [-661.2, 1866.2], [-663, 1887.5], [-668.5, 1896.8], [-665.8, 1916.5], [-658.2, 1935.2], [-622.2, 1974.8], [-600.5, 1986],
  [-592.2, 1985], [-583.8, 1975.8], [-571, 1973.2], [-565.8, 1958], [-555.2, 1950.5], [-541.2, 1925.2], [-517.5, 1893], [-500.8, 1877.2], [-482.2, 1848],
  [-482.8, 1843.5], [-497, 1832.2], [-502, 1819.5], [-507.8, 1819.5], [-523.5, 1835.8], [-531.2, 1853], [-546.8, 1847.8], [-557.2, 1854], [-573, 1853],
  [-582.5, 1860], [-588, 1856.2], [-589.2, 1845.2], [-610, 1825.5], [-620.8, 1821.5], [-627.8, 1836.2],
];
