import * as THREE from 'three';
import { pointAlong } from '../data/measuredLine';
import { onEliotCircle } from '../data/eliotCircle';
import {
  REVERE_CITY,
  getEffectiveRoadWidth,
  getRoadLaneSpec,
  getRoadSidewalkSpec,
  isMeasuredBroadway,
  besideLanes,
  getSegmentSidewalkWidths,
  latLngToWorld,
} from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { snowHold } from './groundCover';
import { standAt } from './revereGround';
import { buildChunkedShadows, type InstancedPlacement, type SpatialChunkManager } from './spatialChunks';
import type { RoadClearanceGrid } from './spatialGrid';
import { notePost } from './streetSpots';
import massdotSignsRaw from '../data/massdotSigns.json';

interface MassdotSignDataset {
  signals: [number, number][];
  signs: [number, number, number, number, number][];
}
const MASSDOT_REVERE = massdotSignsRaw as unknown as MassdotSignDataset;
export interface BuildingColliderLookup {
  touches(x: number, z: number, radius: number): boolean;
}

export type TrafficControlState = 'go' | 'red' | 'stop_sign';

/** A line on the road where cars stop, for a light or a stop sign. */
export interface StopLine {
  x: number;
  z: number;
  /** The way cars drive up to it. */
  dirX: number;
  dirZ: number;
  kind: 'signal' | 'stop_sign';
  /** Which half of the cycle its light is green in. */
  phase: 0 | 1;
}

export interface TrafficSignalController {
  /** All of them, for traffic to plan its trips around. */
  lines: readonly StopLine[];
  update(elapsedSec: number): void;
  queryControl(x: number, z: number, ux: number, uz: number): TrafficControlState;
  /** Meters to the closest red light and stop sign lines up to 16 m ahead, looking one way. Infinity = none. */
  stopLines(x: number, z: number, ux: number, uz: number): { red: number; sign: number; light: number };
  signalCount: number;
  signCount: number;
  markingCount: number;
}

