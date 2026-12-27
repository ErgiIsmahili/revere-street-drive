/**
 * How Revere's streets look underfoot: pavement age, curbs, sidewalks, driveway cuts and yard edges.
 *
 * Surface, condition, curbs and sidewalk widths come from the state's road inventory (`getStreetRecord`).
 * Vertex colors carry the facts to the shaders: wear or age, kind, and a number that differs per street.
 */
import * as THREE from 'three';
import { getSegmentSidewalkWidths, getStreetRecord, isBeachBoulevard, isOceanCoordinate, REVERE_CITY, RoadData, SIDEWALK_HEIGHT } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { onBump, walkWidthAt } from '../data/beachBoulevard';
import { circleRise } from '../data/eliotCircle';
import { buildChunkedBufferMeshes, GeomBuffersLike, SpatialChunkManager } from './spatialChunks';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import { isPavedYard } from './revereHouses';
import { season } from './season';
import { WEAR_NOISE } from './wear';

type Code = [number, number, number];

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/** [wear, kind, seed]: wear 0 is fresh asphalt and 1 is broken up; kind 0 asphalt, 0.5 chip seal, 1 gravel. */
export function pavementCode(road: RoadData, index: number): Code {
  const record = getStreetRecord(road);
  const seed = Math.round(hash(index) * 511) / 512;
  const spread = (seed - 0.5) * 0.24;
  const wear = [0.55, 0.1, 0.5, 0.86, 1][record.condition] + spread;
  const kind = record.surface === 'treated' ? 0.5 : record.surface === 'gravel' || record.surface === 'earth' ? 1 : 0;
  return [Math.max(0, Math.min(1, wear)), kind, seed];
}

/** [age, kind, seed]: kind 0 poured concrete, 1 asphalt. Streets without curbs often have asphalt walks. */
export function walkCode(road: RoadData, index: number, side: 1 | -1): Code {
  const record = getStreetRecord(road);
  const seed = Math.round(hash(index * 2 + (side === 1 ? 0.37 : 0.11)) * 511) / 512;
  const curb = record.curb[side === 1 ? 1 : 0];
  const age = [0.5, 0.18, 0.5, 0.8, 0.9][record.condition] + (seed - 0.5) * 0.4;
  return [Math.max(0, Math.min(1, age)), !curb && seed < 0.55 ? 1 : 0, seed];
}

/** Height of the sidewalk above the ground: a granite curb, or nearly flush where there is none. */
export function walkTop(road: RoadData, side: 1 | -1): number {
  return getStreetRecord(road).curb[side === 1 ? 1 : 0] ? SIDEWALK_HEIGHT : 0.135;
}

/** Width of the bare curbstone on streets that have a curb but no sidewalk. */
export const CURB_ONLY = 0.17;

// ---------------------------------------------------------------- driveways

export interface Driveway {
  x: number;
  z: number;
  half: number;
}
const MOUTHS = 16;
const mouths = new Map<string, Driveway[]>();

/** Notes where a driveway meets the street, so the curb drops there. */
export function addDriveway(x: number, z: number, half: number): void {
  const key = `${Math.floor(x / MOUTHS)},${Math.floor(z / MOUTHS)}`;
  const list = mouths.get(key);
  if (list) list.push({ x, z, half });
  else mouths.set(key, [{ x, z, half }]);
}

export function drivewaysNear(x: number, z: number, reach: number): Driveway[] {
  const out: Driveway[] = [];
  const n = Math.ceil(reach / MOUTHS);
  const [gx, gz] = [Math.floor(x / MOUTHS), Math.floor(z / MOUTHS)];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const d of mouths.get(`${gx + i},${gz + j}`) ?? []) if (Math.hypot(d.x - x, d.z - z) < reach) out.push(d);
  return out;
}

/** Stretches [from, to] in meters along a sidewalk edge where driveways cross it, close ones joined. */
export function drivewayGaps(ax: number, az: number, tx: number, tz: number, nx: number, nz: number, from: number, to: number): [number, number][] {
  const mid = (from + to) / 2;
  const gaps: [number, number][] = [];
  for (const d of drivewaysNear(ax + tx * mid, az + tz * mid, (to - from) / 2 + 5)) {
    const [dx, dz] = [d.x - ax, d.z - az];
    if (Math.abs(dx * nx + dz * nz) > 2.4) continue;
    const s = dx * tx + dz * tz;
    if (s + d.half > from && s - d.half < to) gaps.push([s - d.half, s + d.half]);
  }
  gaps.sort((a, b) => a[0] - b[0]);
  const joined: [number, number][] = [];
  for (const g of gaps) {
    const last = joined[joined.length - 1];
    if (last && g[0] - last[1] < 1.6) last[1] = Math.max(last[1], g[1]);
    else joined.push(g);
  }
  return joined;
}

