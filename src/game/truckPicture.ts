import type * as THREE from 'three';
import { isPhoneMode } from './phoneMode';
import { type Ink, Painter, type Pt, type Tile, dice, tile } from './vehicleKit';

/** The picture the garbage trucks are drawn from (garbageTruck.ts has their shapes). */

export const SIZE = 2048;
const M = 140;

/** What is yellow on most of them and white on some: once in each color, STEP pixels apart. */
export const STEP = 412;
export const BODY = tile(0, 0, 5 * M, 2.36 * M);
export const PACK = tile(708, 0, 6.3 * M, 2 * M);
export const GATE = tile(1600, 0, 3 * M, 2.9 * M);
export const ROOF = tile(708, 288, 6.3 * M, 112);
const PAINT = tile(0, 340, 60, 60);

/** The cabs: the flat ones from the side and the front, and those behind a hood. */
export const CAB_SIDE = tile(0, 832, 380, 460);
export const CAB_FRONT = tile(388, 832, 470, 460);
export const HOOD_SIDE = tile(866, 832, 480, 400);
export const HOOD_FRONT = tile(1354, 832, 400, 160);
export const HOOD_GLASS = tile(1354, 1000, 400, 170);
export const REAR = tile(1354, 1178, 420, 80);
export const WHEELS = [tile(1784, 832, 256, 256), tile(1784, 1096, 256, 256)] as const;
/** A container from the side and from its end, and what lies in it. */
export const BOX_SIDE = tile(0, 1300, 1000, 250);
export const BOX_END = tile(1008, 1300, 340, 250);
export const RUBBLE = tile(1356, 1360, 420, 190);
export const SLOGAN = tile(0, 1560, 560, 150);
/** Numbers, one below the other, for the doors and the back. */
export const NUMBER = tile(570, 1560, 110, 46);
export const NEXT = 50;
export const NUMBERS = 9;
/** The driver, through the windshield and through his window: in a flat cab, and behind a hood. */
export const DRIVERS = { flat: [tile(700, 1560, 208, 188), tile(916, 1560, 180, 184)], hood: [tile(1104, 1560, 180, 146), tile(1292, 1560, 164, 148)] } as const;

const INK = {
  yellow: { color: '#e2a30c', rough: 0.42 },
  white: { color: '#dfe1dc', rough: 0.42 },
  red: { color: '#b0242a', rough: 0.34 },
  black: { color: '#121416', rough: 0.5 },
  plastic: { color: '#1c1f22', rough: 0.75 },
  dark: { color: '#24272a', rough: 0.8 },
  steel: { color: '#a4a9ac', rough: 0.35, metal: 0.8 },
  worn: { color: '#5c5650', rough: 0.7, metal: 0.35 },
  rubber: { color: '#17181a', rough: 0.92 },
  glass: { color: '#1b2227', rough: 0.07, metal: 0.45 },
  lens: { color: '#e4eaee', rough: 0.12, metal: 0.3 },
  lamp: { color: '#c1161f', rough: 0.25 },
  amber: { color: '#ee8a10', rough: 0.25 },
  rust: { color: '#6a4636', rough: 0.88, metal: 0.1 },
  inside: { color: '#3a2a22', rough: 0.95 },
} satisfies Record<string, Ink>;

/** 'paint' is the yellow or white of a truck's body, for parts that need no more than a color. */
export const PLAIN = ['red', 'black', 'plastic', 'dark', 'steel', 'worn', 'rubber', 'lens', 'lamp', 'amber', 'rust', 'inside', 'paint'] as const;
export type Plain = (typeof PLAIN)[number];
export const swatch = (name: Plain): Tile => (name === 'paint' ? PAINT : tile(1784 + (PLAIN.indexOf(name) % 5) * 50, 1362 + Math.floor(PLAIN.indexOf(name) / 5) * 50, 42, 42));

