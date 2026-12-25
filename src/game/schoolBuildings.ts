/**
 * Revere's schools, and one that is apartments now, one model each. Outlines are the real ones (see src/data/schoolSites.json), heights and roofs
 * were read off USGS aerial photos, and the walls, windows, doors and lettering follow photos of the buildings.
 * Photos were only looked at: everything here is drawn in code. What is a stand-in is listed in
 * docs/revere-parity-ledger.md.
 *
 * The Garfield School has a model of its own in garfieldSchool.ts.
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
// Windows and doors: 9 kinds, 4 of each (lit, dark, blinds half down, blinds down)
// ---------------------------------------------------------------------------
const SASH = 0;
const RIBBON = 1;
const CURTAIN = 2;
const DARK = 3;
const HOPPER = 4;
const SMALL_PANES = 5;
const DOOR = 6;
const DARK_DOOR = 7;
const TALL_PANES = 8;

function windowTextures(): [THREE.Texture, THREE.Texture] {
  const S = 128;
  const [c, g] = makeCanvas(S * 4, S * GLASS_ROWS);
  const [l, e] = makeCanvas(S * 2, (S * GLASS_ROWS) / 2);
  e.scale(0.5, 0.5);
  e.fillStyle = '#000';
  e.fillRect(0, 0, S * 4, S * GLASS_ROWS);
  const frames = ['#ece9e0', '#3b3a38', '#b9c0c4', '#23272b', '#e6e6e2', '#e9e4d8', '#d7dadb', '#2b2f33', '#e8e1ca'];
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
      } else if (kind === TALL_PANES) {
        // Light frame around dark bars, two panes across and three up
        pane(11, 7, 106, 113, blind * 0.8);
        for (const p of [g, e]) {
          p.fillStyle = p === g ? '#2c2d2c' : '#000';
          for (const [x, y, w, h] of [[11, 7, 106, 2.5], [11, 117.5, 106, 2.5], [11, 7, 4, 113], [113, 7, 4, 113], [62, 7, 4, 113], [11, 43, 106, 2.5], [11, 81, 106, 2.5]]) p.fillRect(ox + x, oy + y, w, h);
        }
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
  ronanStone: { w: 420, h: 34, lines: ['18-BRADSTREET AVE. SCHOOL-96'], fg: '#a89c82' },
  rumney: { w: 500, h: 36, lines: ['RUMNEY MARSH ACADEMY'], fg: '#4b4d52' },
  paul: { w: 500, h: 32, lines: ['PAUL REVERE INNOVATION SCHOOL'], fg: '#2b3140' },
  mckinley: { w: 340, h: 36, lines: ['McKINLEY SCHOOL'], fg: '#e4dbc8', font: SERIF },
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
  ronanDoor: { w: 210, h: 22, lines: ['MARY T. RONAN'], fg: '#d9b765', font: SERIF },
  ronanStreet: { w: 100, h: 34, lines: ['BRADSTREET', 'AVENUE'], fg: '#d9b765', font: SERIF },
  n154: { w: 60, h: 34, lines: ['154'], fg: '#d9b765', font: SERIF },
  oval: { w: 59, h: 98 },
  lunette: { w: 98, h: 98 },
  scroll: { w: 104, h: 96 },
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

  // Oval window in a ring of brick, with four stones
  g.save();
  g.translate(...artSpots.oval);
  g.scale(98 / 150, 98 / 150);
  const egg = (rx: number, ry: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(45, 75, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  };
  egg(35, 66, '#7d4231');
  g.fillStyle = '#d6cdbb';
  for (const [x, y, w, h] of [[39, 1, 12, 26], [39, 123, 12, 26], [1, 70, 25, 10], [64, 70, 25, 10]]) g.fillRect(x, y, w, h);
  egg(24, 53, '#e4ddc6');
  egg(20, 49, '#55697a');
  g.strokeStyle = '#26303a';
  g.lineWidth = 2;
  for (const [rx, ry] of [[10, 49], [20, 24]]) {
    g.beginPath();
    g.ellipse(45, 75, rx, ry, 0, 0, Math.PI * 2);
    g.stroke();
  }

  // Half-round attic window with a tall stone on top
  g.restore();
  g.save();
  g.translate(...artSpots.lunette);
  g.scale(98 / 120, 98 / 120);
  const dome = (r: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(60, 104, r, Math.PI, 0);
    g.fill();
  };
  dome(58, '#7d4231');
  dome(44, '#e4ddc6');
  dome(38, '#2f3b46');
  g.fillStyle = '#e4ddc6';
  g.fillRect(58, 66, 4, 38);
  g.fillRect(14, 102, 92, 8);
  g.fillRect(55, 4, 10, 56);

  g.restore();

  // One bay of the iron balcony
  const [rx, ry] = artSpots.scroll;
  g.fillStyle = g.strokeStyle = '#1d1f22';
  g.fillRect(rx, ry, 104, 6);
  g.fillRect(rx, ry + 88, 104, 6);
  for (const x of [0, 50, 100]) g.fillRect(rx + x, ry, 5, 94);
  g.lineWidth = 5;
  for (const [x, turn] of [[27, 1], [78, -1]]) {
    for (const [y, from] of [[31, 0.5], [62, -0.5]]) {
      g.beginPath();
      g.arc(rx + x, ry + y, 15, from * Math.PI * turn, (from + 1.5) * Math.PI * turn, turn < 0);
      g.stroke();
      g.beginPath();
      g.arc(rx + x, ry + y, 5, 0, Math.PI * 2);
      g.fill();
    }
  }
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
  glassMat = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffc68a, emissiveIntensity: 0.02, roughness: 0.28, metalness: 0.1 });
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
const PALE_ROOF = flat(0xabafaf);
const GRAVEL_ROOF = flat(0x7f796e);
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
    { ring: rect(-13.5, -13.7, -9, -0.7), top, style: main, roof, coping: WHITE_METAL, cap: { ...cap, skip: [3] } },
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
  s.art(s.edge(hall, 2), 'high', 7.6, 3.5, 0.95);
  for (const u of [-85.6, -84.2, -82.8]) s.post(STEEL, u, 62.6, 2.6, 5.4, 0.26, 8);
  s.flagpole(-124, 33.5, 11, WHITE_METAL, 0.3);
  // Granite name stone by the drive
  if (s.free(-139.9, -27, 1.4)) {
    const g = s.ground(-139.9, -27);
    const stone = faceAt(-139.9, -27, -1, 0);
    s.block(stone, flat(0xb9b7b1), -2.3, 2.3, g - 0.4, g + 1.5, -0.3, 0.3, true);
    s.block(stone, flat(0x8f8b84), -2.8, 2.8, g - 0.4, g + 0.35, 0.3, 1.2);
    s.art(stone, 'highStone', 0, g + 0.92, 1.05, 0.32);
    s.solid(-139.9, -27, 5, 1.6, -Math.PI / 2);
  }
  for (const [u, v, w, d] of [[-60, -25, 3, 6], [-103, 2, 2.4, 5], [-30, 10, 4, 3]]) s.unit(u, v, w, d, top - 0.45, 1.5, STEEL);
  for (const [u, v] of [[52, -48], [60, -46], [110, -50], [15, 8], [2, -26]]) s.unit(u, v, 3.2, 2.4, u > 30 ? 6.3 : 4.8, 1.5, STEEL);
  for (const [u, v] of [[50, -10], [72, -14], [55, 10], [80, 8]]) s.post(WHITE_METAL, u, v, 10.7, 11.9, 0.5, 8);
}

// ---------------------------------------------------------------------------
// Abraham Lincoln School: low, dark brick with a deep white roof edge, blue panels under the windows
// ---------------------------------------------------------------------------
function lincoln(s: Shell): void {
  const wall = brick(0x613d35);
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
  const roof = flat(0x827c70);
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
  s.flagpole(3, -66, 10, WHITE_METAL, 0.4);
  // Solar panels in rows on the south wing, machines elsewhere
  const cells = flat(0x1f2c44);
  for (let v = 30; v < 58; v += 4.2) {
    for (let u = v < 45 ? -7 : 4; u < 27; u += 6.2) s.deck(faceAt(u, v, 0, 1), cells, 0, 5.6, 0, 2.6, (_, z) => 8.55 - z * 0.25, 0.06);
  }
  for (const [u, v, y] of [[-30, -50, 7.15], [10, -52, 7.15], [8, 4, 7.15], [20, 8, 7.15], [-28, 0, 8.75]]) s.unit(u, v, 3.4, 2.4, y, 1.4, STEEL);
}

// ---------------------------------------------------------------------------
// Rumney Marsh Academy: pink brick, curved glass entrance under a floating roof, metal corner box
// ---------------------------------------------------------------------------
function rumney(s: Shell): void {
  const wall = brick(0xb28a7c);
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

  s.art(s.edge(wing, 1), 'rumney', 49.5, 7.75, 0.85);
  const out = (d: number): Pt[] => [[21, 11.5 - d * 0.35], ...bow.map(([u, v], i): Pt => [u + d * Math.max(0.35, Math.sin((i * Math.PI) / 8)), v + d * -0.35 * Math.cos((i * Math.PI) / 8)]), [21, 27.5 + d * 0.35]];
  s.plate(out(2.6), WHITE_METAL, 3.5, 0.22);
  s.plate(out(1.3), alu, 11.65, 0.4);
  // Roof wing, rising toward the highway
  s.plate(rect(-10.6, 14, 26.2, 31.5), WHITE_METAL, ([u]) => 13.1 + (u + 10.6) * 0.035, 0.35);
  s.block(s.edge(rect(-9.4, 27.5, 24.2, 31), 1), pale, -0.2, 3.4, -0.6, 14.2, -4, 0, true);
  s.box(brick(0xb5ada0, 4), 26.4, 10.4, 4.6, 1.1, -0.6, 12.9);
  for (const v of [15, 19.5, 24]) s.post(alu, 28.6 - Math.abs(v - 19.5) * 0.25, v, -0.5, 3.5, 0.11);
  s.flagpole(48.5, 4, 12, WHITE_METAL, 1.2);
  for (const v of [-50, -30, -10, 38, 50]) s.unit(9, v, 3, 5, v > 0 ? 7.75 : 12.1, 1.6, STEEL);
}

// ---------------------------------------------------------------------------
// Paul Revere Innovation School: two floors of red brick, stone lintels, white canopy with a half-round window
// ---------------------------------------------------------------------------
function paulRevere(s: Shell): void {
  const wall = brick(0x80544a);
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
  s.flagpole(-6, -27.3, 9, WHITE_METAL, 0.2);
  for (const [u, v] of [[-18, -2], [-6, -2], [5, 6]]) s.unit(u, v, 5, 1.8, 8.85, 1.4, STEEL);
}

const onFace = (f: Face, x: number, z: number): Pt => [f.a[0] + f.r[0] * x + f.n[0] * z, f.a[1] + f.r[1] * x + f.n[1] * z];

// ---------------------------------------------------------------------------
// Hill School: brick ground floor, tan panels with dark window ribbons, white frames and tilted roofs at the ends
// ---------------------------------------------------------------------------
function hill(s: Shell): void {
  const wall = brick(0x955541);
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
      },
      keep: { 4: [[0, 9.4], [61.4, 70]] },
    },
    {
      ring: link, top: 10.4, ...o,
      style: { rows: [{ y0: TO_GROUND, y1: 3.8, wall, win: { kind: DARK, w: 1.2, margin: 0.4, y0: 0.05, y1: 3.4, ny: 2, trim: dark } }, { y0: 3.8, y1: 4.6, wall: dark }, { y0: 4.6, y1: 10.5, wall: white, win: { kind: DARK, w: 1.3, ny: 3, margin: 0.4, y0: 4.8, y1: 9.4, trim: dark } }] },
    },
    { ring: west, top: 12, style: gym, ...o, keep: { 5: [[1.5, 12.5], [15, 23]] } },
    // Taller ends under the tilted roofs
    {
      ring: rect(-16.46, 25, -7, 32.88), top: 13.1, style: { rows: plain([11.2, wall], [14, white]) }, ...o,
      own: { 2: [{ x0: 2.6, x1: 6.8, y0: 0.4, y1: 3.1, kind: DARK, nx: 3, ny: 2, inset: 0.03, trim: dark }] },
    },
    {
      ring: rect(46, 24, 53.56, 32.88), top: 13.1, style: { rows: plain([11.2, wall], [14, white]) }, ...o,
      own: {
        1: [{ x0: 5.8, x1: 7.8, y0: 0, y1: 2.5, kind: DARK_DOOR, nx: 1, inset: 0.03, trim: dark }],
        2: [{ x0: 1.3, x1: 5.9, y0: 0.4, y1: 3.1, kind: DARK, nx: 3, ny: 2, inset: 0.03, trim: dark }],
      },
    },
    // White box over the way in from the parking lot
    { ring: rect(-12, -8.6, -4.2, 5.2), from: 4.3, top: 11.4, style: { rows: [{ y0: TO_GROUND, y1: 12, wall: white, win: { kind: DARK, w: 1.3, ny: 3, margin: 0.9, y0: 5.2, y1: 10.4, trim: white, inset: 0.5 } }] }, ...o },
  );
  s.build();

  const front = s.edge(east, 4);
  framedGlass(s, front, 1.4, 8, 3.6, 11.4, 1.1, 0.9, white, 3, 4);
  framedGlass(s, front, 62.6, 69.4, 3.6, 11.4, 1.1, 0.9, white, 3, 4);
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
  const wall = brick(0x956b50);
  const red = brick(0x82463a);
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
  // Red bay with a rounded top and a clock at the playground end
  {
    const f = shift(s.edge(south, 1), 11.75);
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
  s.flagpole(-2.6, -14, 11, WHITE_METAL, -0.5);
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
// McKinley School, about 1904: red brick over a stone line, slate hips, big street gable, tall chimneys
// ---------------------------------------------------------------------------
function mckinley(s: Shell): void {
  const wall = brick(0x85473a);
  const slate = brick(0x4d5154, 3.4);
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
  const wall = brick(0x83463a);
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
  s.flagpole(17, 8, 10, WHITE_METAL, 1);
  s.unit(2, 2, 4, 3, 11.55, 1.5, STEEL);
}

// ---------------------------------------------------------------------------
// The former Mary T. Ronan School, 1896: red brick over a stone line, slate hip roof, a tall center with a pediment,
// a round-arched door under an iron balcony. Senior housing since 1981.
// ---------------------------------------------------------------------------
/** Fills an opening's top corners so that it ends in a half circle, with a ring of brick around it and a stone on top. */
function roundHead(s: Shell, f: Face, o: Opening, wall: Paint, ring: Paint, wide: number, key: number): void {
  const r = (o.x1 - o.x0) / 2;
  const [m, y, d, n] = [(o.x0 + o.x1) / 2, o.y1 - r, o.inset ?? 0.18, 12];
  const arc = (k: number, q: number): Pt => [m - Math.cos((Math.PI * k) / n) * q, y + Math.sin((Math.PI * k) / n) * q];
  for (let k = 0; k < n; k++) {
    const [a, b] = [arc(k, r), arc(k + 1, r)];
    s.patch(f, wall, [a, b, [b[0], o.y1], [a[0], o.y1]]);
    s.sheet(f, o.trim, [[a[0], a[1], -d], [b[0], b[1], -d], [b[0], b[1], 0], [a[0], a[1], 0]]);
    s.patch(f, o.trim, [arc(k, r * 0.9), arc(k + 1, r * 0.9), b, a], 0.06 - d);
    s.patch(f, ring, [a, b, arc(k + 1, r + wide), arc(k, r + wide)], 0.02);
  }
  s.patch(f, PALE_STONE, [[m - key * 0.17, o.y1 - 0.04], [m + key * 0.17, o.y1 - 0.04], [m + key * 0.27, o.y1 + key], [m - key * 0.27, o.y1 + key]], 0.07);
}