/** How much wider than the usual 1.6 m the sidewalk beside a point is, so front yards start where it ends. */
export function extraWalk(x: number, z: number, roadGrid: RoadClearanceGrid): number {
  const near = roadGrid.nearestRoad(x, z);
  if (!near) return 0;
  const road = REVERE_CITY.roads[near.road];
  const { leftW, rightW } = getSegmentSidewalkWidths(road, near.nx);
  return (near.side === 1 ? rightW : leftW) - 1.6;
}

/** Ground height for walking on or beside a street, or null away from streets. */
export function groundRise(x: number, z: number, roadGrid: RoadClearanceGrid): number | null {
  const circle = circleRise(x, z);
  if (circle !== null) return circle;
  const near = roadGrid.nearestRoad(x, z);
  if (!near || near.clear > 9) return null;
  const road = REVERE_CITY.roads[near.road];
  if (near.clear > 5 && !isBeachBoulevard(road)) return null;
  const record = getStreetRecord(road);
  if (near.clear < 0.05) return onBump(x, z) ? walkTop(road, near.side) : 0.1;
  const curb = record.curb[near.side === 1 ? 1 : 0];
  const w = walkWidthAt(road, near.nx, near.side, x, z) || (curb && record.known ? CURB_ONLY : 0);
  if (w === 0) return 0.06;
  const top = walkTop(road, near.side);
  if (near.clear <= w) return drivewaysNear(x, z, 1.6 + w).length ? 0.1 : top;
  return Math.max(0.05, top - ((near.clear - w) / VERGE) * (top - 0.05));
}

/** World height of the ground or sidewalk at a point, for anything that stands beside a street. */
export const standAt = (x: number, z: number, roadGrid: RoadClearanceGrid): number => getTerrainHeight(x, z) + (groundRise(x, z, roadGrid) ?? 0.05);

// ---------------------------------------------------------------- pavement and sidewalk looks

const NOISE = /* glsl */ `
  uniform float uWear;
  ${WEAR_NOISE}
  float rgHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  vec2 rgHash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
`;

/** Declarations for the road shader. */
export const ROAD_PARS = /* glsl */ `
  ${NOISE}
  /** Distance to the nearest crack in a web of small broken pieces. */
  float rgWeb(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float a = 8.0, b = 8.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 r = g + rgHash2(i + g) - f;
      float d = dot(r, r);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return sqrt(b) - sqrt(a);
  }
`;

