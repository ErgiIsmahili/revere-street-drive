/**
 * Revere's schools, one model each. Outlines are the real ones (see src/data/schoolSites.json), heights and roofs
 * were read off USGS aerial photos, and the walls, windows, doors and lettering follow photos of the buildings.
 * Photos were only looked at: everything here is drawn in code. What is a stand-in is listed in
 * docs/revere-parity-ledger.md.
 *
 * Every school is drawn in its own (u, v) frame: +u is roughly east, +v roughly south, y = 0 is the ground floor.
 */
import * as THREE from 'three';
import { REVERE_CITY } from '../data/revereCity';
import { SCHOOL_SITES, schoolToWorld } from '../data/schoolSites';
import { getTerrainHeight } from '../data/elevation';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import { releaseGeometryCpuArraysOnUpload, type SpatialChunkManager } from './spatialChunks';
import type { TreeSpot } from './revereTrees';
import { finishTex, flagTexture, makeCanvas, seeded } from './landmarkKit';
import { breathe } from './startup';
import {
  brick,
  faceAt,
  flat,
  GLASS_ROWS,
  panel,
  round,
  Shell,
  shift,
  SLOTS,
  TO_GROUND,
  type ArtRect,
  type Face,
  type Opening,
  type Paint,
  type Pt,
  type Row,
  type Slot,
  type Style,
  type Windows,
} from './schoolShell';

// ---------------------------------------------------------------------------
// Windows and doors: 8 kinds, 4 of each (lit, dark, blinds half down, blinds down)
// ---------------------------------------------------------------------------
const SASH = 0;
const RIBBON = 1;
const CURTAIN = 2;
const DARK = 3;
const HOPPER = 4;
const SMALL_PANES = 5;
const DOOR = 6;
const DARK_DOOR = 7;

function windowTextures(): [THREE.Texture, THREE.Texture] {
  const S = 128;
  const [c, g] = makeCanvas(S * 4, S * GLASS_ROWS);
  const [l, e] = makeCanvas(S * 2, (S * GLASS_ROWS) / 2);
  e.scale(0.5, 0.5);
  e.fillStyle = '#000';
  e.fillRect(0, 0, S * 4, S * GLASS_ROWS);
  const frames = ['#ece9e0', '#3b3a38', '#b9c0c4', '#23272b', '#e6e6e2', '#e9e4d8', '#d7dadb', '#2b2f33'];
  for (let kind = 0; kind < GLASS_ROWS; kind++) {
    for (let k = 0; k < 4; k++) {
      const [ox, oy] = [k * S, kind * S];
      g.fillStyle = frames[kind];
      g.fillRect(ox, oy, S, S);
      const pane = (x: number, y: number, w: number, h: number, blind: number): void => {
        const sky = g.createLinearGradient(0, oy + y, 0, oy + y + h);
        sky.addColorStop(0, kind === CURTAIN ? '#7f9bb0' : '#5d7184');
        sky.addColorStop(1, kind === CURTAIN ? '#3c5366' : '#242e38');
        g.fillStyle = sky;
        g.fillRect(ox + x, oy + y, w, h);
        const lit = k === 0 || k === 2;
        e.fillStyle = lit ? '#fff' : '#161310';
        e.fillRect(ox + x, oy + y, w, h);
        if (blind <= 0) return;
        g.fillStyle = k === 2 ? '#c9c4b4' : '#aeb0ac';
        g.fillRect(ox + x, oy + y, w, h * blind);
        g.fillStyle = 'rgba(0,0,0,0.10)';
        for (let y1 = 5; y1 < h * blind; y1 += 6) g.fillRect(ox + x, oy + y + y1, w, 1.5);
        e.fillStyle = lit ? '#b98f58' : '#120f0c';
        e.fillRect(ox + x, oy + y, w, h * blind);
      };
      const blind = [0, 0, 0.45, 0.8][k];
      if (kind === SASH) {
        pane(9, 8, 110, 53, blind > 0.5 ? 1 : blind * 2);
        pane(9, 67, 110, 53, blind > 0.5 ? 0.6 : 0);
      } else if (kind === SMALL_PANES) {
        for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) for (let m = 0; m < 2; m++) pane(9 + i * 37.5, 8 + j * 59 + m * 27, 34, 24, j === 0 && blind > 0.4 ? 1 : 0);
      } else if (kind === RIBBON) {
        pane(5, 5, 118, 82, blind);
        pane(5, 93, 118, 30, 0);
      } else if (kind === HOPPER) {
        pane(7, 7, 114, 74, blind);
        pane(7, 89, 114, 32, 0);
      } else if (kind === CURTAIN) {
        pane(4, 4, 120, 120, 0);
      } else if (kind === DARK) {
        pane(4, 4, 120, 120, k === 3 ? 0.3 : 0);
      } else {
        // Pair of glass doors, transom above
        pane(6, 5, 116, 20, 0);
        for (const x of [9, 68]) {
          pane(x, 34, 51, 82, 0);
          g.fillStyle = frames[kind];
          g.fillRect(ox + x, oy + 78, 51, 6);
          e.fillStyle = '#000';
          e.fillRect(ox + x, oy + 78, 51, 6);
        }
        g.fillStyle = 'rgba(0,0,0,0.45)';
        g.fillRect(ox + 62.5, oy + 30, 3, 98);
      }
    }
  }
  return [finishTex(c, false), finishTex(l, false)];
}

// ---------------------------------------------------------------------------
// Lettering, flag, clock: one shared sheet
// ---------------------------------------------------------------------------
interface ArtSpec {
  w: number;
  h: number;
  lines?: string[];
  fg?: string;
  bg?: string;
  font?: string;
  left?: boolean;
}

const SANS = 'Arial, Helvetica, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const ART: Record<string, ArtSpec> = {
  high: { w: 520, h: 42, lines: ['REVERE HIGH SCHOOL'], fg: '#16233f' },
  rumney: { w: 500, h: 36, lines: ['RUMNEY MARSH ACADEMY'], fg: '#f1ece4' },
  paul: { w: 500, h: 32, lines: ['PAUL REVERE INNOVATION SCHOOL'], fg: '#2b3140' },
  garfield: { w: 380, h: 36, lines: ['GARFIELD SCHOOL'], fg: '#8f2d2b', font: SERIF },
  mckinley: { w: 340, h: 36, lines: ['McKINLEY SCHOOL'], fg: '#4c443a', font: SERIF },
  whelan: { w: 470, h: 104, lines: ['A.C. WHELAN ELEMENTARY SCHOOL', 'SUSAN B. ANTHONY MIDDLE SCHOOL'], fg: '#262a30', bg: '#dcdad3', left: true },
  hill: { w: 300, h: 108, lines: ['STAFF SERGEANT', 'JAMES J. HILL', 'ELEMENTARY SCHOOL'], fg: '#eceff1', left: true },
  lincoln: { w: 160, h: 108, lines: ['ABRAHAM', 'LINCOLN', 'SCHOOL'], fg: '#ebe7dc' },
  highStone: { w: 250, h: 92, lines: ['REVERE', 'HIGH SCHOOL'], fg: '#2a5f9e' },
  beachmont: { w: 250, h: 92, lines: ['BEACHMONT', 'SCHOOL'], fg: '#1f4f93', bg: '#eef0f0' },
  immaculate: { w: 270, h: 92, lines: ['Immaculate Conception', 'School'], fg: '#f0f0ec', bg: '#1a1b1e', font: SERIF },
  flag: { w: 152, h: 80 },
  clock: { w: 100, h: 100 },
  fan: { w: 200, h: 100 },
  park: { w: 220, h: 28, lines: ['51 Park Avenue'], fg: '#f2f2ef' },
  n395: { w: 64, h: 30, lines: ['395'], fg: '#14161a', bg: '#aeb2b4' },
};
const ART_W = 1024;
const ART_H = 512;
const artSpots: Record<string, [number, number]> = {};
const artRects: Record<string, ArtRect> = {};
{
  let [x, y, row] = [2, 2, 0];
  for (const [key, a] of Object.entries(ART)) {
    if (x + a.w + 4 > ART_W) [x, y, row] = [2, y + row + 4, 0];
    artSpots[key] = [x, y];
    artRects[key] = { u0: x / ART_W, u1: (x + a.w) / ART_W, v0: 1 - (y + a.h) / ART_H, v1: 1 - y / ART_H, aspect: a.w / a.h };
    x += a.w + 4;
    row = Math.max(row, a.h);
  }
}

