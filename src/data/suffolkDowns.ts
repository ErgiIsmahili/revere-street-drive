/**
 * The Revere side of Suffolk Downs as it stood in the summer of 2026. The amphitheater ("The Amp") is measured from its
 * designer's published plan, checked against the streets of the map; Portico and 100 Salt Street are outlines of the map.
 * No three.js, so that the script which lowers the ground here can use it too.
 */
import type { Pt } from './water';

/** Everything between the sidewalks of the three streets around it. */
export const AMP_EDGE: Pt[] = [[-65.4, 2563.1], [-66.3, 2557.5], [12.0, 2529.2], [14.9, 2534.7], [19.8, 2539.3], [25.3, 2544.6], [26.2, 2548.5], [24.2, 2554.1], [19.4, 2559.9], [16.1, 2567.3], [1.3, 2593.9], [-15.9, 2630.1], [-19.6, 2641.3], [-24.3, 2645.9], [-30.3, 2647.3], [-35.0, 2644.5], [-37.3, 2638.5], [-48.0, 2609.7], [-55.8, 2586.5], [-60.1, 2575.1]];
/** Where the ground starts to slope down from the level of the streets; by the stage that is the highest seat wall. */
export const AMP_RIM: Pt[] = [[-59.7, 2575.1], [-49.0, 2567.3], [-43.2, 2563.6], [-33.3, 2559.9], [-21.8, 2556.7], [-15.2, 2555.7], [-8.96, 2552.78], [-5.54, 2551.19], [-2.86, 2549.98], [-0.24, 2548.81], [2.34, 2547.69], [4.71, 2546.79], [6.87, 2546.13], [8.82, 2545.7], [10.57, 2545.5], [12.07, 2545.7], [13.31, 2546.3], [14.29, 2547.3], [15.01, 2548.7], [15.7, 2550.11], [16.35, 2551.54], [16.96, 2552.97], [17.54, 2554.42], [17.82, 2555.92], [17.82, 2557.46], [17.54, 2559.04], [16.96, 2560.66], [16.3, 2562.32], [15.55, 2564.01], [14.48, 2566.16], [12.4, 2570.1], [0.3, 2592.0], [-17.3, 2630.1], [-21.0, 2637.1], [-37.3, 2638.0], [-47.0, 2609.7], [-55.1, 2586.5]];
/** Middle of the walk around the pond. */
export const AMP_PATH: Pt[] = [[-44.0, 2575.7], [-31.7, 2571.6], [-18.5, 2567.1], [-6.3, 2561.9], [-1.6, 2562.8], [0.1, 2567.8], [-2.0, 2573.0], [-4.3, 2579.6], [-5.9, 2592.0], [-11.3, 2604.1], [-16.1, 2615.3], [-18.2, 2624.5], [-21.5, 2630.1], [-27.1, 2631.2], [-32.2, 2630.1], [-35.2, 2626.9], [-37.5, 2614.3], [-40.1, 2599.5], [-42.3, 2586.5], [-44.4, 2583.7], [-45.0, 2578.0]];
export const AMP_POND: Pt[] = [[-37.3, 2576.3], [-19.3, 2569.3], [-16.4, 2570.3], [-14.0, 2571.1], [-10.3, 2573.0], [-6.1, 2573.9], [-8.0, 2579.6], [-11.9, 2586.6], [-13.1, 2587.9], [-17.3, 2592.2], [-19.6, 2598.1], [-25.7, 2599.5], [-29.4, 2595.8], [-30.6, 2590.2], [-36.2, 2583.7]];
export const AMP_STAGE: Pt[] = [[-19.3, 2568.7], [-6.6, 2563.8], [-3.7, 2564.6], [-2.3, 2567.7], [-5.6, 2573.5], [-8.2, 2571.4], [-10.3, 2571.1], [-11.9, 2572.0], [-14.2, 2571.0], [-16.4, 2570.1]];
/** Front edges of the six seat walls, from the lowest one up, each from its west end around the corner by the stage. */
export const AMP_WALLS: Pt[][] = [
  [[-18.5, 2560.8], [-10.3, 2559.1], [-4.5, 2557.9], [-1.0, 2558.7], [1.1, 2562.3], [2.1, 2566.3], [0.6, 2571.4], [-2.0, 2577.3]],
  [[-17.8, 2559.8], [-9.0, 2557.4], [-2.3, 2555.5], [1.8, 2556.0], [4.1, 2560.0], [5.4, 2564.3], [3.7, 2569.7], [0.9, 2575.9]],
  [[-17.2, 2558.8], [-7.8, 2555.7], [-0.2, 2553.1], [4.7, 2553.3], [7.1, 2557.7], [8.6, 2562.4], [6.8, 2568.1], [3.7, 2574.4]],
  [[-16.5, 2557.8], [-6.6, 2554.0], [1.9, 2550.8], [7.5, 2550.6], [10.1, 2555.4], [11.9, 2560.4], [9.9, 2566.4], [6.6, 2573.0]],
  [[-15.9, 2556.8], [-5.3, 2552.3], [4.1, 2548.4], [10.4, 2547.9], [13.1, 2553.1], [15.1, 2558.5], [13.0, 2564.8], [9.5, 2571.6]],
  [[-15.2, 2555.7], [-4.1, 2550.5], [6.2, 2546.0], [13.2, 2545.2], [16.1, 2550.8], [18.4, 2556.6], [16.1, 2563.1], [12.4, 2570.1]],
];
/** Granite blocks to sit on (x, z, length), and rough rocks around the pond. */
export const AMP_BLOCKS: number[][] = [[-3.9, 2550.2, 2.6], [-0.8, 2550.5, 2.6], [-10.3, 2556.7, 2.4], [-6.0, 2556.6, 2.2], [-15.9, 2557.9, 2.2], [6.6, 2546.5, 3.0], [-27.6, 2567.4, 2.4], [-24.5, 2566.6, 2.2], [2.1, 2540.9, 1.8], [9.1, 2539.7, 1.8], [9.9, 2536.1, 1.6]];
export const AMP_ROCKS: Pt[] = [[-37.3, 2597.6], [-35.9, 2595.8], [-38.2, 2601.3], [-35.4, 2602.3], [-34.0, 2603.7], [-34.3, 2606.4], [-32.2, 2607.8], [-30.8, 2609.2], [-33.1, 2611.1], [-26.4, 2609.7], [-22.0, 2608.3], [-20.1, 2606.4], [-18.1, 2604.9], [-18.2, 2597.6], [-22.4, 2598.4], [-22.4, 2602.4], [-31.7, 2618.0], [-28.7, 2620.8], [-34.5, 2593.4]];
/** Two flights of stairs down from the west (the corners of each). */
export const AMP_STAIRS: Pt[][] = [[[-55.6, 2570.4], [-49.4, 2567.0], [-44.0, 2571.4], [-46.9, 2573.9]], [[-46.1, 2571.8], [-40.7, 2569.3], [-37.9, 2571.8], [-43.2, 2574.3]]];
/** Young trees: x, z and crown radius; firs at the corner. */
export const AMP_TREES: number[][] = [[-2.8, 2541.7, 1.9], [1.7, 2538.8, 1.8], [7.0, 2536.4, 1.9], [12.0, 2538.0, 1.8], [17.3, 2540.5, 1.9], [-3.7, 2545.8, 1.6], [2.1, 2543.0, 1.7], [-13.1, 2550.4, 1.6], [-18.9, 2552.4, 1.6], [-24.7, 2554.5, 1.8], [-30.0, 2556.1, 1.8], [-35.8, 2558.9, 1.7], [-41.1, 2560.8, 1.7], [-43.6, 2553.4, 2], [-48.6, 2555.3, 2], [-51.0, 2559.4, 1.9], [-57.2, 2563.1, 1.9], [-61.3, 2564.4, 1.9], [-26.3, 2557.4, 1.8], [-32.5, 2559.9, 1.6], [20.6, 2561.9, 1.9], [16.9, 2569.7, 1.9], [13.2, 2578.0, 1.9], [8.3, 2587.0, 1.9], [-57.2, 2574.7, 1.9], [-52.7, 2578.0, 1.9], [-53.9, 2582.9, 1.9], [-49.0, 2584.2, 1.5], [-55.6, 2571.8, 1.6], [5.8, 2569.7, 1.4], [2.9, 2585.4, 1.5], [-15.2, 2559.9, 1.3], [-8.6, 2555.3, 1.4], [2.1, 2558.6, 1.2], [5.0, 2595.3, 1.9], [0.3, 2603.2, 1.9], [-3.9, 2612.9, 1.9], [-8.5, 2621.3, 1.9], [-12.7, 2630.6, 1.9], [-15.9, 2638.5, 1.9], [-19.2, 2645.0, 1.9], [-24.3, 2649.6, 1.9], [-45.6, 2591.1, 1.5], [-46.1, 2596.2, 1.5], [0.8, 2588.3, 1.4], [-6.2, 2605.5, 1.4], [-8.5, 2611.7, 1.4], [-14.5, 2614.3, 1.3], [-36.8, 2633.8, 1.6], [-32.2, 2635.2, 1.6], [-30.8, 2640.3, 1.5], [-35.4, 2640.8, 1.5], [-26.1, 2641.3, 1.5], [-29.9, 2645.0, 1.5], [-23.4, 2642.2, 1.4], [-16.9, 2594.8, 2.6], [-26.1, 2597.2, 1.6], [-66.1, 2594.4, 1.8], [-63.7, 2602.3, 1.8], [-59.6, 2615.7, 1.8], [-57.0, 2623.2, 1.8], [-54.0, 2631.0, 1.8], [-51.9, 2638.5, 1.8], [-45.6, 2655.6, 1.8], [-42.4, 2663.1, 1.8]];
export const AMP_FIRS: Pt[] = [[20.6, 2552.4], [18.2, 2554.5], [22.7, 2554.1]];