/** What years of traffic add: stretches paved at different times, polished wheel tracks, oil, cuts to the houses, long cracks and grit along the curb. */
const ROAD_USE = /* glsl */ `
      if (uWear > 0.5) {
        float pa = fwidth(across) * 8.0 + 0.004, pl = fwidth(along) + 0.004;
        // Paved in stretches, some years apart
        base *= 0.90 + 0.20 * wearHash(vec2(floor(along / 83.0 + rgSeed * 19.0), rgSeed * 71.0));
        base *= 0.86 + 0.28 * wearNoise(rvW * 0.33 + 7.0);
        // Tires polish two tracks in each lane, and what drips out of cars darkens the middle between them
        float lane = abs(across - 0.5) - 0.21;
        base *= 1.0 + 0.09 * (1.0 - smoothstep(0.02, 0.06, abs(abs(lane) - 0.095)));
        base *= 1.0 - (0.10 + 0.14 * wearNoise(vec2(along * 0.19, rgSeed * 33.0))) * (1.0 - smoothstep(0.01, 0.07, abs(lane)));
        // Cuts where a house got a new gas or water line, from the middle of the street to one curb
        float cutAt = along / 23.0 + rgSeed * 43.0;
        vec2 r5 = rgHash2(vec2(floor(cutAt), rgSeed * 67.0));
        if (r5.x < 0.18 + 0.42 * rgWear) {
          float d = max(abs((fract(cutAt) - 0.5) * 23.0 - (r5.y - 0.5) * 16.0) - 0.38, (0.5 - (r5.y > 0.5 ? across : 1.0 - across)) * 8.0);
          float hard = max(pa, pl);
          base = mix(base, soft * grain * (fract(r5.x * 31.0) < 0.7 ? 0.62 : 1.25), 0.85 * (1.0 - smoothstep(-hard, hard, d)));
          base *= 1.0 - 0.4 * (1.0 - smoothstep(0.012, 0.03 + hard, abs(d)));
        }
        // Long cracks that wander along the street, some of them filled
        for (int i = 0; i < 2; i++) {
          float k = float(i);
          float at = 0.24 + 0.5 * wearHash(vec2(k, rgSeed * 83.0)) + (wearNoise(vec2(along * 0.11, k * 9.0 + rgSeed * 40.0)) - 0.5) * 0.16 + (wearNoise(vec2(along * 1.9, k * 5.0)) - 0.5) * 0.018 + (wearNoise(vec2(along * 9.0, k * 5.0)) - 0.5) * 0.005;
          float d = abs(across - at) * 8.0;
          float open = smoothstep(0.50, 0.58, wearNoise(vec2(along * 0.06 + k * 31.0, rgSeed * 77.0)) + 0.25 * (rgWear - 0.5));
          base *= 1.0 - 0.6 * open * (1.0 - smoothstep(0.003 + 0.014 * k, 0.009 + 0.018 * k + pa, d)) * min(1.0, 0.02 / pa);
        }
        // Oil where cars park, and sand and grit washed to the curb
        float curb = min(across, 1.0 - across) * 8.0;
        float stall = floor(along / 5.8 + rgSeed * 29.0);
        vec2 r6 = rgHash2(vec2(stall, step(0.5, across) + rgSeed * 13.0));
        if (r6.x < 0.45) {
          vec2 q = vec2((fract(along / 5.8 + rgSeed * 29.0) - 0.3 - 0.4 * r6.y) * 5.8, curb - 1.05);
          base *= 1.0 - 0.45 * r6.y * (1.0 - smoothstep(0.12, 0.55, length(q * vec2(0.75, 1.0)) + 0.35 * (wearNoise(rvW * 4.0) - 0.5)));
        }
        base = mix(base, vec3(0.150, 0.136, 0.112) * (0.6 + 0.8 * speck), 0.55 * (1.0 - smoothstep(0.05, 0.55, curb + 0.5 * (wearNoise(rvW * 1.7) - 0.5))));
        // Paint goes where tires cross it, in some stretches more than in others
        chipped = 0.55 * (wearNoise(rvW * 0.5) - 0.42) + 0.42 * (wearNoise(rvW * 13.0) - 0.5) * (1.0 - smoothstep(0.03, 0.08, rvFoot)) + 0.14;
      }
`;

/**
 * Goes in place of the crack and grain steps. Needs `rvW` (world position), `rvFoot` (how much of it one pixel covers), `rvGrainHi`, `rvGrainMid`,
 * `rvMacroWear` and `rvRoadNoise`, and the street's facts in `vColor`. Phones leave out what `worn` adds.
 */
