/**
 * The new Revere High School on the old Wonderland dog track, as it stood in December 2026: the steel frame is up to
 * its top, the floors are going in, and the rest of the site is bare ground. Outlines are read from the site plan the
 * city showed its Conservation Commission, set in place by the traffic circle, Dunn Road and the railroad; the state of
 * the work is from the project's monthly reports. No three.js here.
 */
import { insideRing } from './ballFields';

type Pt = [number, number];

/** Everything inside the building fence. */
export const SITE: Pt[] = [
  [-176.6, 694.3], [-135.2, 667.8], [-85.5, 636.1], [-35.8, 604.5], [13.9, 572.8], [63.6, 541.1], [113.3, 509.4], [163, 477.7], [187.8, 461.8],
  [229.9, 478.3], [255, 489], [252.5, 512], [228.5, 567], [213.8, 600.5], [201.5, 629], [187, 666], [175.5, 692.5], [167.5, 711], [158.9, 724.4],
  [140.3, 742.1], [101, 773.5], [62.3, 804], [8, 830], [-54, 858.5], [-102, 880], [-160, 906.5], [-203, 925], [-213.1, 910.5], [-224.6, 882.9],
  [-229, 856.2], [-229.9, 828.9], [-226.8, 795.6], [-203.8, 743.7],
];
/** The side along VFW Parkway and North Shore Road, which gets a new fence; the map has one along the rest. */
export const STREET_SIDE: Pt[] = SITE.slice(9, 27);
/** Where the trucks go in, as distances from a gate: the site is open here. */
export const GATES: Pt[] = [[-117, 886.5], [194, 648]];

/** The four-story wing of classrooms along the parkway. */
export const WING: Pt[] = [
  [-189, 795.2], [-178.2, 809.5], [-159.9, 802], [-130.6, 797.4], [-107.7, 795.3], [-82.3, 796.1], [-53.8, 796.3], [-23.4, 792.9], [6.9, 784.3], [44.6, 771.6],
  [33.9, 751.7], [6.5, 761.2], [-22.2, 768.9], [-46.4, 771.5], [-81.7, 770], [-101.5, 772.8], [-128.7, 775.5], [-156.1, 783.9],
];
/** Gym, theater and cafeterias behind it. */
export const CORE: Pt[] = [
  [-88.1, 771.3], [-89.5, 744.7], [-158.5, 752.9], [-165.4, 707.4], [-100.4, 697.2], [-99.3, 676.6], [-67.8, 678.9], [-56.1, 661.1], [-34.3, 676.1],
  [-48.1, 706.5], [-49.7, 734.3], [-46.4, 771.5],
];
/** Heights of the floors above sea level (m): the main floor lies over a garage. */
export const WING_FLOORS = [5.8, 10.2, 14.6, 19, 23.4];
export const CORE_FLOORS = [5.8, 11.4, 19.6];

/** Which way the columns run. */
export const GRID_TURN = Math.atan2(-0.884, 0.468);

/** Pieces of fence on the map that stood where the new one stands. */
export const isOldSiteFence = (p: [number, number][]): boolean => [[163.8, 716.8], [140.3, 742.1]].some(([x, z]) => Math.abs(p[0][0] - x) < 0.3 && Math.abs(p[0][1] - z) < 0.3);

export const onSchoolSite = (x: number, z: number, r = 0): boolean =>
  x > -240 - r && x < 262 + r && z > 455 - r && z < 932 + r && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => insideRing(SITE, x + a, z + b));