function artTexture(): THREE.Texture {
  const [c, g] = makeCanvas(ART_W, ART_H);
  for (const [key, a] of Object.entries(ART)) {
    const [x, y] = artSpots[key];
    if (a.bg) {
      g.fillStyle = a.bg;
      g.fillRect(x, y, a.w, a.h);
    }
    if (!a.lines) continue;
    g.fillStyle = a.fg ?? '#fff';
    g.textAlign = a.left ? 'left' : 'center';
    g.textBaseline = 'middle';
    const step = a.h / a.lines.length;
    const size = step * (a.bg ? 0.62 : 0.86);
    g.font = `bold ${size}px ${a.font ?? SANS}`;
    a.lines.forEach((line, i) => g.fillText(line, a.left ? x + (a.bg ? 14 : 2) : x + a.w / 2, y + step * (i + 0.54), a.w - (a.bg ? 28 : 4)));
  }
  const [fx, fy] = artSpots.flag;
  g.drawImage(flagTexture().image as HTMLCanvasElement, fx, fy, ART.flag.w, ART.flag.h);

  const [kx, ky] = artSpots.clock;
  g.fillStyle = '#d8cfbb';
  g.beginPath();
  g.arc(kx + 50, ky + 50, 49, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f5f2e8';
  g.beginPath();
  g.arc(kx + 50, ky + 50, 41, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#23262c';
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    g.lineWidth = i % 3 ? 2.5 : 5;
    g.beginPath();
    g.moveTo(kx + 50 + Math.cos(a) * 32, ky + 50 + Math.sin(a) * 32);
    g.lineTo(kx + 50 + Math.cos(a) * 38, ky + 50 + Math.sin(a) * 38);
    g.stroke();
  }
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(kx + 50 - 17, ky + 50 - 12);
  g.lineTo(kx + 50, ky + 50);
  g.lineTo(kx + 50 + 12, ky + 50 - 28);
  g.stroke();

  // Half-round window with spokes
  const [ax, ay] = artSpots.fan;
  const half = (r: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(ax + 100, ay + 100, r, Math.PI, 0);
    g.fill();
  };
  half(99, '#cfc6b4');
  half(88, '#f2f1ec');
  half(80, '#33465a');
  g.strokeStyle = '#f2f1ec';
  g.lineWidth = 7;
  for (const a of [0.2, 0.4, 0.6, 0.8]) {
    g.beginPath();
    g.moveTo(ax + 100, ay + 100);
    g.lineTo(ax + 100 - Math.cos(a * Math.PI) * 84, ay + 100 - Math.sin(a * Math.PI) * 84);
    g.stroke();
  }
  half(24, '#f2f1ec');
  return finishTex(c, false);
}

// ---------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------
/** Average brightness of the gray brick picture. Wall colors are multiplied back up by it. */
const BRICK_GRAY = 0.42;

/** Gray running bond (2.4 m tile), colored by each wall. */
function brickPicture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#cfcdc8';
  g.fillRect(0, 0, 256, 256);
  const rnd = seeded(1871);
  for (let row = 0; row < 32; row++) {
    for (let i = 0; i < 12; i++) {
      const v = Math.floor(152 + rnd() * 38);
      g.fillStyle = `rgb(${v},${v - 2},${v - 3})`;
      const x = i * 21.333 + (row % 2) * 10.667;
      for (const o of [0, -256]) g.fillRect(x + o + 0.8, row * 8 + 0.8, 19.8, 6.5);
    }
  }
  return finishTex(c, true);
}

/** Smooth panels with an upright joint at each edge. */
function panelPicture(): THREE.Texture {
  const [c, g] = makeCanvas(64, 64);
  g.fillStyle = '#f6f6f6';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#8d8d8d';
  g.fillRect(0, 0, 2, 64);
  g.fillStyle = '#ffffff';
  g.fillRect(2, 0, 2, 64);
  g.fillStyle = '#dcdcdc';
  g.fillRect(61, 0, 3, 64);
  return finishTex(c, true);
}

let glassMat: THREE.MeshStandardMaterial | null = null;

/** Lights the school windows at night. */
export function setSchoolWindowGlow(intensity: number): void {
  if (glassMat) glassMat.emissiveIntensity = intensity;
}

function materials(): Record<Slot, THREE.MeshStandardMaterial> {
  const [map, emissiveMap] = windowTextures();
  glassMat = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffe2b0, emissiveIntensity: 0.02, roughness: 0.28, metalness: 0.1 });
  const bricks = new THREE.MeshStandardMaterial({ map: brickPicture(), vertexColors: true, roughness: 0.9 });
  bricks.color.setScalar(1 / BRICK_GRAY);
  return {
    flat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }),
    brick: bricks,
    panel: new THREE.MeshStandardMaterial({ map: panelPicture(), vertexColors: true, roughness: 0.62, metalness: 0.08 }),
    glass: glassMat,
    art: new THREE.MeshStandardMaterial({ map: artTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7 }),
  };
}

// ---------------------------------------------------------------------------
// Parts several schools have
// ---------------------------------------------------------------------------
const CONCRETE = flat(0xbdb7aa);
const PALE_STONE = flat(0xd6cdbb);
const WHITE_METAL = flat(0xe6e6e1);
const STEEL = flat(0xa6acb0);
const BLACK = flat(0x25282b);
const PALE_ROOF = flat(0xcfd2d1);
const GRAVEL_ROOF = flat(0x9d978b);
const RAIL = flat(0x9ea4a8);