export const roadLook = (worn: boolean): string => /* glsl */ `
  float rgWear = vColor.r, rgKind = vColor.g, rgSeed = floor(vColor.b * 512.0 + 0.5) / 512.0; // blending between corners must not disturb the seed
  {
    float along = vMapUv.y * 14.0, across = vMapUv.x;
    float near = 1.0 - smoothstep(18.0, 70.0, length(vViewPosition));
    float chipped = 0.0;
    vec3 sharp = diffuseColor.rgb;
    // Plain asphalt between the lines: the darker of two spots, since a lane line can cross either one
    vec3 soft = diffuse * min(textureLod(map, vec2(uPlain.x, vMapUv.y), 5.0).rgb, textureLod(map, vec2(uPlain.y, vMapUv.y), 5.0).rgb);
    float light = dot(sharp, vec3(0.299, 0.587, 0.114)) - dot(soft, vec3(0.299, 0.587, 0.114));
    float paint = smoothstep(0.10, 0.22, light);
    // Fresh asphalt hides the photo's cracks; older asphalt shows them
    vec3 base = mix(soft, sharp, (1.0 - paint) * smoothstep(0.36, 0.9, rgWear) * 0.85);
    float tiny = 1.0 - smoothstep(0.007, 0.021, rvFoot);
    float speck = mix(0.5, rgHash(floor(rvW * 48.0)), tiny);
    float grain = 0.72 + 0.16 * rvGrainHi + 0.12 * rvGrainMid + 0.28 * speck;
    float tone = mix(0.60, 1.36, rgWear) * (0.82 + 0.36 * fract(rgSeed * 7.3)) * (0.88 + 0.24 * rvMacroWear);
    float track = 1.0 - smoothstep(0.05, 0.13, abs(abs(across - 0.5) - 0.21));
    base *= tone * grain;
    if (rgKind > 0.75) {
      // Gravel and dirt lanes, packed down where cars drive
      float stones = rgHash(floor(rvW * 26.0));
      float dirt = rvRoadNoise(rvW * 0.55 + rgSeed * 40.0);
      base = mix(vec3(0.118, 0.100, 0.078), vec3(0.205, 0.188, 0.160), dirt) * (0.66 + 0.46 * mix(0.5, stones, 1.0 - smoothstep(0.013, 0.038, rvFoot)) + 0.24 * rvGrainMid);
      base *= mix(0.92, 1.16, track);
      // Grass down the middle and along the edges, where tires don't reach
      float side = abs(across - 0.5) * 2.0;
      float quiet = max(1.0 - smoothstep(0.0, 0.26, side), smoothstep(0.70, 1.0, side));
      float grass = rvRoadNoise(rvW * 0.9) * 0.45 + rvRoadNoise(rvW * 4.3) * 0.35 + rvGrainHi * 0.2;
      base = mix(base, vec3(0.105, 0.128, 0.050) * (0.7 + 0.6 * stones), smoothstep(0.78, 1.06, grass + quiet * 0.5) * 0.85);
      paint = 0.0;
    } else {
      base *= mix(1.0, 0.90, track * (1.0 - rgKind));
      if (rgKind > 0.25) {
        // Chip seal: pale stones rolled into tar, worn smooth and dark in the wheel tracks
        float chips = mix(0.5, rgHash(floor(rvW * 34.0)), 1.0 - smoothstep(0.010, 0.030, rvFoot));
        base = mix(base, soft * vec3(1.62, 1.54, 1.42) * (0.70 + 0.52 * chips), 0.72) * mix(1.0, 0.80, track);
      }
      if (vMapUv.y > 0.0) { // the round pieces that join streets sit below zero and stay plain
      float px = fwidth(along) + 0.012;
      // Square repairs
      float cell = floor(along / 11.0 + rgSeed * 37.0);
      float inCell = (fract(along / 11.0 + rgSeed * 37.0) - 0.5) * 11.0;
      vec2 r1 = rgHash2(vec2(cell, rgSeed * 91.0)), r2 = rgHash2(vec2(cell + 0.5, rgSeed * 57.0));
      if (r1.x < 0.06 + 0.42 * rgWear) {
        vec2 q = abs(vec2(inCell - (r1.y - 0.5) * 4.0, (across - 0.16 - r2.x * 0.68) * 8.0)) - vec2(0.7 + r2.y * 2.1, 0.45 + r1.y * 0.9);
        float d = max(q.x, q.y);
        base = mix(base, soft * grain * (r2.y < 0.65 ? 0.58 + 0.2 * r2.y : 1.28), 1.0 - smoothstep(-px, px, d));
        base *= 1.0 - 0.45 * (1.0 - smoothstep(0.02, 0.05 + px, abs(d)));
      }
      // Long narrow trenches where gas and water lines were dug up
      float block = floor(along / 57.0 + rgSeed * 11.0);
      vec2 r3 = rgHash2(vec2(block, rgSeed * 23.0));
      if (r3.x < 0.55 * smoothstep(0.15, 0.45, rgWear)) {
        float d = abs(across - 0.2 - 0.6 * r3.y) * 8.0 - 0.38;
        float pw = fwidth(across) * 8.0 + 0.004;
        base = mix(base, soft * grain * (fract(r3.y * 7.0) < 0.6 ? 0.66 : 1.2), 1.0 - smoothstep(-0.02, 0.02 + pw, d));
        base *= 1.0 - 0.35 * (1.0 - smoothstep(0.01, 0.04 + pw, abs(d)));
      }
      // Tar poured along cracks on middle-aged streets: across the road, and along the seams between lanes
      float tar = 0.0;
      float step1 = along / 7.3 + rgSeed * 51.0;
      vec2 r4 = rgHash2(vec2(floor(step1), rgSeed * 31.0));
      if (r4.x < 0.62) {
        float d = abs((fract(step1) - 0.5) * 7.3 - (r4.y - 0.5) * 3.2 - (rvRoadNoise(vec2(across * 5.0, floor(step1) * 9.0)) - 0.5) * 0.6 - (rvRoadNoise(vec2(across * 31.0, floor(step1) * 5.0)) - 0.5) * 0.16);
        float from = fract(r4.x * 9.0) * 0.5;
        tar = (1.0 - smoothstep(0.025, 0.045 + px, d)) * step(from, across) * step(across, from + 0.35 + 0.65 * r4.y);
      }
      float seam = abs(across - 0.5 - (rvRoadNoise(vec2(along * 0.22, rgSeed * 60.0)) - 0.5) * 0.10) * 8.0;
      tar = max(tar, (1.0 - smoothstep(0.025, 0.045 + fwidth(across) * 8.0, seam)) * step(0.48, rvRoadNoise(vec2(along * 0.045, rgSeed * 90.0))));
      tar *= smoothstep(0.28, 0.42, rgWear) * step(0.3, rgSeed) * (1.0 - rgKind);
      base *= 1.0 - 0.58 * tar;
      ${worn ? ROAD_USE : ''}
      }
      // Broken-up patches on streets the state calls deficient
      float broken = smoothstep(0.66, 0.90, rgWear) * smoothstep(0.52, 0.72, rvRoadNoise(rvW * 0.21 + rgSeed * 13.0) + 0.12 * track);
      if (broken * near > 0.02) base *= 1.0 - 0.50 * broken * near * (1.0 - smoothstep(0.03, 0.11, rgWeb(rvW * 3.1)));
    }
    vec3 line = mix(sharp, base, clamp(rgWear * 0.75 - 0.15 + 0.35 * (rvGrainMid - 0.5) + chipped, 0.0, 0.84));
    diffuseColor.rgb = mix(base, line, paint);
  }
`;