/** Portico, a steel frame in the summer of 2026, and the flooded pit of 100 Salt Street, where work stopped in 2023. */
export const PORTICO: Pt[] = [[-3.4, 2422.4], [62.8, 2393.7], [80.8, 2437.6], [79.5, 2449.2], [43.6, 2515.7], [33.8, 2514.4]];
export const PIT: Pt[] = [[98.9, 2582.6], [41.9, 2554.5], [3.7, 2631.8], [55.8, 2659.3], [68.2, 2645.7]];

/** Whether the old paving here was dug away. */
export const isDug = (x: number, z: number): boolean => x > -70 && x < 102 && z > 2525 && z < 2662 && (insideRing(AMP_RIM, x, z) || insideRing(PIT, x, z));

/** Height above the sea of the streets around, the walk, the pond and the water in the pit. */
export const STREET = 2.86;
export const WALK = 0.78;
export const POND = 0.3;
export const PIT_WATER = 1.05;
export const RISE = (STREET + 0.04 - WALK) / 6;
export const WALK_HALF = 1.5;
/** The ground is level this far to both sides of the middle of the walk. */
const FLAT = WALK_HALF + 1.7;

export function insideRing(ring: Pt[], x: number, z: number): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, zi], [xj, zj]] = [ring[i], ring[j]];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) odd = !odd;
  }
  return odd;
}