/** Dirt that runs down, more of it further down. */
function grime(p: Painter, t: Tile, seed: number, much = 1): void {
  const d = dice(seed);
  p.over('day', (g) => {
    g.beginPath();
    g.rect(t.x, t.y, t.w, t.h);
    g.clip();
    const low = g.createLinearGradient(0, t.y + t.h * 0.45, 0, t.y + t.h);
    low.addColorStop(0, 'rgba(58, 48, 36, 0)');
    low.addColorStop(1, `rgba(58, 48, 36, ${0.34 * much})`);
    g.fillStyle = low;
    g.fillRect(t.x, t.y, t.w, t.h);
    for (let k = 0; k < (t.w / 14) * much; k++) {
      const [x, y, l] = [t.x + d() * t.w, t.y + d() * t.h * 0.75, (0.1 + d() * 0.35) * t.h];
      const run = g.createLinearGradient(0, y, 0, y + l);
      run.addColorStop(0, `rgba(60, 44, 28, ${0.05 + d() * 0.16})`);
      run.addColorStop(1, 'rgba(60, 44, 28, 0)');
      g.fillStyle = run;
      g.fillRect(x, y, 1.5 + d() * 5, l);
    }
  });
}

/** The red and white tape along everything that is long. */
function tape(p: Painter, x: number, y: number, w: number, h: number): void {
  const n = Math.round(w / (h * 3.4));
  for (let k = 0; k < n; k++) p.box(k % 3 === 2 ? { color: '#d9dcd9', rough: 0.3 } : { color: '#b51f26', rough: 0.3 }, x + (w * k) / n, y, w / n + 0.5, h);
}

/** Lines pressed into the metal: a dark one with a light one next to it. */
function crease(p: Painter, x: number, y: number, w: number, h: number): void {
  p.over('day', (g) => {
    g.fillStyle = 'rgba(30, 24, 12, 0.42)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255, 255, 255, 0.3)';
    if (w < h) g.fillRect(x + w, y, 1.6, h);
    else g.fillRect(x, y + h, w, 1.6);
  });
}