export const WALK_PARS = NOISE;

/** Stains, gum, slabs patched with asphalt, dirt in the joints and along the walls, and scuffs of tires on the curbstone. */
const WALK_USE = /* glsl */ `
    if (uWear > 0.5) {
      vec2 in01 = vec2(fract(vMapUv.x), fract(vMapUv.y * 4.0));
      float soft = wearNoise(w * 0.75) * 0.6 + wearNoise(w * 2.6 + 9.0) * 0.4;
      if (stone > 0.5) diffuseColor.rgb *= 1.0 - 0.34 * smoothstep(0.50, 0.75, wearNoise(w * 1.6 + 3.0)) * (0.5 + 0.5 * wearNoise(w * 11.0));
      else {
        if (vColor.g < 0.5 && fract(r.y * 17.0) < 0.01 + 0.035 * age) diffuseColor.rgb = vec3(0.075, 0.076, 0.079) * (0.75 + 0.5 * mix(0.5, wearHash(floor(w * 45.0)), tiny));
        diffuseColor.rgb *= 1.0 - (0.14 + 0.26 * age) * smoothstep(0.38, 0.68, soft);
        // Darker blots of what was spilled
        diffuseColor.rgb *= 1.0 - 0.30 * smoothstep(0.70, 0.78, wearNoise(w * 1.15 + 61.0) + 0.12 * (wearNoise(w * 7.0) - 0.5));
        diffuseColor.rgb *= 1.0 - 0.20 * smoothstep(0.80, 1.0, in01.x + 0.25 * (soft - 0.5));
        float joint = min(in01.y, 1.0 - in01.y) * 1.5;
        diffuseColor.rgb *= 1.0 - (0.08 + 0.16 * age) * (1.0 - smoothstep(0.0, 0.14, joint + 0.10 * (soft - 0.5)));
        // Gum, black with age
        float close = 1.0 - smoothstep(7.0, 20.0, length(vViewPosition));
        if (close > 0.0) {
          vec2 at = floor(w * 2.9), g = rgHash2(at);
          float d = length((fract(w * 2.9) - 0.2 - 0.6 * g) / 2.9);
          diffuseColor.rgb *= 1.0 - 0.5 * close * step(wearHash(at + 31.0), 0.30) * (1.0 - smoothstep(0.010 + 0.012 * g.x, 0.018 + 0.014 * g.x, d));
        }
      }
    }
`;