/** Distance to a line, closed into a ring or not. */
export function away(line: Pt[], x: number, z: number, closed = true): number {
  let best = Infinity;
  for (let i = closed ? 0 : 1; i < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[(i || line.length) - 1], line[i]];
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
}

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** The ground of the amphitheater and the pit, given how high the land was before. */
export function dugGround(x: number, z: number, land: number): number {
  if (insideRing(PIT, x, z)) return land + (-0.35 - land) * smooth(away(PIT, x, z) / 4.5);
  if (!insideRing(AMP_RIM, x, z)) return land;
  const low = WALK - 0.24;
  const walk = away(AMP_PATH, x, z);
  if (insideRing(AMP_PATH, x, z) || walk < FLAT) {
    if (walk < FLAT) return low;
    const water = away(AMP_POND, x, z);
    if (insideRing(AMP_POND, x, z)) return POND - 0.75 * smooth(water / 3.5) - 0.02;
    return low + (POND + 0.04 - low) * smooth((walk - FLAT) / (walk - FLAT + water));
  }
  const [out, up] = [walk - FLAT, away(AMP_RIM, x, z)];
  const slope = low + (land - low) * smooth(out / (out + up)) * 0.55 + (land - low) * (out / (out + up)) * 0.45;
  // Under the terraces the ground stays below their floors, also between the points of the coarse grid it is kept on
  let floor = Infinity;
  for (let k = 0; k < 5; k++) if (inTerrace(k, x, z) || away([...AMP_WALLS[k], ...AMP_WALLS[k + 1].slice().reverse()], x, z) < 2.2) floor = Math.min(floor, WALK + RISE * (k + 1) - 0.45);
  return Math.min(slope, floor);
}

/** Seat walls run out toward their ends; a floor behind each one. */
const inTerrace = (k: number, x: number, z: number): boolean => insideRing([...AMP_WALLS[k], ...AMP_WALLS[k + 1].slice().reverse()], x, z);

/** Which terrace a spot is on, 0 to 4, or -1. */
export function terraceAt(x: number, z: number): number {
  if (x < -20 || x > 16 || z < 2542 || z > 2580) return -1;
  for (let k = 0; k < 5; k++) if (inTerrace(k, x, z)) return k;
  return -1;
}

/** Height of the walk, the stage and the terraces, or null where the ground itself is walked on. */
export function ampFloor(x: number, z: number): number | null {
  if (x < -68 || x > 28 || z < 2527 || z > 2650) return null;
  const k = terraceAt(x, z);
  if (k >= 0) return WALK + RISE * (k + 1);
  if (insideRing(AMP_STAGE, x, z)) return WALK + 0.06;
  if (away(AMP_PATH, x, z) < WALK_HALF) return WALK + 0.02;
  if (insideRing(AMP_EDGE, x, z) && !insideRing(AMP_RIM, x, z)) return STREET + 0.08;
  return null;
}