/** Everything in the color of the body, in one of the two. */
function painted(p: Painter, ink: Ink, down: number): void {
  const at = (t: Tile): Tile => ({ ...t, y: t.y + down });
  p.box(ink, 0, down, SIZE, STEP);
  const body = at(BODY);
  const v = (up: number): number => body.y + (3.5 - up) * M;
  // The body from the side, its front end left. 1.14 m from the road up to 3.5
  for (const z of [0.12, 1.55, 3.05, 4.55]) crease(p, z * M, body.y + 8, 3, body.h - 40);
  crease(p, 0, v(3.08), body.w, 3);
  crease(p, 0, v(1.52), body.w, 3);
  p.box(INK.dark, 0, v(1.2), body.w, 0.06 * M);
  tape(p, 6, v(1.33), body.w - 12, 0.075 * M);
  for (const z of [0.3, 2.5, 4.7]) p.box(INK.amber, z * M, v(1.46), 15, 8, 3);
  // A little door to clean it out
  crease(p, 0.36 * M, v(2.35), 0.62 * M, 3);
  crease(p, 0.36 * M, v(1.62), 0.62 * M, 3);
  crease(p, 0.36 * M, v(2.35), 3, 0.73 * M);
  crease(p, 0.98 * M, v(2.35), 3, 0.73 * M);
  p.box(INK.black, 0.44 * M, v(2.02), 11, 24, 4);
  grime(p, body, 5);

  const pack = at(PACK);
  for (let k = 0; k <= 7; k++) crease(p, pack.x + 6 + (k * (pack.w - 14)) / 7, pack.y + 6, 4, pack.h - 44);
  crease(p, pack.x, pack.y + 0.32 * M, pack.w, 3);
  p.box(INK.dark, pack.x, pack.y + pack.h - 9, pack.w, 9);
  tape(p, pack.x + 6, pack.y + pack.h - 27, pack.w - 12, 0.075 * M);
  grime(p, pack, 9);

  // The tailgate: beams across it, and grease where it moves. 2.05 m to 5.05 behind the middle, 0.62 up to 3.52
  const gate = at(GATE);
  const G = (z: number, up: number): Pt => [gate.x + (z - 2.05) * M, gate.y + (3.52 - up) * M];
  const strip = (a: Pt, b: Pt, w: number): void => {
    const [nx, ny] = [b[1] - a[1], a[0] - b[0]].map((q) => (q / Math.hypot(b[0] - a[0], b[1] - a[1])) * w);
    p.over('day', (g) => {
      g.fillStyle = 'rgba(40, 30, 14, 0.3)';
      g.beginPath();
      for (const [x, y] of [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx + 3, b[1] + ny + 3], [a[0] + nx + 3, a[1] + ny + 3]]) g.lineTo(x, y);
      g.fill();
      g.fillStyle = ink.color;
      g.beginPath();
      for (const [x, y] of [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]]) g.lineTo(x, y);
      g.fill();
    });
  };
  strip(G(2.7, 0.95), G(4.45, 2.35), 9);
  strip(G(3.05, 3.3), G(4.5, 1.5), 7);
  strip(G(3.4, 0.9), G(3.4, 1.6), 7);
  tape(p, ...G(3.35, 1.1), 1.35 * M, 0.07 * M);
  p.over('day', (g) => {
    const d = dice(23);
    // Most of it below what lifts the tailgate
    for (let k = 0; k < 130; k++) {
      const [x, y] = G(2.15 + (d() + d()) * 0.42, 1 + d() * 2.4);
      const l = 14 + d() * 70;
      const run = g.createLinearGradient(0, y, 0, y + l);
      run.addColorStop(0, `rgba(24, 20, 15, ${0.05 + d() * 0.2})`);
      run.addColorStop(1, 'rgba(24, 20, 15, 0)');
      g.fillStyle = run;
      g.fillRect(x, y, 1 + d() * 3, l);
    }
  });
  for (const [z, up] of [[3.75, 2.05], [4.35, 1.75], [3.0, 1.95]]) p.box({ color: '#e6e6e0', rough: 0.5 }, ...G(z, up), 24, 15, 2);
  p.box(INK.lamp, ...G(4.62, 1.35), 13, 13, 6);
  grime(p, gate, 15, 1.5);

  // The roof, from the middle to one side
  const roof = at(ROOF);
  p.box(INK.dark, roof.x + 0.9 * M, roof.y, 2.3 * M, 8);
  for (let k = 1; k < 6; k++) crease(p, roof.x + (k * roof.w) / 6, roof.y, 3, roof.h);
  p.over('day', (g) => {
    const d = dice(41);
    for (let k = 0; k < 90; k++) {
      g.fillStyle = `rgba(52, 44, 34, ${0.04 + d() * 0.12})`;
      g.fillRect(roof.x + d() * roof.w, roof.y + d() * roof.h, 6 + d() * 50, 4 + d() * 16);
    }
  });
}

/** A window: the sky in it, and somebody's seat behind it. */
function pane(p: Painter, points: readonly Pt[], m: number): void {
  const mid = points.reduce(([a, b], [x, y]) => [a + x / points.length, b + y / points.length], [0, 0]);
  p.shape(INK.black, points.map(([x, y]) => [mid[0] + (x - mid[0]) * (1 + 0.09 / (Math.abs(x - mid[0]) / m + 0.4)), mid[1] + (y - mid[1]) * (1 + 0.09 / (Math.abs(y - mid[1]) / m + 0.4))] as const));
  p.shape(INK.glass, points);
  p.over('day', (g) => {
    g.beginPath();
    points.forEach(([x, y]) => g.lineTo(x, y));
    g.clip();
    const [top, low] = [Math.min(...points.map((q) => q[1])), Math.max(...points.map((q) => q[1]))];
    const sky = g.createLinearGradient(0, top, 0, low);
    sky.addColorStop(0, '#46545e');
    sky.addColorStop(0.55, '#222b31');
    sky.addColorStop(1, '#11161a');
    g.fillStyle = sky;
    g.fillRect(mid[0] - 400, top, 800, low - top);
    g.fillStyle = 'rgba(200, 216, 226, 0.14)';
    for (const [k, w] of [[-0.35, 0.16], [0.1, 0.07]]) {
      g.beginPath();
      for (const [x, y] of [[k, 1], [k + w, 1], [k + w + 0.4, 0], [k + 0.4, 0]]) g.lineTo(mid[0] + x * m, top + y * (low - top));
      g.fill();
    }
  });
}