/** Slabs of different ages, cracks, stains and weeds in the joints, or a plain asphalt walk. Phones leave out what `worn` adds. */
export const walkLook = (worn: boolean): string => /* glsl */ `
  {
    float age = vColor.r, seed = floor(vColor.b * 512.0 + 0.5) / 512.0;
    float near = 1.0 - smoothstep(12.0, 45.0, length(vViewPosition));
    vec2 w = vRevereWalkPos.xz;
    float tiny = 1.0 - smoothstep(0.008, 0.024, max(fwidth(w.x), fwidth(w.y)));
    float slab = floor(vMapUv.y * 4.0) + floor(vMapUv.x) * 17.0;
    vec2 r = rgHash2(vec2(slab, seed * 997.0));
    float stone = step(fract(vMapUv.x), 0.109);
    float blotch = rgHash(floor(w * 2.0)) * 0.25 + rgHash(floor(w * 0.7)) * 0.4;
    if (vColor.g > 0.5) {
      float grit = mix(0.5, rgHash(floor(w * 40.0)), tiny);
      diffuseColor.rgb = vec3(0.135, 0.137, 0.142) * mix(0.72, 1.5, age) * (0.82 + 0.34 * grit) * (0.94 + 0.16 * blotch);
    } else if (stone < 0.5) {
      float tone = mix(1.10, 0.80, age) * (0.93 + 0.14 * r.x) * (r.y < 0.10 + 0.08 * age ? 1.14 : 1.0) * (r.y > 0.93 ? 0.86 : 1.0);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.98, 0.955, 0.905), age) * tone * (1.0 - 0.10 * age * blotch);
      vec2 in01 = vec2(fract(vMapUv.x), fract(vMapUv.y * 4.0));
      // A crack from side to side in some slabs
      if (fract(r.x * 13.0) < age * 0.42) {
        float bend = (rgHash(floor(vec2(in01.x * 7.0, slab))) - 0.5) * 0.05;
        float d = abs(in01.y - 0.25 - 0.5 * r.y - (in01.x - 0.5) * (r.x - 0.5) * 0.9 - bend);
        diffuseColor.rgb *= 1.0 - 0.55 * near * (1.0 - smoothstep(0.003, 0.013, d));
      }
      // Weeds and dirt in the joints of old walks
      float joint = min(in01.y, 1.0 - in01.y);
      float weed = smoothstep(0.55, 0.9, age) * (1.0 - smoothstep(0.004, 0.035, joint)) * step(0.55, rgHash(floor(w * 5.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, ${season() === 'winter' ? 'vec3(0.17, 0.142, 0.085)' : 'vec3(0.10, 0.135, 0.05)'}, weed * near * 0.8);
    }
    ${worn ? WALK_USE : ''}
  }
`;

// ---------------------------------------------------------------- yard edges and road shoulders

/** How far the yard takes to come down from the sidewalk. */
const VERGE = 0.8;

const newBuf = (): GeomBuffersLike => ({ positions: [], normals: [], uvs: [], indices: [] });

