import * as THREE from 'three';
import { isPhoneMode } from './phoneMode';

/**
 * The picture the city bus is drawn from (trafficBus.ts has its shape): both sides, the front and the back laid out flat,
 * the wheels, the signs, and a row of plain colors. It is painted three times: what color everything is, how it shines, and
 * what is lit at night.
 */

/** Pixels across, both ways, and how many of them a meter of the sides, and of the front and the back, gets. */
export const SIZE = 2048;
const SIDE = 160;
const END = 190;

/** How far the painted sides go, from the front of the bus (m), and from the road up. */
export const LONG = 12.2;
export const LOW = 0.26;
export const HIGH = 3.06;
const UP = (HIGH - LOW) * SIDE;
const TALL = (HIGH - LOW) * END;

export interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
}
const tile = (x: number, y: number, w: number, h: number): Tile => ({ x, y, w, h });
export const RIGHT = tile(0, 0, LONG * SIDE, UP);
export const LEFT = tile(0, UP + 4, LONG * SIDE, UP);
export const FRONT = tile(0, 2 * UP + 8, 640, TALL);
export const BACK = tile(648, 2 * UP + 8, 640, TALL);
export const WHEELS = [tile(1296, 2 * UP + 8, 256, 256), tile(1560, 2 * UP + 8, 256, 256)] as const;

/** Signs that are different from bus to bus: each has one of these for every line, STEP pixels apart. */
export const LINES = [
  { line: '116', to: 'WONDERLAND', number: '1852' },
  { line: '110', to: 'WONDERLAND', number: '1907' },
  { line: '441', to: 'WONDERLAND', number: '3218' },
  { line: '455', to: 'WONDERLAND', number: '3164' },
] as const;
export const STEP = 80;
const SIGNS = 2 * UP + 8 + TALL + 8;
export const SIGN = { front: tile(0, SIGNS, 460, 74), side: tile(470, SIGNS, 210, 60), back: tile(690, SIGNS, 130, 66), white: tile(830, SIGNS, 100, 44), yellow: tile(940, SIGNS, 100, 44) } as const;

/** What the bus is made of: its color, how rough and how metallic it is, and how it shines at night. */
interface Ink {
  color: string;
  rough: number;
  metal?: number;
  light?: string;
}
const INK = {
  white: { color: '#eceeec', rough: 0.34 },
  yellow: { color: '#f7b51d', rough: 0.34 },
  blue: { color: '#2f8fd0', rough: 0.34 },
  skirt: { color: '#c4c8c8', rough: 0.42, metal: 0.25 },
  black: { color: '#111417', rough: 0.4 },
  gasket: { color: '#07090a', rough: 0.8 },
  seam: { color: '#a9afb0', rough: 0.5 },
  glass: { color: '#1a2126', rough: 0.07, metal: 0.45 },
  plastic: { color: '#1b1e21', rough: 0.72 },
  steel: { color: '#aeb3b6', rough: 0.35, metal: 0.8 },
  rubber: { color: '#17181a', rough: 0.9 },
  dark: { color: '#2a2e31', rough: 0.75 },
  amber: { color: '#e8820c', rough: 0.25, light: '#ff8a10' },
  red: { color: '#a3121a', rough: 0.25, light: '#7a0a10' },
  lens: { color: '#e4eaee', rough: 0.12, metal: 0.3 },
} satisfies Record<string, Ink>;

/** One square of each plain color, for the parts that need no more. */
export const PLAIN = ['white', 'black', 'plastic', 'steel', 'rubber', 'dark', 'amber', 'red', 'lens', 'yellow', 'gasket'] as const;
export type Plain = (typeof PLAIN)[number];
export const swatch = (name: Plain): Tile => tile(1296 + PLAIN.indexOf(name) * 48, 2 * UP + 8 + 272, 40, 40);

type Pt = readonly [number, number];

/** Paints all three pictures at once. */
class Painter {
  private readonly color: CanvasRenderingContext2D;
  private readonly feel: CanvasRenderingContext2D;
  private readonly light: CanvasRenderingContext2D;

