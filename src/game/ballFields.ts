/**
 * Draws Revere's ball fields where `data/ballFields.ts` says they are, on the real ground: mown grass, dirt or grass
 * infields, chalk, bases, a backstop and players' benches. McMackin Field also gets its press box, nets, bleachers,
 * scoreboard and fence. Backstops and benches are typical ones; the aerial photos are not sharp enough to show them.
 */
import * as THREE from 'three';
import { BALL_FIELDS, TURF_FIELD, insideRing, type BallField, type Spot } from '../data/ballFields';
import { getTerrainHeight } from '../data/elevation';
import { grows } from './groundCover';
import { finishTex, makeCanvas, put, seeded, signTexture } from './landmarkKit';
import { layOnGround } from './revereLots';
import type { SpatialColliderGrid } from './spatialGrid';

const TURN = Math.PI / 180;

/** Cut grass or turf in stripes, or dirt with rake marks. One tile is `TILE` meters wide. */
const TILE = 8;
function surface(base: [number, number, number, number], stripe: number, grain: number, seed: number): THREE.Texture {
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  const rnd = seeded(seed);
  const img = g.createImageData(S, S);
  // Soft patches a meter or two wide that repeat with the tile
  const waves = Array.from({ length: 9 }, () => [Math.ceil(rnd() * 5), Math.ceil(rnd() * 5), rnd() * 6.3, rnd() - 0.5]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    let n = (rnd() - 0.5) * grain;
    for (const [a, b, o, w] of waves) n += Math.sin(((a * x + b * y) / S) * Math.PI * 2 + o) * w * grain * 0.22;
    if (stripe) n += y < S / 2 ? stripe : -stripe;
    img.data[i] = base[0] + n;
    img.data[i + 1] = base[1] + n;
    img.data[i + 2] = base[2] + n * 0.8;
    img.data[i + 3] = base[3];
  }
  g.putImageData(img, 0, 0);
  const t = finishTex(c, true);
  t.anisotropy = 8;
  return t;
}

interface Looks {
  grass: THREE.Material;
  inner: THREE.Material;
  dirt: THREE.Material;
  turf: THREE.Material;
  brown: THREE.Material;
  chalk: THREE.Material;
  white: THREE.Material;
  metal: THREE.Material;
  fence: THREE.Material;
  pole: THREE.Material;
}

const ground = (map: THREE.Texture | null, factor: number, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ map, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: factor, ...more });

const arc = (x: number, z: number, r: number, from = 0, to = 360, n = 36): Spot[] =>
  Array.from({ length: n + (to - from < 360 ? 1 : 0) }, (_, i) => {
    const a = (from + ((to - from) * i) / n) * TURN;
    return [x + Math.cos(a) * r, z + Math.sin(a) * r];
  });

class Drawing {
  readonly g = new THREE.Group();
  readonly first: Spot;
  readonly third: Spot;

  constructor(readonly f: BallField, readonly look: Looks, private readonly collider: SpatialColliderGrid) {
    const [a, b] = [(f.toCenter + 45) * TURN, (f.toCenter - 45) * TURN];
    this.first = [Math.cos(a), Math.sin(a)];
    this.third = [Math.cos(b), Math.sin(b)];
  }

  /** Meters along the first base line and along the third base line. */
  at = (u: number, v: number): Spot => [this.f.home[0] + this.first[0] * u + this.third[0] * v, this.f.home[1] + this.first[1] * u + this.third[1] * v];

  /** Lays an outline on the ground, its texture lined up with the field. */
  lay(m: THREE.Material, rings: Spot[][], rise: number): void {
    const geo = layOnGround(rings, rise);
    const [p, uv] = [geo.getAttribute('position'), geo.getAttribute('uv')];
    const [c, s] = [Math.cos(this.f.toCenter * TURN), Math.sin(this.f.toCenter * TURN)];
    for (let i = 0; i < p.count; i++) {
      const [x, z] = [p.getX(i) - this.f.home[0], p.getZ(i) - this.f.home[1]];
      uv.setXY(i, (x * c + z * s) / TILE, (-x * s + z * c) / TILE);
    }
    const mesh = new THREE.Mesh(geo, m);
    mesh.receiveShadow = true;
    this.g.add(mesh);
  }