/** Loose stones, sand and grass creeping over the edge of a street with no curb. */
function shoulderTexture(): THREE.CanvasTexture {
  const [W, H] = [512, 128];
  const c = document.createElement('canvas');
  [c.width, c.height] = [W, H];
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  const wave = (x: number, k: number, p: number): number => Math.sin((x / W) * Math.PI * 2 * k + p);
  for (let x = 0; x < W; x++) {
    const inner = 0.2 + 0.09 * wave(x, 3, 1) + 0.06 * wave(x, 11, 4) + 0.04 * wave(x, 29, 2);
    const outer = 0.76 + 0.1 * wave(x, 4, 2.2) + 0.06 * wave(x, 13, 0.4) + 0.04 * wave(x, 31, 5);
    for (let y = 0; y < H; y++) {
      const v = y / H;
      const n = Math.random();
      const i = (y * W + x) * 4;
      const green = v > 0.5 + 0.12 * wave(x, 9, 3) && Math.random() < (v - 0.35) * 1.3;
      const s = 0.72 + n * 0.5;
      const col = green ? [74, 88, 42] : n > 0.93 ? [186, 180, 168] : [122, 112, 96];
      for (let k = 0; k < 3; k++) img.data[i + k] = Math.min(255, col[k] * s);
      const edge = Math.min((v - inner) / 0.16, (outer - v) / 0.2);
      img.data[i + 3] = 255 * Math.max(0, Math.min(1, edge + (n - 0.5) * 0.9));
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Collects yard edges and shoulders while the sidewalks are laid. */
export class StreetEdges {
  private yards = newBuf();
  private shoulders = newBuf();

  constructor(
    private readonly roadGrid: RoadClearanceGrid,
    private readonly collider: SpatialColliderGrid,
    private readonly worldW: number,
    private readonly worldD: number
  ) {}

  private strip(buf: GeomBuffersLike, p: [number, number, number][], uv: number[], nx: number, nz: number, tilt: number): void {
    const base = buf.positions.length / 3;
    for (const [x, y, z] of p) buf.positions.push(x, y, z);
    const l = Math.hypot(tilt, 1);
    for (let i = 0; i < 4; i++) buf.normals.push((nx * tilt) / l, 1 / l, (nz * tilt) / l);
    buf.uvs.push(...uv);
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Lawn sloping up to the outer edge of a sidewalk or curb between two points, at heights h0 and h1. */
  public yard(x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, h0: number, h1: number, road: number): void {
    const [mx, mz] = [(x0 + x1) / 2 + nx * 0.35, (z0 + z1) / 2 + nz * 0.35];
    if (Math.max(h0, h1) < 0.09 || isPavedYard(mx, mz) || this.collider.touches(mx, mz, 0.3)) return;
    if (this.roadGrid.minOtherRoadClearance(mx + nx * 0.4, mz + nz * 0.4, road) < 0.25) return;
    const pts: [number, number, number][] = [
      [x0, getTerrainHeight(x0, z0) + h0 - 0.025, z0],
      [x0 + nx * VERGE, getTerrainHeight(x0 + nx * VERGE, z0 + nz * VERGE) - 0.03, z0 + nz * VERGE],
      [x1 + nx * VERGE, getTerrainHeight(x1 + nx * VERGE, z1 + nz * VERGE) - 0.03, z1 + nz * VERGE],
      [x1, getTerrainHeight(x1, z1) + h1 - 0.025, z1],
    ];
    const uv = pts.flatMap(([x, , z]) => [x / this.worldW + 0.5, 0.5 - z / this.worldD]);
    this.strip(this.yards, pts, uv, nx, nz, 0.24);
  }

  /** Ragged gravel edge where the pavement just stops. `s` is the distance along the street. */
  public shoulder(x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, roadY: number, s: number, road: number): void {
    const [mx, mz] = [(x0 + x1) / 2 + nx * 0.4, (z0 + z1) / 2 + nz * 0.4];
    if (isOceanCoordinate(mx, mz) || this.roadGrid.minOtherRoadClearance(mx, mz, road) < 0.3 || this.collider.touches(mx, mz, 0.1)) return;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const y = (x: number, z: number, h: number): [number, number, number] => [x, getTerrainHeight(x, z) + h, z];
    this.strip(
      this.shoulders,
      [y(x0 - nx * 0.5, z0 - nz * 0.5, roadY + 0.02), y(x0 + nx * 0.95, z0 + nz * 0.95, 0.022), y(x1 + nx * 0.95, z1 + nz * 0.95, 0.022), y(x1 - nx * 0.5, z1 - nz * 0.5, roadY + 0.02)],
      [s / 6, 0, s / 6, 1, (s + len) / 6, 1, (s + len) / 6, 0],
      nx, nz, 0.03
    );
  }

  public build(parent: THREE.Object3D, chunkMgr: SpatialChunkManager, ground: THREE.Material, finish: (b: GeomBuffersLike, fixWinding?: boolean) => THREE.BufferGeometry): void {
    buildChunkedBufferMeshes(this.yards, ground, parent, chunkMgr, finish, { chunkSize: 300, fixWinding: true, maxDist: 190, receiveShadow: true });
    const map = shoulderTexture();
    const mat = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const m of buildChunkedBufferMeshes(this.shoulders, mat, parent, chunkMgr, finish, { chunkSize: 300, fixWinding: true, maxDist: 210, receiveShadow: true })) m.renderOrder = 1;
  }
}