  constructor(scale: number) {
    const canvas = (s: number): CanvasRenderingContext2D => {
      const el = document.createElement('canvas');
      el.width = el.height = SIZE * s;
      const g = el.getContext('2d')!;
      g.scale(s, s);
      return g;
    };
    this.color = canvas(scale);
    this.feel = canvas(scale / 2);
    this.light = canvas(scale / 2);
    this.box(INK.white, 0, 0, SIZE, SIZE);
  }

  private each(ink: Ink, draw: (g: CanvasRenderingContext2D) => void): void {
    this.color.fillStyle = ink.color;
    this.feel.fillStyle = `rgb(0, ${Math.round(ink.rough * 255)}, ${Math.round((ink.metal ?? 0) * 255)})`;
    this.light.fillStyle = ink.light ?? '#000';
    for (const g of [this.color, this.feel, this.light]) draw(g);
  }

  public box(ink: Ink, x: number, y: number, w: number, h: number, r = 0): void {
    this.each(ink, (g) => {
      g.beginPath();
      g.roundRect(x, y, w, h, r);
      g.fill();
    });
  }

  public shape(ink: Ink, points: readonly Pt[]): void {
    this.each(ink, (g) => {
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fill();
    });
  }

  public disc(ink: Ink, x: number, y: number, r: number): void {
    this.each(ink, (g) => {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    });
  }

  public words(ink: Ink, text: string, x: number, y: number, size: number, most: number, font = 'Arial, sans-serif', align: CanvasTextAlign = 'center'): void {
    this.each(ink, (g) => {
      g.font = `bold ${size}px ${font}`;
      g.textAlign = align;
      g.textBaseline = 'middle';
      g.fillText(text, x, y, most);
    });
  }

  /** Only what can be seen by day, or by night: shades, and what is behind the glass. */
  public over(where: 'day' | 'night', draw: (g: CanvasRenderingContext2D) => void): void {
    const g = where === 'day' ? this.color : this.light;
    g.save();
    draw(g);
    g.restore();
  }

  public textures(): { map: THREE.Texture; feel: THREE.Texture; light: THREE.Texture } {
    const [map, feel, light] = [this.color, this.feel, this.light].map((g) => {
      const t = new THREE.CanvasTexture(g.canvas);
      t.anisotropy = 8;
      return t;
    });
    map.colorSpace = light.colorSpace = THREE.SRGBColorSpace;
    return { map, feel, light };
  }
}

/** Always the same numbers, so that every phone paints the same bus. */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Glass, in a frame: the sky in it, and behind it seats, poles and whoever rides along. By night the lamps are on in there. */
function pane(p: Painter, x: number, y: number, w: number, h: number, { m, seats = true, seed = 1, r = 7, lit = 1 }: { m: number; seats?: boolean; seed?: number; r?: number; lit?: number }): void {
  p.box(INK.gasket, x - 3, y - 3, w + 6, h + 6, r + 2);
  p.box(INK.glass, x, y, w, h, r);
  for (const time of ['day', 'night'] as const) {
    p.over(time, (g) => {
      const night = time === 'night';
      g.beginPath();
      g.roundRect(x, y, w, h, r);
      g.clip();
      const shade = g.createLinearGradient(x, y, x, y + h);
      const steps = night ? (['#fff3d6', '#d9c394', '#6f6045'] as const) : (['#3a4750', '#1f282e', '#12171b'] as const);
      steps.forEach((c, i) => shade.addColorStop(i / 2, c));
      g.globalAlpha = night ? lit : 1;
      g.fillStyle = shade;
      g.fillRect(x, y, w, h);
      if (seats) {
        const roll = dice(seed * 7919 + 17);
        const every = 0.78 * m;
        // Tinted glass takes most of the color out of what is behind it
        g.globalAlpha = night ? lit : 0.5;
        for (let at = x + roll() * 0.3 * m; at < x + w; at += every) {
          // A seat, and now and then somebody on it
          g.fillStyle = night ? '#2c4a86' : '#26394f';
          g.beginPath();
          g.roundRect(at, y + h - 0.32 * m, 0.4 * m, 0.5 * m, 0.08 * m);
          g.fill();
          if (roll() < 0.45) {
            const tone = ['#4b4540', '#3a4249', '#5a5048', '#33373c'][Math.floor(roll() * 4)];
            g.fillStyle = night ? '#1b1712' : tone;
            g.beginPath();
            g.arc(at + 0.2 * m, y + h - 0.56 * m, 0.1 * m, 0, Math.PI * 2);
            g.fill();
            g.beginPath();
            g.roundRect(at - 0.02 * m, y + h - 0.45 * m, 0.44 * m, 0.6 * m, 0.14 * m);
            g.fill();
          }
        }
        g.fillStyle = night ? '#c8982a' : 'rgba(190, 158, 74, 0.6)';
        for (let at = x + 0.35 * m; at < x + w; at += 1.15 * m) g.fillRect(at, y, 0.03 * m, h);
        g.fillRect(x, y + 0.14 * m, w, 0.025 * m);
      }
      if (night) return;
      // The sky, in a slanted streak
      g.globalAlpha = 0.13;
      g.fillStyle = '#cfe3f2';
      const lean = h * 0.45;
      const from = x + ((seed * 0.37) % 1) * w;
      for (const [at, wide] of [[0, w * 0.16], [w * 0.22, w * 0.05]]) {
        g.beginPath();
        g.moveTo(from + at + lean, y);
        g.lineTo(from + at + lean + wide, y);
        g.lineTo(from + at + wide - lean, y + h);
        g.lineTo(from + at - lean, y + h);
        g.fill();
      }
    });
  }
}

