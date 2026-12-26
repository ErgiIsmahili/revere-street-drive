import * as THREE from 'three';
import { isOceanCoordinate } from '../data/revereCity';
import { tideLevel } from '../data/water';
import { THICK, mapEndLines, type Line } from './mapEnd';

/**
 * Shows where the map ends: concrete blocks with striped boards, blinking lamps and a sign where a street runs into
 * it, a low guardrail with small signs everywhere else on land, and buoys on the water. mapEnd.ts has the places and
 * keeps everyone inside. Only what is near is ever built.
 */

/** Barriers are built and taken away in pieces of this length (m). */
const PIECE = 96;
/** From how far away they are built, and how far away they are given up. */
const NEAR = 280;
const GONE = 520;

const BLOCK = 3;
const RAIL = 4;
const BUOY = 24;
/** A small sign on the guardrail this often. */
const PLATE = 48;

const COLORS = {
  concrete: [0.56, 0.55, 0.52], steel: [0.5, 0.52, 0.54], post: [0.16, 0.11, 0.075], back: [0.42, 0.43, 0.45],
  white: [0.82, 0.82, 0.8], orange: [0.9, 0.2, 0.02], black: [0.03, 0.03, 0.035], yellow: [0.95, 0.55, 0.03],
} as const;
type Color = readonly [number, number, number];

/** Where things are in the picture: left, top, width and height in pixels. */
const PICTURE = { w: 512, h: 416 };
const ROAD_SIGN = [0, 0, 512, 256] as const;
const STRIPES = [0, 260, 512, 48] as const;
const SMALL_SIGN = [0, 312, 512, 100] as const;