function cabs(p: Painter): void {
  // The flat cab from the side, its front left: 1.9 m long, 2.3 high
  {
    const m = 200;
    const [X, Y] = [(q: number): number => CAB_SIDE.x + q * m, (up: number): number => CAB_SIDE.y + (3.05 - up) * m];
    p.box(INK.red, CAB_SIDE.x, CAB_SIDE.y, CAB_SIDE.w, CAB_SIDE.h);
    pane(p, [[X(0.36), Y(1.92)], [X(0.4), Y(2.72)], [X(1.2), Y(2.74)], [X(1.2), Y(1.86)], [X(0.62), Y(1.86)]], m);
    p.box(INK.black, X(1.42), Y(2.6), 0.24 * m, 0.5 * m, 8);
    for (const x of [0.28, 1.3]) crease(p, X(x), Y(2.9), 3, 1.95 * m);
    crease(p, X(0.28), Y(0.98), 1.04 * m, 3);
    p.box(INK.black, X(1.08), Y(1.72), 0.15 * m, 0.05 * m, 3);
    p.box(INK.amber, X(0.1), Y(1.35), 0.09 * m, 0.09 * m, 3);
    for (const up of [1.55, 1.25]) p.box(INK.steel, X(1.4), Y(up), 0.05 * m, 0.24 * m, 3);
    grime(p, CAB_SIDE, 3, 1.1);
  }
  // From the front: 2.35 m wide, from 0.75 up to 3.05
  {
    const m = 200;
    const [X, Y] = [(q: number): number => CAB_FRONT.x + (q + 1.175) * m, (up: number): number => CAB_FRONT.y + (3.05 - up) * m];
    p.box(INK.red, CAB_FRONT.x, CAB_FRONT.y, CAB_FRONT.w, CAB_FRONT.h);
    for (const s of [-1, 1]) pane(p, [[X(s * 0.03), Y(1.84)], [X(s * 0.03), Y(2.76)], [X(s * 0.95), Y(2.74)], [X(s * 1.03), Y(1.84)]], m);
    p.box(INK.black, X(-0.98), Y(1.56), 1.96 * m, 0.72 * m, 14);
    for (let k = 0; k < 6; k++) p.box({ color: '#3a3f43', rough: 0.5, metal: 0.3 }, X(-0.52), Y(1.48 - k * 0.1), 1.04 * m, 0.035 * m, 3);
    p.box(INK.steel, X(-0.56), Y(1.52), 0.03 * m, 0.62 * m);
    p.box(INK.steel, X(0.53), Y(1.52), 0.03 * m, 0.62 * m);
    for (const s of [-1, 1]) {
      p.box(INK.steel, X(s * 0.77 - 0.16), Y(1.44), 0.32 * m, 0.42 * m, 8);
      for (const up of [1.32, 1.12]) p.disc(INK.lens, X(s * 0.77), Y(up), 0.085 * m);
      p.box(INK.amber, X(s * 1.03 - 0.05), Y(1.4), 0.1 * m, 0.16 * m, 4);
    }
    p.words({ color: '#f0e9d8', rough: 0.5 }, 'KEEP BACK 100 FEET', X(0), Y(1.7), 0.09 * m, 1.3 * m);
    grime(p, CAB_FRONT, 7, 0.8);
  }
  // The cab behind a hood, from the side: 2.4 m of it, from 0.9 up to 2.9
  {
    const m = 200;
    const [X, Y] = [(q: number): number => HOOD_SIDE.x + q * m, (up: number): number => HOOD_SIDE.y + (2.9 - up) * m];
    p.box(INK.red, HOOD_SIDE.x, HOOD_SIDE.y, HOOD_SIDE.w, HOOD_SIDE.h);
    pane(p, [[X(1.34), Y(1.96)], [X(1.62), Y(2.6)], [X(2.12), Y(2.62)], [X(2.12), Y(1.92)]], m);
    for (const x of [1.24, 2.2]) crease(p, X(x), Y(2.72), 3, 1.6 * m);
    p.box(INK.black, X(1.98), Y(1.8), 0.14 * m, 0.05 * m, 3);
    for (let k = 0; k < 4; k++) p.box(INK.black, X(0.72), Y(1.62 - k * 0.075), 0.34 * m, 0.03 * m, 3);
    grime(p, HOOD_SIDE, 13);
  }
  p.box(INK.red, HOOD_FRONT.x, HOOD_FRONT.y, HOOD_FRONT.w, HOOD_FRONT.h);
  p.box(INK.steel, HOOD_FRONT.x + 84, HOOD_FRONT.y + 12, 232, 140, 12);
  for (let k = 0; k < 9; k++) p.box(INK.black, HOOD_FRONT.x + 96 + k * 24, HOOD_FRONT.y + 22, 15, 120, 4);
  for (const x of [10, 324]) {
    p.box(INK.black, HOOD_FRONT.x + x, HOOD_FRONT.y + 46, 66, 74, 12);
    p.box(INK.lens, HOOD_FRONT.x + x + 7, HOOD_FRONT.y + 54, 52, 58, 10);
  }
  p.box(INK.red, HOOD_GLASS.x, HOOD_GLASS.y, HOOD_GLASS.w, HOOD_GLASS.h);
  for (const s of [0, 1]) pane(p, [[s * 196 + 16, 156], [s * 180 + 30, 16], [s * 180 + 190, 16], [s * 180 + 204, 156]].map(([x, y]) => [HOOD_GLASS.x + x, HOOD_GLASS.y + y] as const), 160);
}