/** Dirt from the road: more of it the lower down. */
function grime(p: Painter, { x, y, w, h }: Tile, m: number, seed: number): void {
  p.over('day', (g) => {
    const low = g.createLinearGradient(0, y + h, 0, y + h - 0.75 * m);
    low.addColorStop(0, 'rgba(92, 84, 72, 0.42)');
    low.addColorStop(1, 'rgba(92, 84, 72, 0)');
    g.fillStyle = low;
    g.fillRect(x, y + h - 0.75 * m, w, 0.75 * m);
    const roll = dice(seed);
    for (let i = 0; i < 90; i++) {
      const [at, top, long] = [x + roll() * w, y + roll() * h * 0.7, (0.1 + roll() * 0.5) * m];
      g.fillStyle = `rgba(70, 66, 58, ${0.02 + roll() * 0.035})`;
      g.fillRect(at, top, 1 + roll() * 3, long);
    }
  });
}

/** The letter in its circle that every bus, train and station of the T has. */
function mark(p: Painter, x: number, y: number, r: number): void {
  p.disc(INK.black, x, y, r);
  p.disc(INK.white, x, y, r * 0.86);
  p.box(INK.black, x - r * 0.58, y - r * 0.5, r * 1.16, r * 0.32);
  p.box(INK.black, x - r * 0.17, y - r * 0.5, r * 0.34, r * 1.12);
}

/** What is advertised on the sides: things to do in this very game. */
function poster(p: Painter, x: number, y: number, w: number, h: number, big: string, small: string, color: string, ink: string): void {
  p.box({ color, rough: 0.5 }, x, y, w, h, 2);
  p.words({ color: ink, rough: 0.5 }, big, x + w * 0.04, y + h * 0.38, h * 0.52, w * 0.92, "'Barlow Condensed', 'Arial Narrow', Arial, sans-serif", 'left');
  p.words({ color: '#ffffff', rough: 0.5 }, small, x + w * 0.04, y + h * 0.78, h * 0.24, w * 0.92, "'Barlow Condensed', 'Arial Narrow', Arial, sans-serif", 'left');
}

