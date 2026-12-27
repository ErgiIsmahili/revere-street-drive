/** White and red paint on the streets that were measured on the state's 2025 aerial photo. */
import * as THREE from 'three';
import { BROADWAY_HALF, broadwayCrossings, busLane, keepClear } from '../data/broadway';
import type { Pt, Spot } from '../data/measuredLine';
import { asphaltAt, streetBoxes, streetCrossings, streetLines } from '../data/measuredStreets';

/** Lays one flat piece by its four corners, in order around it. */
export type Lay = (corners: Pt[], uv?: Pt[]) => void;

const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const off = (s: Spot, side: number, along = 0): Pt => [s.x + s.n[0] * side + s.u[0] * along, s.z + s.n[1] * side + s.u[1] * along];

/** A crosswalk between two points on opposite curbs: two lines across, and bars between them the way the cars go. */
export function ladder(lay: Lay, west: Pt, east: Pt, u: Pt): void {
  const long = Math.hypot(east[0] - west[0], east[1] - west[1]);
  const at = (t: number, along: number): Pt => {
    const p = mix(west, east, t);
    return [p[0] + u[0] * along, p[1] + u[1] * along];
  };
  const cuts = Math.max(2, Math.round(long / 3));
  for (let i = 0; i < cuts; i++) for (const a of [-1.55, 1.3]) lay([at(i / cuts, a), at((i + 1) / cuts, a), at((i + 1) / cuts, a + 0.25), at(i / cuts, a + 0.25)]);
  const bars = Math.floor(long / 1.15);
  for (let i = 0; i < bars; i++) {
    const [t, h] = [(i + 0.5) / bars, 0.22 / long];
    lay([at(t - h, -1.3), at(t + h, -1.3), at(t + h, 1.3), at(t - h, 1.3)]);
  }
}

/** The simpler kind of crosswalk: only the two lines across. */
export function twoLines(lay: Lay, a: Pt, b: Pt, u: Pt): void {
  for (const along of [-1.35, 1.35]) stripe(lay, [a[0] + u[0] * along, a[1] + u[1] * along], [b[0] + u[0] * along, b[1] + u[1] * along], 0.26);
}

/** Crosswalks, boxes to keep clear and lines of turn lanes on the streets of measuredStreets.ts. `layAt` lays at a height. */
export function paintStreets(layAt: (height: (x: number, z: number) => number) => Lay, ground: (x: number, z: number) => number): void {
  for (const c of streetCrossings()) (c.plain ? twoLines : ladder)(layAt(asphaltAt(c, ground)), c.north, c.south, c.u);
  for (const box of streetBoxes()) keepClearBox(layAt(ground), box);
  for (const { wide, dashed, line } of streetLines()) {
    if (!dashed) for (let i = 0; i + 1 < line.length; i++) stripe(layAt(ground), line[i], line[i + 1], wide);
    else {
      // Three meters of line, then nine without
      let gone = 0;
      let next = 0;
      for (let i = 0; i + 1 < line.length; i++) {
        const long = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
        for (; next + 3 <= gone + long; next += 12) if (next >= gone) stripe(layAt(ground), mix(line[i], line[i + 1], (next - gone) / long), mix(line[i], line[i + 1], (next + 3 - gone) / long), wide);
        gone += long;
      }
    }
  }
}

function keepClearBox(lay: Lay, corners: Pt[]): void {
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]]) stripe(lay, corners[a], corners[b], 0.2);
}

/** Outer edge of the driving lane beside the bus lane, and the width of the line there. */
const LANE = 3.5;
const LINE = 0.16;

/** Crosswalks, the bus and bike lane and the boxes to keep clear on Broadway. `words` lays pieces of BUS_WORDS. */
export function paintBroadway(white: Lay, red: Lay, words: Lay): void {
  for (const { west, east } of broadwayCrossings()) ladder(white, off(west, -BROADWAY_HALF + 0.2), off(east, BROADWAY_HALF - 0.2), west.u);
  const lane = busLane();
  for (const patch of lane.red) {
    for (let i = 0; i + 1 < patch.length; i++) {
      const [a, b] = [patch[i], patch[i + 1]];
      const middle = -(LANE + BROADWAY_HALF) / 2;
      red([off(a, -BROADWAY_HALF + 0.1), off(a, middle), off(b, middle), off(b, -BROADWAY_HALF + 0.1)]);
      red([off(a, middle), off(a, -LANE - LINE), off(b, -LANE - LINE), off(b, middle)]);
    }
    // One set of words for each longer patch, to be read on the way south
    const [south, north] = [patch[0], patch[patch.length - 1]];
    const long = Math.hypot(north.x - south.x, north.z - south.z);
    if (long < 11) continue;
    const m = patch[Math.floor(patch.length / 2)];
    const [l, r, h] = [-LANE - 0.65, -BROADWAY_HALF + 0.55, 3.3];
    for (const [v0, v1] of [[0, 0.5], [0.5, 1]]) {
      const [a0, a1] = [h * (2 * v0 - 1), h * (2 * v1 - 1)];
      words([off(m, l, a0), off(m, r, a0), off(m, r, a1), off(m, l, a1)], [[0, 1 - v0], [1, 1 - v0], [1, 1 - v1], [0, 1 - v1]]);
    }
  }
  for (const line of lane.line) for (let i = 0; i + 1 < line.length; i++) white([off(line[i], -LANE - LINE), off(line[i], -LANE), off(line[i + 1], -LANE), off(line[i + 1], -LANE - LINE)]);
  for (const line of lane.dotted) for (const s of line) white([off(s, -LANE - LINE, -0.3), off(s, -LANE, -0.3), off(s, -LANE, 0.3), off(s, -LANE - LINE, 0.3)]);
  for (const { south, north } of keepClear()) {
    const edge = BROADWAY_HALF - 0.5;
    keepClearBox(white, [off(south, -edge), off(south, edge), off(north, edge), off(north, -edge)]);
  }
}

function stripe(lay: Lay, a: Pt, b: Pt, wide: number): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round(long / 3));
  const s: Pt = [(-(b[1] - a[1]) / long) * (wide / 2), ((b[0] - a[0]) / long) * (wide / 2)];
  for (let i = 0; i < n; i++) {
    const [p, q] = [mix(a, b, i / n), mix(a, b, (i + 1) / n)];
    lay([[p[0] - s[0], p[1] - s[1]], [q[0] - s[0], q[1] - s[1]], [q[0] + s[0], q[1] + s[1]], [p[0] + s[0], p[1] + s[1]]]);
  }
}

/** The words on the bus lane. Drivers read them from the bottom up. */
export function busWords(): THREE.CanvasTexture {
  const [W, H] = [128, 384];
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f0eee8';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 60px Arial, Helvetica, sans-serif';
  ['ONLY', 'BIKE', 'BUS'].forEach((word, i) => {
    g.save();
    g.translate(W / 2, (H / 3) * (i + 0.5));
    const wide = g.measureText(word).width;
    g.scale(112 / wide, 2.05);
    g.fillText(word, 0, 3);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