interface GeomBuf {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function makeBuf(): GeomBuf {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function buildGeom(buf: GeomBuf): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  g.setIndex(buf.indices);
  g.computeBoundingSphere();
  return g;
}

function pushGroundQuad(
  buf: GeomBuf,
  cx: number,
  yOff: number,
  cz: number,
  dirX: number, // local +V (points away from junction / along arrow tip)
  dirZ: number,
  width: number,
  length: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  // Right vector in XZ plane relative to (dirX, dirZ): (-dirZ, dirX)
  const rx = -dirZ;
  const rz = dirX;
  const hw = width * 0.5;
  const hl = length * 0.5;
  const base = buf.positions.length / 3;
  const p0x = cx - rx * hw - dirX * hl, p0z = cz - rz * hw - dirZ * hl;
  const p1x = cx - rx * hw + dirX * hl, p1z = cz - rz * hw + dirZ * hl;
  const p2x = cx + rx * hw + dirX * hl, p2z = cz + rz * hw + dirZ * hl;
  const p3x = cx + rx * hw - dirX * hl, p3z = cz + rz * hw - dirZ * hl;
  // Counter-clockwise when viewed from +Y so normal is +Y
  buf.positions.push(
    p0x, getTerrainHeight(p0x, p0z) + yOff, p0z,
    p1x, getTerrainHeight(p1x, p1z) + yOff, p1z,
    p2x, getTerrainHeight(p2x, p2z) + yOff, p2z,
    p3x, getTerrainHeight(p3x, p3z) + yOff, p3z
  );
  buf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  // Canvas Y=0 is top (v=1 in Three.js flipY=true), so tip (+dir) maps to v1
  buf.uvs.push(u0, v0, u0, v1, u1, v1, u1, v0);
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * Push a vertical textured sign face (front + optional gray metallic back or double-sided copy).
 * Front normal points along (nx, nz).
 */
function pushVerticalSignQuad(
  buf: GeomBuf,
  cx: number,
  cy: number,
  cz: number,
  nx: number,
  nz: number,
  width: number,
  height: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  doubleSided = false
): void {
  // Tangent to viewer's right when looking AT the front face:
  // If front normal is (nx, nz), cross(up=(0,1,0), normal=(nx,0,nz)) = (nz, 0, -nx)
  const rx = nz;
  const rz = -nx;
  const hw = width * 0.5;
  const hh = height * 0.5;
  const base = buf.positions.length / 3;
  // CCW looking at front: bottom-left, bottom-right, top-right, top-left
  buf.positions.push(
    cx - rx * hw, cy - hh, cz - rz * hw,
    cx + rx * hw, cy - hh, cz + rz * hw,
    cx + rx * hw, cy + hh, cz + rz * hw,
    cx - rx * hw, cy + hh, cz - rz * hw
  );
  buf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
  buf.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);

  if (doubleSided) {
    // Back face displaced 2cm behind, readable from the opposite direction
    const bx = cx - nx * 0.025;
    const bz = cz - nz * 0.025;
    const b2 = buf.positions.length / 3;
    buf.positions.push(
      bx + rx * hw, cy - hh, bz + rz * hw,
      bx - rx * hw, cy - hh, bz - rz * hw,
      bx - rx * hw, cy + hh, bz - rz * hw,
      bx + rx * hw, cy + hh, bz + rz * hw
    );
    buf.normals.push(-nx, 0, -nz, -nx, 0, -nz, -nx, 0, -nz, -nx, 0, -nz);
    buf.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    buf.indices.push(b2, b2 + 1, b2 + 2, b2, b2 + 2, b2 + 3);
  }
}

// ---------------------------------------------------------------------------
// 1. MUTCD MASSACHUSETTS PAVEMENT MARKING ATLAS (1024x512, 4 cols x 2 rows)
// ---------------------------------------------------------------------------
const MARKING_COLS = 4;
const MARKING_ROWS = 2;
const MK_STOP_BAR = 0;
const MK_ARROW_STRAIGHT = 1;
const MK_ARROW_LEFT = 2;
const MK_ARROW_RIGHT = 3;
const MK_ARROW_ST_LEFT = 4;
const MK_ARROW_ST_RIGHT = 5;
const MK_YIELD_TEETH = 6;
const MK_ONLY = 7;

function markingUV(slot: number): [number, number, number, number] {
  const col = slot % MARKING_COLS;
  const row = Math.floor(slot / MARKING_COLS);
  const pad = 0.008;
  const u0 = col / MARKING_COLS + pad;
  const u1 = (col + 1) / MARKING_COLS - pad;
  // FlipY=true: canvas row 0 is top -> v in [0.5, 1.0]
  const v1 = 1 - row / MARKING_ROWS - pad;
  const v0 = 1 - (row + 1) / MARKING_ROWS + pad;
  return [u0, v0, u1, v1];
}

function createPavementMarkingAtlas(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const cw = W / MARKING_COLS; // 256
  const ch = H / MARKING_ROWS; // 256
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  const PAINT = '#f0efe9';

  const cellOrigin = (slot: number): [number, number] => [
    (slot % MARKING_COLS) * cw,
    Math.floor(slot / MARKING_COLS) * ch,
  ];

  // Slot 0: Solid thick white stop bar
  {
    const [ox, oy] = cellOrigin(MK_STOP_BAR);
    ctx.fillStyle = PAINT;
    ctx.fillRect(ox + 12, oy + 72, cw - 24, 112);
  }

  // Helper to draw MUTCD elongated straight arrow pointing UP (canvas -Y -> world +dir)
  const drawStraightArrow = (cx: number, cy: number, scale = 1) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = PAINT;
    // Shaft
    ctx.fillRect(-16, -24, 32, 118);
    // Elongated arrowhead
    ctx.beginPath();
    ctx.moveTo(0, -108);
    ctx.lineTo(50, -18);
    ctx.lineTo(18, -26);
    ctx.lineTo(-18, -26);
    ctx.lineTo(-50, -18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  // Helper to draw curved left/right turn arrow (flip=-1 for left, +1 for right)
  const drawTurnArrow = (cx: number, cy: number, flip: -1 | 1, scale = 1) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(flip * scale, scale);
    ctx.fillStyle = PAINT;
    // Vertical stem curving cleanly to the right
    ctx.beginPath();
    ctx.moveTo(-30, 96);
    ctx.lineTo(-2, 96);
    ctx.lineTo(-2, 10);
    ctx.quadraticCurveTo(-2, -26, 30, -26);
    ctx.lineTo(36, -26);
    ctx.lineTo(36, -54);
    ctx.lineTo(12, -54);
    ctx.quadraticCurveTo(-30, -54, -30, 4);
    ctx.closePath();
    ctx.fill();
    // Arrowhead pointing horizontally (+X)
    ctx.beginPath();
    ctx.moveTo(92, -40);
    ctx.lineTo(24, -84);
    ctx.lineTo(32, -54);
    ctx.lineTo(32, -26);
    ctx.lineTo(24, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  // Slot 1: Straight arrow
  {
    const [ox, oy] = cellOrigin(MK_ARROW_STRAIGHT);
    drawStraightArrow(ox + cw * 0.5, oy + ch * 0.5, 1.0);
  }
  // Slot 2: Left turn arrow
  {
    const [ox, oy] = cellOrigin(MK_ARROW_LEFT);
    drawTurnArrow(ox + cw * 0.54, oy + ch * 0.54, -1, 1.0);
  }
  // Slot 3: Right turn arrow
  {
    const [ox, oy] = cellOrigin(MK_ARROW_RIGHT);
    drawTurnArrow(ox + cw * 0.46, oy + ch * 0.54, 1, 1.0);
  }
  // Slot 4: Straight + Left combo
  {
    const [ox, oy] = cellOrigin(MK_ARROW_ST_LEFT);
    drawStraightArrow(ox + cw * 0.62, oy + ch * 0.5, 0.88);
    drawTurnArrow(ox + cw * 0.55, oy + ch * 0.58, -1, 0.78);
  }
  // Slot 5: Straight + Right combo
  {
    const [ox, oy] = cellOrigin(MK_ARROW_ST_RIGHT);
    drawStraightArrow(ox + cw * 0.38, oy + ch * 0.5, 0.88);
    drawTurnArrow(ox + cw * 0.45, oy + ch * 0.58, 1, 0.78);
  }
  // Slot 6: Yield Shark's Teeth (white isosceles triangles pointing DOWN toward approaching driver!)
  {
    const [ox, oy] = cellOrigin(MK_YIELD_TEETH);
    ctx.fillStyle = PAINT;
    const count = 4;
    const step = (cw - 24) / count;
    for (let i = 0; i < count; i++) {
      const tx = ox + 12 + step * (i + 0.5);
      ctx.beginPath();
      ctx.moveTo(tx - step * 0.36, oy + 62);
      ctx.lineTo(tx + step * 0.36, oy + 62);
      ctx.lineTo(tx, oy + 194);
      ctx.closePath();
      ctx.fill();
    }
  }
  // Slot 7: "ONLY" elongated MUTCD thermoplastic stencil
  {
    const [ox, oy] = cellOrigin(MK_ONLY);
    ctx.save();
    ctx.translate(ox + cw * 0.5, oy + ch * 0.5);
    ctx.scale(0.68, 1.45);
    ctx.fillStyle = PAINT;
    ctx.font = '900 84px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ONLY', 0, 2);
    ctx.restore();
  }

  // Subtle asphalt aggregate stipple across paint for natural Massachusetts wear
  ctx.globalCompositeOperation = 'destination-out';
  let s = 9187;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 3200; i++) {
    ctx.fillStyle = `rgba(0,0,0,${(0.12 + rnd() * 0.28).toFixed(2)})`;
    ctx.fillRect(rnd() * W, rnd() * H, 1.5 + rnd() * 2.5, 1.5 + rnd() * 2.5);
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

// ---------------------------------------------------------------------------
// 2. MUTCD MASSACHUSETTS REGULATORY & ROUTE SIGN ATLAS (1024x1280, 4x5 = 20)
// ---------------------------------------------------------------------------
const SIGN_COLS = 4;
const SIGN_ROWS = 6;

const SIGN_STOP = 0;
const SIGN_ALL_WAY = 1;
const SIGN_YIELD = 2;
const SIGN_ONE_WAY_R = 3;
const SIGN_ONE_WAY_L = 4;
const SIGN_DO_NOT_ENTER = 5;
const SIGN_SPEED_25 = 6;
const SIGN_SPEED_30 = 7;
const SIGN_SPEED_35 = 8;
const SIGN_SPEED_45 = 9;
const SIGN_PED_XING = 10;
const SIGN_ROTARY_AHEAD = 11;
const SIGN_US_1 = 12;
const SIGN_MA_1A = 13;
const SIGN_MA_60 = 14;
const SIGN_MA_16 = 15;
const SIGN_MA_107 = 16;
const SIGN_MA_145 = 17;
const SIGN_KEEP_RIGHT = 18;
const SIGN_NO_PARKING = 19;
const SIGN_DEAD_END = 20;

function signUV(slot: number): [number, number, number, number] {
  const col = slot % SIGN_COLS;
  const row = Math.floor(slot / SIGN_COLS);
  const pad = 0.004;
  const u0 = col / SIGN_COLS + pad;
  const u1 = (col + 1) / SIGN_COLS - pad;
  const v1 = 1 - row / SIGN_ROWS - pad;
  const v0 = 1 - (row + 1) / SIGN_ROWS + pad;
  return [u0, v0, u1, v1];
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function createMutcdSignAtlas(): THREE.CanvasTexture {
  const S = 256;
  const W = 1024;
  const H = 1230;
  const cellW = W / SIGN_COLS; // 256
  const cellH = H / SIGN_ROWS; // 205
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  const cell = (slot: number, fn: (c: CanvasRenderingContext2D) => void) => {
    const ox = (slot % SIGN_COLS) * cellW;
    const oy = Math.floor(slot / SIGN_COLS) * cellH;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(cellW / S, cellH / S);
    fn(ctx);
    ctx.restore();
  };

  // 0: STOP (R1-1) — crisp red octagon + white border + bold STOP
  cell(SIGN_STOP, (c) => {
    const drawOct = (rad: number) => {
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const x = 128 + Math.cos(a) * rad;
        const y = 128 + Math.sin(a) * rad;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
    };
    drawOct(120);
    c.fillStyle = '#c8102e';
    c.fill();
    drawOct(110);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 8;
    c.stroke();
    c.fillStyle = '#ffffff';
    c.font = '900 72px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('STOP', 128, 132);
  });

  // 1: ALL WAY (R1-3P)
  cell(SIGN_ALL_WAY, (c) => {
    roundRectPath(c, 16, 74, 224, 108, 16);
    c.fillStyle = '#c8102e';
    c.fill();
    roundRectPath(c, 25, 83, 206, 90, 10);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 6;
    c.stroke();
    c.fillStyle = '#ffffff';
    c.font = '900 44px "Arial Narrow", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('ALL WAY', 128, 130);
  });

  // 2: YIELD (R1-2) — inverted red-bordered triangle
  cell(SIGN_YIELD, (c) => {
    c.beginPath();
    c.moveTo(16, 26);
    c.lineTo(240, 26);
    c.lineTo(128, 232);
    c.closePath();
    c.fillStyle = '#c8102e';
    c.fill();
    c.lineJoin = 'round';
    c.strokeStyle = '#c8102e';
    c.lineWidth = 14;
    c.stroke();

    c.beginPath();
    c.moveTo(56, 54);
    c.lineTo(200, 54);
    c.lineTo(128, 186);
    c.closePath();
    c.fillStyle = '#ffffff';
    c.fill();

    c.fillStyle = '#c8102e';
    c.font = '900 34px "Arial Narrow", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('YIELD', 128, 86);
  });

  // 3 & 4: ONE WAY -> / <- ONE WAY (R6-1)
  const drawOneWay = (c: CanvasRenderingContext2D, dir: 1 | -1) => {
    roundRectPath(c, 10, 68, 236, 120, 14);
    c.fillStyle = '#14171a';
    c.fill();
    roundRectPath(c, 16, 74, 224, 108, 10);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 5;
    c.stroke();
    // White arrow body
    c.save();
    c.translate(128, 128);
    c.scale(dir, 1);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(-98, -22);
    c.lineTo(36, -22);
    c.lineTo(36, -44);
    c.lineTo(98, 0);
    c.lineTo(36, 44);
    c.lineTo(36, 22);
    c.lineTo(-98, 22);
    c.closePath();
    c.fill();
    c.restore();
    // Black ONE WAY text inside arrow
    c.fillStyle = '#111418';
    c.font = '900 30px "Arial Narrow", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('ONE WAY', dir > 0 ? 112 : 144, 130);
  };
  cell(SIGN_ONE_WAY_R, (c) => drawOneWay(c, 1));
  cell(SIGN_ONE_WAY_L, (c) => drawOneWay(c, -1));

  // 5: DO NOT ENTER (R5-1)
  cell(SIGN_DO_NOT_ENTER, (c) => {
    roundRectPath(c, 16, 16, 224, 224, 18);
    c.fillStyle = '#ffffff';
    c.fill();
    c.strokeStyle = '#1a1d21';
    c.lineWidth = 4;
    c.stroke();
    c.beginPath();
    c.arc(128, 128, 98, 0, Math.PI * 2);
    c.fillStyle = '#c8102e';
    c.fill();
    c.fillStyle = '#ffffff';
    c.fillRect(46, 110, 164, 36);
    c.font = '900 32px "Arial Narrow", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('DO NOT', 128, 76);
    c.fillText('ENTER', 128, 182);
  });

  // 6..9: SPEED LIMIT 25 / 30 / 35 / 45 (R2-1)
  const drawSpeedLimit = (c: CanvasRenderingContext2D, mph: string) => {
    roundRectPath(c, 32, 12, 192, 232, 16);
    c.fillStyle = '#f8fafc';
    c.fill();
    roundRectPath(c, 42, 22, 172, 212, 10);
    c.strokeStyle = '#111418';
    c.lineWidth = 7;
    c.stroke();
    c.fillStyle = '#111418';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 34px "Arial Narrow", Arial, sans-serif';
    c.fillText('SPEED', 128, 60);
    c.fillText('LIMIT', 128, 96);
    c.font = '900 102px "Arial Narrow", Arial, sans-serif';
    c.fillText(mph, 128, 176);
  };
  cell(SIGN_SPEED_25, (c) => drawSpeedLimit(c, '25'));
  cell(SIGN_SPEED_30, (c) => drawSpeedLimit(c, '30'));
  cell(SIGN_SPEED_35, (c) => drawSpeedLimit(c, '35'));
  cell(SIGN_SPEED_45, (c) => drawSpeedLimit(c, '45'));

  // 10: PED XING (W11-2) fluorescent yellow-green diamond
  cell(SIGN_PED_XING, (c) => {
    c.save();
    c.translate(128, 128);
    c.rotate(Math.PI / 4);
    roundRectPath(c, -84, -84, 168, 168, 14);
    c.fillStyle = '#d9f926';
    c.fill();
    roundRectPath(c, -74, -74, 148, 148, 8);
    c.strokeStyle = '#111418';
    c.lineWidth = 7;
    c.stroke();
    c.restore();
    // Walking person silhouette
    c.fillStyle = '#111418';
    c.beginPath();
    c.arc(130, 74, 14, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#111418';
    c.lineWidth = 14;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(128, 92);
    c.lineTo(122, 138);
    c.lineTo(96, 184);
    c.moveTo(122, 138);
    c.lineTo(154, 184);
    c.moveTo(126, 102);
    c.lineTo(96, 128);
    c.moveTo(126, 102);
    c.lineTo(156, 126);
    c.stroke();
  });

  // 11: ROTARY AHEAD (W2-6) yellow diamond with rotary circle arrows
  cell(SIGN_ROTARY_AHEAD, (c) => {
    c.save();
    c.translate(128, 128);
    c.rotate(Math.PI / 4);
    roundRectPath(c, -84, -84, 168, 168, 14);
    c.fillStyle = '#facc15';
    c.fill();
    roundRectPath(c, -74, -74, 148, 148, 8);
    c.strokeStyle = '#111418';
    c.lineWidth = 7;
    c.stroke();
    c.restore();
    // 3 counter-clockwise circular arrows
    c.strokeStyle = '#111418';
    c.fillStyle = '#111418';
    c.lineWidth = 13;
    for (let i = 0; i < 3; i++) {
      const a0 = (i * Math.PI * 2) / 3 + 0.25;
      const a1 = a0 + 1.35;
      c.beginPath();
      c.arc(128, 128, 44, a0, a1);
      c.stroke();
      const ax = 128 + Math.cos(a0) * 44;
      const ay = 128 + Math.sin(a0) * 44;
      c.beginPath();
      c.arc(ax, ay, 8, 0, Math.PI * 2);
      c.fill();
    }
  });

  // 12: US Route 1 Shield
  cell(SIGN_US_1, (c) => {
    roundRectPath(c, 22, 22, 212, 212, 22);
    c.fillStyle = '#111418';
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(46, 52);
    c.quadraticCurveTo(88, 32, 128, 52);
    c.quadraticCurveTo(168, 32, 210, 52);
    c.lineTo(222, 74);
    c.quadraticCurveTo(212, 110, 218, 148);
    c.quadraticCurveTo(210, 206, 128, 224);
    c.quadraticCurveTo(46, 206, 38, 148);
    c.quadraticCurveTo(44, 110, 34, 74);
    c.closePath();
    c.fill();
    c.fillStyle = '#111418';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 32px "Arial Narrow", Arial, sans-serif';
    c.fillText('US', 128, 74);
    c.font = '900 120px "Arial Narrow", Arial, sans-serif';
    c.fillText('1', 128, 152);
  });

  // 13..17: Authentic Massachusetts State Route Shields (square white with bold black border)
  const drawMaRoute = (c: CanvasRenderingContext2D, num: string) => {
    roundRectPath(c, 20, 20, 216, 216, 18);
    c.fillStyle = '#f8fafc';
    c.fill();
    roundRectPath(c, 30, 30, 196, 196, 12);
    c.strokeStyle = '#111418';
    c.lineWidth = 9;
    c.stroke();
    c.fillStyle = '#111418';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 28px "Arial Narrow", Arial, sans-serif';
    c.fillText('MASS', 128, 60);
    c.font = num.length >= 3
      ? '900 94px "Arial Narrow", Arial, sans-serif'
      : '900 112px "Arial Narrow", Arial, sans-serif';
    c.fillText(num, 128, 148);
  };
  cell(SIGN_MA_1A, (c) => drawMaRoute(c, '1A'));
  cell(SIGN_MA_60, (c) => drawMaRoute(c, '60'));
  cell(SIGN_MA_16, (c) => drawMaRoute(c, '16'));
  cell(SIGN_MA_107, (c) => drawMaRoute(c, '107'));
  cell(SIGN_MA_145, (c) => drawMaRoute(c, '145'));

  // 18: KEEP RIGHT (R4-7)
  cell(SIGN_KEEP_RIGHT, (c) => {
    roundRectPath(c, 34, 14, 188, 228, 16);
    c.fillStyle = '#f8fafc';
    c.fill();
    roundRectPath(c, 44, 24, 168, 208, 10);
    c.strokeStyle = '#111418';
    c.lineWidth = 7;
    c.stroke();
    // Black median nose on bottom-left
    c.fillStyle = '#111418';
    c.beginPath();
    c.moveTo(64, 210);
    c.lineTo(110, 210);
    c.lineTo(96, 134);
    c.quadraticCurveTo(86, 114, 74, 134);
    c.closePath();
    c.fill();
    // Curved arrow sweeping right around the island
    c.strokeStyle = '#111418';
    c.lineWidth = 18;
    c.beginPath();
    c.moveTo(126, 208);
    c.quadraticCurveTo(176, 168, 152, 82);
    c.stroke();
    c.beginPath();
    c.moveTo(148, 46);
    c.lineTo(122, 96);
    c.lineTo(182, 92);
    c.closePath();
    c.fill();
  });

  // 19: NO PARKING ANY TIME (R7-1)
  cell(SIGN_NO_PARKING, (c) => {
    roundRectPath(c, 44, 14, 168, 228, 14);
    c.fillStyle = '#f8fafc';
    c.fill();
    roundRectPath(c, 52, 22, 152, 212, 8);
    c.strokeStyle = '#c8102e';
    c.lineWidth = 6;
    c.stroke();
    c.fillStyle = '#c8102e';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 44px "Arial Narrow", Arial, sans-serif';
    c.fillText('NO', 128, 60);
    c.font = '900 32px "Arial Narrow", Arial, sans-serif';
    c.fillText('PARKING', 128, 104);
    c.font = '800 28px "Arial Narrow", Arial, sans-serif';
    c.fillText('ANY', 128, 148);
    c.fillText('TIME', 128, 182);
    // Double-headed arrow
    c.fillRect(74, 206, 108, 7);
  });

  // 20: DEAD END (W14-1)
  cell(SIGN_DEAD_END, (c) => {
    c.save();
    c.translate(128, 128);
    c.rotate(Math.PI / 4);
    roundRectPath(c, -84, -84, 168, 168, 14);
    c.fillStyle = '#facc15';
    c.fill();
    roundRectPath(c, -76, -76, 152, 152, 9);
    c.strokeStyle = '#111418';
    c.lineWidth = 5;
    c.stroke();
    c.restore();
    c.fillStyle = '#111418';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 50px "Arial Narrow", Arial, sans-serif';
    c.fillText('DEAD', 128, 104);
    c.fillText('END', 128, 154);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------------------
// 3. STREET-NAME SIGNS: city blue with the round seal at the left, as in the city's photo of Charger St
// ---------------------------------------------------------------------------
const BLADE_COLS = 10;
const BLADE_ROWS = 60;
const MAX_STREET_BLADES = BLADE_COLS * BLADE_ROWS; // room for all 583 street names

function abbreviateStreetName(name: string): string {
  return name
    .trim()
    .replace(/\bBoulevard\b/g, 'Blvd')
    .replace(/\bParkway\b/g, 'Pkwy')
    .replace(/\bAvenue\b/g, 'Ave')
    .replace(/\bStreet\b/g, 'St')
    .replace(/\bHighway\b/g, 'Hwy')
    .replace(/\bRoad\b/g, 'Rd')
    .replace(/\bDrive\b/g, 'Dr')
    .replace(/\bSquare\b/g, 'Sq')
    .replace(/\bCircle\b/g, 'Cir')
    .replace(/\bPlace\b/g, 'Pl')
    .replace(/\bLane\b/g, 'Ln')
    .replace(/\bTerrace\b/g, 'Ter')
    .replace(/\bCourt\b/g, 'Ct')
    .replace(/\bTurnpike\b/g, 'Tpke')
    .replace(/\bExpressway\b/g, 'Expy');
}

function createStreetBladeAtlas(names: string[]): {
  tex: THREE.CanvasTexture;
  slotByKey: Map<string, number>;
} {
  const W = 2048;
  const H = 2048;
  const cw = W / BLADE_COLS;
  const ch = H / BLADE_ROWS;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2b62b4';
  ctx.fillRect(0, 0, W, H);

  const slotByKey = new Map<string, number>();
  names.slice(0, MAX_STREET_BLADES).forEach((rawName, idx) => {
    slotByKey.set(rawName, idx);
    const ox = (idx % BLADE_COLS) * cw;
    const oy = Math.floor(idx / BLADE_COLS) * ch;
    ctx.strokeStyle = '#eef3fa';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(ox + 2.5, oy + 2.5, cw - 5, ch - 5);
    // Plain stand-in for the city seal
    const [sx, sy, sr] = [ox + 18, oy + ch / 2, 10.5];
    ctx.fillStyle = '#e9dfc6';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6b5236';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(sx, sy, sr * 0.66, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(abbreviateStreetName(rawName), ox + 32 + (cw - 38) / 2, oy + ch * 0.54, cw - 42);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, slotByKey };
}

function bladeUV(slot: number): [number, number, number, number] {
  const col = slot % BLADE_COLS;
  const row = Math.floor(slot / BLADE_COLS);
  const padU = 0.0015;
  const padV = 0.0015;
  const u0 = col / BLADE_COLS + padU;
  const u1 = (col + 1) / BLADE_COLS - padU;
  const v1 = 1 - row / BLADE_ROWS - padV;
  const v0 = 1 - (row + 1) / BLADE_ROWS + padV;
  return [u0, v0, u1, v1];
}

// ---------------------------------------------------------------------------
// 4. ROAD METADATA HELPERS (Revere Speed Limits, Route Shields, Rotaries)
// ---------------------------------------------------------------------------
function isRotaryName(name: string): boolean {
  const nl = name.toLowerCase();
  return (
    nl.includes('circle') ||
    nl.includes('rotary') ||
    nl.includes('bell circle')
  );
}

function isLimitedAccessExpressway(name: string): boolean {
  const nl = name.toLowerCase();
  return (
    nl.includes('northeast expressway') ||
    nl.includes('samuel r. cutler') ||
    nl.includes('bennett highway') ||
    nl.includes('mcclellan highway')
  );
}

function getRevereSpeedLimitSlot(name: string, roadType: number, zWorld = 0): number {
  const nl = name.toLowerCase();
  if (
    nl.includes('cutler') ||
    nl.includes('northeast expressway') ||
    nl.includes('bennett highway') ||
    nl.includes('mcclellan') ||
    nl.includes('salem turnpike')
  ) {
    return SIGN_SPEED_45;
  }
  if (isRotaryName(nl)) {
    return SIGN_SPEED_25;
  }
  if (nl === 'broadway') {
    // Official MassDOT SpeedRegInventory: 25 MPH downtown Broadway, 35 MPH North Broadway
    return zWorld > 250 ? SIGN_SPEED_25 : SIGN_SPEED_35;
  }
  if (nl.includes('revere street') || nl.includes('central avenue') || nl.includes('malden street')) {
    return SIGN_SPEED_25;
  }
  if (
    nl.includes('revere beach parkway') ||
    nl.includes('american legion') ||
    nl.includes('lynnway') ||
    nl.includes('lee burbank') ||
    nl.includes('veterans of foreign wars') ||
    nl.includes('sargent street')
  ) {
    return SIGN_SPEED_35;
  }
  if (
    nl.includes('beach street') ||
    nl.includes('north shore') ||
    nl.includes('revere beach boulevard') ||
    nl.includes('squire road') ||
    nl.includes('winthrop avenue') ||
    nl.includes('winthrop parkway') ||
    nl.includes('washington avenue') ||
    nl.includes('salem street') ||
    nl.includes('proctor avenue') ||
    nl.includes('cushman avenue') ||
    nl.includes('fuller street') ||
    nl.includes('lincoln avenue') ||
    nl.includes('mills avenue') ||
    nl.includes('lynn street')
  ) {
    return SIGN_SPEED_30;
  }
  return roadType === 0 ? SIGN_SPEED_30 : SIGN_SPEED_25;
}

function getRevereRouteShieldSlot(name: string): number | null {
  const nl = name.toLowerCase();
  if (
    nl.includes('cutler') ||
    nl.includes('northeast expressway') ||
    nl.includes('bennett highway')
  ) {
    return SIGN_US_1;
  }
  if (nl.includes('north shore') || nl.includes('lee burbank') || nl.includes('mcclellan')) {
    return SIGN_MA_1A;
  }
  if (nl.includes('squire road') || nl.includes('american legion')) {
    return SIGN_MA_60;
  }
  if (nl.includes('revere beach parkway')) {
    return SIGN_MA_16;
  }
  if (nl === 'broadway') {
    return SIGN_MA_107;
  }
  if (nl.includes('winthrop avenue') || nl.includes('winthrop parkway')) {
    return SIGN_MA_145;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 5. MAIN BUILDER: TRAFFIC SIGNALS, SIGNS, AND PAVEMENT MARKINGS
// ---------------------------------------------------------------------------
/** Streets that come before the ones they cross, however little is left to drive between the parked cars. */
const COMES_FIRST: Record<string, [twoWay: number, oneWay: number]> = {
  'Ocean Avenue': [11.4, 8.5],
  'Winthrop Avenue': [11.4, 8.5],
  'North Shore Road': [11.4, 8.5],
  'Washington Avenue': [10.6, 8.8],
  'Malden Street': [10.6, 8.8],
};

interface JunctionLeg {
  roadIdx: number;
  roadName: string;
  roadType: number;
  oneWay: boolean;
  isIncoming: boolean;
  halfW: number;
  /** Half of what the driving lanes take up: less than `halfW` where parking has a lane of its own. */
  drive: number;
  /** How far the middle of the driving lanes lies to the right of the middle of the street, for who comes to the corner. */
  mid: number;
  /** What stop lines and signs on the streets across keep clear of. The traffic plan has its stops there. */
  cross: number;
  /** Which street of a corner comes first, for the first green and the stop signs. */
  rank: number;
  roadY: number;
  hasSidewalk: boolean;
  dirX: number; // points AWAY from junction along road
  dirZ: number;
  segLen: number;
}

interface JunctionNode {
  x: number;
  z: number;
  legs: JunctionLeg[];
}

export function buildRevereTrafficAndSigns(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: BuildingColliderLookup,
  chunkMgr?: SpatialChunkManager
): TrafficSignalController {
  // 1. Build complete real intersection graph directly from REVERE_CITY.roads
  const rawNodes = new Map<string, JunctionNode>();
  const nameCounts = new Map<string, number>();

  const registerLeg = (x: number, z: number, leg: JunctionLeg) => {
    const key = `${Math.round(x / 2)},${Math.round(z / 2)}`;
    let node = rawNodes.get(key);
    if (!node) {
      node = { x, z, legs: [] };
      rawNodes.set(key, node);
    }
    node.legs.push(leg);
  };

  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    const pts = road.p;
    if (pts.length < 2) continue;
    const roadName = (road.n ?? '').trim();
    if (roadName) {
      nameCounts.set(roadName, (nameCounts.get(roadName) ?? 0) + (road.t === 0 ? 5 : road.t === 1 ? 3 : 1));
    }
    const effW = getEffectiveRoadWidth(road);
    const halfW = effW * 0.5;
    const beside = besideLanes(road);
    const drive = halfW - (beside[0] + beside[1]) / 2;
    const { shift } = getRoadLaneSpec(road);
    const cross = isMeasuredBroadway(road) ? [6.2, 6.4, 7.4][(road.ln ?? 2) - 2] ?? 6.2 : halfW;
    // By the room there is to drive; a parking lane counts for half. The traffic plan depends on it, so streets that were
    // measured after that was made keep the place they had
    const rank = road.pk && COMES_FIRST[roadName] ? COMES_FIRST[roadName][road.ow ? 1 : 0] : drive + cross;
    const roadY = road.t === 0 ? 0.115 : road.t === 1 ? 0.095 : 0.075;
    const swSpec = getRoadSidewalkSpec(road);
    const oneWay = Boolean(road.ow);

    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 1.0) continue;
      const tx = dx / len;
      const tz = dz / len;

      // At start vertex (ax, az): leaving along +t -> for one-way roads this is an EXIT (not incoming!)
      registerLeg(ax, az, {
        roadIdx: rIdx,
        roadName,
        roadType: road.t,
        oneWay,
        isIncoming: !oneWay,
        halfW,
        drive,
        mid: -shift,
        cross,
        rank,
        roadY,
        hasSidewalk: swSpec.hasSidewalk,
        dirX: tx,
        dirZ: tz,
        segLen: len,
      });
      // At end vertex (bx, bz): leaving along -t -> cars travel +t INTO (bx, bz), so ALWAYS incoming!
      registerLeg(bx, bz, {
        roadIdx: rIdx,
        roadName,
        roadType: road.t,
        oneWay,
        isIncoming: true,
        halfW,
        drive,
        mid: shift,
        cross,
        rank,
        roadY,
        hasSidewalk: swSpec.hasSidewalk,
        dirX: -tx,
        dirZ: -tz,
        segLen: len,
      });
    }
  }

  // Every street name gets a sign, busiest streets first
  const topStreetNames = [...nameCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_STREET_BLADES)
    .map(([nm]) => nm);
  const { tex: bladeTex, slotByKey: bladeSlots } = createStreetBladeAtlas(topStreetNames);
  const signAtlasTex = createMutcdSignAtlas();
  const markingAtlasTex = createPavementMarkingAtlas();

  // Batched geometry buffers
  const markingBuf = makeBuf();
  const signBuf = makeBuf();
  const bladeBuf = makeBuf();

  // Instanced structural placements for traffic signals & sign posts
  interface PoleInst {
    x: number;
    y: number;
    z: number;
    h: number;
    r: number;
  }
  interface MastArmInst {
    x: number;
    y: number;
    z: number;
    rotY: number;
    len: number;
  }
  interface SignalHeadInst {
    x: number;
    y: number;
    z: number;
    rotY: number; // +Z faces approaching driver
    phase: 0 | 1;
    scale: number;
  }
  interface PedHeadInst {
    x: number;
    y: number;
    z: number;
    rotY: number;
    phase: 0 | 1;
  }

  const signPosts: PoleInst[] = [];
  const mastPoles: PoleInst[] = [];
  const mastArms: MastArmInst[] = [];
  const signalHeads: SignalHeadInst[] = [];
  const pedHeads: PedHeadInst[] = [];
  const allStopLines: StopLine[] = [];
  const stopControlCells = new Map<number, StopLine[]>();
  const STOP_CELL = 64;
  const packStopCell = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  const registerStopControl = (entry: StopLine) => {
    allStopLines.push(entry);
    const cx = Math.floor(entry.x / STOP_CELL);
    const cz = Math.floor(entry.z / STOP_CELL);
    const key = packStopCell(cx, cz);
    let list = stopControlCells.get(key);
    if (!list) {
      list = [];
      stopControlCells.set(key, list);
    }
    list.push(entry);
  };

  // Helper to deduplicate legs in nearly identical directions at a node
  const collapseLegs = (legs: JunctionLeg[]): JunctionLeg[] => {
    const out: JunctionLeg[] = [];
    // Prefer incoming & lower roadType first
    const sorted = [...legs].sort((a, b) => {
      if (a.roadType !== b.roadType) return a.roadType - b.roadType;
      if (a.isIncoming !== b.isIncoming) return a.isIncoming ? -1 : 1;
      return b.rank - a.rank;
    });
    for (const leg of sorted) {
      const dup = out.find(
        (o) =>
          o.dirX * leg.dirX + o.dirZ * leg.dirZ > 0.86 &&
          (o.isIncoming === leg.isIncoming || o.roadName === leg.roadName)
      );
      if (!dup) {
        out.push(leg);
      } else if (!dup.isIncoming && leg.isIncoming) {
        dup.isIncoming = true;
      }
    }
    return out;
  };

  // Verified real Revere signalized hotspots (ensures key corridors like City Hall, Wonderland,
  // Northgate Plaza, Shirley Ave, Beach St, Revere St, Oak Island always get full traffic signals)
  const guaranteedSignalWorld: [number, number][] = [
    ...[
      [42.4076, -70.9913], // Revere Beach Blvd & Shirley Ave
      [42.4134, -70.9905], // Revere Beach Blvd & Wonderland / Chester Ave
      [42.4084, -71.0124], // Broadway & City Hall / Pleasant St
      [42.4079, -70.9938], // Shirley Ave & Ocean Ave
      [42.4114, -70.9927], // Revere St & Ocean Ave
      [42.4036, -70.9942], // Beach St & Ocean Ave
      [42.4034, -70.9920], // Beach St & Revere Beach Blvd
      [42.4112, -70.9907], // Revere St & Revere Beach Blvd
      [42.3976, -70.9917], // Beachmont Square (Winthrop Ave & Bennington St)
      [42.4258, -70.9845], // Oak Island & Revere Beach Blvd
      [42.4202, -71.0218], // Squire Rd & Northgate Plaza
      [42.4184, -71.0135], // Squire Rd & Sigourney St
      [42.4086, -71.0072], // Beach St & School St / Library
      [42.4148, -71.0078], // Broadway & Revere St
      [42.4094, -71.0114], // Broadway & Beach St
      [42.4150, -71.0033], // American Legion Hwy & Revere St
      [42.4024, -71.0020], // Revere Beach Pkwy & Winthrop Ave
    ].map(([lat, lng]): [number, number] => {
      const p = latLngToWorld(lat, lng);
      return [p.x, p.z];
    }),
    // All 24 official MassDOT Assets/Signals state highway intersections in Revere, MA
    ...MASSDOT_REVERE.signals,
  ];

  const isNearGuaranteedSignal = (x: number, z: number) =>
    guaranteedSignalWorld.some(([gx, gz]) => (x - gx) ** 2 + (z - gz) ** 2 < 42 * 42);

  // Track placed signal intersections, stop signs, and corner sign clusters to prevent crowding
  const placedSignalCenters: [number, number][] = [];
  const placedSignClusters: [number, number][] = [];

  const isFarFrom = (list: [number, number][], x: number, z: number, minDist: number): boolean => {
    const d2 = minDist * minDist;
    for (let i = 0; i < list.length; i++) {
      const dx = list[i][0] - x;
      const dz = list[i][1] - z;
      if (dx * dx + dz * dz < d2) return false;
    }
    return true;
  };

  // Helper to place a safe sidewalk post clear of ALL road asphalt and building walls
  const findSafeCurbSpot = (
    jx: number,
    jz: number,
    alongX: number,
    alongZ: number,
    rightX: number,
    rightZ: number,
    baseSetback: number,
    lateralBase: number
  ): [number, number] | null => {
    const offsets: [number, number][] = [
      [baseSetback, lateralBase],
      [baseSetback + 1.8, lateralBase + 0.35],
      [baseSetback + 3.4, lateralBase + 0.25],
      [baseSetback - 1.2, lateralBase + 0.45],
    ];
    for (const [sb, lat] of offsets) {
      const px = jx + alongX * sb + rightX * lat;
      const pz = jz + alongZ * sb + rightZ * lat;
      if (roadGrid.minCurbClearance(px, pz) < 0.26) continue;
      if (collider.touches(px, pz, 0.32)) continue;
      return [px, pz];
    }
    return null;
  };

  let markingCount = 0;
  let signCount = 0;
  let signalCount = 0;

  // Helper to add a MUTCD sign on a galvanized U-channel post
  const addPostSign = (
    px: number,
    pz: number,
    faceNx: number,
    faceNz: number,
    slot: number,
    w: number,
    h: number,
    subSlot?: number,
    subW = 0.62,
    subH = 0.26,
    bladeNames?: [string, string?]
  ) => {
    const baseY = standAt(px, pz, roadGrid) - 0.1;
    const poleH = bladeNames ? 3.25 : 2.65;
    signPosts.push({ x: px, y: baseY + poleH * 0.5, z: pz, h: poleH, r: 0.042 });
    const [u0, v0, u1, v1] = signUV(slot);
    // Offset 5cm in front of pole so pole never pokes through the sign face
    const signCenterY = baseY + 2.15;
    pushVerticalSignQuad(
      signBuf,
      px + faceNx * 0.055,
      signCenterY,
      pz + faceNz * 0.055,
      faceNx,
      faceNz,
      w,
      h,
      u0,
      v0,
      u1,
      v1,
      false
    );
    signCount++;

    if (subSlot !== undefined) {
      const [su0, sv0, su1, sv1] = signUV(subSlot);
      pushVerticalSignQuad(
        signBuf,
        px + faceNx * 0.055,
        signCenterY - h * 0.5 - subH * 0.5 - 0.04,
        pz + faceNz * 0.055,
        faceNx,
        faceNz,
        subW,
        subH,
        su0,
        sv0,
        su1,
        sv1,
        false
      );
      signCount++;
    }

    if (bladeNames) {
      const [n1, n2] = bladeNames;
      const s1 = bladeSlots.get(n1);
      if (s1 !== undefined) {
        const [bu0, bv0, bu1, bv1] = bladeUV(s1);
        pushVerticalSignQuad(
          bladeBuf,
          px,
          baseY + 2.86,
          pz,
          faceNx,
          faceNz,
          1.12,
          0.22,
          bu0,
          bv0,
          bu1,
          bv1,
          true
        );
      }
      if (n2) {
        const s2 = bladeSlots.get(n2);
        if (s2 !== undefined) {
          const [bu0, bv0, bu1, bv1] = bladeUV(s2);
          // Crossed 90 degrees above first blade
          pushVerticalSignQuad(
            bladeBuf,
            px,
            baseY + 3.09,
            pz,
            -faceNz,
            faceNx,
            1.12,
            0.22,
            bu0,
            bv0,
            bu1,
            bv1,
            true
          );
        }
      }
    }
  };

  /** A plain post with two crossed street names. */
  const addNamePost = (px: number, pz: number, dirX: number, dirZ: number, facing: string, along: string): void => {
    const baseY = standAt(px, pz, roadGrid) - 0.1;
    signPosts.push({ x: px, y: baseY + 1.5, z: pz, h: 3.0, r: 0.036 });
    for (const [name, nx, nz, y] of [[facing, dirX, dirZ, 2.72], [along, -dirZ, dirX, 2.95]] as [string, number, number, number][]) {
      const slot = bladeSlots.get(name);
      if (slot === undefined) continue;
      const [u0, v0, u1, v1] = bladeUV(slot);
      pushVerticalSignQuad(bladeBuf, px, baseY + y, pz, nx, nz, 1.12, 0.21, u0, v0, u1, v1, true);
    }
  };

  // Sort junctions so major arterial intersections get processed first (priority over nearby minor vertices)
  const allJunctions = [...rawNodes.values()]
    .filter((n) => n.legs.length >= 2)
    .sort((a, b) => {
      const minA = Math.min(...a.legs.map((l) => l.roadType));
      const minB = Math.min(...b.legs.map((l) => l.roadType));
      if (minA !== minB) return minA - minB;
      return b.legs.length - a.legs.length;
    });

  // -------------------------------------------------------------------------
  // 2. PROCESS EVERY REAL REVERE INTERSECTION
  // -------------------------------------------------------------------------
  for (const node of allJunctions) {
    const legs = collapseLegs(node.legs);
    if (legs.length < 2) continue;

    // Distinct non-empty road names meeting here
    const distinctNames = new Set<string>();
    let minRoadType = 9;
    let hasRotary = false;
    let onlyExpressway = true;
    const majorNamedSet = new Set<string>();

    for (const l of legs) {
      if (l.roadType < minRoadType) minRoadType = l.roadType;
      if (l.roadName) {
        distinctNames.add(l.roadName);
        if (isRotaryName(l.roadName)) hasRotary = true;
        if (!isLimitedAccessExpressway(l.roadName)) onlyExpressway = false;
        if (l.roadType <= 1 && !isRotaryName(l.roadName) && !isLimitedAccessExpressway(l.roadName)) {
          majorNamedSet.add(l.roadName);
        }
      } else if (l.roadType > 0) {
        onlyExpressway = false;
      }
    }

    // Must be a genuine intersection (either >= 2 street names or >= 3 distinct approach branches)
    if (distinctNames.size < 2 && legs.length < 3) continue;

    const maxCrossHalfW = Math.max(...legs.map((l) => l.cross));
    // On short corners the line may lie right at the curb of the wider street
    const atCurb = Math.max(0, ...legs.map((l) => l.halfW - l.cross));

    // --- CASE A: ROTARY / TRAFFIC CIRCLE APPROACHES (YIELD + SHARK'S TEETH + ROTARY SIGN) ---
    if (hasRotary) {
      for (const leg of legs) {
        if (!leg.isIncoming || isRotaryName(leg.roadName) || leg.segLen < 8) continue;
        // Painted white yield shark's teeth line right before entering the rotary
        const setback = Math.min(leg.segLen - 2.5, maxCrossHalfW + 2.4);
        if (setback < 3.0) continue;
        const rx = leg.dirZ;
        const rz = -leg.dirX;
        const laneShift = leg.mid + (leg.oneWay ? 0 : leg.drive * 0.5);
        const mx = node.x + leg.dirX * setback + rx * laneShift;
        const mz = node.z + leg.dirZ * setback + rz * laneShift;
        // Eliot Circle has crosswalks there and no yield lines
        if (roadGrid.minOtherRoadClearance(mx, mz, leg.roadIdx) > 0.2 && !onEliotCircle(node.x, node.z)) {
          const [u0, v0, u1, v1] = markingUV(MK_YIELD_TEETH);
          const barW = leg.oneWay ? Math.min(leg.drive * 1.75, 7.6) : leg.drive * 0.88;
          // dir = (-leg.dirX, -leg.dirZ) points INTO the rotary so triangle bases face rotary & tips face driver!
          pushGroundQuad(
            markingBuf,
            mx,
            leg.roadY + 0.017,
            mz,
            -leg.dirX,
            -leg.dirZ,
            barW,
            1.25,
            u0,
            v0,
            u1,
            v1
          );
          markingCount++;
        }

        // Physical YIELD sign on right-hand side of rotary approach
        const spot = findSafeCurbSpot(
          node.x,
          node.z,
          leg.dirX,
          leg.dirZ,
          rx,
          rz,
          setback + 1.0,
          leg.halfW + 0.85
        );
        if (spot && isFarFrom(placedSignClusters, spot[0], spot[1], 9)) {
          placedSignClusters.push(spot);
          addPostSign(spot[0], spot[1], leg.dirX, leg.dirZ, SIGN_YIELD, 0.92, 0.82);
        }
        // Yellow ROTARY AHEAD diamond warning sign upstream on longer rotary approaches
        if (leg.segLen >= 24) {
          const warnSpot = findSafeCurbSpot(
            node.x,
            node.z,
            leg.dirX,
            leg.dirZ,
            rx,
            rz,
            Math.min(leg.segLen - 4, setback + 14.5),
            leg.halfW + 0.9
          );
          if (warnSpot && isFarFrom(placedSignClusters, warnSpot[0], warnSpot[1], 11)) {
            placedSignClusters.push(warnSpot);
            addPostSign(
              warnSpot[0],
              warnSpot[1],
              leg.dirX,
              leg.dirZ,
              SIGN_ROTARY_AHEAD,
              0.88,
              0.88
            );
          }
        }
      }
      continue;
    }

    // Skip pure Route 1 limited-access expressway ramp merges (no traffic lights or stop signs on I-95/Rt 1 ramps)
    if (onlyExpressway) continue;

    // --- CASE B: REAL SIGNALIZED INTERSECTIONS (Full 2-Phase Massachusetts Mast-Arm Traffic Lights!) ---
    const isSignalCandidate =
      !hasRotary &&
      (majorNamedSet.size >= 2 ||
        (minRoadType <= 1 && distinctNames.size >= 2 && isNearGuaranteedSignal(node.x, node.z)));

    if (isSignalCandidate && isFarFrom(placedSignalCenters, node.x, node.z, 54)) {
      // Group legs into Phase 0 (Main Corridor) and Phase 1 (Cross Street) by dominant axis
      const primaryLeg = legs[0];
      const pAng = Math.atan2(primaryLeg.dirZ, primaryLeg.dirX);
      const getPhase = (l: JunctionLeg): 0 | 1 => {
        const a = Math.atan2(l.dirZ, l.dirX);
        const diff = Math.abs(Math.sin(a - pAng));
        return diff > 0.55 ? 1 : 0;
      };

      const incomingLegs = legs.filter((l) => l.isIncoming && l.segLen >= 7);
      if (incomingLegs.length >= 2) {
        let placedAnyMast = false;
        const nameArr = [...distinctNames];
        const phase0Name =
          legs.find((l) => getPhase(l) === 0 && l.roadName)?.roadName ?? nameArr[0] ?? '';
        const phase1Name =
          legs.find((l) => getPhase(l) === 1 && l.roadName)?.roadName ??
          nameArr.find((n) => n !== phase0Name) ??
          '';

        for (const leg of incomingLegs.slice(0, 4)) {
          const phase = getPhase(leg);
          // Approaching driver drives along (-leg.dirX, -leg.dirZ); driver's RIGHT is (leg.dirZ, -leg.dirX)
          const rx = leg.dirZ;
          const rz = -leg.dirX;
          const approachFaceRotY = Math.atan2(leg.dirX, leg.dirZ);

          // 1. Paint crisp white STOP BAR behind crosswalk on approaching lane(s)
          const stopSetback = Math.min(leg.segLen - 2.0, maxCrossHalfW + 4.35);
          if (stopSetback >= 4.2) {
            // A street as wide as Ocean Avenue can reach past the first bend of the one that comes in
            const past = maxCrossHalfW > 8.5 && stopSetback < maxCrossHalfW + 4 ? pointAlong(REVERE_CITY.roads[leg.roadIdx].p, node, leg, maxCrossHalfW + 4.35, 2) : null;
            const [mx, mz, ux, uz] = past ?? [node.x + leg.dirX * stopSetback, node.z + leg.dirZ * stopSetback, leg.dirX, leg.dirZ];
            const line = (across: number): [number, number] => [mx + uz * across, mz - ux * across];
            const free = ([x, z]: [number, number]): boolean => roadGrid.minOtherRoadClearance(x, z, leg.roadIdx) > 0.25 - atCurb;
            // In the middle of the lane, or a little to the right where another street comes in at a slant
            const inLane = line(leg.mid + (leg.oneWay ? 0 : leg.drive * 0.5));
            const [sx, sz] = free(inLane) || leg.oneWay ? inLane : line(leg.cross * 0.5);
            if (free([sx, sz])) {
              const barW = leg.oneWay ? Math.min(leg.drive * 1.72, 8.0) : leg.drive * 0.88;
              const [u0, v0, u1, v1] = markingUV(MK_STOP_BAR);
              pushGroundQuad(
                markingBuf,
                sx,
                leg.roadY + 0.017,
                sz,
                -ux,
                -uz,
                barW,
                0.68,
                u0,
                v0,
                u1,
                v1
              );
              markingCount++;
              registerStopControl({
                x: sx,
                z: sz,
                dirX: -ux,
                dirZ: -uz,
                kind: 'signal',
                phase,
              });

              // 2. Paint white turn / straight lane arrows behind the stop bar!
              const arrowSetback = stopSetback + 5.2;
              if (arrowSetback < leg.segLen - 2.0) {
                const isMultiLaneApproach =
                  (leg.oneWay && leg.drive >= 3.5) || (!leg.oneWay && leg.drive >= 5.6);
                if (isMultiLaneApproach) {
                  // Leftmost approaching lane gets Straight+Left (or Left ONLY on major arterials)
                  const innerLat = leg.mid + (leg.oneWay ? -leg.drive * 0.45 : leg.drive * 0.26);
                  const outerLat = leg.mid + (leg.oneWay ? leg.drive * 0.45 : leg.drive * 0.74);
                  const ax1 = node.x + leg.dirX * arrowSetback + rx * innerLat;
                  const az1 = node.z + leg.dirZ * arrowSetback + rz * innerLat;
                  const ax2 = node.x + leg.dirX * arrowSetback + rx * outerLat;
                  const az2 = node.z + leg.dirZ * arrowSetback + rz * outerLat;
                  if (roadGrid.minOtherRoadClearance(ax1, az1, leg.roadIdx) > 0.3) {
                    const leftSlot = leg.roadType === 0 ? MK_ARROW_LEFT : MK_ARROW_ST_LEFT;
                    const [au0, av0, au1, av1] = markingUV(leftSlot);
                    pushGroundQuad(
                      markingBuf,
                      ax1,
                      leg.roadY + 0.016,
                      az1,
                      -leg.dirX,
                      -leg.dirZ,
                      1.85,
                      3.45,
                      au0,
                      av0,
                      au1,
                      av1
                    );
                    markingCount++;
                    // "ONLY" legend behind dedicated left-turn arrow on major corridors
                    if (leftSlot === MK_ARROW_LEFT && arrowSetback + 4.0 < leg.segLen - 1.5) {
                      const ox = node.x + leg.dirX * (arrowSetback + 3.8) + rx * innerLat;
                      const oz = node.z + leg.dirZ * (arrowSetback + 3.8) + rz * innerLat;
                      const [ou0, ov0, ou1, ov1] = markingUV(MK_ONLY);
                      pushGroundQuad(
                        markingBuf,
                        ox,
                        leg.roadY + 0.016,
                        oz,
                        -leg.dirX,
                        -leg.dirZ,
                        1.75,
                        2.1,
                        ou0,
                        ov0,
                        ou1,
                        ov1
                      );
                      markingCount++;
                    }
                  }
                  if (roadGrid.minOtherRoadClearance(ax2, az2, leg.roadIdx) > 0.3) {
                    const [au0, av0, au1, av1] = markingUV(MK_ARROW_ST_RIGHT);
                    pushGroundQuad(
                      markingBuf,
                      ax2,
                      leg.roadY + 0.016,
                      az2,
                      -leg.dirX,
                      -leg.dirZ,
                      1.85,
                      3.45,
                      au0,
                      av0,
                      au1,
                      av1
                    );
                    markingCount++;
                  }
                } else {
                  // Single-lane approach: crisp straight arrow centered in approaching lane
                  const across = leg.mid + (leg.oneWay ? 0 : leg.drive * 0.5);
                  const ax = node.x + leg.dirX * arrowSetback + rx * across;
                  const az = node.z + leg.dirZ * arrowSetback + rz * across;
                  if (roadGrid.minOtherRoadClearance(ax, az, leg.roadIdx) > 0.3) {
                    const [au0, av0, au1, av1] = markingUV(MK_ARROW_STRAIGHT);
                    pushGroundQuad(
                      markingBuf,
                      ax,
                      leg.roadY + 0.016,
                      az,
                      -leg.dirX,
                      -leg.dirZ,
                      1.7,
                      3.3,
                      au0,
                      av0,
                      au1,
                      av1
                    );
                    markingCount++;
                  }
                }
              }
            }
          }

          // 3. Place authentic MassDOT cantilever mast-arm pole on FAR-RIGHT corner (fallback: near-right)
          // Far-right relative to approaching driver is along (-leg.dirX, -leg.dirZ) and (+rx, +rz)
          let poleSpot = findSafeCurbSpot(
            node.x,
            node.z,
            -leg.dirX,
            -leg.dirZ,
            rx,
            rz,
            maxCrossHalfW + 1.35,
            leg.halfW + 1.05
          );
          if (!poleSpot) {
            poleSpot = findSafeCurbSpot(
              node.x,
              node.z,
              leg.dirX,
              leg.dirZ,
              rx,
              rz,
              maxCrossHalfW + 1.5,
              leg.halfW + 1.05
            );
          }
          if (!poleSpot) continue;

          const [px, pz] = poleSpot;
          const baseY = standAt(px, pz, roadGrid) - 0.14;
          const poleH = 6.70;
          mastPoles.push({ x: px, y: baseY + poleH * 0.5, z: pz, h: poleH, r: 0.16 });
          notePost(px, pz, 0.16);

          // Horizontal cantilever arm reaches LEFT (-rx, -rz) over the approaching travel lanes
          const armLen = Math.min(7.8, Math.max(4.4, leg.halfW * 1.18 + 1.2));
          const armDirX = -rx;
          const armDirZ = -rz;
          const armCenterX = px + armDirX * (armLen * 0.5);
          const armCenterZ = pz + armDirZ * (armLen * 0.5);
          // Cylinder oriented along local +X -> rotated around Y so +X maps to (armDirX, armDirZ)
          const armRotY = Math.atan2(-armDirZ, armDirX);
          mastArms.push({
            x: armCenterX,
            y: baseY + 6.18,
            z: armCenterZ,
            rotY: armRotY,
            len: armLen,
          });

          // Two overhead 3-lens signal heads along the mast arm facing the approaching driver!
          const headT1 = Math.min(armLen - 0.55, leg.halfW * 0.55 + 0.9);
          const headT2 = Math.min(armLen - 0.45, Math.max(headT1 + 2.35, leg.halfW * 1.08 + 0.7));
          signalHeads.push({
            x: px + armDirX * headT1 + leg.dirX * 0.22,
            y: baseY + 5.75,
            z: pz + armDirZ * headT1 + leg.dirZ * 0.22,
            rotY: approachFaceRotY,
            phase,
            scale: 1.0,
          });
          if (armLen >= 5.3) {
            signalHeads.push({
              x: px + armDirX * headT2 + leg.dirX * 0.22,
              y: baseY + 5.75,
              z: pz + armDirZ * headT2 + leg.dirZ * 0.22,
              rotY: approachFaceRotY,
              phase,
              scale: 1.0,
            });
          }

          // Side-mounted secondary pole signal head at 3.55m for close-up driver visibility
          signalHeads.push({
            x: px + leg.dirX * 0.34,
            y: baseY + 3.55,
            z: pz + leg.dirZ * 0.34,
            rotY: approachFaceRotY,
            phase,
            scale: 0.82,
          });

          // Street name on top of the mast arm, clear of the signal heads
          // Shows the CROSSING street name so approaching drivers know which street they are crossing!
          const crossStreet = phase === 0 ? phase1Name || phase0Name : phase0Name || phase1Name;
          const crossSlot = bladeSlots.get(crossStreet);
          if (crossSlot !== undefined) {
            const [bu0, bv0, bu1, bv1] = bladeUV(crossSlot);
            const signT = Math.min(armLen * 0.42, 2.55);
            pushVerticalSignQuad(
              bladeBuf,
              px + armDirX * signT + leg.dirX * 0.24,
              baseY + 6.63,
              pz + armDirZ * signT + leg.dirZ * 0.24,
              leg.dirX,
              leg.dirZ,
              2.1,
              0.36,
              bu0,
              bv0,
              bu1,
              bv1,
              true
            );
          }

          // Pedestrian WALK / DON'T WALK signal head on the mast pole facing the crosswalk
          pedHeads.push({
            x: px + armDirX * 0.34,
            y: baseY + 2.65,
            z: pz + armDirZ * 0.34,
            rotY: Math.atan2(armDirX, armDirZ),
            phase: phase === 0 ? 1 : 0, // Pedestrians cross the cross-street when parallel traffic is green!
          });

          placedAnyMast = true;
        }

        if (placedAnyMast) {
          placedSignalCenters.push([node.x, node.z]);
          signalCount++;
        }
        continue;
      }
    }

    // --- CASE C: NON-SIGNALIZED INTERSECTIONS (Real STOP signs, ALL WAY plaques, Stop Bars & Street Blades!) ---
    if (!isFarFrom(placedSignalCenters, node.x, node.z, 26)) continue;

    // Identify which legs are minor (need STOP sign + white stop bar)
    const maxPriorityType = minRoadType;
    const isAllWayStop =
      maxPriorityType === 2 && legs.length >= 4 && distinctNames.size >= 2;
    const sortedNames = [...distinctNames];

    let placedCornerBlade = false;
    for (const leg of legs) {
      if (!leg.isIncoming || leg.segLen < 8) continue;
      // Put STOP sign on minor legs meeting a major road, OR on all legs of a 4-way residential stop
      const needsStop =
        (leg.roadType > maxPriorityType) ||
        isAllWayStop ||
        (maxPriorityType === 2 && leg.roadName !== sortedNames[0] && distinctNames.size >= 2);

      if (!needsStop) continue;

      const rx = leg.dirZ;
      const rz = -leg.dirX;
      const stopSetback = Math.min(leg.segLen - 2.0, maxCrossHalfW + 3.0);
      if (stopSetback < 3.2) continue;

      // White painted STOP BAR in the approaching lane right before the intersection
      const laneShift = leg.mid + (leg.oneWay ? 0 : leg.drive * 0.48);
      const sx = node.x + leg.dirX * stopSetback + rx * laneShift;
      const sz = node.z + leg.dirZ * stopSetback + rz * laneShift;
      if (roadGrid.minOtherRoadClearance(sx, sz, leg.roadIdx) > 0.22 - atCurb) {
        const [u0, v0, u1, v1] = markingUV(MK_STOP_BAR);
        pushGroundQuad(
          markingBuf,
          sx,
          leg.roadY + 0.017,
          sz,
          -leg.dirX,
          -leg.dirZ,
          leg.oneWay ? leg.drive * 1.65 : leg.drive * 0.85,
          0.55,
          u0,
          v0,
          u1,
          v1
        );
        markingCount++;
        registerStopControl({
          x: sx,
          z: sz,
          dirX: -leg.dirX,
          dirZ: -leg.dirZ,
          kind: 'stop_sign',
          phase: 0,
        });
      }

      // Red octagonal textured STOP sign (+ ALL WAY plaque on 4-way stops + real crossed street-name blades!)
      const spot = findSafeCurbSpot(
        node.x,
        node.z,
        leg.dirX,
        leg.dirZ,
        rx,
        rz,
        stopSetback + 0.4,
        leg.halfW + 0.65
      );
      if (spot && isFarFrom(placedSignClusters, spot[0], spot[1], 7.5)) {
        placedSignClusters.push(spot);
        const crossName = sortedNames.find((n) => n !== leg.roadName);
        const blades: [string, string?] | undefined =
          !placedCornerBlade && leg.roadName
            ? // A name sign runs along the street it names, so the one facing this approach names the cross street
              crossName ? [crossName, leg.roadName] : [leg.roadName]
            : undefined;
        if (blades) placedCornerBlade = true;

        addPostSign(
          spot[0],
          spot[1],
          leg.dirX,
          leg.dirZ,
          SIGN_STOP,
          0.78,
          0.78,
          isAllWayStop ? SIGN_ALL_WAY : undefined,
          0.54,
          0.22,
          blades
        );
      }

      // If this leg is ONE-WAY entering the intersection, place a red DO NOT ENTER sign facing the intersection!
      if (leg.oneWay && leg.isIncoming) {
        const dneSpot = findSafeCurbSpot(
          node.x,
          node.z,
          leg.dirX,
          leg.dirZ,
          -rx,
          -rz,
          stopSetback + 0.6,
          leg.halfW + 0.68
        );
        if (dneSpot && isFarFrom(placedSignClusters, dneSpot[0], dneSpot[1], 7.5)) {
          placedSignClusters.push(dneSpot);
          addPostSign(
            dneSpot[0],
            dneSpot[1],
            -leg.dirX,
            -leg.dirZ,
            SIGN_DO_NOT_ENTER,
            0.76,
            0.76
          );
        }
      }
    }

    // Corners without a stop sign get a post with both street names
    if (!placedCornerBlade && distinctNames.size >= 2) {
      for (const leg of legs) {
        const crossName = sortedNames.find((n) => n !== leg.roadName);
        if (!leg.roadName || !crossName) continue;
        const spot = findSafeCurbSpot(node.x, node.z, leg.dirX, leg.dirZ, leg.dirZ, -leg.dirX, maxCrossHalfW + 1.3, leg.halfW + 0.65);
        if (!spot || !isFarFrom(placedSignClusters, spot[0], spot[1], 4)) continue;
        placedSignClusters.push(spot);
        addNamePost(spot[0], spot[1], leg.dirX, leg.dirZ, crossName, leg.roadName);
        break;
      }
    }
  }

  // 2A. Dead End signs at the open end of streets that stop
  {
    const touching = new Map<string, number>();
    const at = (p: number[]): string => `${Math.round(p[0] / 3)},${Math.round(p[1] / 3)}`;
    for (const r of REVERE_CITY.roads) for (const p of r.p) touching.set(at(p), (touching.get(at(p)) ?? 0) + 1);
    const lone = (p: number[]): boolean => {
      let n = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += touching.get(`${Math.round(p[0] / 3) + i},${Math.round(p[1] / 3) + j}`) ?? 0;
      return n <= 1;
    };
    const { worldW, worldD } = REVERE_CITY.meta;
    for (const r of REVERE_CITY.roads) {
      if (r.t !== 2 || !(r.n ?? '').trim() || r.p.length < 2) continue;
      for (const p of [r.p, [...r.p].reverse()]) {
        const end = p[p.length - 1];
        if (!lone(end) || lone(p[0]) || Math.abs(end[0]) > worldW / 2 - 60 || Math.abs(end[1]) > worldD / 2 - 60) continue;
        if (p.slice(1, -1).some((q) => (touching.get(at(q)) ?? 0) > 1)) continue;
        const len = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]);
        const total = p.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
        if (total < 35 || len < 1) continue;
        const [ux, uz] = [(p[1][0] - p[0][0]) / len, (p[1][1] - p[0][1]) / len];
        // On the right as you turn in, facing you
        const spot = findSafeCurbSpot(p[0][0], p[0][1], ux, uz, -uz, ux, 15, getEffectiveRoadWidth(r) / 2 + 0.7);
        if (!spot || !isFarFrom(placedSignClusters, spot[0], spot[1], 5)) continue;
        placedSignClusters.push(spot);
        addPostSign(spot[0], spot[1], -ux, -uz, SIGN_DEAD_END, 0.86, 0.86);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2B. OFFICIAL MASSDOT SURVEYED STATE-HIGHWAY SIGNS (616 real Revere signs!)
  //     Exact GPS locations & compass orientations from MassDOT Assets/Signs
  //     (strictly audited clear of asphalt & buildings!)
  // -------------------------------------------------------------------------
  const signDimBySlot = (slot: number): [number, number] => {
    if (slot === SIGN_ONE_WAY_R || slot === SIGN_ONE_WAY_L) return [0.92, 0.46];
    if (slot === SIGN_YIELD) return [0.92, 0.82];
    if (slot === SIGN_NO_PARKING) return [0.48, 0.68];
    if (slot === SIGN_KEEP_RIGHT) return [0.62, 0.76];
    if (slot >= SIGN_SPEED_25 && slot <= SIGN_SPEED_45) return [0.66, 0.82];
    if (slot === SIGN_PED_XING || slot === SIGN_ROTARY_AHEAD) return [0.84, 0.84];
    if (slot >= SIGN_US_1 && slot <= SIGN_MA_145) return [0.72, 0.72];
    return [0.78, 0.78]; // STOP & DO NOT ENTER
  };

  for (const [mx, mz, nx, nz, slot] of MASSDOT_REVERE.signs) {
    if (!isFarFrom(placedSignClusters, mx, mz, 5.5)) continue;
    let px = mx;
    let pz = mz;
    // Strict road & building audit: if GPS point sits near curb edge, test gentle radial curb nudges
    if (roadGrid.minCurbClearance(px, pz) < 0.25) {
      let found = false;
      const nudges: [number, number][] = [
        [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1],
        [1.9, 1.1], [-1.9, -1.1], [1.9, -1.1], [-1.9, 1.1],
      ];
      for (const [ox, oz] of nudges) {
        if (
          roadGrid.minCurbClearance(mx + ox, mz + oz) >= 0.28 &&
          !collider.touches(mx + ox, mz + oz, 0.34)
        ) {
          px = mx + ox;
          pz = mz + oz;
          found = true;
          break;
        }
      }
      if (!found) continue;
    } else if (collider.touches(px, pz, 0.34)) {
      continue;
    }

    placedSignClusters.push([px, pz]);
    const [w, h] = signDimBySlot(slot);
    addPostSign(px, pz, nx, nz, slot, w, h);
  }

  // -------------------------------------------------------------------------
  // 3. CORRIDOR SIGNS & ROADWAY MARKINGS (Speed Limits, Route Shields,
  //    ONE WAY signs & arrows, PED XING, Rotary Warnings, Curb Parking Stalls)
  // -------------------------------------------------------------------------
  const corridorSignSpots: [number, number][] = [];
  const oneWaySignSpots: [number, number][] = [];

  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    const pts = road.p;
    if (pts.length < 2) continue;
    const name = (road.n ?? '').trim();
    const nl = name.toLowerCase();
    const effW = getEffectiveRoadWidth(road);
    const halfW = effW * 0.5;
    const roadY = road.t === 0 ? 0.115 : road.t === 1 ? 0.095 : 0.075;

    let accumDist = 0;
    let nextCorridorMark = 36 + (rIdx % 5) * 18;
    let nextOneWayArrow = 20;

    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 6) continue;
      const tx = dx / len;
      const tz = dz / len;
      // Right-hand perpendicular in travel direction (tx, tz): (-tz, tx)
      const rx = -tz;
      const rz = tx;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;

      // A) ONE-WAY painted directional arrows + physical ONE WAY / DO NOT ENTER signs on genuine one-way roads!
      if (road.ow && len >= 14 && accumDist + len >= nextOneWayArrow) {
        nextOneWayArrow = accumDist + len + 46;
        if (roadGrid.minOtherRoadClearance(mx, mz, rIdx) > 0.6) {
          const [au0, av0, au1, av1] = markingUV(MK_ARROW_STRAIGHT);
          if (effW >= 7.8) {
            // Two-lane one-way: subtle straight arrow in right lane
            const spec = getRoadLaneSpec(road);
            const right = spec.lanes === 1 ? spec.shift : spec.hasCurbParking ? spec.shift + spec.parkedLane * (spec.lanes === 3 && spec.oneWay ? 4 / 3 : 1) : halfW * 0.42;
            pushGroundQuad(
              markingBuf,
              mx + rx * right,
              roadY + 0.015,
              mz + rz * right,
              tx,
              tz,
              1.65,
              3.2,
              au0,
              av0,
              au1,
              av1
            );
          } else {
            pushGroundQuad(
              markingBuf,
              mx,
              roadY + 0.015,
              mz,
              tx,
              tz,
              1.5,
              3.0,
              au0,
              av0,
              au1,
              av1
            );
          }
          markingCount++;
        }

        // Physical ONE WAY sign on the curb facing the street (right curb -> L arrow, left curb -> R arrow)
        if (isFarFrom(oneWaySignSpots, mx, mz, 72) && !isRotaryName(name)) {
          const { leftW, rightW } = getSegmentSidewalkWidths(road, rx);
          const useLeft = leftW > 0.3 && (rIdx + i) % 2 === 1;
          const sideSign = useLeft ? -1 : 1;
          const swW = useLeft ? leftW : rightW;
          const off = halfW + (swW > 0.2 ? Math.min(0.75, swW * 0.45) : 0.85);
          const sx = mx + rx * sideSign * off;
          const sz = mz + rz * sideSign * off;
          if (
            roadGrid.minCurbClearance(sx, sz) >= 0.28 &&
            !collider.touches(sx, sz, 0.35) &&
            isFarFrom(placedSignClusters, sx, sz, 10)
          ) {
            oneWaySignSpots.push([sx, sz]);
            placedSignClusters.push([sx, sz]);
            addPostSign(
              sx,
              sz,
              -rx * sideSign,
              -rz * sideSign,
              useLeft ? SIGN_ONE_WAY_R : SIGN_ONE_WAY_L,
              0.92,
              0.46
            );
          }
        }
      }

      // B) Major corridor Speed Limit signs, Massachusetts Route Shields (US 1, MA 1A, 16, 60, 107, 145),
      //    PED XING signs (Revere Beach Blvd / Broadway / Shirley Ave), & Rotary Warning signs!
      if (road.t <= 1 && name && accumDist + len >= nextCorridorMark) {
        nextCorridorMark = accumDist + len + 115;
        if (isFarFrom(corridorSignSpots, mx, mz, 78)) {
          const off = halfW + 0.78;
          const sx = mx + rx * off;
          const sz = mz + rz * off;
          if (
            roadGrid.minCurbClearance(sx, sz) >= 0.3 &&
            !collider.touches(sx, sz, 0.35) &&
            isFarFrom(placedSignClusters, sx, sz, 10)
          ) {
            corridorSignSpots.push([sx, sz]);
            placedSignClusters.push([sx, sz]);
            // Face approaching driver traveling along (tx, tz) -> sign normal is (-tx, -tz)!
            const faceNx = -tx;
            const faceNz = -tz;
            const shield = getRevereRouteShieldSlot(name);
            const speedSlot = getRevereSpeedLimitSlot(name, road.t, mz);
            const cycleIdx = (rIdx + i) % 4;

            if (isRotaryName(name)) {
              addPostSign(sx, sz, faceNx, faceNz, SIGN_KEEP_RIGHT, 0.62, 0.76);
            } else if (
              cycleIdx === 0 &&
              (nl.includes('revere beach boulevard') ||
                nl === 'broadway' ||
                nl.includes('shirley avenue') ||
                nl.includes('beach street') ||
                nl.includes('ocean avenue'))
            ) {
              addPostSign(sx, sz, faceNx, faceNz, SIGN_PED_XING, 0.82, 0.82);
            } else if (cycleIdx === 1 && shield !== null) {
              addPostSign(sx, sz, faceNx, faceNz, shield, 0.72, 0.72);
            } else if (cycleIdx === 2 && (nl === 'broadway' || nl.includes('revere beach boulevard'))) {
              addPostSign(sx, sz, faceNx, faceNz, SIGN_NO_PARKING, 0.48, 0.68);
            } else {
              addPostSign(sx, sz, faceNx, faceNz, speedSlot, 0.66, 0.82);
            }
          }
        }
      }

      accumDist += len;
    }
  }

  // -------------------------------------------------------------------------
  // 4. ASSEMBLE BATCHED & INSTANCED THREE.JS MESHES (ULTRA-FAST GPU RENDER!)
  // -------------------------------------------------------------------------
  const trafficGroup = new THREE.Group();
  trafficGroup.name = 'RevereTrafficAndSigns';

  // 4A. Batched Painted Pavement Markings (single opaque alpha-cutout draw call!)
  if (markingBuf.indices.length > 0) {
    const markingMesh = new THREE.Mesh(
      buildGeom(markingBuf),
      snowHold(new THREE.MeshLambertMaterial({
        map: markingAtlasTex,
        transparent: false,
        alphaTest: 0.35,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      }), 0)
    );
    markingMesh.receiveShadow = true;
    trafficGroup.add(markingMesh);
  }

  // 4B. Batched MUTCD Traffic Signs (single opaque alpha-cutout draw call)
  if (signBuf.indices.length > 0) {
    const signMaterial = new THREE.MeshLambertMaterial({
      map: signAtlasTex,
      transparent: false,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
    });
    // The back of a sign is bare metal in the same outline, not its text in mirror writing
    signMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( 0.36, 0.37, 0.38 );`
      );
    };
    const signMesh = new THREE.Mesh(buildGeom(signBuf), signMaterial);
    signMesh.castShadow = signMesh.receiveShadow = true;
    trafficGroup.add(signMesh);
  }

  // 4C. Batched Real Revere Street-Name Blades (corner + overhead mast-arm signs, single draw call!)
  if (bladeBuf.indices.length > 0) {
    const bladeMesh = new THREE.Mesh(
      buildGeom(bladeBuf),
      new THREE.MeshLambertMaterial({
        map: bladeTex,
      })
    );
    trafficGroup.add(bladeMesh);
  }

  const dummy = new THREE.Object3D();

  // 4D. Instanced Galvanized U-Channel Sign Posts
  if (signPosts.length > 0) {
    const postMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1, 1, 1, 4),
      new THREE.MeshLambertMaterial({ color: 0x9aa5b1 }),
      signPosts.length
    );
    signPosts.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.r, p.h, p.r);
      dummy.updateMatrix();
      postMesh.setMatrixAt(i, dummy.matrix);
    });
    postMesh.instanceMatrix.needsUpdate = true;
    trafficGroup.add(postMesh);
  }

  // 4E. Instanced MassDOT Traffic Signal Mast Poles, Bases & Cantilever Arms
  const mastSteelMat = new THREE.MeshLambertMaterial({ color: 0x2c343f });
  const concreteBaseMat = new THREE.MeshLambertMaterial({ color: 0x9ca3af });

  if (mastPoles.length > 0) {
    const poleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.75, 1.0, 1, 5),
      mastSteelMat,
      mastPoles.length
    );
    const baseMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.28, 0.32, 0.42, 5),
      concreteBaseMat,
      mastPoles.length
    );
    mastPoles.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.r, p.h, p.r);
      dummy.updateMatrix();
      poleMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y - p.h * 0.5 + 0.18, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      baseMesh.setMatrixAt(i, dummy.matrix);
    });
    poleMesh.instanceMatrix.needsUpdate = true;
    baseMesh.instanceMatrix.needsUpdate = true;
    trafficGroup.add(poleMesh, baseMesh);
  }

  if (mastArms.length > 0) {
    const armGeom = new THREE.CylinderGeometry(0.085, 0.115, 1, 5);
    armGeom.rotateZ(Math.PI / 2); // Align cylinder along local +X
    const armMesh = new THREE.InstancedMesh(armGeom, mastSteelMat, mastArms.length);
    mastArms.forEach((a, i) => {
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, a.rotY, 0);
      dummy.scale.set(a.len, 1, 1);
      dummy.updateMatrix();
      armMesh.setMatrixAt(i, dummy.matrix);
    });
    armMesh.instanceMatrix.needsUpdate = true;
    trafficGroup.add(armMesh);
  }

  // 4F. Instanced MassDOT Traffic Signal Heads (Yellow-Bordered Backplate + Housing + Visors + Live 2-Phase LEDs!)
  const redMatA = new THREE.MeshBasicMaterial({ color: 0x3a0c0c });
  const yellowMatA = new THREE.MeshBasicMaterial({ color: 0x3b2c06 });
  const greenMatA = new THREE.MeshBasicMaterial({ color: 0x22c55e });

  const redMatB = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const yellowMatB = new THREE.MeshBasicMaterial({ color: 0x3b2c06 });
  const greenMatB = new THREE.MeshBasicMaterial({ color: 0x0b2a17 });

  const pedWalkMatA = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const pedHandMatA = new THREE.MeshBasicMaterial({ color: 0x381506 });
  const pedWalkMatB = new THREE.MeshBasicMaterial({ color: 0x1e293b });
  const pedHandMatB = new THREE.MeshBasicMaterial({ color: 0xf97316 });

  if (signalHeads.length > 0) {
    const yellowBorderMat = new THREE.MeshLambertMaterial({ color: 0xeab308 });
    const backplateMat = new THREE.MeshLambertMaterial({ color: 0x121519 });
    const housingMat = new THREE.MeshLambertMaterial({ color: 0x1e2329 });

    const borderInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.76, 1.58, 0.04),
      yellowBorderMat,
      signalHeads.length
    );
    const plateInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.68, 1.50, 0.06),
      backplateMat,
      signalHeads.length
    );
    const boxInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.46, 1.32, 0.32),
      housingMat,
      signalHeads.length
    );
    // 3 lightweight rectangular visors per head -> 3 * signalHeads.length
    const visorGeom = new THREE.BoxGeometry(0.32, 0.07, 0.22);
    const visorInst = new THREE.InstancedMesh(
      visorGeom,
      backplateMat,
      signalHeads.length * 3
    );

    const headsA = signalHeads.filter((h) => h.phase === 0);
    const headsB = signalHeads.filter((h) => h.phase === 1);
    const lensGeom = new THREE.CircleGeometry(0.145, 7);

    const makeLensMesh = (count: number, mat: THREE.MeshBasicMaterial) =>
      count > 0 ? new THREE.InstancedMesh(lensGeom, mat, count) : null;

    const rMeshA = makeLensMesh(headsA.length, redMatA);
    const yMeshA = makeLensMesh(headsA.length, yellowMatA);
    const gMeshA = makeLensMesh(headsA.length, greenMatA);
    const rMeshB = makeLensMesh(headsB.length, redMatB);
    const yMeshB = makeLensMesh(headsB.length, yellowMatB);
    const gMeshB = makeLensMesh(headsB.length, greenMatB);

    const lensYOffsets = [0.40, 0.0, -0.40];
    let idxA = 0;
    let idxB = 0;
    let vIdx = 0;

    signalHeads.forEach((h, i) => {
      const s = h.scale;
      const fx = Math.sin(h.rotY);
      const fz = Math.cos(h.rotY);

      dummy.position.set(h.x - fx * 0.11 * s, h.y, h.z - fz * 0.11 * s);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      borderInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(h.x - fx * 0.095 * s, h.y, h.z - fz * 0.095 * s);
      dummy.updateMatrix();
      plateInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(h.x, h.y, h.z);
      dummy.updateMatrix();
      boxInst.setMatrixAt(i, dummy.matrix);

      // Top visor hood over each lens
      for (let k = 0; k < 3; k++) {
        dummy.position.set(h.x + fx * 0.24 * s, h.y + (lensYOffsets[k] + 0.15) * s, h.z + fz * 0.24 * s);
        dummy.rotation.set(0, h.rotY, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        visorInst.setMatrixAt(vIdx++, dummy.matrix);
      }

      // Live LED Lenses
      const isA = h.phase === 0;
      const li = isA ? idxA++ : idxB++;
      const rM = isA ? rMeshA : rMeshB;
      const yM = isA ? yMeshA : yMeshB;
      const gM = isA ? gMeshA : gMeshB;

      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(s, s, s);
      if (rM) {
        dummy.position.set(h.x + fx * 0.175 * s, h.y + 0.40 * s, h.z + fz * 0.175 * s);
        dummy.updateMatrix();
        rM.setMatrixAt(li, dummy.matrix);
      }
      if (yM) {
        dummy.position.set(h.x + fx * 0.175 * s, h.y, h.z + fz * 0.175 * s);
        dummy.updateMatrix();
        yM.setMatrixAt(li, dummy.matrix);
      }
      if (gM) {
        dummy.position.set(h.x + fx * 0.175 * s, h.y - 0.40 * s, h.z + fz * 0.175 * s);
        dummy.updateMatrix();
        gM.setMatrixAt(li, dummy.matrix);
      }
    });

    borderInst.instanceMatrix.needsUpdate = true;
    plateInst.instanceMatrix.needsUpdate = true;
    boxInst.instanceMatrix.needsUpdate = true;
    visorInst.instanceMatrix.needsUpdate = true;
    trafficGroup.add(borderInst, plateInst, boxInst, visorInst);

    for (const m of [rMeshA, yMeshA, gMeshA, rMeshB, yMeshB, gMeshB]) {
      if (m) {
        m.instanceMatrix.needsUpdate = true;
        trafficGroup.add(m);
      }
    }
  }

  // 4G. Instanced Pedestrian WALK / DON'T WALK Countdown Signal Boxes
  if (pedHeads.length > 0) {
    const pedBoxMat = new THREE.MeshLambertMaterial({ color: 0x1a1e24 });
    const pedBoxInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.42, 0.46, 0.24),
      pedBoxMat,
      pedHeads.length
    );
    const pedA = pedHeads.filter((p) => p.phase === 0);
    const pedB = pedHeads.filter((p) => p.phase === 1);
    const pedFaceGeom = new THREE.PlaneGeometry(0.14, 0.26);

    const wMeshA = pedA.length ? new THREE.InstancedMesh(pedFaceGeom, pedWalkMatA, pedA.length) : null;
    const hMeshA = pedA.length ? new THREE.InstancedMesh(pedFaceGeom, pedHandMatA, pedA.length) : null;
    const wMeshB = pedB.length ? new THREE.InstancedMesh(pedFaceGeom, pedWalkMatB, pedB.length) : null;
    const hMeshB = pedB.length ? new THREE.InstancedMesh(pedFaceGeom, pedHandMatB, pedB.length) : null;

    let piA = 0;
    let piB = 0;
    pedHeads.forEach((p, i) => {
      const fx = Math.sin(p.rotY);
      const fz = Math.cos(p.rotY);
      const rx = fz;
      const rz = -fx;

      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pedBoxInst.setMatrixAt(i, dummy.matrix);

      const isA = p.phase === 0;
      const idx = isA ? piA++ : piB++;
      const wM = isA ? wMeshA : wMeshB;
      const hM = isA ? hMeshA : hMeshB;
      if (wM) {
        dummy.position.set(p.x + fx * 0.13 - rx * 0.09, p.y, p.z + fz * 0.13 - rz * 0.09);
        dummy.updateMatrix();
        wM.setMatrixAt(idx, dummy.matrix);
      }
      if (hM) {
        dummy.position.set(p.x + fx * 0.13 + rx * 0.09, p.y, p.z + fz * 0.13 + rz * 0.09);
        dummy.updateMatrix();
        hM.setMatrixAt(idx, dummy.matrix);
      }
    });

    pedBoxInst.instanceMatrix.needsUpdate = true;
    trafficGroup.add(pedBoxInst);
    for (const m of [wMeshA, hMeshA, wMeshB, hMeshB]) {
      if (m) {
        m.instanceMatrix.needsUpdate = true;
        trafficGroup.add(m);
      }
    }
  }

  // The meshes above are for the whole city at once. Shadows are only drawn for the signals around the player
  if (chunkMgr) {
    const shade = (g: THREE.BufferGeometry, at: InstancedPlacement[]): void => buildChunkedShadows(g, at, trafficGroup, chunkMgr, { chunkSize: 200, maxDist: 120 });
    shade(new THREE.CylinderGeometry(0.75, 1, 1, 5), mastPoles.map((p) => ({ x: p.x, y: p.y, z: p.z, sx: p.r, sy: p.h, sz: p.r })));
    shade(new THREE.BoxGeometry(1, 0.2, 0.2), mastArms.map((a) => ({ x: a.x, y: a.y, z: a.z, ry: a.rotY, sx: a.len })));
    shade(new THREE.BoxGeometry(0.72, 1.54, 0.2), signalHeads.map((h) => ({ x: h.x, y: h.y, z: h.z, ry: h.rotY, sx: h.scale, sy: h.scale, sz: h.scale })));
  }
  parent.add(trafficGroup);

  let phaseARedOrYellow = false;
  let phaseBRedOrYellow = true;

  // Live authentic Massachusetts 2-phase signal controller (16.4s cycle):
  //   0.0 - 6.0s: Phase A GREEN  | Phase B RED
  //   6.0 - 7.5s: Phase A YELLOW | Phase B RED
  //   7.5 - 8.2s: ALL-RED clearance
  //   8.2 -14.2s: Phase A RED    | Phase B GREEN
  //  14.2 -15.7s: Phase A RED    | Phase B YELLOW
  //  15.7 -16.4s: ALL-RED clearance
  const update = (elapsedSec: number) => {
    const t = elapsedSec % 16.4;
    const aGreen = t < 6.0;
    const aYellow = t >= 6.0 && t < 7.5;
    const aRed = t >= 7.5;

    const bGreen = t >= 8.2 && t < 14.2;
    const bYellow = t >= 14.2 && t < 15.7;
    const bRed = t < 8.2 || t >= 15.7;

    phaseARedOrYellow = !aGreen;
    phaseBRedOrYellow = !bGreen;

    greenMatA.color.setHex(aGreen ? 0x22c55e : 0x0b2a17);
    yellowMatA.color.setHex(aYellow ? 0xfacc15 : 0x3b2c06);
    redMatA.color.setHex(aRed ? 0xef4444 : 0x3a0c0c);

    greenMatB.color.setHex(bGreen ? 0x22c55e : 0x0b2a17);
    yellowMatB.color.setHex(bYellow ? 0xfacc15 : 0x3b2c06);
    redMatB.color.setHex(bRed ? 0xef4444 : 0x3a0c0c);

    // Pedestrian WALK flashes DON'T WALK hand during final 2s of green phase
    const flash = Math.floor(elapsedSec * 2.5) % 2 === 0;
    const pedAWalk = aGreen && t < 4.2;
    const pedAFlash = aGreen && t >= 4.2;
    pedWalkMatA.color.setHex(pedAWalk ? 0xf8fafc : 0x1e293b);
    pedHandMatA.color.setHex(!aGreen || (pedAFlash && flash) ? 0xf97316 : 0x381506);

    const pedBWalk = bGreen && t < 12.4;
    const pedBFlash = bGreen && t >= 12.4;
    pedWalkMatB.color.setHex(pedBWalk ? 0xf8fafc : 0x1e293b);
    pedHandMatB.color.setHex(!bGreen || (pedBFlash && flash) ? 0xf97316 : 0x381506);
  };

  const lines = { red: Infinity, sign: Infinity, light: Infinity };
  const stopLines = (x: number, z: number, ux: number, uz: number): { red: number; sign: number; light: number } => {
    lines.red = lines.light = Infinity;
    lines.sign = Infinity;
    const cx = Math.floor(x / STOP_CELL);
    const cz = Math.floor(z / STOP_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = stopControlCells.get(packStopCell(cx + dx, cz + dz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          const toX = e.x - x;
          const toZ = e.z - z;
          const ahead = toX * ux + toZ * uz;
          if (ahead < 1.5 || ahead > 16) continue;
          // Lateral lane offset check
          const lat = Math.abs(-toX * uz + toZ * ux);
          if (lat > 5.4) continue;
          // Approach direction alignment check
          const align = e.dirX * ux + e.dirZ * uz;
          if (align < 0.62) continue;

          if (e.kind === 'signal') {
            const mustStop = e.phase === 0 ? phaseARedOrYellow : phaseBRedOrYellow;
            if (mustStop && ahead < lines.red) lines.red = ahead;
            if (ahead < lines.light) lines.light = ahead;
          } else if (ahead < lines.sign) {
            lines.sign = ahead;
          }
        }
      }
    }
    return lines;
  };

  const queryControl = (x: number, z: number, ux: number, uz: number): TrafficControlState => {
    const { red, sign } = stopLines(x, z, ux, uz);
    return red <= 15.5 ? 'red' : sign < 11.5 ? 'stop_sign' : 'go';
  };

  return {
    update,
    queryControl,
    stopLines,
    lines: allStopLines,
    signalCount,
    signCount,
    markingCount,
  };
}