/** One side of it. All places are in meters: from the front of the bus, and from the road up. */
function side(p: Painter, t: Tile, right: boolean): void {
  const m = SIDE;
  const X = (from: number, to = from): number => t.x + (right ? t.w - to * m : from * m);
  const Y = (up: number): number => t.y + (HIGH - up) * m;
  const box = (ink: Ink, a: number, b: number, low: number, high: number, r = 0): void => p.box(ink, X(a, b), Y(high), (b - a) * m, (high - low) * m, r);
  const shape = (ink: Ink, points: readonly Pt[]): void => p.shape(ink, points.map(([a, up]) => [X(a), Y(up)] as const));

  // The stripes
  box(INK.blue, 0, LONG, 1.19, 1.235);
  box(INK.yellow, 0, LONG, 0.83, 1.19);
  box(INK.black, 0, LONG, 0.73, 0.83);
  box(INK.skirt, 0, LONG, LOW, 0.73);
  // Where its panels meet
  for (const at of [1.6, 2.98, 4.35, 5.7, 6.88, 7.97, 10.2, 11.45]) box(INK.seam, at, at + 0.012, LOW, 0.73);
  box(INK.seam, 0, LONG, 2.6, 2.612);
  for (const at of [3.1, 6.6, 9.9]) box(INK.seam, at, at + 0.012, 2.61, HIGH);

  // One dark band with all the windows, cut off at a slant over the engine
  const rear = 11.42;
  shape(INK.black, [[1.6, 2.49], [rear - 0.06, 2.49], [rear, 2.43], [rear, 2.02], [10.86, 1.26], [1.6, 1.26]]);
  const windows: Pt[] = right ? [[1.72, 2.94], [3.06, 4.64], [4.76, 6.34]] : [[1.72, 3.26], [3.38, 4.92], [5.04, 6.58], [6.7, 7.98]];
  windows.push([8.1, 9.66]);
  windows.forEach(([a, b], i) => {
    pane(p, X(a, b), Y(2.42), (b - a) * m, 1.09 * m, { m, seed: i + (right ? 3 : 11), r: 9 });
    // The upper part tilts open
    box(INK.gasket, a, b, 2.1, 2.125);
  });
  // The last one follows the slant
  pane(p, X(9.78, 11.3), Y(2.42), 1.52 * m, 1.09 * m, { m, seed: right ? 8 : 17, r: 9 });
  box(INK.gasket, 9.78, 11.3, 2.1, 2.125);
  shape(INK.black, [[11.32, 2.0], [11.34, 1.26], [10.79, 1.26]]);
  shape(INK.white, [[rear + 0.02, 2.02], [rear + 0.02, 1.25], [10.86, 1.25]]);

  if (right) {
    // The door in front, white around tall glass, and the one behind the middle
    box(INK.black, 0.46, 1.58, 0.34, 2.5, 5);
    for (const [k, a] of [0.49, 1.035].entries()) {
      box(INK.white, a, a + 0.515, 0.37, 2.46, 4);
      pane(p, X(a + 0.075, a + 0.44), Y(2.36), 0.365 * m, 1.8 * m, { m, seats: false, seed: 21 + k, r: 5 });
      p.over('day', (g) => {
        g.strokeStyle = 'rgba(214, 170, 40, 0.75)';
        g.lineWidth = 0.035 * m;
        g.beginPath();
        g.moveTo(X(a + (k ? 0.4 : 0.12)), Y(1.55));
        g.lineTo(X(a + (k ? 0.14 : 0.38)), Y(0.85));
        g.stroke();
      });
    }
    box(INK.black, 6.92, 7.95, 0.34, 2.46, 4);
    for (const [k, a] of [6.96, 7.45].entries()) {
      // Its lower half has the stripes of the bus on it
      for (const [ink, low, high] of [[INK.skirt, 0.38, 0.73], [INK.black, 0.73, 0.83], [INK.yellow, 0.83, 1.19], [INK.blue, 1.19, 1.225]] as const) box(ink, a, a + 0.46, low, high);
      pane(p, X(a + 0.05, a + 0.41), Y(2.38), 0.36 * m, 1.08 * m, { m, seats: false, seed: 25 + k, r: 5 });
    }
    // Where the ramp is, and a lamp over the door
    box({ color: '#1f62b5', rough: 0.4 }, 0.28, 0.42, 1.3, 1.44, 3);
    p.words(INK.white, '♿', X(0.35), Y(1.365), 0.12 * m, 0.13 * m);
  } else {
    // The driver's own window
    box(INK.black, 0.42, 1.56, 1.24, 2.5, 8);
    pane(p, X(0.52, 1.46), Y(2.42), 0.94 * m, 1.1 * m, { m, seats: false, seed: 31, r: 9 });
    box(INK.gasket, 0.985, 1.005, 1.32, 2.42);
    box(INK.dark, 8.7, 9, 0.88, 1.14, 3);
  }
  // Air for the engine
  for (let k = 0; k < 9; k++) box(INK.dark, 11.62, 11.94, 1.62 + k * 0.088, 1.668 + k * 0.088, 2);
  box(INK.seam, 11.5, 11.512, 0.73, 2.6);
  // What is on it: the mark, a poster, small lamps
  mark(p, X(3.02), Y(1.01), 0.135 * m);
  if (right) poster(p, X(3.3, 6.7), Y(1.225), 3.4 * m, 0.72 * m, 'NEED A LIFT? MIDNIGHT RIDE', 'Any corner of Revere, any hour. It is on your phone.', '#17264f', '#ffd23f');
  else poster(p, X(3.3, 8.2), Y(1.225), 4.9 * m, 0.72 * m, 'KING OF THE COURTS', 'Hill Park to Garfield. Beat them one by one. Next game is yours.', '#a4371f', '#ffe08a');
  for (const at of [4.9, 11.7]) box(INK.amber, at, at + 0.09, 2.68, 2.72, 2);
  for (const at of right ? [2.86, 8.12] : [1.45, 8.36]) box(INK.amber, at, at + 0.1, 0.62, 0.66, 2);
  grime(p, t, m, right ? 5 : 9);
}