/** The signs and the striped board. */
function drawPicture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE.w;
  canvas.height = PICTURE.h;
  const g = canvas.getContext('2d')!;
  const words = (text: string, x: number, y: number, size: number, wide: number) => {
    g.font = `700 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    g.fillText(text, x, y, wide);
  };
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  g.fillStyle = '#f4f4f0';
  g.fillRect(...ROAD_SIGN);
  g.lineWidth = 9;
  g.strokeStyle = '#111';
  g.strokeRect(13, 13, 486, 230);
  g.fillStyle = '#111';
  words('ROAD CLOSED', 256, 92, 88, 440);
  g.fillRect(48, 146, 416, 5);
  words('END OF THE MAP', 256, 195, 58, 416);

  const [, top, wide, high] = STRIPES;
  g.save();
  g.beginPath();
  g.rect(0, top, wide, high);
  g.clip();
  g.fillStyle = '#f2f2ee';
  g.fillRect(0, top, wide, high);
  g.fillStyle = '#f2590c';
  for (let x = -high; x < wide + high; x += 64) {
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x + 32, top);
    g.lineTo(x + 32 - high, top + high);
    g.lineTo(x - high, top + high);
    g.fill();
  }
  g.restore();

  g.fillStyle = '#f2a10c';
  g.fillRect(...SMALL_SIGN);
  g.lineWidth = 6;
  g.strokeStyle = '#111';
  g.strokeRect(9, 321, 494, 82);
  g.fillStyle = '#111';
  words('END OF THE MAP', 256, 364, 62, 450);

  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 4;
  return picture;
}

/** Collects quads. */
class Sheet {
  private readonly at: number[] = [];
  private readonly normals: number[] = [];
  private readonly extra: number[] = [];

  /** `extra` holds colors, or places in the picture. */
  constructor(private readonly name: 'color' | 'uv') {}

  public quad(p: THREE.Vector3[], extra: readonly (readonly number[])[]): void {
    const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0])).normalize();
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.at.push(p[k].x, p[k].y, p[k].z);
      this.normals.push(n.x, n.y, n.z);
      this.extra.push(...extra[k % extra.length]);
    }
  }

  public build(): THREE.BufferGeometry | null {
    if (!this.at.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute(this.name, new THREE.Float32BufferAttribute(this.extra, this.name === 'uv' ? 2 : 3));
    return geometry;
  }
}

/** A cross-section: how far behind the front of the barrier, and how high. */
type Section = readonly (readonly [number, number])[];
const CONCRETE: Section = [[0, -0.4], [0, 0.08], [0.16, 0.3], [0.21, 0.81], [THICK - 0.21, 0.81], [THICK - 0.16, 0.3], [THICK, 0.08], [THICK, -0.4]];
const BEAM: Section = [[0.09, 0.4], [0.01, 0.45], [0.01, 0.51], [0.09, 0.56], [0.09, 0.6], [0.01, 0.65], [0.01, 0.71], [0.09, 0.76]];

/** Builds a part of a line: everything is given in meters along it, behind it and above the ground. */
class Builder {
  public readonly plain = new Sheet('color');
  public readonly printed = new Sheet('uv');
  public readonly lamps = new Sheet('color');

  constructor(private readonly line: Line, private readonly groundAt: (x: number, z: number) => number, private readonly from: THREE.Vector3) {}

  public spot(s: number, back: number): [number, number] {
    const { a, b, out, length } = this.line;
    return [a[0] + ((b[0] - a[0]) * s) / length + out[0] * back, a[1] + ((b[1] - a[1]) * s) / length + out[1] * back];
  }

  public ground(s: number): number {
    const [x, z] = this.spot(s, THICK / 2);
    return this.groundAt(x, z);
  }

  private point(s: number, back: number, y: number): THREE.Vector3 {
    const [x, z] = this.spot(s, back);
    return new THREE.Vector3(x, y, z).sub(this.from);
  }

  /** The same section all the way from one spot to another, following the ground. */
  public sweep(section: Section, s0: number, s1: number, color: Color, closed: boolean): void {
    const [y0, y1] = [this.ground(s0), this.ground(s1)];
    const [near, far] = [section.map(([d, h]) => this.point(s0, d, y0 + h)), section.map(([d, h]) => this.point(s1, d, y1 + h))];
    for (let i = 1; i < section.length; i++) this.plain.quad([near[i - 1], far[i - 1], far[i], near[i]], [color]);
    if (!closed) return;
    const last = section.length - 1;
    for (let i = 0; i < last / 2 - 1; i++) {
      this.plain.quad([near[i], near[i + 1], near[last - i - 1], near[last - i]], [color]);
      this.plain.quad([far[last - i], far[last - i - 1], far[i + 1], far[i]], [color]);
    }
  }

  /** An upright box. `y` is the height above sea level of its lower side. */
  public box(s: number, back: number, y: number, along: number, deep: number, high: number, color: Color, sheet = this.plain): void {
    const p = (i: number, j: number, k: number) => this.point(s + (i - 0.5) * along, back + (j - 0.5) * deep, y + k * high);
    sheet.quad([p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)], [color]);
    sheet.quad([p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1)], [color]);
    sheet.quad([p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1)], [color]);
    sheet.quad([p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)], [color]);
    sheet.quad([p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)], [color]);
  }

  /** A sign or striped board that faces the map, with a plain back. */
  public board(s: number, back: number, y: number, wide: number, high: number, [left, top, w, h]: readonly [number, number, number, number]): void {
    // Seen from the map, a lies to the left of b
    const p = (i: number, k: number, d: number) => this.point(s + (i - 0.5) * wide, back + d, y + k * high);
    const [u0, u1, v0, v1] = [left / PICTURE.w, (left + w) / PICTURE.w, 1 - (top + h) / PICTURE.h, 1 - top / PICTURE.h];
    this.printed.quad([p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    this.plain.quad([p(1, 0, 0.03), p(0, 0, 0.03), p(0, 1, 0.03), p(1, 1, 0.03)], [COLORS.back]);
  }

  /** Something round that stands upright, from its radius at some heights. */
  public round(s: number, back: number, y: number, rings: readonly (readonly [number, number, Color])[]): void {
    const N = 12;
    const middle = this.point(s, back, y);
    const at = (r: number, h: number, k: number) => new THREE.Vector3(Math.cos((k / N) * Math.PI * 2) * r, h, -Math.sin((k / N) * Math.PI * 2) * r).add(middle);
    for (let i = 1; i < rings.length; i++) {
      const [[r0, h0], [r1, h1, color]] = [rings[i - 1], rings[i]];
      for (let k = 0; k < N; k++) this.plain.quad([at(r0, h0, k), at(r0, h0, k + 1), at(r1, h1, k + 1), at(r1, h1, k)], [color]);
    }
  }
}

/** Concrete blocks across a street, with what stands behind them. */
function closeStreet(b: Builder, from: number, to: number, s0: number, s1: number): void {
  const blocks = Math.max(1, Math.round((to - from) / BLOCK));
  const size = (to - from) / blocks;
  for (let i = 0; i < blocks; i++) {
    const s = from + i * size;
    if (s < s0 || s >= s1) continue;
    // No two are the same gray
    const shade = 0.93 + ((i * 7) % 5) * 0.035;
    b.sweep(CONCRETE, s + 0.03, s + size - 0.03, COLORS.concrete.map((c) => c * shade) as unknown as Color, true);
  }
  const boards = Math.max(1, Math.round((to - from) / 4.2));
  const signs = Math.max(1, Math.round(boards / 4));
  const step = (to - from) / boards;
  const wide = Math.min(2.7, step - 0.5);
  const back = THICK + 0.06;
  for (let i = 0; i < boards; i++) {
    const s = from + (i + 0.5) * step;
    if (s < s0 || s >= s1) continue;
    const y = b.ground(s);
    const signed = Array.from({ length: signs }, (_, k) => Math.floor(((k + 0.5) * boards) / signs)).includes(i);
    for (const h of [0.92, 1.32]) b.board(s, back, y + h, wide, 0.25, STRIPES);
    for (const side of [-1, 1]) {
      b.box(s + side * wide * 0.36, back + 0.07, y - 0.3, 0.06, 0.06, (signed ? 2.55 : 1.62) + 0.3, COLORS.back);
      b.box(s + side * wide * 0.36, back + 0.04, y + 1.62, 0.17, 0.09, 0.17, COLORS.yellow, b.lamps);
    }
    if (signed) b.board(s, back + 0.02, y + 1.84, 1.7, 0.85, ROAD_SIGN);
  }
}

/** Whether there is water at a line's place there. */
const wetAt = (b: Builder, s: number): boolean => isOceanCoordinate(...b.spot(s, 0));

function buildPart(line: Line, s0: number, s1: number, groundAt: (x: number, z: number) => number, from: THREE.Vector3): Builder {
  const b = new Builder(line, groundAt, from);
  for (const [a, z] of line.streets) if (z > s0 && a < s1) closeStreet(b, a, z, s0, s1);
  for (let s = s0; s < s1 - 0.01; s += RAIL) {
    // Guardrails end where the concrete begins
    let [a, z] = [s, Math.min(s + RAIL, s1)];
    for (const [p, q] of line.streets) {
      if (a >= p && a < q) a = q;
      if (z > p && z <= q) z = p;
    }
    if (z - a < 0.3 || line.streets.some(([p, q]) => p >= a && q <= z)) continue;
    if (wetAt(b, a) || wetAt(b, z) || wetAt(b, (a + z) / 2)) {
      if (Math.round(s / RAIL) % (BUOY / RAIL) === 0 && wetAt(b, a)) {
        const [x, y] = b.spot(a, THICK / 2);
        b.round(a, THICK / 2, tideLevel(x, y), [
          [0.36, -0.3, COLORS.white], [0.4, 0.05, COLORS.orange], [0.36, 0.3, COLORS.orange], [0.3, 0.5, COLORS.white], [0.24, 0.82, COLORS.white], [0.2, 1.05, COLORS.orange], [0.001, 1.2, COLORS.orange],
        ]);
      }
      continue;
    }
    b.sweep(BEAM, a, z, COLORS.steel, false);
    for (const at of [a + 0.4, a + 0.4 + RAIL / 2]) {
      if (at > z) continue;
      const y = b.ground(at);
      b.box(at, 0.18, y - 0.4, 0.15, 0.17, 1.2, COLORS.post);
    }
    b.box(a + 0.4, 0.02, b.ground(a + 0.4) + 0.535, 0.1, 0.03, 0.09, COLORS.yellow);
    if (Math.round(s / RAIL) % (PLATE / RAIL) === 3 && z - a > 3.9) {
      const y = b.ground(a + 2);
      b.box(a + 2, 0.24, y - 0.3, 0.06, 0.05, 1.65, COLORS.back);
      b.board(a + 2, 0.18, y + 0.98, 1.5, 0.3, SMALL_SIGN);
    }
  }
  return b;
}

interface Part {
  line: Line;
  s0: number;
  s1: number;
  middle: THREE.Vector3;
  group: THREE.Group | null;
}

export class MapEndBarriers {
  private readonly parts: Part[] = [];
  private readonly plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1, side: THREE.DoubleSide });
  private printed: THREE.MeshStandardMaterial | null = null;
  private readonly lamps = new THREE.MeshStandardMaterial({ color: 0xff9a1a, emissive: 0xff8a0a, roughness: 0.4 });

  constructor(private readonly group: THREE.Group, private readonly groundAt: (x: number, z: number) => number) {
    for (const line of mapEndLines()) {
      const count = Math.max(1, Math.ceil(line.length / PIECE));
      for (let i = 0; i < count; i++) {
        const [s0, s1] = [i * PIECE, Math.min(line.length, (i + 1) * PIECE)];
        const t = (s0 + s1) / 2 / line.length;
        const middle = new THREE.Vector3(line.a[0] + (line.b[0] - line.a[0]) * t, 0, line.a[1] + (line.b[1] - line.a[1]) * t);
        this.parts.push({ line, s0, s1, middle, group: null });
      }
    }
  }

  private build(part: Part): THREE.Group {
    if (!this.printed) {
      const map = drawPicture();
      // Signs and stripes throw back light, so they can still be read at night
      this.printed = new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.16 });
    }
    const { plain, printed, lamps } = buildPart(part.line, part.s0, part.s1, this.groundAt, part.middle);
    const group = new THREE.Group();
    group.position.copy(part.middle);
    for (const [sheet, material] of [[plain, this.plain], [printed, this.printed], [lamps, this.lamps]] as const) {
      const geometry = sheet.build();
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = material !== this.lamps;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.updateMatrixWorld(true);
    return group;
  }

  /** Builds what has come near, a piece at a time, and lets go of what is far away. */
  public update(x: number, z: number, clock: number): void {
    this.lamps.emissiveIntensity = clock % 1.2 < 0.6 ? 2.6 : 0.1;
    let built = false;
    for (const part of this.parts) {
      const away = Math.hypot(part.middle.x - x, part.middle.z - z);
      if (!part.group && away < NEAR && (!built || away < PIECE)) {
        built = true;
        part.group = this.build(part);
        this.group.add(part.group);
      } else if (part.group && away > GONE) {
        this.group.remove(part.group);
        for (const mesh of part.group.children) (mesh as THREE.Mesh).geometry.dispose();
        part.group = null;
      }
    }
  }
}