/** Somebody at the wheel, in the vest they all wear, behind glass. `m` pixels are a meter, and `x`, `y` is his chin. */
function behindGlass(p: Painter, t: Tile, x: number, y: number, m: number, aside: boolean): void {
  p.box(INK.glass, t.x, t.y, t.w, t.h);
  p.over('day', (g) => {
    g.beginPath();
    g.rect(t.x, t.y, t.w, t.h);
    g.clip();
    const back = g.createLinearGradient(0, t.y, 0, t.y + t.h);
    back.addColorStop(0, '#3a464e');
    back.addColorStop(1, '#14191c');
    g.fillStyle = back;
    g.fillRect(t.x, t.y, t.w, t.h);
    g.translate(t.x + x, t.y + y);
    g.scale(m, m);
    // The seat
    g.fillStyle = '#1a1d20';
    g.beginPath();
    g.roundRect(aside ? 0.02 : -0.24, -0.16, aside ? 0.24 : 0.48, 1, 0.08);
    g.fill();
    // Shoulders, the vest, and its bands
    g.fillStyle = '#2c3440';
    g.beginPath();
    g.roundRect(aside ? -0.16 : -0.27, 0.05, aside ? 0.34 : 0.54, 0.9, 0.12);
    g.fill();
    g.fillStyle = '#b9cc2c';
    g.beginPath();
    g.roundRect(aside ? -0.13 : -0.2, 0.05, aside ? 0.28 : 0.4, 0.9, 0.08);
    g.fill();
    g.fillStyle = '#d8dcd6';
    for (const at of aside ? [-0.02] : [-0.13, 0.08]) g.fillRect(at, 0.06, 0.05, 0.9);
    // His head, and the cap
    g.fillStyle = '#a87c5e';
    g.fillRect(-0.05, -0.06, 0.1, 0.14);
    g.beginPath();
    g.ellipse(aside ? -0.02 : 0, -0.11, 0.095, 0.13, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7d1c20';
    g.beginPath();
    g.ellipse(aside ? 0 : 0, -0.17, 0.105, 0.09, 0, Math.PI, 0);
    g.fill();
    g.fillRect(aside ? -0.19 : -0.1, -0.185, aside ? 0.19 : 0.2, 0.026);
    // The wheel, and his arms on it
    g.strokeStyle = '#2c3440';
    g.lineWidth = 0.085;
    g.lineCap = 'round';
    g.beginPath();
    if (aside) {
      g.moveTo(-0.02, 0.2);
      g.lineTo(-0.2, 0.36);
      g.lineTo(-0.36, 0.26);
    } else {
      for (const s of [-1, 1]) {
        g.moveTo(s * 0.24, 0.16);
        g.lineTo(s * 0.3, 0.4);
        g.lineTo(s * 0.17, 0.34);
      }
    }
    g.stroke();
    g.strokeStyle = '#0d0f10';
    g.lineWidth = 0.03;
    g.beginPath();
    if (aside) {
      g.moveTo(-0.42, 0.44);
      g.lineTo(-0.34, 0.14);
    } else g.ellipse(0, 0.46, 0.24, 0.2, 0, Math.PI, 0);
    g.stroke();
  });
  // The sky in the glass lies over him
  p.over('day', (g) => {
    g.beginPath();
    g.rect(t.x, t.y, t.w, t.h);
    g.clip();
    g.fillStyle = 'rgba(38, 48, 55, 0.3)';
    g.fillRect(t.x, t.y, t.w, t.h);
    g.fillStyle = 'rgba(205, 220, 230, 0.16)';
    for (const [k, w] of [[0.1, 0.2], [0.42, 0.08]]) {
      g.beginPath();
      for (const [a, b] of [[k, 1], [k + w, 1], [k + w + 0.4, 0], [k + 0.4, 0]]) g.lineTo(t.x + a * t.w, t.y + b * t.h);
      g.fill();
    }
  });
}

/** Below the lip at the back: lamps, tape, and a word to whoever is behind. */
function rear(p: Painter): void {
  const { x, y, w, h } = REAR;
  p.box(INK.black, x, y, w, h);
  for (const s of [0, 1]) for (const [k, ink] of [INK.lamp, INK.lamp, INK.lens].entries()) p.disc(ink, x + (s ? w - 22 - k * 32 : 22 + k * 32), y + 26, 12);
  tape(p, x + 8, y + h - 22, w - 16, 12);
  p.words({ color: '#f2c230', rough: 0.5 }, 'THIS TRUCK STOPS OFTEN', x + w / 2, y + 30, 22, 212);
}

function wheel(p: Painter, t: Tile, back: boolean): void {
  const [x, y, r] = [t.x + t.w / 2, t.y + t.h / 2, t.w / 2];
  p.box(INK.rubber, t.x, t.y, t.w, t.h);
  p.disc({ color: '#212325', rough: 0.88 }, x, y, r * 0.9);
  p.disc(INK.rubber, x, y, r * 0.84);
  const rim: Ink = { color: '#c9c6bd', rough: 0.55 };
  p.disc(rim, x, y, r * 0.61);
  p.disc(back ? { color: '#77736b', rough: 0.7 } : { color: '#b0ada4', rough: 0.55 }, x, y, r * 0.53);
  for (let k = 0; k < 10; k++) {
    const a = (k * Math.PI) / 5;
    p.disc({ color: '#1b1a18', rough: 0.9 }, x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.05);
    p.disc({ color: '#6e4a33', rough: 0.7, metal: 0.3 }, x + Math.cos(a + 0.31) * r * 0.31, y + Math.sin(a + 0.31) * r * 0.31, r * 0.034);
  }
  p.disc(INK.red, x, y, r * 0.2);
  p.disc({ color: '#6b1a1c', rough: 0.6 }, x, y, r * 0.12);
}

function containers(p: Painter): void {
  for (const [t, seed] of [[BOX_SIDE, 51], [BOX_END, 57]] as const) {
    p.box(INK.rust, t.x, t.y, t.w, t.h);
    const d = dice(seed);
    p.over('day', (g) => {
      g.beginPath();
      g.rect(t.x, t.y, t.w, t.h);
      g.clip();
      // Soft spots of rust, and scratches along it from what was thrown in
      for (let k = 0; k < t.w / 3; k++) {
        const [x, y, r] = [t.x + d() * t.w, t.y + d() * t.h, 6 + d() * 34];
        const tone = d() < 0.55 ? '146, 90, 54' : '36, 24, 20';
        const spot = g.createRadialGradient(x, y, 0, x, y, r);
        spot.addColorStop(0, `rgba(${tone}, ${0.1 + d() * 0.22})`);
        spot.addColorStop(1, `rgba(${tone}, 0)`);
        g.fillStyle = spot;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let k = 0; k < t.w / 5; k++) {
        g.fillStyle = d() < 0.5 ? `rgba(190, 158, 124, ${0.08 + d() * 0.2})` : `rgba(30, 20, 16, ${0.1 + d() * 0.2})`;
        g.fillRect(t.x + d() * t.w, t.y + d() * t.h, 4 + d() * 40, 1 + d() * 1.4);
      }
    });
    crease(p, t.x, t.y + 26, t.w, 4);
    crease(p, t.x, t.y + t.h - 26, t.w, 4);
  }
  // Boards, plaster, bags, whatever a house gives when it is torn down
  p.box({ color: '#6d645a', rough: 0.95 }, RUBBLE.x, RUBBLE.y, RUBBLE.w, RUBBLE.h);
  const d = dice(77);
  const tones = ['#8d8174', '#a89c8c', '#57504a', '#c9c4b8', '#7b5b3e', '#3d3a38', '#9a7650', '#d8d6cf', '#4c5a66'];
  for (let k = 0; k < 420; k++) {
    p.over('day', (g) => {
      g.beginPath();
      g.rect(RUBBLE.x, RUBBLE.y, RUBBLE.w, RUBBLE.h);
      g.clip();
      g.translate(RUBBLE.x + d() * RUBBLE.w, RUBBLE.y + d() * RUBBLE.h);
      g.rotate(d() * Math.PI);
      const [w, h] = [6 + d() * 46, 3 + d() * 12];
      g.fillStyle = 'rgba(20, 16, 12, 0.35)';
      g.fillRect(-w / 2 + 2, -h / 2 + 3, w, h);
      g.fillStyle = tones[Math.floor(d() * tones.length)];
      g.fillRect(-w / 2, -h / 2, w, h);
    });
  }
}

export function paintTrucks(): { map: THREE.Texture; feel: THREE.Texture } {
  const p = new Painter(SIZE, isPhoneMode() ? 0.5 : 1, INK.dark);
  painted(p, INK.yellow, 0);
  painted(p, INK.white, STEP);
  cabs(p);
  rear(p);
  behindGlass(p, DRIVERS.flat[0], 100, 82, 190, false);
  behindGlass(p, DRIVERS.flat[1], 116, 78, 190, true);
  behindGlass(p, DRIVERS.hood[0], 88, 70, 150, false);
  behindGlass(p, DRIVERS.hood[1], 112, 72, 180, true);
  wheel(p, WHEELS[0], false);
  wheel(p, WHEELS[1], true);
  containers(p);
  for (const name of PLAIN) {
    if (name === 'paint') continue;
    const { x, y, w, h } = swatch(name);
    p.box(INK[name], x - 4, y - 4, w + 8, h + 8);
  }
  p.box({ color: '#1f5a3c', rough: 0.45 }, SLOGAN.x, SLOGAN.y, SLOGAN.w, SLOGAN.h, 10);
  p.words({ color: '#f4f1e6', rough: 0.45 }, 'KEEP REVERE CLEAN', SLOGAN.x + SLOGAN.w / 2, SLOGAN.y + 56, 62, SLOGAN.w - 40);
  p.words({ color: '#f2c230', rough: 0.45 }, 'WE START AT 7. SORRY ABOUT THAT.', SLOGAN.x + SLOGAN.w / 2, SLOGAN.y + 112, 30, SLOGAN.w - 60);
  const d = dice(311);
  for (let k = 0; k < NUMBERS; k++) {
    p.box(INK.red, NUMBER.x, NUMBER.y + k * NEXT, NUMBER.w, NUMBER.h);
    p.words({ color: '#f0ece2', rough: 0.45 }, String(101 + k * 10 + Math.floor(d() * 9)), NUMBER.x + NUMBER.w / 2, NUMBER.y + k * NEXT + NUMBER.h / 2 + 2, 42, NUMBER.w - 8);
  }
  return p.textures();
}