/** The front as somebody sees it who stands before it, or the back. Meters from its middle, around the corners too, and up. */
function end(p: Painter, t: Tile, wide: number, front: boolean): void {
  const m = t.w / wide;
  const v = t.h / (HIGH - LOW);
  const X = (q: number): number => t.x + (q + wide / 2) * m;
  const Y = (up: number): number => t.y + (HIGH - up) * v;
  const box = (ink: Ink, a: number, b: number, low: number, high: number, r = 0): void => p.box(ink, X(a), Y(high), (b - a) * m, (high - low) * v, r);
  const shape = (ink: Ink, points: readonly Pt[]): void => p.shape(ink, points.map(([q, up]) => [X(q), Y(up)] as const));
  const h = wide / 2;

  if (front) {
    // The stripes come around the corners and dip toward the middle
    const dip = (q: number): number => 1.19 - 0.15 * Math.cos((Math.min(1, Math.abs(q) / 1.3) * Math.PI) / 2) ** 0.7;
    const across = Array.from({ length: 41 }, (_, i) => -h + (i / 40) * wide);
    shape(INK.blue, [...across.map((q): Pt => [q, dip(q) + 0.045]), [h, LOW], [-h, LOW]]);
    shape(INK.yellow, [...across.map((q): Pt => [q, dip(q)]), [h, LOW], [-h, LOW]]);
    box(INK.black, -h, h, 0.74, 0.82);
    box(INK.white, -1.25, 1.25, 0.66, 0.74);
    box(INK.skirt, -h, -1.25, LOW, 0.74);
    box(INK.skirt, 1.25, h, LOW, 0.74);
    box(INK.plastic, -1.25, 1.25, LOW, 0.66);
    // One dark mask with the sign and the windshield in it
    box(INK.black, -1.3, 1.3, 1.29, 2.9, 0.17 * m);
    pane(p, X(-1.18), Y(2.83), 2.36 * m, 0.4 * v, { m, seats: false, seed: 41, r: 14, lit: 0.12 });
    pane(p, X(-1.23), Y(2.4), 1.215 * m, 1.05 * v, { m, seats: false, seed: 43, r: 12, lit: 0.55 });
    pane(p, X(0.015), Y(2.4), 1.215 * m, 1.05 * v, { m, seats: false, seed: 47, r: 12, lit: 0.55 });
    for (const time of ['day', 'night'] as const) {
      p.over(time, (g) => {
        // The driver at the wheel, the dashboard, and the rails by the door
        const night = time === 'night';
        g.fillStyle = night ? '#0d0b08' : '#0c1013';
        g.fillRect(X(-1.2), Y(1.52), 2.4 * m, 0.15 * v);
        g.beginPath();
        g.roundRect(X(0.3), Y(1.72), 0.66 * m, 0.3 * v, 0.12 * m);
        g.fill();
        g.fillStyle = night ? '#2a2f3a' : '#35506b';
        g.beginPath();
        g.roundRect(X(0.38), Y(1.92), 0.48 * m, 0.45 * v, 0.14 * m);
        g.fill();
        g.fillStyle = night ? '#3a2c20' : '#7b5a43';
        g.beginPath();
        g.ellipse(X(0.62), Y(2.03), 0.085 * m, 0.11 * v, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = night ? '#14161a' : '#1d2329';
        g.fillRect(X(0.52), Y(2.16), 0.2 * m, 0.07 * v);
        g.strokeStyle = night ? '#1a1712' : '#0a0d0f';
        g.lineWidth = 0.035 * m;
        g.beginPath();
        g.ellipse(X(0.62), Y(1.62), 0.22 * m, 0.1 * v, 0, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = night ? '#d8a62c' : '#c79a2a';
        g.lineWidth = 0.03 * m;
        g.beginPath();
        g.moveTo(X(-1.02), Y(1.4));
        g.lineTo(X(-1.02), Y(1.68));
        g.lineTo(X(-0.4), Y(1.72));
        g.lineTo(X(-0.4), Y(1.4));
        g.stroke();
      });
    }
    // Headlights, slanted along the stripes
    for (const s of [-1, 1]) {
      shape(INK.gasket, [[s * 0.66, 0.83], [s * 0.72, 0.99], [s * 1.36, 1.12], [s * 1.42, 0.98], [s * 1.36, 0.84]]);
      shape({ ...INK.lens, light: '#fff6e0' }, [[s * 0.7, 0.85], [s * 0.75, 0.97], [s * 1.33, 1.09], [s * 1.38, 0.98], [s * 1.33, 0.86]]);
      for (const [q, r] of [[0.9, 0.05], [1.05, 0.06], [1.22, 0.065]]) {
        p.disc({ color: '#c3ccd3', rough: 0.15, metal: 0.6 }, X(s * q), Y(0.955), r * m);
        p.disc({ color: '#f6fafc', rough: 0.08, metal: 0.2, light: '#ffffff' }, X(s * q), Y(0.955), r * 0.62 * m);
      }
      box(INK.amber, s < 0 ? -1.2 : 1.08, s < 0 ? -1.08 : 1.2, 0.68, 0.715, 2);
    }
    mark(p, X(0), Y(0.93), 0.115 * m);
    // Its license plate
    box({ color: '#f4f4f2', rough: 0.5 }, -0.6, -0.26, 0.85, 1.02, 3);
    p.words({ color: '#b3202a', rough: 0.5 }, 'BUS 02151', X(-0.43), Y(0.935), 0.085 * m, 0.3 * m);
    // Two panels meet over the mask
    box(INK.dark, -0.95, -0.3, 2.965, 2.985, 2);
    box(INK.dark, 0.3, 0.95, 2.965, 2.985, 2);
  } else {
    box(INK.blue, -h, h, 1.19, 1.235);
    box(INK.yellow, -h, h, 0.83, 1.19);
    box(INK.black, -h, h, 0.73, 0.83);
    box(INK.plastic, -h, h, LOW, 0.73);
    // The engine is behind this door, and breathes through the slots above it
    for (const q of [-0.93, 0.92]) box(INK.seam, q, q + 0.012, 0.75, 2.2);
    box(INK.seam, -0.93, 0.93, 2.19, 2.205);
    for (let k = 0; k < 4; k++) for (const s of [-1, 0, 1]) box(INK.dark, s * 0.52 - 0.23, s * 0.52 + 0.23, 2.27 + k * 0.066, 2.312 + k * 0.066, 3);
    box(INK.black, 0.12, 0.86, 2.6, 2.95, 0.05 * m);
    for (const q of [-0.2, 0, 0.2]) box(INK.red, q - 0.06, q + 0.06, 2.985, 3.02, 2);
    box(INK.red, -0.22, 0.22, 1.56, 1.6, 2);
    // Vents beside it, and the columns the lamps sit in
    for (const s of [-1, 1]) {
      box(INK.dark, s * 1.2 - 0.05, s * 1.2 + 0.05, 1.72, 2.25, 4);
      box(INK.white, s * 1.16 - 0.13, s * 1.16 + 0.13, 0.84, 1.62, 0.05 * m);
    }
    box({ color: '#f4f4f2', rough: 0.5 }, -0.17, 0.17, 0.93, 1.1, 3);
    p.words({ color: '#b3202a', rough: 0.5 }, 'BUS 02151', X(0), Y(1.015), 0.085 * m, 0.3 * m);
    p.words({ color: '#23282c', rough: 0.5 }, 'STOPS OFTEN. SO DOES THE TRAFFIC.', X(0), Y(1.42), 0.075 * m, 1.5 * m);
  }
  grime(p, t, v, front ? 13 : 15);
}

/** A wheel from the outside: tire, rim with ten holes, hub. */
function wheel(p: Painter, t: Tile, rear: boolean): void {
  const [x, y, r] = [t.x + t.w / 2, t.y + t.h / 2, t.w / 2];
  p.box(INK.rubber, t.x, t.y, t.w, t.h);
  p.disc({ color: '#202224', rough: 0.85 }, x, y, r * 0.9);
  p.disc(INK.rubber, x, y, r * 0.84);
  p.disc(rear ? { color: '#6d7276', rough: 0.5, metal: 0.5 } : INK.steel, x, y, r * 0.61);
  p.disc(rear ? { color: '#4d5256', rough: 0.55, metal: 0.5 } : { color: '#9a9fa3', rough: 0.4, metal: 0.7 }, x, y, r * 0.54);
  for (let k = 0; k < 10; k++) {
    const a = (k * Math.PI) / 5;
    p.disc({ color: '#141618', rough: 0.9 }, x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.058);
    p.disc({ color: '#3f6a4c', rough: 0.45, metal: 0.4 }, x + Math.cos(a + 0.31) * r * 0.31, y + Math.sin(a + 0.31) * r * 0.31, r * 0.034);
  }
  p.disc({ color: rear ? '#5d6266' : '#c4c8cb', rough: 0.35, metal: 0.7 }, x, y, r * 0.2);
  p.disc({ color: rear ? '#3c4043' : '#8d9296', rough: 0.4, metal: 0.7 }, x, y, r * 0.12);
}

/** All signs, for every line: orange dots on black, which also shine by day. */
function signs(p: Painter): void {
  const dots = (t: Tile, row: number, text: string, size: number): void => {
    const y = t.y + row * STEP;
    p.box({ color: '#0b0c0d', rough: 0.25 }, t.x, y, t.w, t.h);
    p.words({ color: '#ffa21f', rough: 0.4, light: '#ff9d1e' }, text, t.x + t.w / 2, y + t.h / 2 + 2, size, t.w - 14, "'Courier New', monospace");
    // Gaps between the lamps
    for (const time of ['day', 'night'] as const) {
      p.over(time, (g) => {
        g.fillStyle = 'rgba(8, 8, 9, 0.55)';
        for (let k = 0; k < t.w; k += 5) g.fillRect(t.x + k, y, 1.4, t.h);
        for (let k = 0; k < t.h; k += 5) g.fillRect(t.x, y + k, t.w, 1.4);
      });
    }
  };
  LINES.forEach(({ line, to, number }, row) => {
    dots(SIGN.front, row, `${line} ${to}`, 62);
    dots(SIGN.side, row, `${line} ${to}`, 34);
    dots(SIGN.back, row, line, 58);
    for (const [t, ink] of [[SIGN.white, INK.white], [SIGN.yellow, INK.yellow]] as const) {
      p.box(ink, t.x, t.y + row * STEP, t.w, t.h);
      p.words({ color: '#15181a', rough: 0.45 }, number, t.x + t.w / 2, t.y + row * STEP + t.h / 2 + 2, 44, t.w - 6);
    }
  });
}

/** Paints the bus. `around` is how far it is around the front and around the back (m). */
export function paintBus(around: { front: number; back: number }): { map: THREE.Texture; feel: THREE.Texture; light: THREE.Texture } {
  const p = new Painter(isPhoneMode() ? 0.5 : 1);
  side(p, RIGHT, true);
  side(p, LEFT, false);
  end(p, FRONT, around.front, true);
  end(p, BACK, around.back, false);
  wheel(p, WHEELS[0], false);
  wheel(p, WHEELS[1], true);
  for (const name of PLAIN) {
    const { x, y, w, h } = swatch(name);
    p.box(INK[name], x - 4, y - 4, w + 8, h + 8);
  }
  signs(p);
  return p.textures();
}