/** Beds behind the front fence: from and to along the street, then how far they reach. */
const BEDS: Pt[] = [[-14.2, -2.3], [2.3, 14]];
const [BED_FROM, BED_TO] = [22.5, 25.65];

function ronan(s: Shell): void {
  const wall = brick(0xb26a4a);
  const ringBrick = brick(0x9c5236, 1.2);
  const slate = brick(0x565a5d, 3.4);
  const stone = PALE_STONE;
  const cream = flat(0xe4ddc6);
  const gutter = flat(0x55423a);
  const frame = flat(0xeae6d8);
  const room = (y0: number, y1: number): Windows => ({ kind: TALL_PANES, w: 1.35, n: 1, gap: 0.75, margin: 1.3, y0, y1, trim: frame, sill: stone, inset: 0.16 });
  const cornice = [
    { y0: 10.1, y1: 10.62, out: 0.14, paint: cream },
    { y0: 10.62, y1: 10.84, out: 0.72, paint: cream },
    { y0: 10.84, y1: 11, out: 0.8, paint: gutter },
  ];
  const floors: Style = {
    rows: [
      { y0: TO_GROUND, y1: 1.5, wall, win: { ...room(0, 0.6), kind: DARK, sill: undefined } },
      { y0: 1.5, y1: 6, wall, win: room(1.75, 4.2) },
      { y0: 6, y1: 11, wall, win: room(6.55, 8.8) },
    ],
    bands: [{ y0: 1.5, y1: 1.75, out: 0.1, paint: stone }, ...cornice],
  };
  const main = rect(-13.35, -4.2, 13.35, 16.2);
  const middle = rect(-5.1, 10, 5.1, 16.7);
  const neck = rect(-6.3, -8.3, 6.9, -4.2);
  const rear = rect(-10.5, -16.3, 10.2, -8.3);
  const o = { roof: slate, par: 0.02 };
  /** The middle of the tall front. */
  const c = 5.1;
  const door: Opening = { x0: c - 1.61, x1: c + 1.61, y0: 0, y1: 5.05, kind: CURTAIN, nx: 2, inset: 0.5, trim: frame };
  const slit = (x: number): Opening => ({ x0: x - 0.36, x1: x + 0.36, y0: 1.85, y1: 3.95, kind: DARK, nx: 1, inset: 0.2, trim: frame, sill: stone });
  const pair = (x0: number, x1: number, y0: number, y1: number): Opening => ({ x0: c + x0, x1: c + x1, y0, y1, kind: TALL_PANES, nx: 1, inset: 0.2, trim: frame });
  const slits = [slit(c - 3.2), slit(c + 3.2)];
  s.add(
    { ring: main, top: 11, style: floors, ...o },
    {
      ring: middle, top: 12.2, ...o,
      style: { rows: plain([12.2, wall]) },
      own: { 2: [door, ...slits, pair(-1.5, -0.38, 6.5, 8.95), pair(0.38, 1.5, 6.5, 8.95), pair(-1.65, -0.95, 10.9, 12.15), pair(-0.65, 0.65, 10.9, 12.15), pair(0.95, 1.65, 10.9, 12.15)] },
    },
    { ring: neck, top: 11, style: floors, ...o, own: { 3: [{ x0: 1.3, x1: 2.9, y0: 1, y1: 3.3, kind: DARK_DOOR, nx: 1, inset: 0.3, trim: frame }] }, keep: { 3: [[0, 4.1]] } },
    { ring: rear, top: 11, style: floors, ...o },
  );
  s.build();

  // ---- the roofs, all at the same slant
  const [y, k] = [11, 0.58];
  const hip = (u0: number, v0: number, u1: number, v1: number, front: boolean): void => {
    const [half, m] = [(v1 - v0) / 2, (v0 + v1) / 2];
    const [a, b, t] = [u0 + half, u1 - half, y + half * k];
    if (front) s.pitch(slate, [[u0, y, v1], [u1, y, v1], [b, t, m], [a, t, m]]);
    s.pitch(slate, [[u1, y, v0], [u0, y, v0], [a, t, m], [b, t, m]]);
    s.pitch(slate, [[u0, y, v0], [u0, y, v1], [a, t, m]]);
    s.pitch(slate, [[u1, y, v1], [u1, y, v0], [b, t, m]]);
  };
  hip(-14.15, -5, 14.15, 17, false);
  hip(-11.3, -17.1, 11, -7.5, true);
  // The front slope leaves out the tall middle, which stands in front of it
  const up = (v: number): number => y + (17 - v) * k;
  s.pitch(slate, [[-14.15, y, 17], [-c, y, 17], [-c, up(7.95), 7.95]]);
  s.pitch(slate, [[c, y, 17], [14.15, y, 17], [c, up(7.95), 7.95]]);
  s.pitch(slate, [[-c, up(15), 15], [c, up(15), 15], [c, up(7.95), 7.95], [3.15, up(6), 6], [-3.15, up(6), 6], [-c, up(7.95), 7.95]]);
  // Over the part between the two
  s.pitch(slate, [[-7.1, y, -12.6], [-7.1, y, 3], [0.3, 15.3, 3], [0.3, 15.3, -9.5], [-2.8, 13.5, -12.6]]);
  s.pitch(slate, [[7.7, y, 3], [7.7, y, -12.6], [3.4, 13.5, -12.6], [0.3, 15.3, -9.5], [0.3, 15.3, 3]]);
  s.pitch(slate, [[3.4, 13.5, -12.6], [-2.8, 13.5, -12.6], [0.3, 15.3, -9.5]]);

  const f = s.edge(middle, 2);
  const front = s.edge(main, 2);
  /** Two slopes behind a gable whose top is at (m, top), and the light trim along its edge. */
  const pediment = (g: Face, m: number, top: number, slant: number, half: number, foot: number, back: number, out: number, thick: number): void => {
    const low = top - slant * half;
    for (const q of [-1, 1]) {
      const at = (x: number, h: number, z: number): [number, number, number] => [m + q * x, h, z];
      const turn = <T,>(p: T[]): T[] => (q < 0 ? p : p.reverse());
      const four = (p: [number, number, number][]): void => s.sheet(g, cream, turn(p) as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]]);
      s.sheet(g, slate, turn([at(half, low + 0.04, back), at(half, low + 0.04, out + 0.06), at(0, top + 0.04, out + 0.06), at(0, top + 0.04, back)]) as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]]);
      // The trim is cut off level at its foot
      const inner = (top - thick - foot) / slant;
      const outer = Math.min(half, (top - foot) / slant);
      s.patch(g, cream, turn<Pt>([[m + q * outer, foot], [m + q * inner, foot], [m, top - thick], [m, top], [m + q * outer, top - slant * outer]]), out);
      four([at(inner, foot, 0), at(0, top - thick, 0), at(0, top - thick, out), at(inner, foot, out)]);
      four([at(outer, foot, 0), at(inner, foot, 0), at(inner, foot, out), at(outer, foot, out)]);
    }
  };

  // ---- the tall middle: pediment on two brick piers
  s.patch(f, wall, [[0, 12.2], [2 * c, 12.2], [c, 15.75]]);
  pediment(f, c, 16.25, 0.73, 5.54, 12.2, -9.4, 0.62, 0.62);
  for (const q of [-1, 1]) {
    for (let x = 0.2; x < 4.6; x += 0.34) {
      const h = 16.25 - 0.62 - 0.73 * x;
      s.block(f, cream, c + q * x - 0.08, c + q * x + 0.08, h - 0.26, h + 0.02, 0.02, 0.34);
    }
    s.patch(f, cream, q < 0 ? [[c - 4.42, 12.02], [c, 15.25], [c, 15.66], [c - 4.42, 12.43]] : [[c, 15.25], [c + 4.42, 12.02], [c + 4.42, 12.43], [c, 15.66]], 0.05);
    const e = c + q * 4.6;
    s.block(f, wall, e - 0.5, e + 0.5, s.groundAt(f, e, 0.2) - 0.6, 10.75, 0, 0.16);
    s.block(f, stone, e - 0.54, e + 0.54, 10.75, 11.55, 0, 0.22);
    s.block(f, stone, e - 0.6, e + 0.6, 10.75, 10.9, 0, 0.28);
    s.block(f, cream, e - 0.62, e + 0.62, 11.55, 11.8, 0, 0.34);
    s.block(f, cream, e - 0.85, e + 0.85, 11.8, 12.2, 0, 0.6);
    s.post(gutter, q * 5.24, 16.32, s.ground(q * 5.24, 16.32) - 0.2, 10.62, 0.06, 5);
  }
  s.art(f, 'lunette', c, 13.62, 1.5, 0.05);
  s.block(f, stone, c - 1.8, c + 1.8, 12.2, 12.66, 0, 0.12);
  s.block(f, stone, c - 1.88, c + 1.88, 12.66, 12.8, 0, 0.2);
  s.block(f, stone, c - 1.8, c + 1.8, 10.72, 10.9, 0, 0.1);

  // Second floor: two windows under a stone with the first name of the school, between two oval ones
  s.block(f, stone, c - 2.05, c + 2.05, 9, 9.5, 0, 0.1);
  s.block(f, stone, c - 2.2, c + 2.2, 9.5, 9.7, 0, 0.24);
  s.art(f, 'ronanStone', c, 9.25, 0.3, 0.11);
  for (const q of [-1, 1]) {
    s.block(f, stone, c + q * 1.86 - 0.17, c + q * 1.86 + 0.17, 8.5, 9, 0, 0.14);
    s.art(f, 'oval', c + q * 3.05, 8.15, 2.15, 0.04);
  }
  s.block(f, BLACK, c - 2.65, c + 2.65, 6.24, 6.38, 0, 0.95);
  for (let i = 0; i < 5; i++) s.art(f, 'scroll', c + (i - 2) * 1.04, 6.86, 0.96, 0.92, 1.04);
  for (const q of [-1, 1]) {
    s.art(faceAt(q * 2.6, 17.17, q, 0), 'scroll', 0, 6.86, 0.96, 0, 0.92);
    s.block(f, BLACK, c + q * 2.6 - 0.035, c + q * 2.6 + 0.035, 6.38, 7.42, 0.88, 0.95);
  }
  s.block(f, BLACK, c - 2.65, c + 2.65, 7.32, 7.37, 0.89, 0.95);
  for (const x of [-2.5, -1.3, 1.3, 2.5]) {
    s.block(f, BLACK, c + x - 0.06, c + x + 0.06, 5.95, 6.24, 0, 0.85);
    s.block(f, BLACK, c + x - 0.06, c + x + 0.06, 5.6, 5.95, 0, 0.42);
    s.block(f, BLACK, c + x - 0.06, c + x + 0.06, 5.3, 5.6, 0, 0.18);
  }

  // Door: glass from side to side, a dark board with the name, more glass in the arch
  roundHead(s, f, door, wall, ringBrick, 0.5, 0.95);
  for (const w of slits) roundHead(s, f, w, wall, ringBrick, 0.24, 0.01);
  const bar = (x0: number, x1: number, y0: number, y1: number, paint = frame, z = -0.38): void => s.block(f, paint, c + x0, c + x1, y0, y1, -0.5, z);
  for (const q of [-1, 1]) {
    bar(q < 0 ? -1.6 : 1.46, q < 0 ? -1.46 : 1.6, 0, 3.45);
    bar(q * 0.97 - 0.05, q * 0.97 + 0.05, 0, 3.2);
    bar(q * 0.7 - 0.05, q * 0.7 + 0.05, 3.45, 4.8);
    for (const x of [0.23, 1.1]) bar(q * x - 0.015, q * x + 0.015, 3.45, x < 1 ? 4.95 : 4.55, frame, -0.44);
  }
  bar(-0.05, 0.05, 0, 3.2);
  bar(-1.5, 1.5, 2.15, 2.28);
  bar(-1.5, 1.5, 0, 0.16);
  for (const h of [3.95, 4.4]) bar(-1.4, 1.4, h - 0.015, h + 0.015, frame, -0.44);
  bar(-1.6, 1.6, 3.2, 3.44, BLACK, -0.34);
  bar(-1.6, 1.6, 3.44, 3.56);
  s.art(f, 'ronanDoor', c, 3.32, 0.17, -0.33);
  s.art(f, 'n154', c - 0.5, 2.74, 0.3, -0.47);
  s.art(f, 'ronanStreet', c + 0.5, 2.74, 0.28, -0.47);
  s.steps(f, CONCRETE, c - 2, c + 2, 1);

  // ---- brackets under the eaves, a stone over each ground floor window, one long sill upstairs
  const eaves = (g: Face, x0: number, x1: number): void => {
    const n = Math.round((x1 - x0) / 0.32);
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      s.block(g, cream, x - 0.06, x + 0.06, 10.42, 10.62, 0.13, 0.62);
    }
  };
  eaves(front, 0, 8.1);
  eaves(front, 18.6, 26.7);
  for (const x of [1.3, 19.75]) {
    s.block(front, stone, x - 0.12, x + 5.77, 6.39, 6.56, 0, 0.09);
    for (let i = 0; i < 3; i++) s.patch(front, stone, [[x + 0.55 + i * 2.15, 4.18], [x + 0.8 + i * 2.15, 4.18], [x + 0.86 + i * 2.15, 4.8], [x + 0.49 + i * 2.15, 4.8]], 0.05);
  }

  // ---- two gables and a chimney on each side
  for (const i of [1, 3]) {
    const g = s.edge(main, i);
    eaves(g, 0, g.len);
    for (const v of [2.9, 10.4]) {
      const m = i === 1 ? 16.2 - v : v + 4.2;
      s.block(g, wall, m - 2.55, m + 2.55, 10.9, 12.9, -4.2, 0);
      s.patch(g, wall, [[m - 2.55, 12.9], [m + 2.55, 12.9], [m, 14.3]]);
      pediment(g, m, 14.4, k, 2.95, 12.6, -6.6, 0.4, 0.36);
      s.block(g, cream, m - 2.7, m + 2.7, 12.5, 12.64, 0, 0.3);
      for (const x of [-1.35, 0, 1.35]) s.opening(shift(g, 0, 0.03), { x0: m + x - 0.5, x1: m + x + 0.5, y0: 11.25, y1: 12.4, kind: TALL_PANES, nx: 1, inset: 0.01, open: true, trim: frame, sill: stone });
    }
  }
  const chimney = (u: number, v: number, w: number, d: number, top: number): void => {
    s.box(wall, u, v, w, d, 11, top);
    s.box(ringBrick, u, v, w + 0.12, d + 0.12, top - 0.75, top - 0.6);
    s.box(BLACK, u, v, w + 0.14, d + 0.14, top, top + 0.1);
  };
  chimney(-10.6, 6.65, 1.7, 1.5, 18.2);
  chimney(-12.4, 6.65, 1.9, 1.5, 18.8);
  chimney(9.9, 6.65, 2.4, 1.5, 18);
  chimney(-0.5, -7.9, 4.6, 1.4, 17.4);

  // ---- skylights in the front slope
  for (const [u, v] of [[-9.6, 15.2], [-6.3, 13.8], [6.3, 13.8], [9.6, 15.2]]) {
    const h = (w: number): number => y + (17 - w) * k + 0.14;
    const [a, b] = [v + 0.5, v - 0.5];
    s.slope(BLACK, [[u - 0.68, h(a), a + 0.1], [u + 0.68, h(a), a + 0.1], [u + 0.68, h(b), b - 0.1], [u - 0.68, h(b), b - 0.1]]);
    for (const q of [-1, 1]) {
      const side: [number, number, number][] = [[u + q * 0.68, h(a) - 0.2, a + 0.1], [u + q * 0.68, h(b) - 0.2, b - 0.1], [u + q * 0.68, h(b), b - 0.1], [u + q * 0.68, h(a), a + 0.1]];
      s.pitch(BLACK, q > 0 ? side : side.reverse());
    }
    s.pitch(BLACK, [[u - 0.68, h(a) - 0.2, a + 0.1], [u + 0.68, h(a) - 0.2, a + 0.1], [u + 0.68, h(a), a + 0.1], [u - 0.68, h(a), a + 0.1]]);
    const row = 1 - (CURTAIN + 1) / GLASS_ROWS;
    s.quad('glass', [[u - 0.56, h(a) + 0.02, a], [u + 0.56, h(a) + 0.02, a], [u + 0.56, h(b) + 0.02, b], [u - 0.56, h(b) + 0.02, b]], [0.25, row, 0.5, row, 0.5, row + 1 / GLASS_ROWS, 0.25, row + 1 / GLASS_ROWS], [1, 1, 1]);
  }

  // ---- walk to the street, with a lamp and a planted bed on each side, on top of the paved yard
  const land = (p: Pt): number => s.ground(p[0], p[1]) + 0.1;
  for (const [u0, u1] of BEDS) for (let v = BED_FROM; v < BED_TO - 0.1; v += 1.05) s.plate(rect(u0, v, u1, v + 1.05), flat(0x4a3a2c), (p) => land(p) - 0.2, 0.22);
  for (let v = 17.6; v < 26.1; v += 1.06) s.slab([[-1.6, v], [1.6, v], [1.6, v + 1.06], [-1.6, v + 1.06]], CONCRETE, land);
  for (const u of [-2.4, 2.4]) {
    const g = s.ground(u, 19.9);
    s.post(BLACK, u, 19.9, g - 0.2, g + 2.7, 0.05, 6);
    s.post(BLACK, u, 19.9, g - 0.2, g + 0.5, 0.1, 6, 0.06);
    s.post(flat(0xf1ead2), u, 19.9, g + 2.7, g + 2.95, 0.12, 8, 0.2);
    s.post(flat(0xf1ead2), u, 19.9, g + 2.95, g + 3.2, 0.2, 8, 0.07);
  }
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
  rumney: { draw: rumney, door: [28, 19], rise: 0.15 },
  paulrevere: { draw: paulRevere, door: [7, -13], rise: 0.2 },
  mckinley: { draw: mckinley, door: [-10, -17], rise: 0.2 },
  immaculate: { draw: immaculate, door: [15, 0], rise: 0.3 },
  ronan: { draw: ronan, door: [0, 17.5], rise: 0.4 },
};