  line(a: Spot, b: Spot, width = 0.1): void {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: Spot = [(-(b[1] - a[1]) / l) * (width / 2), ((b[0] - a[0]) / l) * (width / 2)];
    this.lay(this.look.chalk, [[[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]]], 0.052);
  }

  box(m: THREE.Material, [x, z]: Spot, w: number, h: number, d: number, y: number, turn: number): void {
    const b = put(this.g, new THREE.BoxGeometry(w, h, d), m, x, getTerrainHeight(x, z) + y, z, turn);
    b.castShadow = h > 0.3;
  }

  /** Chain-link between posts. */
  mesh(line: Spot[], high: number, solid = true, m = this.look.fence): void {
    line.forEach(([x, z], i) => {
      put(this.g, new THREE.CylinderGeometry(0.045, 0.045, high, 6), this.look.pole, x, getTerrainHeight(x, z) + high / 2, z);
      if (!i) return;
      const [px, pz] = line[i - 1];
      const [y0, y1, l] = [getTerrainHeight(px, pz), getTerrainHeight(x, z), Math.hypot(x - px, z - pz)];
      const panel = new THREE.PlaneGeometry(l, high);
      const p = panel.getAttribute('position');
      const uv = panel.getAttribute('uv');
      for (let k = 0; k < 4; k++) {
        const t = p.getX(k) / l + 0.5;
        p.setXYZ(k, px + (x - px) * t, y0 + (y1 - y0) * t + p.getY(k) + high / 2, pz + (z - pz) * t);
        uv.setXY(k, (uv.getX(k) * l) / 2.2, (uv.getY(k) * high) / 2.2);
      }
      panel.computeVertexNormals();
      this.g.add(new THREE.Mesh(panel, m));
      const turn = -Math.atan2(z - pz, x - px);
      const rail = put(this.g, new THREE.BoxGeometry(l, 0.045, 0.045), this.look.pole, (x + px) / 2, (y0 + y1) / 2 + high, (z + pz) / 2, turn);
      rail.rotation.z = Math.atan2(y1 - y0, l);
      if (solid) this.collider.addBarrierSegment(px, pz, x, z);
    });
  }
}