const rect = (u0: number, v0: number, u1: number, v1: number): Pt[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
const plain = (...walls: [number, Paint][]): Row[] => walls.map(([y1, wall], i) => ({ y0: i ? walls[i - 1][0] : TO_GROUND, y1, wall }));

/** Gabled roof standing on a wall: the triangle in front and the two slopes behind it. */
function gable(s: Shell, f: Face, x0: number, x1: number, y: number, rise: number, z0: number, z1: number, wall: Paint, roof: Paint, over = 0.35): void {
  const m = (x0 + x1) / 2;
  const k = rise / (m - x0);
  s.sheet(f, wall, [[x0, y, z1], [x1, y, z1], [m, y + rise, z1], [m, y + rise, z1]], [x1 - x0, rise]);
  const [a, b, lo, z] = [x0 - over, x1 + over, y - over * k, z1 + over];
  const up = 0.12;
  s.sheet(f, roof, [[a, lo + up, z0], [a, lo + up, z], [m, y + rise + up, z], [m, y + rise + up, z0]]);
  s.sheet(f, roof, [[b, lo + up, z], [b, lo + up, z0], [m, y + rise + up, z0], [m, y + rise + up, z]]);
  // Front edge of the roof, and its underside
  s.sheet(f, roof, [[a, lo - 0.2, z], [m, y + rise - 0.2, z], [m, y + rise + up, z], [a, lo + up, z]]);
  s.sheet(f, roof, [[m, y + rise - 0.2, z], [b, lo - 0.2, z], [b, lo + up, z], [m, y + rise + up, z]]);
  s.sheet(f, wall, [[a, lo + up - 0.02, z0], [m, y + rise + up - 0.02, z0], [m, y + rise + up - 0.02, z], [a, lo + up - 0.02, z]]);
  s.sheet(f, wall, [[m, y + rise + up - 0.02, z0], [b, lo + up - 0.02, z0], [b, lo + up - 0.02, z], [m, y + rise + up - 0.02, z]]);
}

/** Sloped awning or skirt roof on a wall. */
function awning(s: Shell, f: Face, x0: number, x1: number, y0: number, y1: number, out: number, paint: Paint): void {
  s.sheet(f, paint, [[x0, y0, out], [x1, y0, out], [x1, y1, 0], [x0, y1, 0]]);
  s.sheet(f, paint, [[x0, y0, 0], [x0, y0, out], [x0, y1, 0], [x0, y1, 0]]);
  s.sheet(f, paint, [[x1, y0, out], [x1, y0, 0], [x1, y1, 0], [x1, y1, 0]]);
  s.sheet(f, paint, [[x0, y0, 0], [x1, y0, 0], [x1, y0, out], [x0, y0, out]]);
}

/** Deep square frame standing out from a wall, with dark glass in it. */
function framedGlass(s: Shell, f: Face, x0: number, x1: number, y0: number, y1: number, out: number, wide: number, frame: Paint, nx: number, ny: number): void {
  s.block(f, frame, x0, x0 + wide, y0, y1, 0, out);
  s.block(f, frame, x1 - wide, x1, y0, y1, 0, out);
  s.block(f, frame, x0 + wide, x1 - wide, y1 - wide, y1, 0, out);
  s.block(f, frame, x0 + wide, x1 - wide, y0, y0 + wide, 0, out);
  s.opening(shift(f, 0, out), { x0: x0 + wide, x1: x1 - wide, y0: y0 + wide, y1: y1 - wide, kind: DARK, nx, ny, inset: Math.max(0.3, out - 0.15), trim: frame });
}

// ---------------------------------------------------------------------------
// Revere High School: brown block base, white panel bands, blue sloped roof edge
// ---------------------------------------------------------------------------
function revereHigh(s: Shell): void {
  const block = brick(0x94765a, 5);
  const tan = brick(0xa98d6c, 5);
  const white = panel(0xdddcd4, 1.25);
  const ribbed = panel(0xd9d6cc, 0.42);
  const blue = panel(0x68a4ca, 0.6);
  const gray = flat(0x8d8f8c);
  const frame = flat(0x3b3a37);
  const strip = (y0: number, y1: number): Windows => ({ kind: RIBBON, w: 1.45, n: 3, gap: 1.2, y0, y1, trim: frame, inset: 0.14 });
  const main: Style = {
    rows: [
      { y0: TO_GROUND, y1: 0.95, wall: block },
      { y0: 0.95, y1: 2.5, wall: white, win: { kind: RIBBON, w: 1.35, n: 2, gap: 1.35, y0: 1.05, y1: 2.4, trim: frame, inset: 0.14 } },
      { y0: 2.5, y1: 4.9, wall: white },
      { y0: 4.9, y1: 6.95, wall: gray, win: strip(4.95, 6.9) },
      { y0: 6.95, y1: 9.1, wall: white },
      { y0: 9.1, y1: 11, wall: gray, win: strip(9.15, 10.95) },
      { y0: 11, y1: 11.5, wall: white },
    ],
  };
  const low: Style = {
    rows: [
      { y0: TO_GROUND, y1: 1, wall: block },
      { y0: 1, y1: 3.2, wall: tan, win: { kind: RIBBON, w: 1.35, n: 3, gap: 3.4, margin: 1.6, y0: 1.2, y1: 2.9, trim: frame } },
      { y0: 3.2, y1: 9, wall: block },
    ],
  };
  const cap = { rise: 1.6, out: 0.55, back: 1.1, paint: blue };
  const top = 11.5;
  const roof = GRAVEL_ROOF;
  const west: Pt[] = [[-106.5, -37.2], [-55, -37.2], [-55, 21.3], [-117.2, 21.3], [-117.2, -25.5], [-106.5, -25.5]];
  const hall = rect(-121, 21.3, -56, 60);
  s.add(
    {
      ring: west, top, style: main, roof, coping: WHITE_METAL, cap: { ...cap, skip: [1] },
      own: { 3: [{ x0: 21.7, x1: 25.1, y0: 0, y1: 2.6, kind: DARK_DOOR, nx: 2, inset: 0.5, trim: block }] },
      keep: { 3: [[20, 26.8]] },
    },
    { ring: rect(-55, -37.2, -9, -13.7), top, style: main, roof, coping: WHITE_METAL, cap: { ...cap, skip: [2] } },
    { ring: rect(-55, -0.7, -9, 21.3), top, style: main, roof, coping: WHITE_METAL, cap: { ...cap, skip: [0] } },
    { ring: rect(-13.5, -13.7, -9, -0.7), top, style: main, roof, coping: WHITE_METAL },
    { ring: rect(-89.2, -10.4, -70.4, 9.9), top: 15.3, style: { rows: plain([16, ribbed]) }, roof, coping: WHITE_METAL },
    { ring: rect(-76, -34, -71, -28.5), top: 14, style: { rows: plain([15, block]) }, roof, coping: blue },
    // Low link, with a glazed corridor across it
    { ring: rect(-9, -36, 33.5, 21.3), top: 5.3, style: low, roof: flat(0x55585a), coping: blue },
    { ring: rect(-9, -12, 33.5, -4), top: 8.7, style: { rows: [{ y0: TO_GROUND, y1: 9, wall: tan, win: { kind: RIBBON, w: 1.5, n: 4, gap: 1.2, y0: 6.1, y1: 7.8, trim: frame } }] }, roof, coping: blue },
    // Field house and the lower halls around it
    { ring: rect(33.5, -25, 97.5, 18), top: 11.3, style: { rows: plain([3.4, block], [12, panel(0xb4ada0, 0.9)]) }, roof: flat(0x34373a), coping: WHITE_METAL },
    { ring: [[33.5, -61.5], [126, -61.5], [126, -35.2], [116.3, -35.2], [116.3, -9], [97.5, -9], [97.5, -25], [33.5, -25]], top: 6.8, style: low, roof, coping: blue },
    { ring: rect(34, 18, 90.5, 37.5), top: 7.4, style: low, roof, coping: blue },
    { ring: rect(97.5, -9, 104.5, 18.2), top: 4.4, style: { rows: plain([5, block]) }, roof, coping: blue },
    { ring: rect(90.5, 18, 97, 26), top: 4.4, style: { rows: plain([5, block]) }, roof, coping: blue },
    // Auditorium: low block wing with fins, the white ribbed stage box standing up out of it
    {
      ring: hall, top: 4.7, roof, coping: blue, cap: { rise: 0.95, out: 0.45, back: 0.4, paint: blue },
      style: (i) => ({ rows: plain([5, i === 2 ? block : tan]), piers: i === 2 ? undefined : { every: 3.1, w: 0.55, out: 0.42, y0: TO_GROUND, y1: 4.34, paint: block } }),
      own: { 1: [{ x0: 14, x1: 17.4, y0: 0.9, y1: 3.4, kind: DARK_DOOR, nx: 2, trim: block }] },
    },
    { ring: rect(-103, 33, -66, 58), top: 10.8, style: { rows: plain([11, ribbed]) }, roof, coping: WHITE_METAL },
    { ring: [[-88.5, 59.8], [-80, 59.8], [-80.5, 63.5], [-82.5, 65.5], [-86, 65.5], [-88, 63.5]], top: 3.2, style: { rows: plain([4, tan]) }, roof, coping: CONCRETE },
  );
  s.build();

  // Entrance on School Street: two brown piers with a pale strip between them
  const f = s.edge(west, 3);
  for (const x of [20.3, 25.4]) s.block(f, block, x, x + 1.1, -1.4, 11.14, 0, 0.55);
  s.wall(f, panel(0xc6cdb2, 1), 21.4, 25.4, 3, 11.14, 0.06);
  s.block(f, blue, 20.3, 26.5, 2.72, 3, 0, 2.3);
  s.steps(f, CONCRETE, 20.6, 26.2, 2.4);
  s.art(s.edge(hall, 2), 'high', 6.9, 3.6, 0.7);
  for (const u of [-85.6, -84.2, -82.8]) s.post(STEEL, u, 62.6, 2.6, 5.4, 0.26, 8);
  s.flagpole(-127, 14, 11, WHITE_METAL, 0.3);
  // Granite name stone by the drive
  if (s.free(-134, -14, 2)) {
    const g = s.ground(-134, -14);
    const stone = faceAt(-134, -14, -1, 0);
    s.block(stone, flat(0xb9b7b1), -2.3, 2.3, g - 0.4, g + 1.5, -0.3, 0.3, true);
    s.block(stone, flat(0x8f8b84), -2.8, 2.8, g - 0.4, g + 0.35, 0.3, 1.2);
    s.art(stone, 'highStone', 0, g + 0.92, 1.05, 0.32);
    s.solid(-134, -14, 5, 1.6, -Math.PI / 2);
  }
  for (const [u, v, w, d] of [[-60, -25, 3, 6], [-103, 2, 2.4, 5], [-30, 10, 4, 3]]) s.unit(u, v, w, d, top - 0.45, 1.5, STEEL);
  for (const [u, v] of [[52, -48], [60, -46], [110, -50], [15, 8], [2, -26]]) s.unit(u, v, 3.2, 2.4, u > 30 ? 6.3 : 4.8, 1.5, STEEL);
  for (const [u, v] of [[50, -10], [72, -14], [55, 10], [80, 8]]) s.post(WHITE_METAL, u, v, 10.7, 11.9, 0.5, 8);
}

// ---------------------------------------------------------------------------
// Abraham Lincoln School: low, dark brick with a deep white roof edge, blue panels under the windows
// ---------------------------------------------------------------------------
function lincoln(s: Shell): void {
  const wall = brick(0x74443a);
  const white = flat(0xe9e8e2);
  const blue = flat(0x3d72b0);
  const base = flat(0xcbc6b8);
  const under = { h: 0.3, paint: [blue] };
  const down: Row = { y0: TO_GROUND, y1: 0.2, wall: base, win: { kind: HOPPER, w: 1.5, n: 2, gap: 4.4, y0: -2.2, y1: -0.8, trim: white, over: { h: 0.35, paint: [blue] } } };
  const floor = (y: number): Windows => ({ kind: HOPPER, w: 1.45, n: 2, gap: 3.4, y0: y, y1: y + 2.6, trim: white, under });
  const low: Style = { rows: [down, { y0: 0.2, y1: 3.7, wall, win: floor(0.75) }, { y0: 3.7, y1: 6, wall: white }], bands: [{ y0: 3.72, y1: 4.55, out: 0.4, paint: white }] };
  const tall: Style = {
    rows: [down, { y0: 0.2, y1: 3.8, wall, win: floor(0.75) }, { y0: 3.8, y1: 4.2, wall: base }, { y0: 4.2, y1: 7.5, wall, win: floor(4.5) }, { y0: 7.5, y1: 9, wall: white }],
    bands: [{ y0: 7.52, y1: 8.25, out: 0.4, paint: white }],
  };
  const east: Pt[] = [[17, -31.2], [45.4, -31.2], [45.4, 3.6], [32.5, 3.6], [32.5, 1], [15.3, 1], [15.3, -12.5], [17, -12.5]];
  const roof = flat(0xa09a8c);
  const o = { roof, coping: white, par: 0.25 };
  s.add(
    { ring: rect(-23.7, -31.2, 17, -12.5), top: 4.6, style: low, ...o },
    {
      ring: east, top: 4.6, style: low, ...o,
      own: {
        1: [
          { x0: 1, x1: 4.6, y0: 0, y1: 3.4, kind: DOOR, nx: 2, inset: 1.5, trim: wall },
          { x0: 5.4, x1: 8.4, y0: 0.75, y1: 3.35, kind: HOPPER, nx: 3, trim: white },
        ],
      },
      keep: { 1: [[0, 8.8], [10, 15.2]] },
    },
    { ring: rect(32.5, 3.6, 48.5, 23.4), top: 4.9, style: low, ...o },
    { ring: [[-46.7, 3.5], [-22.2, 3.5], [-22.2, 1], [32.5, 1], [32.5, 23.2], [-32, 23.2], [-32, 26.9], [-46.7, 26.9]], top: 8.3, style: tall, ...o },
    { ring: [[-43.9, -16.4], [-23.7, -16.4], [-23.7, -12.5], [-22.2, -12.5], [-22.2, 3.5], [-43.9, 3.5]], top: 4.3, style: low, ...o },
  );
  s.build();

  const f = s.edge(east, 1);
  s.art(f, 'lincoln', 12.6, 2.15, 1.6);
  s.steps(f, base, 0.3, 8.6, 3, RAIL);
  s.rail(f, RAIL, [8.5, 0.02, 0.3], [8.5, 0.02, 2.9]);
  s.flagpole(53.5, 8, 10, WHITE_METAL, 0.2);
  // Bike rack by the walk
  const rack = shift(f, -12, 5.5);
  for (let k = 0; k < 5; k++) {
    const g = s.groundAt(rack, k * 0.8, 0);
    if (s.free(rack.a[0], rack.a[1], 1.5)) s.block(rack, RAIL, k * 0.8, k * 0.8 + 0.05, g, g + 0.85, 0, 0.9);
  }
  for (const [u, v, y] of [[30, -6, 4.3], [38, -20, 4.3], [-2, -22, 4.3], [22, 9, 8], [-10, 12, 8], [40, 14, 4.6]]) s.post(STEEL, u, v, y, y + 0.9, 0.75, 10, 0.4);
  s.unit(-30, 14, 4, 2.4, 8, 1.3, STEEL);
}

// ---------------------------------------------------------------------------
// Beachmont School: concrete frame, brown brick, yellow and blue panels; big gym on the Bennington Street side
// ---------------------------------------------------------------------------
function beachmont(s: Shell): void {
  const wall = brick(0x9c7661);
  const frame = flat(0xc9c2b2);
  const yellow = flat(0xe6bb2e);
  const blue = flat(0x2f6296);
  const bay = (y: number): Windows => ({
    kind: HOPPER, w: 1.35, n: 2, atPiers: true, y0: y, y1: y + 2.95, trim: frame, inset: 0.24,
    over: { h: 0.2, paint: [yellow, blue] }, under: { h: 0.24, paint: [blue, yellow] },
  });
  const rooms: Style = {
    rows: [{ y0: TO_GROUND, y1: 0.35, wall: frame }, { y0: 0.35, y1: 3.6, wall, win: bay(0.5) }, { y0: 3.6, y1: 4, wall: frame }, { y0: 4, y1: 7.1, wall, win: bay(4.05) }, { y0: 7.1, y1: 9, wall: frame }],
    piers: { every: 6.6, w: 0.36, out: 0.14, y0: TO_GROUND, y1: 7.1, paint: frame },
    bands: [{ y0: 7.1, y1: 7.55, out: 0.14, paint: frame }],
  };
  const gym: Style = {
    rows: plain([0.4, frame], [8.6, wall], [10, frame]),
    piers: { every: 6, w: 0.5, out: 0.26, y0: TO_GROUND, y1: 8.6, paint: frame },
    bands: [{ y0: 8.6, y1: 9.15, out: 0.26, paint: frame }],
  };
  const north: Pt[] = [[-47.2, -58.5], [25, -58.5], [25, -45.5], [-43.7, -45.5], [-43.7, -51], [-47.2, -51]];
  const hall: Pt[] = [[-43.5, -22], [-11, -22], [-11, 23.7], [-24.6, 23.7], [-24.6, 21.2], [-43.5, 21.2]];
  const o = { roof: PALE_ROOF, coping: BLACK };
  s.add(
    {
      ring: north, top: 7.6, style: rooms, ...o,
      own: { 0: [{ x0: 33.2, x1: 37.6, y0: 0, y1: 2.7, kind: DARK_DOOR, nx: 2, inset: 0.4, trim: wall }] },
      keep: { 0: [[31.5, 39.2]] },
    },
    { ring: [[-43.7, -45.5], [-12, -45.5], [-12, -22], [-33.5, -22], [-33.5, -41.2], [-43.7, -41.2]], top: 7.6, style: rooms, ...o },
    { ring: [[1.5, -45.5], [19.4, -45.5], [19.4, -26], [23.3, -26], [23.3, -18], [27.6, -18], [27.6, 23.7], [-11, 23.7], [-11, -22], [1.5, -22]], top: 7.6, style: rooms, ...o },
    {
      ring: hall, top: 9.2, style: gym, ...o,
      own: { 5: [{ x0: 32.8, x1: 35, y0: 0.05, y1: 2.6, kind: DARK_DOOR, nx: 1, trim: blue }] },
    },
    { ring: rect(-39.3, 21.2, -24.6, 30.6), top: 4.7, style: { rows: plain([0.4, frame], [6, wall]) }, ...o },
    { ring: [[-11, 23.7], [32.8, 23.7], [32.8, 59.7], [28.4, 59.7], [28.4, 67.6], [7.5, 67.6], [7.5, 59.9], [0.5, 59.9], [0.5, 44.7], [-11, 44.7]], top: 8.2, style: rooms, ...o },
  );
  s.build();

  // Way in from the Everard Street loop: brick porch with a flat dark roof
  const f = s.edge(north, 0);
  s.block(f, wall, 38, 38.6, -0.6, 3.1, 0, 2.6);
  s.block(f, wall, 32, 32.6, -0.6, 3.1, 0, 2.6);
  s.block(f, BLACK, 31.6, 39, 3.1, 3.75, 0, 3);
  s.steps(f, CONCRETE, 32, 38.6, 3);
  s.art(s.edge(hall, 5), 'beachmont', 21.6, 6.9, 1.75, 0.08);
  s.flagpole(-14, -68, 10, WHITE_METAL, 0.4);
  // Solar panels in rows on the south wing, machines elsewhere
  const cells = flat(0x1f2c44);
  for (let v = 30; v < 58; v += 4.2) for (let u = v < 45 ? -7 : 4; u < 29; u += 6.2) s.slope(cells, [[u, 7.95, v + 2.6], [u + 5.6, 7.95, v + 2.6], [u + 5.6, 8.6, v], [u, 8.6, v]]);
  for (const [u, v, y] of [[-30, -50, 7.15], [10, -52, 7.15], [8, 4, 7.15], [20, 8, 7.15], [-28, 0, 8.75]]) s.unit(u, v, 3.4, 2.4, y, 1.4, STEEL);
}

// ---------------------------------------------------------------------------
// Rumney Marsh Academy: pink brick, curved glass entrance under a floating roof, metal corner box
// ---------------------------------------------------------------------------
function rumney(s: Shell): void {
  const wall = brick(0xb98071);
  const metal = panel(0x9fb0b7, 1);
  const pale = panel(0xdcdeda, 1.5);
  const alu = flat(0xc2c8ca);
  const fl = (y: number): Windows => ({ kind: HOPPER, w: 1.05, n: 2, gap: 2.3, y0: y, y1: y + 2, trim: alu, sill: PALE_STONE });
  const rooms: Style = {
    rows: [{ y0: TO_GROUND, y1: 4, wall, win: fl(0.95) }, { y0: 4, y1: 8, wall, win: fl(4.95) }, { y0: 8, y1: 13, wall, win: fl(8.95) }],
    bands: [{ y0: 0.5, y1: 0.75, out: 0.06, paint: PALE_STONE }, { y0: 12.1, y1: 12.5, out: 0.1, paint: alu }],
  };
  const hall: Style = {
    rows: [{ y0: TO_GROUND, y1: 5.4, wall, win: { kind: CURTAIN, w: 1.4, n: 3, ny: 2, gap: 2.4, y0: 0.9, y1: 4, trim: alu, sill: PALE_STONE } }, { y0: 5.4, y1: 8.4, wall: panel(0x9ea3a4, 0.5) }],
    bands: [{ y0: 5.3, y1: 5.5, out: 0.1, paint: alu }],
  };
  const wing = rect(-3.2, -62.2, 24.2, 1.6);
  const o = { roof: PALE_ROOF, coping: alu };
  // The corner facing the highway: glass in a metal box from the second floor up
  const corner = rect(18.6, -63.1, 25.1, -56.4);
  const bow: Pt[] = Array.from({ length: 9 }, (_, i): Pt => [24.2 + 2.7 * Math.sin((i * Math.PI) / 8), 11.5 + 2 * i]);
  const bay: Pt[] = [[21, 11.5], ...bow, [21, 27.5]];
  const glass = (e: number): Style => ({
    rows: [
      { y0: TO_GROUND, y1: 3.5, wall: alu, win: e >= 4 && e <= 5 ? { kind: DOOR, w: 9, margin: 0.03, y0: 0, y1: 2.9, trim: alu, inset: 0.1 } : { kind: CURTAIN, w: 9, ny: 2, margin: 0.03, y0: 0.2, y1: 3.4, trim: alu, inset: 0.06 } },
      { y0: 3.5, y1: 11.6, wall: alu, win: { kind: CURTAIN, w: 9, ny: 5, margin: 0.03, y0: 3.8, y1: 11.2, trim: alu, inset: 0.06 } },
    ],
  });
  s.add(
    { ring: wing, top: 12.6, style: rooms, ...o, keep: { 1: [[42, 57]] } },
    { ring: rect(-9.4, 1.6, 24.2, 10), top: 12.6, style: rooms, ...o },
    { ring: rect(-9.4, 10, 24.2, 27.5), top: 13, style: { rows: plain([14, pale]) }, ...o },
    { ring: rect(-5.1, 27.5, 22.2, 62.2), top: 8.2, style: hall, ...o },
    { ring: [[-25.4, 25.7], [-9.4, 25.7], [-9.4, 27.5], [-5.1, 27.5], [-5.1, 50.4], [-25.4, 50.4]], top: 9.6, style: { rows: plain([5.4, wall], [10, panel(0x9ea3a4, 0.5)]) }, ...o },
    {
      ring: corner, from: 3.9, top: 13.5, ...o,
      style: { rows: [{ y0: TO_GROUND, y1: 14, wall: metal, win: { kind: CURTAIN, w: 1.4, ny: 5, margin: 0.8, y0: 4.7, y1: 12.2, trim: metal, inset: 0.3 } }] },
    },
    { ring: bay, top: 11.6, style: glass, ...o, par: 0.1 },
  );
  s.build();

  s.art(s.edge(wing, 1), 'rumney', 49.5, 7.75, 0.62);
  const out = (d: number): Pt[] => [[21, 11.5 - d * 0.35], ...bow.map(([u, v], i): Pt => [u + d * Math.max(0.35, Math.sin((i * Math.PI) / 8)), v + d * -0.35 * Math.cos((i * Math.PI) / 8)]), [21, 27.5 + d * 0.35]];
  s.plate(out(2.6), WHITE_METAL, 3.5, 0.22);
  s.plate(out(1.3), alu, 11.65, 0.4);
  // Roof wing, rising toward the highway
  s.plate(rect(-10.6, 14, 26.2, 31.5), WHITE_METAL, ([u]) => 13.1 + (u + 10.6) * 0.035, 0.35);
  s.block(s.edge(rect(-9.4, 27.5, 24.2, 31), 1), pale, -0.2, 3.4, -0.6, 14.2, -4, 0, true);
  s.box(brick(0xb5ada0, 4), 26.4, 10.4, 4.6, 1.1, -0.6, 12.9);
  for (const v of [15, 19.5, 24]) s.post(alu, 28.6 - Math.abs(v - 19.5) * 0.25, v, -0.5, 3.5, 0.11);
  s.flagpole(33, 5, 12, WHITE_METAL, 1.2);
  for (const v of [-50, -30, -10, 38, 50]) s.unit(9, v, 3, 5, v > 0 ? 7.75 : 12.1, 1.6, STEEL);
  for (const [u, v] of [[27, -40], [27, -20]]) if (s.free(u, v, 1.5)) s.post(BLACK, u, v, s.ground(u, v) - 0.2, s.ground(u, v) + 0.9, 0.09);
}

// ---------------------------------------------------------------------------
// Paul Revere Innovation School: two floors of red brick, stone lintels, white canopy with a half-round window
// ---------------------------------------------------------------------------
function paulRevere(s: Shell): void {
  const wall = brick(0x93584a);
  const stone = PALE_STONE;
  const white = WHITE_METAL;
  const pair = (y: number): Windows => ({ kind: SASH, w: 1.05, n: 2, gap: 2.1, y0: y, y1: y + 2.15, trim: white, sill: stone, head: stone });
  const rooms: Style = {
    rows: [{ y0: TO_GROUND, y1: 4, wall, win: pair(0.95) }, { y0: 4, y1: 8.05, wall, win: pair(4.9) }, { y0: 8.05, y1: 8.3, wall: stone }, { y0: 8.3, y1: 10, wall }],
    bands: [{ y0: 8.05, y1: 8.3, out: 0.07, paint: stone }],
    piers: { every: 6.3, w: 0.42, out: 0.07, y0: 8.3, y1: 9.2, paint: stone },
  };
  const hall: Style = {
    rows: [{ y0: TO_GROUND, y1: 5, wall, win: pair(0.95) }, { y0: 5, y1: 7.3, wall, win: { kind: DARK, w: 1.3, n: 5, gap: 2.2, margin: 1.5, y0: 5.2, y1: 7, trim: BLACK, sill: stone } }, { y0: 7.3, y1: 7.55, wall: stone }, { y0: 7.55, y1: 9, wall }],
    bands: [{ y0: 7.3, y1: 7.55, out: 0.07, paint: stone }],
  };
  const main: Pt[] = [[-29.3, -10.5], [15.3, -10.5], [15.3, 21.3], [-3, 21.3], [-3, 17.5], [-29.3, 17.5]];
  const o = { roof: PALE_ROOF, coping: stone };
  s.add(
    {
      ring: main, top: 9.3, style: rooms, ...o,
      own: {
        0: [{ x0: 7.6, x1: 10.6, y0: 0, y1: 2.8, kind: DOOR, nx: 2, inset: 0.35, trim: white }],
        5: [
          { x0: 11.8, x1: 13, y0: 4.6, y1: 7.6, kind: DARK, nx: 1, ny: 3, trim: stone, sill: stone },
          { x0: 11.7, x1: 13.1, y0: -0.3, y1: 2, kind: DARK_DOOR, nx: 1, trim: flat(0x6b2d5a) },
        ],
      },
      keep: { 0: [[5.4, 12.8]], 5: [[10.8, 14]] },
    },
    { ring: rect(15.3, -20.3, 28.7, 21.3), top: 8.5, style: hall, ...o },
  );
  s.build();

  const f = s.edge(main, 0);
  s.art(f, 'fan', 9.1, 5.55, 2.1, 0.06);
  s.block(f, white, 0.02, 11.6, 3.15, 3.75, 0, 3);
  s.block(f, white, 0.02, 11.3, 3.75, 4.05, 0, 2.6);
  s.art(f, 'paul', 5.6, 3.45, 0.42, 3.03);
  s.art(f, 'n395', 10.6, 3.45, 0.42, 3.04);
  for (const x of [3.6, 11.2]) s.post(white, ...onFace(f, x, 2.7), -0.8, 3.15, 0.12, 8);
  s.steps(f, CONCRETE, 5, 12, 3);
  s.flagpole(-6, -21, 9, WHITE_METAL, 0.2);
  for (const [u, v] of [[-18, -2], [-6, -2], [5, 6]]) s.unit(u, v, 5, 1.8, 8.85, 1.4, STEEL);
}

const onFace = (f: Face, x: number, z: number): Pt => [f.a[0] + f.r[0] * x + f.n[0] * z, f.a[1] + f.r[1] * x + f.n[1] * z];

// ---------------------------------------------------------------------------
// Hill School: brick ground floor, tan panels with dark window ribbons, white frames and tilted roofs at the ends
// ---------------------------------------------------------------------------
function hill(s: Shell): void {
  const wall = brick(0xa04f3a);
  const tan = panel(0xd6c090, 1.5);
  const white = panel(0xe7e9ea, 1.6);
  const dark = flat(0x2c343a);
  const ribbon = (y: number): Windows => ({ kind: DARK, w: 1.3, margin: 0.7, y0: y, y1: y + 2, trim: dark, inset: 0.16 });
  const ground: Row = { y0: TO_GROUND, y1: 3.8, wall, win: { kind: DARK, w: 1.1, n: 2, gap: 2, y0: 0.95, y1: 3, trim: dark, sill: PALE_STONE } };
  const rooms: Style = {
    rows: [ground, { y0: 3.8, y1: 5, wall: tan }, { y0: 5, y1: 7, wall: tan, win: ribbon(5) }, { y0: 7, y1: 9, wall: tan }, { y0: 9, y1: 11, wall: tan, win: ribbon(9) }, { y0: 11, y1: 13, wall: tan }],
    bands: [{ y0: 3.7, y1: 3.85, out: 0.08, paint: PALE_STONE }, { y0: 6.86, y1: 6.96, out: 0.6, paint: dark }, { y0: 10.86, y1: 10.96, out: 0.6, paint: dark }],
  };
  const end: Style = { rows: [{ y0: TO_GROUND, y1: 13, wall }] };
  const gym: Style = {
    rows: [{ y0: TO_GROUND, y1: 6.4, wall, win: { kind: DARK, w: 1.2, n: 2, gap: 5, y0: 2.6, y1: 4.8, trim: dark, sill: PALE_STONE } }, { y0: 6.4, y1: 13, wall: white, win: { kind: DARK, w: 1.3, n: 3, gap: 4.2, y0: 8, y1: 10, trim: dark } }],
  };
  const east: Pt[] = [[-16.4, 5.7], [59.8, 5.7], [59.8, 23.2], [53.5, 23.2], [53.5, 32.8], [-16.4, 32.8]];
  const link: Pt[] = [[-24, -9.3], [-6.6, -9.3], [-6.6, 5.7], [-16.4, 5.7], [-16.4, 28], [-24, 28]];
  const west: Pt[] = [[-46, -36.2], [-22.2, -36.7], [-10.5, -31.5], [-10.5, -9.3], [-24, -9.3], [-24, 27.2], [-45.9, 31.2]];
  const o = { roof: PALE_ROOF, coping: dark };
  s.add(
    {
      ring: east, top: 12.4, style: (i) => (i === 1 || i === 2 || i === 3 ? end : rooms), ...o,
      own: {
        1: [{ x0: 0.6, x1: 4.6, y0: 0.3, y1: 11.6, kind: DARK, nx: 3, ny: 8, trim: dark }, { x0: 7.5, x1: 16, y0: 9, y1: 11, kind: DARK, nx: 6, trim: dark }, { x0: 7.5, x1: 16, y0: 5, y1: 7, kind: DARK, nx: 6, trim: dark }],
        3: [{ x0: 7, x1: 9, y0: 0, y1: 2.5, kind: DARK_DOOR, nx: 1, trim: dark }],
      },
      keep: { 4: [[0, 9.4], [61.4, 70]] },
    },
    {
      ring: link, top: 10.4, ...o,
      style: { rows: [{ y0: TO_GROUND, y1: 3.8, wall, win: { kind: DARK, w: 1.2, margin: 0.4, y0: 0.05, y1: 3.4, ny: 2, trim: dark } }, { y0: 3.8, y1: 4.6, wall: dark }, { y0: 4.6, y1: 10.5, wall: white, win: { kind: DARK, w: 1.3, ny: 3, margin: 0.4, y0: 4.8, y1: 9.4, trim: dark } }] },
    },
    { ring: west, top: 12, style: gym, ...o, keep: { 5: [[1.5, 12.5], [15, 23]] } },
    // Taller ends under the tilted roofs
    { ring: rect(-16.4, 25, -7, 32.8), top: 13.1, style: { rows: plain([11.2, wall], [14, white]) }, ...o },
    { ring: rect(46, 24, 53.5, 32.8), top: 13.1, style: { rows: plain([11.2, wall], [14, white]) }, ...o },
    // White box over the way in from the parking lot
    { ring: rect(-12, -8.6, -4.2, 5.2), from: 4.3, top: 11.4, style: { rows: [{ y0: TO_GROUND, y1: 12, wall: white, win: { kind: DARK, w: 1.3, ny: 3, margin: 0.9, y0: 5.2, y1: 10.4, trim: white, inset: 0.5 } }] }, ...o },
  );
  s.build();

  const front = s.edge(east, 4);
  framedGlass(s, front, 1.4, 8, 3.6, 11.4, 1.1, 0.9, white, 3, 4);
  framedGlass(s, front, 62.6, 69.4, 3.6, 11.4, 1.1, 0.9, white, 3, 4);
  s.opening(front, { x0: 2.6, x1: 6.8, y0: 0.4, y1: 3.1, kind: DARK, nx: 3, ny: 2, inset: -0.03, open: true, trim: dark });
  s.opening(front, { x0: 63.8, x1: 68.2, y0: 0.4, y1: 3.1, kind: DARK, nx: 3, ny: 2, inset: -0.03, open: true, trim: dark });
  s.plate(rect(-17.8, 23.6, -5.4, 34.6), white, ([, v]) => 13.2 + (v - 23.6) * 0.07, 0.3);
  s.plate(rect(44.4, 22.6, 55, 34.6), white, ([, v]) => 13.2 + (v - 22.6) * 0.07, 0.3);
  s.plate(rect(50, 4.4, 61.2, 17), white, ([u]) => 12.6 + (u - 50) * 0.08, 0.3);
  s.art(s.edge(east, 2), 'hill', 3.3, 9.4, 1.7);
  framedGlass(s, s.edge(west, 5), 2, 12, 5, 11.2, 0.8, 0.9, white, 6, 3);
  s.art(s.edge(west, 5), 'park', 19, 3.3, 0.5);

  // Park Avenue canopy: two folded steel wings on leaning posts
  const door = s.edge(link, 4);
  for (const [x0, x1] of [[-0.6, 3.8], [3.8, 8.2]]) s.deck(door, dark, x0, x1, 0.1, 5.4, (x) => 3.6 + Math.abs(x - 3.8) * 0.32, 0.14);
  for (const z of [1.4, 4.4]) s.post(dark, ...onFace(door, 3.8, z), -0.6, 3.6, 0.17, 8);

  // Bus side: steel canopy on four stone piers
  const yard = faceAt(-4.2, 5.2, 1, 0);
  for (const x of [0.6, 4.8, 9, 13.2]) {
    const p = onFace(yard, x, 5.4);
    const g = Math.min(0, s.ground(p[0], p[1]));
    s.post(flat(0xd3c3a0), p[0], p[1], g - 0.4, 2, 0.62, 4, 0.42);
    s.post(dark, p[0], p[1], 2, 3.9, 0.12);
    s.deck(yard, dark, x - 0.12, x + 0.12, 0, 7.4, (_, z) => 3.35 + z * 0.115, 0.3);
  }
  s.deck(yard, STEEL, -0.6, 14.4, 0, 7.2, (_, z) => 3.65 + z * 0.115, 0.08);
  s.flagpole(-1, -14, 10, WHITE_METAL, 0.5);
  for (const [u, v, y] of [[10, 20, 11.95], [28, 20, 11.95], [40, 18, 11.95], [-34, -10, 11.55], [-34, 8, 11.55]]) s.unit(u, v, 6, 3, y, 1.8, WHITE_METAL);
}

// ---------------------------------------------------------------------------
// Susan B. Anthony / A.C. Whelan: three-floor wings of tan brick with a pale top, tall windows in the elbow
// ---------------------------------------------------------------------------
function whelan(s: Shell): void {
  const wall = brick(0xa6714f);
  const red = brick(0x8f3e30);
  const pale = brick(0xcfc4ae, 5);
  const white = WHITE_METAL;
  const plum = panel(0x5f3140, 0.5);
  const pair = (y: number, gap = 3.2): Windows => ({ kind: SASH, w: 1.05, n: 2, gap, y0: y, y1: y + 2, trim: white, sill: PALE_STONE, head: PALE_STONE });
  const rooms: Style = {
    rows: [{ y0: TO_GROUND, y1: 4, wall, win: pair(0.95) }, { y0: 4, y1: 8, wall, win: pair(4.8) }, { y0: 8, y1: 10.1, wall: pale, win: pair(8.5) }, { y0: 10.1, y1: 13, wall: pale }],
    bands: [{ y0: 7.85, y1: 8.1, out: 0.07, paint: PALE_STONE }, { y0: 12.2, y1: 12.7, out: 0.12, paint: flat(0x6e3a3a) }],
  };
  const core: Style = {
    rows: [{ y0: TO_GROUND, y1: 7.9, wall, win: { kind: SASH, w: 1.05, n: 2, gap: 5.4, y0: 1, y1: 3, trim: white, sill: PALE_STONE } }, { y0: 7.9, y1: 10, wall: pale }],
    bands: [{ y0: 7.8, y1: 8.05, out: 0.07, paint: PALE_STONE }],
  };
  const north: Pt[] = [[-41.9, -3.4], [-37, -74.3], [-8.3, -74.2], [-8.1, -3.4]];
  const middle: Pt[] = [[-51.4, -3.4], [-8.1, -3.4], [2.3, -5.9], [8.9, 16.4], [9, 47.9], [-51.5, 49.8]];
  const south: Pt[] = [[8.9, 16.4], [93.7, 22.6], [93.2, 46.1], [9, 47.9]];
  const o = { roof: PALE_ROOF, coping: PALE_STONE };
  const tall = (x0: number, x1: number): Opening => ({ x0, x1, y0: 3.7, y1: 7.6, kind: CURTAIN, nx: Math.round((x1 - x0) / 1.3), ny: 3, trim: white, sill: PALE_STONE });
  s.add(
    { ring: north, top: 12.8, style: rooms, ...o },
    { ring: south, top: 12.8, style: rooms, ...o, keep: { 1: [[7.6, 15.9]] } },
    {
      ring: middle, top: 9.8, style: core, ...o,
      own: {
        1: [{ x0: 3.6, x1: 6.8, y0: 0, y1: 2.6, kind: DOOR, nx: 2, trim: white, inset: 0.4 }, tall(2.6, 7.8)],
        2: [tall(1.4, 5.4), tall(6.2, 10.2), tall(11, 15), { x0: 17.8, x1: 21, y0: 0, y1: 2.6, kind: DOOR, nx: 2, trim: white, inset: 0.4 }, { ...tall(18, 20.8), y0: 4.6 }],
      },
      keep: { 1: [[0, 11]], 2: [[16, 24]] },
    },
    { ring: rect(-47, 6, -20, 30), top: 12.4, style: { rows: plain([13, pale]) }, ...o },
    { ring: rect(-59.7, 39.4, -51.4, 45.5), top: 4.2, style: { rows: plain([5, wall]) }, ...o },
  );
  s.build();

  // Little gabled hoods over the two doors in the elbow
  for (const [i, x] of [[1, 5.2], [2, 19.4]]) {
    const f = s.edge(middle, i);
    s.block(f, white, x - 2.4, x + 2.4, 2.75, 3.05, 0, 1.6);
    gable(s, f, x - 2.4, x + 2.4, 3.05, 1, 0, 1.6, white, plum, 0.1);
    s.steps(f, CONCRETE, x - 2.4, x + 2.4, 1.8);
  }
  // Plum metal skirt roofs over the ground floor, facing the circle
  const side = s.edge(north, 2);
  awning(s, side, 6, 24, 3.3, 4.55, 1.9, plum);
  awning(s, side, 34, 52, 3.3, 4.55, 1.9, plum);
  // Red bay with a rounded top and a clock at the end of the elementary wing, and the same on the north end
  for (const f of [shift(s.edge(south, 1), 11.75), shift(s.edge(north, 1), 14.3)]) {
    const [w, y, rise] = [3.6, 12.6, 1.7];
    s.block(f, red, -w, w, s.groundAt(f, 0, 1) - 0.7, y, 0, 0.9);
    const arc = Array.from({ length: 9 }, (_, i) => ({ x: -w + (w * i) / 4, y: y + rise * Math.sqrt(Math.max(0, 1 - Math.pow(-1 + i / 4, 2))) }));
    for (let i = 0; i < 8; i++) {
      const [a, b] = [arc[i], arc[i + 1]];
      s.sheet(f, red, [[a.x, y, 0.9], [b.x, y, 0.9], [b.x, b.y, 0.9], [a.x, a.y, 0.9]], [w / 4, rise]);
      s.sheet(f, PALE_STONE, [[a.x, a.y, 1], [b.x, b.y, 1], [b.x, b.y, -1.2], [a.x, a.y, -1.2]]);
      s.sheet(f, red, [[b.x, y - 1, -1.2], [a.x, y - 1, -1.2], [a.x, a.y, -1.2], [b.x, b.y, -1.2]], [w / 4, rise]);
    }
    s.art(f, 'clock', 0, 11.6, 1.9, 0.94);
    for (const q of [1, 4.9, 8.4]) s.opening(shift(f, 0, 0.94), { x0: -1.4, x1: 1.4, y0: q, y1: q + 1.95, kind: SASH, nx: 2, inset: 0.01, open: true, trim: white, sill: PALE_STONE });
  }
  s.flagpole(22, -4, 11, WHITE_METAL, -0.5);
  // Name wall at the corner of the yard
  if (s.free(101, 53, 1.6)) {
    const g = s.ground(101, 53);
    const f = faceAt(101, 53, 0.55, 0.83);
    s.block(f, red, -2.6, 2.6, g - 0.4, g + 1.45, -0.3, 0.3, true);
    s.block(f, PALE_STONE, -2.75, 2.75, g + 1.45, g + 1.7, -0.4, 0.4, true);
    s.art(f, 'whelan', 0, g + 0.82, 0.98, 0.33);
    s.solid(101, 53, 5.4, 0.8, Math.atan2(0.55, 0.83));
  }
  for (const [u, v, y] of [[-24, -55, 12.35], [-24, -30, 12.35], [-10, 38, 9.35], [-2, 30, 9.35], [40, 32, 12.35], [70, 34, 12.35], [-34, 18, 11.95]]) s.unit(u, v, 4.4, 3, y, 1.6, WHITE_METAL);
}

// ---------------------------------------------------------------------------
// Garfield School: three curved floors of cream block with red lines, columned walk and gabled porch
// ---------------------------------------------------------------------------
function garfield(s: Shell): void {
  const cream = brick(0xd8c6a4, 5);
  const red = flat(0xb8323a);
  const frame = flat(0xe4e2da);
  const trim = flat(0xd9cbb0);
  const ribbon = (y: number): Windows => ({ kind: HOPPER, w: 1.25, margin: 0, y0: y, y1: y + 2, trim: frame, open: true, inset: 0.1 });
  const floors: Style = {
    rows: [{ y0: TO_GROUND, y1: 3.6, wall: cream, win: ribbon(0.95) }, { y0: 3.6, y1: 7.6, wall: cream, win: ribbon(4.9) }, { y0: 7.6, y1: 13, wall: cream, win: ribbon(8.7) }],
    bands: [{ y0: 3.55, y1: 3.85, out: 0.1, paint: red }, { y0: 7.6, y1: 7.78, out: 0.07, paint: red }, { y0: 11.5, y1: 11.68, out: 0.07, paint: red }],
  };
  const squared: Style = { ...floors, rows: floors.rows.map((r) => ({ ...r, win: r.win && { ...r.win, margin: 1.2, open: false } })) };
  const hall: Style = {
    rows: [{ y0: TO_GROUND, y1: 3.6, wall: cream, win: { ...ribbon(0.95), n: 3, gap: 4, margin: 1.2, open: false } }, { y0: 3.6, y1: 12, wall: cream }],
    bands: floors.bands!.slice(0, 2),
  };
  const bend = round([22.2, 33.2], [17.3, 7.7], [-7.4, -0.3], 10);
  const tall: Pt[] = [[-53.5, -29.8], [6, -11.4], [12, -41.5], [38.8, -33.3], [47.7, 12.7], [46, 13], [57.8, 73.3], [27.2, 58.7], ...bend, [-50.4, -14.3]];
  const o = { roof: PALE_ROOF, coping: red };
  const behind: Pt[] = [[-14, -6], [16, 3], [20, 16], [23.9, 42.5], [21.5, 41], [9.9, 36.5], [6, 17.9], [5.2, 12], [3.4, 6.4], [-2.7, 0.4], [-9.5, -3.3], [-14, -4.6]];
  s.add(
    { ring: tall, top: 12.4, style: (i) => (i >= 8 && i < 18 ? floors : squared), ...o },
    { ring: [[-44.2, -65.9], [-22.9, -59.3], [-21.9, -62.4], [-3.1, -56.6], [-4.3, -52.7], [8.8, -48.7], [9.8, -51.9], [14.7, -50.5], [12, -41.5], [6, -11.4], [-39, -25.3]], top: 10.6, style: hall, ...o },
    { ring: [[-57.4, -68.6], [-51.5, -73.8], [-42.7, -71.1], [-44.2, -65.9], [-39, -25.3], [-49.9, -28.7], [-49.9, -30.6]], top: 5, style: { rows: plain([6, cream]) }, ...o },
    { ring: behind, top: 3.8, style: { rows: [{ y0: TO_GROUND, y1: 4, wall: cream, win: { ...ribbon(0.7), y1: 3 } }] }, roof: PALE_ROOF },
  );
  s.build();

  // Covered walk along the curve: flat roof with a red edge on round columns
  const walk: Pt[] = [[-14, -2.6], [-10.1, -1.2], [-4.3, 2], [1.7, 7.5], [3.4, 12.9], [3.8, 17.9], [7.6, 37.7], [19.6, 42.5]];
  const roof: Pt[] = [[-14, -6], [16, 3], [20, 16], [23.9, 42.5], ...[...walk].reverse()];
  s.plate(roof, trim, 3.1, 0.55);
  s.plate(roof, red, 3.65, 0.2);
  s.slab(roof, PALE_ROOF, 3.87);
  let ahead = 0.4;
  for (let i = 0; i + 1 < walk.length; i++) {
    const [p, q] = [walk[i], walk[i + 1]];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (; ahead < len; ahead += 3.9) {
      const t = ahead / len;
      const [u, v] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const [iu, iv] = [u + 0.45, v - 0.35];
      if (Math.hypot(iu + 1.3, iv - 4.7) < 4) continue; // the porch stands here
      s.post(trim, iu, iv, -0.7, 3.1, 0.24, 8);
      s.box(trim, iu, iv, 0.75, 0.75, -0.7, 0.35, 0.5);
    }
    ahead -= len;
  }

  // Gabled porch in the middle of the curve
  const f = faceAt(-8.5, 6.1, -0.816, 0.578, 7.1);
  for (const x of [0.5, 1.9, 5.2, 6.6]) for (const z of [-0.5, -4]) {
    const p = onFace(f, x, z);
    s.post(trim, p[0], p[1], 0.6, 4, 0.36, 10);
    s.box(trim, p[0], p[1], 1.05, 1.05, -0.7, 0.7, Math.atan2(f.n[0], f.n[1]));
  }
  s.block(f, trim, 0, 7.1, 4, 5.2, -9.5, 0);
  s.block(f, red, -0.1, 7.2, 5.1, 5.25, -9.5, 0.1);
  gable(s, f, 0, 7.1, 5.25, 2.15, -10, 0, trim, red);
  s.art(f, 'garfield', 3.55, 4.6, 0.55, 0.05);
  s.wall(f, cream, 0, 7.1, 0, 4, -6.2);
  s.opening(shift(f, 0, -6.15), { x0: 1.2, x1: 5.9, y0: 0, y1: 2.9, kind: DOOR, nx: 3, inset: 0.02, open: true, trim: frame });
  s.steps(f, CONCRETE, 0, 7.1, 0.6);
  s.flagpole(-13.5, 5.5, 11, WHITE_METAL, -0.9);
  // Low name wall by the walk in from Garfield Avenue
  const g = s.ground(-20, 13);
  if (s.free(-20, 13, 1.6)) {
    const n = faceAt(-20, 13, -0.816, 0.578);
    s.block(n, CONCRETE, -3, 3, g - 0.4, g + 1.15, -0.25, 0.25, true);
    s.art(n, 'garfield', 0, g + 0.72, 0.5, 0.28);
    s.solid(-20, 13, 6, 0.6, Math.atan2(-0.816, 0.578));
  }
  for (const [u, v, y] of [[24, -14, 11.95], [32, -2, 11.95], [26, 8, 11.95], [40, 40, 11.95], [-30, -20, 11.95], [-18, -42, 10.15], [-4, -34, 10.15]]) s.unit(u, v, 5, 3.4, y, 1.6, STEEL);
}

// ---------------------------------------------------------------------------
// McKinley School, about 1904: red brick over a stone line, slate hips, big street gable, tall chimneys
// ---------------------------------------------------------------------------
function mckinley(s: Shell): void {
  const wall = brick(0x9a4032);
  const slate = brick(0x7d8180, 3.4);
  const stone = PALE_STONE;
  const white = flat(0xe9e6dc);
  const sash = (y: number, h: number): Windows => ({ kind: SMALL_PANES, w: 1.15, n: 1, gap: 1.05, margin: 1.1, y0: y, y1: y + h, trim: white, sill: stone, head: stone });
  const floors: Style = {
    rows: [
      { y0: TO_GROUND, y1: 1.7, wall, win: { kind: SMALL_PANES, w: 1.15, n: 1, gap: 1.05, margin: 1.1, y0: 0.5, y1: 1.4, trim: white } },
      { y0: 1.7, y1: 6, wall, win: sash(2.7, 2.3) },
      { y0: 6, y1: 10.4, wall, win: sash(6.8, 2.3) },
    ],
    bands: [{ y0: 1.7, y1: 2, out: 0.08, paint: stone }, { y0: 5.85, y1: 6.05, out: 0.06, paint: stone }, { y0: 9.75, y1: 10.1, out: 0.3, paint: white }],
  };
  const big = rect(-8.8, -34.1, 14.7, 0.3);
  const long = rect(-7.1, 0.3, 5.6, 38.4);
  const o = { roof: slate, par: 0.02 };
  const arch = (x: number): Opening => ({ x0: x - 1.1, x1: x + 1.1, y0: 0, y1: 2.6, kind: DARK_DOOR, nx: 1, inset: 0.6, trim: stone });
  s.add(
    { ring: big, top: 10.1, style: floors, ...o, own: { 3: [arch(4), arch(30.4)] }, keep: { 3: [[2.2, 5.8], [28.6, 32.2]] } },
    { ring: long, top: 10.1, style: floors, ...o },
    { ring: rect(-10.2, 27.2, -7.1, 37.6), top: 10.1, style: floors, ...o, coping: white },
  );
  s.build();

  // Hipped roof over the square block, its ridge along the street
  {
    const [u0, u1, v0, v1, y, t] = [-9.4, 15.3, -34.7, 0.9, 10.1, 16.6];
    const half = (u1 - u0) / 2;
    const m = (u0 + u1) / 2;
    const [a, b] = [v0 + half, v1 - half];
    s.slope(slate, [[u0, y, v0], [u0, y, v1], [m, t, b], [m, t, a]]);
    s.slope(slate, [[u1, y, v1], [u1, y, v0], [m, t, a], [m, t, b]]);
    s.slope(slate, [[u1, y, v0], [u0, y, v0], [m, t, a], [m, t, a]]);
    s.slope(slate, [[u0, y, v1], [u1, y, v1], [m, t, b], [m, t, b]]);
  }
  s.plate(rect(-9.4, -34.7, 15.3, 0.9), white, 9.98, 0.1);
  const f = s.edge(big, 3);
  // Street gable over the middle, with the attic windows under it
  s.block(f, wall, 10, 24.4, 9.6, 12.2, -3, 0.35);
  s.block(f, white, 9.7, 24.7, 12.2, 12.5, -3, 0.6);
  gable(s, f, 10, 24.4, 12.5, 4.2, -11.5, 0.35, wall, slate, 0.5);
  for (let k = 0; k < 6; k++) s.opening(shift(f, 0, 0.38), { x0: 11.1 + k * 2.12, x1: 12.2 + k * 2.12, y0: 10.35, y1: 11.9, kind: SMALL_PANES, nx: 1, inset: 0.01, open: true, trim: white, sill: stone });
  s.art(f, 'mckinley', 17.2, 13.5, 0.62, 0.4);
  for (const x of [4, 30.4]) {
    s.art(f, 'fan', x, 3.2, 1.2, 0.05);
    s.steps(f, CONCRETE, x - 1.5, x + 1.5, 1.3);
  }
  // Long wing: ridge along it, brick gable at the playground end
  const g = s.edge(long, 2);
  gable(s, g, 0, 12.7, 10.1, 4, -39.5, 0, wall, slate, 0.55);
  s.wall(g, white, 0, 12.7, 10.0, 10.3, 0.12);
  s.opening(g, { x0: 5.5, x1: 7.2, y0: 11, y1: 12.5, kind: SMALL_PANES, nx: 1, inset: -0.04, open: true, trim: white, sill: stone });
  for (const [u, v] of [[-2.6, 1.4], [3.4, 1.4]]) {
    s.box(wall, u, v, 2, 1.5, 9, 18.2);
    s.box(stone, u, v, 2.25, 1.75, 18.2, 18.5);
  }
}

// ---------------------------------------------------------------------------
// Immaculate Conception School: square red brick block, raised basement, tall windows in rows
// ---------------------------------------------------------------------------
function immaculate(s: Shell): void {
  const wall = brick(0x97402f);
  const stone = PALE_STONE;
  const dark = flat(0x33363a);
  const row = (y: number): Windows => ({ kind: SASH, w: 1.25, n: 5, gap: 2.2, margin: 1.3, y0: y, y1: y + 2.7, trim: dark, sill: stone, inset: 0.24 });
  const rooms: Style = {
    rows: [
      { y0: TO_GROUND, y1: 0.6, wall: stone },
      { y0: 0.6, y1: 3.4, wall, win: { kind: DARK, w: 1.15, n: 3, gap: 2.4, margin: 1.3, y0: 0.9, y1: 2.3, trim: dark } },
      { y0: 3.4, y1: 7.6, wall, win: row(4) },
      { y0: 7.6, y1: 13, wall, win: row(8.2) },
    ],
    bands: [{ y0: 3.72, y1: 3.86, out: 0.08, paint: stone }],
  };
  const blank: Style = { rows: plain([0.6, stone], [13, wall]) };
  const ring = rect(-14.1, -13.5, 14, 13.4);
  s.add({
    ring, top: 12, roof: flat(0x5b5d5c), coping: stone,
    style: (i) => (i === 1 ? blank : rooms),
    own: {
      1: [
        { x0: 12, x1: 15, y0: 5.2, y1: 10.4, kind: SMALL_PANES, nx: 2, ny: 3, trim: stone, sill: stone },
        { x0: 12.2, x1: 14.8, y0: 0.05, y1: 2.6, kind: DARK_DOOR, nx: 1, inset: 0.4, trim: dark },
      ],
    },
  });
  s.build();
  const door = s.edge(ring, 1);
  awning(s, door, 11.8, 15.2, 2.7, 3.7, 1.6, flat(0x2a62a8));
  for (const x of [4.5, 8, 19, 22.5]) for (const y of [4.2, 9.6]) s.block(door, stone, x, x + 0.4, y, y + 0.4, 0, 0.03);
  s.steps(door, CONCRETE, 11.8, 15.2, 1.4);
  const front = s.edge(ring, 0);
  s.block(front, BLACK, 0.7, 4.4, 2.45, 3.68, 0, 0.05);
  s.art(front, 'immaculate', 2.55, 3.06, 1.15, 0.07);
  s.flagpole(19, 6, 10, WHITE_METAL, 1);
  s.unit(2, 2, 4, 3, 11.55, 1.5, STEEL);
}

// ---------------------------------------------------------------------------
// Placing them
// ---------------------------------------------------------------------------
/** The model of each school, and where its ground floor meets the land: the floor is `rise` above the land at `door`. */
export const SCHOOLS: Record<string, { draw: (s: Shell) => void; door: Pt; rise: number }> = {
  high: { draw: revereHigh, door: [-119, -2], rise: 0.2 },
  lincoln: { draw: lincoln, door: [50, 0], rise: 0.9 },
  beachmont: { draw: beachmont, door: [-10, -61], rise: 0.2 },
  hill: { draw: hill, door: [-20, 30], rise: 0.15 },
  whelan: { draw: whelan, door: [6, 4], rise: 0.45 },
  garfield: { draw: garfield, door: [-7, 8], rise: 0.25 },
  rumney: { draw: rumney, door: [28, 19], rise: 0.15 },
  paulrevere: { draw: paulRevere, door: [7, -13], rise: 0.2 },
  mckinley: { draw: mckinley, door: [-10, -17], rise: 0.2 },
  immaculate: { draw: immaculate, door: [15, 0], rise: 0.3 },
};

/** Trees seen in the high school's courtyard on the aerial. The canopy map leaves out what stands between roofs. */
export function courtyardTrees(): TreeSpot[] {
  const site = SCHOOL_SITES.high;
  return [[-50, -8, 3], [-43.5, -9, 2.6], [-37.5, -5.5, 2.2], [-19.5, -8, 2.4]].map(([u, v, r]) => {
    const [x, z] = schoolToWorld(site, u, v);
    return { x, z, r, evergreen: false };
  });
}

/** One school as triangles, with the height of its ground floor. */
export function shapeSchool(key: string, roads: Pick<RoadClearanceGrid, 'minCurbClearance'>): { shell: Shell; floor: number } {
  const site = SCHOOL_SITES[key];
  const { draw, door, rise } = SCHOOLS[key];
  const land = (u: number, v: number): number => {
    const [x, z] = schoolToWorld(site, u, v);
    return getTerrainHeight(x, z);
  };
  const floor = land(door[0], door[1]) + rise;
  const free = (u: number, v: number, need: number): boolean => {
    const [x, z] = schoolToWorld(site, u, v);
    return roads.minCurbClearance(x, z) >= need;
  };
  const shell = new Shell((u, v) => land(u, v) - floor, free, artRects);
  draw(shell);
  return { shell, floor };
}

/** Builds every school found in the city: at most five meshes each, sharing five materials. */
export async function buildSchools(parent: THREE.Object3D, chunkMgr: SpatialChunkManager, roads: RoadClearanceGrid, collider: SpatialColliderGrid): Promise<void> {
  const mats = materials();
  for (const b of REVERE_CITY.buildings) {
    if (!b.sc || !SCHOOLS[b.sc]) continue;
    await breathe();
    const site = SCHOOL_SITES[b.sc];
    const { shell, floor } = shapeSchool(b.sc, roads);
    const group = new THREE.Group();
    group.position.set(site.origin[0], floor, site.origin[1]);
    group.rotation.y = (-site.angle * Math.PI) / 180;
    group.updateMatrixWorld(true);
    for (const slot of SLOTS) {
      const { pos, nor, uv, col, idx } = shell.bufs[slot];
      if (!idx.length) continue;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geom.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      if (slot !== 'glass' && slot !== 'art') geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geom.setIndex(idx);
      geom.applyMatrix4(group.matrixWorld);
      geom.computeBoundingSphere();
      geom.computeBoundingBox();
      const { center, radius } = geom.boundingSphere!;
      releaseGeometryCpuArraysOnUpload(geom);
      const mesh = new THREE.Mesh(geom, mats[slot]);
      const solid = slot !== 'glass' && slot !== 'art';
      mesh.castShadow = solid;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      chunkMgr.register(mesh, center.x, center.z, radius, slot === 'art' ? 260 : 900, solid ? 90 : 0);
    }
    for (const ring of shell.solids) {
      const pts = ring.map(([u, v]) => schoolToWorld(site, u, v));
      const [xs, zs] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
      collider.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts, addr: b.n });
    }
  }
}