/** Trees seen on the aerials that the canopy map leaves out: in the high school's courtyard, and by the walk to the Ronan School. */
const MISSED_TREES: Record<string, number[][]> = {
  high: [[-49.5, -7.4, 5], [-42, -8, 4.5], [-35.5, -6.4, 3.6], [-19.5, -7.4, 4.4]],
  ronan: [[-5, 24.2, 2.6], [4.6, 23.8, 2.4]],
};

export function courtyardTrees(): TreeSpot[] {
  return Object.entries(MISSED_TREES).flatMap(([key, trees]) =>
    trees.map(([u, v, r]) => {
      const [x, z] = schoolToWorld(SCHOOL_SITES[key], u, v);
      return { x, z, r, evergreen: false };
    })
  );
}

/** Shrubs in the beds in front of the Ronan School: x, z and size. */
export function schoolShrubs(): [number, number, number][] {
  return BEDS.flatMap(([u0, u1], k) =>
    Array.from({ length: 14 }, (_, i): [number, number, number] => {
      const v = i % 2 ? BED_FROM + 0.75 : BED_TO - 0.7;
      const [x, z] = schoolToWorld(SCHOOL_SITES.ronan, u0 + 0.7 + ((u1 - u0 - 1.4) * i) / 13, v);
      return [x, z, 0.46 + (((i + k) * 5) % 7) * 0.035];
    })
  );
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