/** Splits a line into spans no longer than `step`. */
function posts(line: Spot[], step: number): Spot[] {
  const out: Spot[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

function drawField(f: BallField, look: Looks, collider: SpatialColliderGrid): Drawing {
  const d = new Drawing(f, look, collider);
  const { at } = d;
  const BASE = f.big ? 27.43 : 18.29;
  const PITCH = f.big ? 18.44 : f.dirt ? 13.11 : 14.02;
  const reach = f.big ? 28.96 : 15.24;
  const plate = f.big ? 3.96 : 2.74;
  const dirt = f.turf ? look.brown : look.dirt;
  const mid = PITCH * Math.SQRT1_2;
  const [mx, mz] = at(mid, mid);
  if (f.grass.length) d.lay(f.turf ? look.turf : look.grass, [f.grass], 0.03);

  if (f.dirt) {
    const [x, z, r] = f.dirt;
    d.lay(dirt, [arc(x, z, r, 0, 360, 48)], 0.04);
    const [dx, dz] = [f.home[0] - x, f.home[1] - z];
    const far = Math.hypot(dx, dz);
    if (far > r - 1.5) {
      // The plate lies at the rim, on a patch of its own
      d.lay(dirt, [arc(...f.home, plate, 0, 360, 24)], 0.04);
      const [nx, nz] = [(-dz / far) * 2.4, (dx / far) * 2.4];
      const [ax, az] = [x + (dx / far) * (r - 1), z + (dz / far) * (r - 1)];
      d.lay(dirt, [[[ax + nx, az + nz], [f.home[0] + nx, f.home[1] + nz], [f.home[0] - nx, f.home[1] - nz], [ax - nx, az - nz]]], 0.04);
    }
    // A chalk circle round the pitcher
    d.lay(look.chalk, [arc(mx, mz, 2.49), arc(mx, mz, 2.39)], 0.052);
  } else {
    // Everything within reach of the pitcher and a step outside the base lines
    const OUT = f.turf ? 3.2 : 1.9;
    const rim: Spot[] = [];
    const edge = (o: number): number => mid + Math.sqrt(reach * reach - (mid + o) ** 2);
    const [a0, a1] = [Math.atan2(-OUT - mid, edge(OUT) - mid), Math.atan2(edge(OUT) - mid, -OUT - mid)];
    for (let i = 0; i <= 30; i++) {
      const a = a0 + ((a1 - a0) * i) / 30;
      rim.push(at(mid + Math.cos(a) * reach, mid + Math.sin(a) * reach));
    }
    const rings: Spot[][] = [[at(-OUT, -OUT), ...rim]];
    if (!f.turf) {
      // Grass inside the bases, rounded off around each of them
      const [e, r] = [1.3, f.big ? 4.2 : 3];
      const s = Math.sqrt(r * r - e * e);
      const hole: Spot[] = [];
      const corners: [number, number, number, number][] = [[0, 0, 1, 1], [BASE, 0, -1, 1], [BASE, BASE, -1, -1], [0, BASE, 1, -1]];
      corners.forEach(([u, v, su, sv], k) => {
        // Around each base from the line that arrives to the line that leaves
        const [from, to] = k % 2 ? [Math.atan2(e, s), Math.atan2(s, e)] : [Math.atan2(s, e), Math.atan2(e, s)];
        for (let i = 0; i <= 6; i++) {
          const a = from + ((to - from) * i) / 6;
          hole.push(at(u + su * Math.cos(a) * r, v + sv * Math.sin(a) * r));
        }
      });
      rings.push(hole);
      d.lay(look.inner, [hole], 0.032);
      d.lay(dirt, [arc(mx, mz, f.big ? 2.74 : 1.9, 0, 360, 24)], 0.044);
    } else {
      d.lay(look.chalk, [arc(mx, mz, 2.49), arc(mx, mz, 2.39)], 0.052);
    }
    d.lay(dirt, rings, 0.04);
    d.lay(dirt, [arc(...f.home, plate, 0, 360, 24)], 0.04);
  }

  // Chalk
  for (const [u, v] of [[1, 0], [0, 1]]) {
    let l = BASE + 6;
    while (l < (f.big ? 95 : 60) && insideRing(f.grass, ...at(u * (l + 2), v * (l + 2)))) l += 2;
    d.line(at(u * 0.6, v * 0.6), at(u * l, v * l));
  }
  const side = (along: number, out: number): Spot => at((along + out) * Math.SQRT1_2, (along - out) * Math.SQRT1_2);
  for (const q of [1, -1]) {
    const [i, e] = [0.37 * q, 1.59 * q];
    d.line(side(-0.92, i), side(0.92, i), 0.07);
    d.line(side(0.92, i), side(0.92, e), 0.07);
    d.line(side(0.92, e), side(-0.92, e), 0.07);
    d.line(side(-0.92, e), side(-0.92, i), 0.07);
  }
  const tilt = Math.atan2(-d.first[1], d.first[0]);
  for (const p of [at(BASE, 0.19), at(BASE, BASE), at(0.19, BASE)]) d.box(look.white, p, 0.38, 0.09, 0.38, 0.09, tilt);
  d.box(look.white, f.home, 0.4, 0.03, 0.4, 0.06, tilt + Math.PI / 4);
  // Softball is pitched from level ground
  const mound = f.dirt || f.turf ? 0 : 0.25;
  if (mound) put(d.g, new THREE.SphereGeometry(f.big ? 2.6 : 1.8, 24, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, mound / (f.big ? 2.6 : 1.8), 1), dirt, mx, getTerrainHeight(mx, mz) + 0.03, mz);
  d.box(look.white, [mx, mz], 0.61, 0.05, 0.15, mound + 0.05, tilt - Math.PI / 4);

  // Backstop: three panels of chain-link behind the plate, with a lower fence along the benches
  d.mesh([at(-4.4, 3.4), at(-4.6, -1.4), at(-1.4, -4.6), at(3.4, -4.4)], 4.6);
  if (!f.turf) for (const [p, q, turn] of [[at(8.5, -5.2), at(17.5, -5.2), 0], [at(-5.2, 8.5), at(-5.2, 17.5), Math.PI / 2]] as [Spot, Spot, number][]) {
    d.mesh(posts([p, q], 3), 1.8);
    const out = turn ? at(-6.3, 13) : at(13, -6.3);
    d.box(look.metal, out, 5.6, 0.05, 0.3, 0.46, tilt + turn);
    for (const o of [-2.4, 0, 2.4]) d.box(look.metal, [out[0] + Math.cos(tilt + turn) * o, out[1] - Math.sin(tilt + turn) * o], 0.06, 0.44, 0.26, 0.22, tilt + turn);
  }
  if (f.fence) d.mesh(posts(f.fence, 3), 1.8);
  return d;
}

/** The turf field beside the baseball field, lined for soccer, with a goal at each end. */
function drawTurf(d: Drawing): void {
  const [a, b, c, e] = TURF_FIELD;
  d.lay(d.look.turf, [TURF_FIELD], 0.034);
  // Across from 0 to 1 and along from 0 to 1, over a field that is not quite square
  const at = (s: number, t: number): Spot => {
    const [p, q] = [[a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], [e[0] + (c[0] - e[0]) * s, e[1] + (c[1] - e[1]) * s]];
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  const [W, L] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(e[0] - a[0], e[1] - a[1])];
  const [s0, t0] = [4 / W, 4 / L];
  const lines: [number, number, number, number][] = [
    [s0, t0, 1 - s0, t0], [s0, 1 - t0, 1 - s0, 1 - t0], [s0, t0, s0, 1 - t0], [1 - s0, t0, 1 - s0, 1 - t0], [s0, 0.5, 1 - s0, 0.5],
  ];
  for (const [near, far] of [[t0, t0 + 16.5 / L], [1 - t0, 1 - t0 - 16.5 / L]]) {
    const [l, r] = [0.5 - 20.15 / W, 0.5 + 20.15 / W];
    lines.push([l, near, l, far], [l, far, r, far], [r, far, r, near]);
  }
  for (const [s, t, u, v] of lines) d.line(at(s, t), at(u, v), 0.12);
  d.lay(d.look.chalk, [arc(...at(0.5, 0.5), 9.21, 0, 360, 48), arc(...at(0.5, 0.5), 9.09, 0, 360, 48)], 0.052);
  const turn = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  for (const t of [t0, 1 - t0]) {
    const [l, r] = [at(0.5 - 3.66 / W, t), at(0.5 + 3.66 / W, t)];
    for (const p of [l, r]) d.box(d.look.white, p, 0.12, 2.44, 0.12, 1.22, turn);
    d.box(d.look.white, [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2], 7.44, 0.12, 0.12, 2.44, turn);
  }
}

/** McMackin Field reopened in 2026 with a press box, tall nets, bleachers, a scoreboard and a dark fence all round. */
function finishMcMackin(d: Drawing): void {
  const { at, look } = d;
  const tilt = Math.atan2(-d.first[1], d.first[0]);
  const m = (color: number, roughness = 0.7, metalness = 0): THREE.Material => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const [siding, dark, glass, blue, net] = [
    m(0xe4e6e4), m(0x23272b, 0.5, 0.4), m(0x2a3a45, 0.2, 0.3), m(0x1f4d8f, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x15181a, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
  ];
  // Press box of two floors behind the plate, with a wide window over the field
  const turn = tilt + Math.PI / 4;
  const back = -10.4;
  const spot = (along: number, out: number): Spot => at(along * Math.SQRT1_2 + out * Math.SQRT1_2, along * Math.SQRT1_2 - out * Math.SQRT1_2);
  d.box(siding, spot(back, 0), 3.6, 5.6, 3.4, 2.8, turn);
  d.box(dark, spot(back, 0), 4.1, 0.22, 3.9, 5.7, turn);
  d.box(glass, spot(back + 1.82, 0), 0.06, 1.22, 2.44, 4.2, turn);
  d.box(blue, spot(back + 1.82, 0), 0.05, 0.5, 3.4, 2.75, turn);
  // Black poles with a net between them
  const poles = [at(24, -6.2), at(12, -6.6), at(2, -7), spot(-9, 2.6), spot(-9, -2.6), at(-7, 2), at(-6.6, 12), at(-6.2, 24)];
  poles.forEach((p, i) => {
    const y = getTerrainHeight(...p);
    put(d.g, new THREE.CylinderGeometry(0.09, 0.12, 9, 8), dark, p[0], y + 4.5, p[1]);
    if (!i) return;
    const q = poles[i - 1];
    const l = Math.hypot(p[0] - q[0], p[1] - q[1]);
    put(d.g, new THREE.PlaneGeometry(l, 7), net, (p[0] + q[0]) / 2, y + 5.4, (p[1] + q[1]) / 2, -Math.atan2(p[1] - q[1], p[0] - q[0]));
  });
  // Covered dugouts with a blue wall, and bleachers behind them
  for (const [u, v, r] of [[12, -5.1, 0], [-5.1, 12, Math.PI / 2]]) {
    d.box(blue, at(u - (r ? 1.1 : 0), v - (r ? 0 : 1.1)), 8, 2.2, 0.12, 1.1, tilt + r);
    d.box(dark, at(u - (r ? 0.5 : 0), v - (r ? 0 : 0.5)), 8.4, 0.12, 1.9, 2.4, tilt + r);
    d.box(look.metal, at(u - (r ? 0.7 : 0), v - (r ? 0 : 0.7)), 7, 0.06, 0.34, 0.46, tilt + r);
  }
  // A black fence round the park, eight feet high, open at the corner by the street
  const ring = [...d.f.grass, d.f.grass[0]].slice(1, -1);
  const bars = posts(ring, 2.6);
  const rail = m(0x1b1e20, 0.55, 0.5);
  bars.forEach((p, i) => {
    d.box(rail, p, 0.07, 2.44, 0.07, 1.22, 0);
    if (!i) return;
    const q = bars[i - 1];
    const l = Math.hypot(p[0] - q[0], p[1] - q[1]);
    const mid: Spot = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const a = -Math.atan2(p[1] - q[1], p[0] - q[0]);
    for (const y of [0.25, 2.2]) d.box(rail, mid, l, 0.05, 0.04, y, a);
    for (let k = 1; k < 14; k++) d.box(rail, [q[0] + ((p[0] - q[0]) * k) / 14, q[1] + ((p[1] - q[1]) * k) / 14], 0.02, 2.2, 0.02, 1.2, a);
  });
  // Scoreboard beyond right center field
  const s = 63.5;
  const at2 = (deg: number, r: number): Spot => at(Math.cos(deg * TURN) * r, Math.sin(deg * TURN) * r);
  const board = at2(38, s);
  const face = Math.atan2(d.f.home[0] - board[0], d.f.home[1] - board[1]);
  const y = getTerrainHeight(...board);
  for (const o of [-2.6, 2.6]) put(d.g, new THREE.BoxGeometry(0.25, 6.6, 0.25), dark, board[0] + Math.cos(face) * o, y + 3.3, board[1] - Math.sin(face) * o, face);
  put(d.g, new THREE.BoxGeometry(7.4, 3, 0.35), blue, board[0], y + 5, board[1], face);
  const sign = signTexture('CITY OF REVERE', { w: 1024, h: 384, bg: '#1b417c', fg: '#ffffff', font: 'bold 104px Arial' });
  put(d.g, new THREE.PlaneGeometry(7.1, 2.7), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.6 }), board[0] + Math.sin(face) * 0.19, y + 5, board[1] + Math.cos(face) * 0.19, face);
}

export function buildBallFields(parent: THREE.Group, fence: THREE.Material, pole: THREE.Material, collider: SpatialColliderGrid): void {
  const look: Looks = {
    // A tint, so the blades of the ground under it still show
    grass: grows(ground(surface([58, 92, 34, 148], 9, 26, 77), -1, { transparent: true, depthWrite: false })),
    inner: grows(ground(surface([52, 86, 32, 205], 0, 26, 78), -1, { transparent: true, depthWrite: false })),
    dirt: ground(surface([179, 153, 120, 255], 0, 24, 79), -2),
    turf: ground(surface([56, 104, 52, 255], 6, 16, 80), -1),
    brown: ground(surface([122, 76, 54, 255], 0, 20, 81), -2),
    chalk: ground(null, -4, { color: 0xeceae2 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf1f0ea, roughness: 0.7 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.45, metalness: 0.5 }),
    fence,
    pole,
  };
  for (const f of BALL_FIELDS) {
    const d = drawField(f, look, collider);
    d.g.name = f.name;
    if (f.name === 'McMackin Field') finishMcMackin(d);
    if (f.name === 'Revere High School baseball field') drawTurf(d);
    parent.add(d.g);
  }
}
