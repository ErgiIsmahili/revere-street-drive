import type { GunId } from '../data/guns';
import { h } from './dom';

/**
 * What the guns look like: made up, of no brand. Each is a stack of flat pieces cut out along their outline, seen from the right with
 * the muzzle to the right, from which gunModel.ts makes the model in the hand and in the Armory, and gunPicture() a small drawing.
 *
 * All in centimeters from the middle of the fist that holds it: [along the barrel, up].
 */

export type Stuff = 'steel' | 'black' | 'rubber' | 'wood' | 'sand' | 'glass';
type Corner = readonly [number, number];

export interface Piece {
  of: Stuff;
  at: readonly Corner[];
  /** From its left to its right side. */
  wide: number;
  /** Something that sticks out to the right (or with a minus to the left), by its middle. */
  aside?: number;
  /** What moves: back with every shot, back and forth by hand after one, or out while it is being loaded. */
  moves?: 'slide' | 'pump' | 'mag';
}

/** Something round along the barrel. */
export interface Tube {
  of: Stuff;
  from: number;
  to: number;
  up: number;
  thick: number;
  moves?: Piece['moves'];
}

export interface GunShape {
  pieces: readonly Piece[];
  tubes: readonly Tube[];
  muzzle: Corner;
  /** Where empty cases fly out. */
  port: Corner;
  /** Where the left hand holds it: from below, or like the handle when that is what is there. */
  fore: Corner;
  upright?: boolean;
  /** Where the left hand has the magazine, or puts in shells, and what it pulls afterwards. */
  well: Corner;
  bolt: Corner;
  /** From the handle to the end of the stock. */
  stock: number;
  /** How far the slide and the pump go back. */
  travel: { slide: number; pump: number };
}

const box = (from: number, to: number, low: number, high: number): Corner[] => [
  [from, low],
  [to, low],
  [to, high],
  [from, high],
];
/** The handle that every one of them has, so that one hand fits all. */
const HANDLE: readonly Corner[] = [[-3.6, 4.2], [3, 4.2], [2.3, 2.2], [1.4, -1.4], [0.3, -7.3], [-4.6, -7.3], [-4.9, -6.4], [-3.7, -1.4], [-3.3, 1.4], [-4.2, 3]]; // prettier-ignore
const GUARD: readonly Corner[] = [[2.2, 0.5], [6.6, 0.5], [7.8, 1.5], [8, 3.9], [7.3, 3.9], [7.1, 1.8], [6.3, 1.1], [2.2, 1.1]]; // prettier-ignore
const TRIGGER: readonly Corner[] = [[4, 3.9], [4.9, 3.9], [4.5, 2.5], [4.9, 1.4], [4.3, 1.4], [3.8, 2.5]]; // prettier-ignore
const handle = (of: Stuff, wide = 2.9): Piece[] => [
  { of, at: HANDLE, wide },
  { of: 'black', at: GUARD, wide: 1 },
  { of: 'steel', at: TRIGGER, wide: 0.6 },
];

export const GUN_SHAPES: Readonly<Record<GunId, GunShape>> = {
  pistol: {
    pieces: [
      ...handle('rubber'),
      { of: 'black', at: [[-3.5, 3.4], [13.4, 3.4], [13.4, 5.1], [-3.5, 5.1], [-4.6, 4.7], [-4.4, 4.1]], wide: 2.5 },
      { of: 'steel', at: [[-3.6, 4.9], [15.4, 4.9], [15.4, 7], [14.6, 7.8], [-3, 7.8], [-3.6, 7.3]], wide: 2.7, moves: 'slide' },
      // The grooves at the back, the port, and the sights
      ...[-2.7, -1.9, -1.1, -0.3].map((x): Piece => ({ of: 'black', at: box(x, x + 0.35, 5.3, 7.3), wide: 2.84, moves: 'slide' })),
      { of: 'black', at: box(4.6, 8.2, 6.1, 7.85), wide: 1.5, aside: 0.68, moves: 'slide' },
      { of: 'black', at: [[-2.7, 7.7], [-1.6, 7.7], [-1.6, 8.5], [-2.4, 8.5]], wide: 1.5, moves: 'slide' },
      { of: 'steel', at: [[13.4, 7.7], [14.3, 7.7], [13.8, 8.4], [13.4, 8.4]], wide: 0.4, moves: 'slide' },
      { of: 'black', at: [[-4.8, -7.9], [0.5, -7.9], [0.4, -7.2], [-4.7, -7.2]], wide: 2.7, moves: 'mag' },
    ],
    tubes: [{ of: 'steel', from: 13, to: 15.8, up: 6.5, thick: 1.5 }],
    muzzle: [17, 6.5],
    port: [6.4, 7],
    fore: [0, 0],
    well: [-2, -7],
    bolt: [0, 7.8],
    stock: 0,
    travel: { slide: 4.2, pump: 0 },
  },

  smg: {
    pieces: [
      ...handle('rubber'),
      // The body, with the shaft for the magazine in front of the trigger
      { of: 'black', at: [[-7.5, 3.6], [8.6, 3.6], [8.8, 1.2], [13.4, 1.2], [13.8, 3.6], [23, 3.6], [23, 8.4], [-7.5, 8.4]], wide: 3.8 },
      { of: 'steel', at: [[-7.5, 8.2], [22, 8.2], [22, 9.1], [-6.9, 9.1]], wide: 2.2 },
      { of: 'black', at: box(3, 8.4, 5.4, 7.6), wide: 0.5, aside: 1.8 },
      { of: 'steel', at: box(13, 15.2, 6.6, 7.4), wide: 1.8, aside: -2.6, moves: 'slide' },
      // A short grip under the barrel, and the sights
      { of: 'rubber', at: [[16.4, 3.8], [21.2, 3.8], [20.6, 1.8], [20.2, -3.6], [17.2, -3.6], [17, 1.8]], wide: 2.8 },
      { of: 'black', at: [[-5.2, 9], [-3, 9], [-3.2, 11], [-5, 11]], wide: 1.8 },
      { of: 'black', at: [[19, 9], [21, 9], [20.6, 11], [19.6, 11]], wide: 1.4 },
      // The stock: two rods and a plate for the shoulder
      { of: 'steel', at: box(-23.6, -7.4, 6.6, 7.4), wide: 2.6 },
      { of: 'steel', at: [[-23.6, 1.4], [-22.8, 1.4], [-7.4, 4.5], [-7.4, 5.3], [-23.6, 2.3]], wide: 1 },
      { of: 'rubber', at: [[-25, -1.6], [-23.4, -1.2], [-23.2, 8.2], [-25, 8.2]], wide: 3.2 },
      { of: 'steel', at: [[9.4, 3], [12.8, 3], [14.2, -14], [10.8, -14.4]], wide: 2, moves: 'mag' },
    ],
    tubes: [
      { of: 'steel', from: 22.6, to: 31, up: 6.3, thick: 1.7 },
      { of: 'black', from: 29.4, to: 32, up: 6.3, thick: 2.3 },
    ],
    muzzle: [33.2, 6.3],
    port: [5.7, 6.6],
    fore: [18.7, -0.6],
    upright: true,
    well: [12, -8],
    bolt: [14, 7],
    stock: 25,
    travel: { slide: 3, pump: 0 },
  },

  shotgun: {
    pieces: [
      ...handle('black'),
      { of: 'steel', at: [[-7, 3.6], [16, 3.4], [16.6, 4.2], [16.6, 8.2], [-3.4, 8.2], [-7, 7]], wide: 3.7 },
      { of: 'black', at: box(5.6, 12.4, 5.2, 7.4), wide: 0.4, aside: 1.8 },
      { of: 'wood', at: [[-6.6, 7.2], [-6.6, 3.5], [-13, 2.9], [-33, -4.4], [-34.4, -4.2], [-34.4, 7.6], [-22, 7.8], [-12, 6.6]], wide: 3.9 },
      { of: 'rubber', at: [[-34.3, -4.4], [-36, -4], [-36, 7.7], [-34.3, 7.8]], wide: 3.9 },
      { of: 'wood', at: [[20, 2.6], [34, 2.6], [35.4, 3.4], [35.4, 5.7], [20, 5.7], [19, 4.9], [19, 3.4]], wide: 4.5, moves: 'pump' },
      ...[21.5, 23.7, 25.9, 28.1, 30.3, 32.5].map((x): Piece => ({ of: 'black', at: box(x, x + 0.5, 3, 5.4), wide: 4.6, moves: 'pump' })),
      { of: 'black', at: box(52.6, 54, 3.2, 7.8), wide: 1.6 },
      { of: 'steel', at: [[59.6, 7.9], [61, 7.9], [60.6, 9], [60.2, 9]], wide: 0.5 },
    ],
    tubes: [
      { of: 'steel', from: 16, to: 62, up: 6.9, thick: 2.2 },
      { of: 'steel', from: 16, to: 54, up: 4.2, thick: 2.3 },
      { of: 'black', from: 53.4, to: 55.4, up: 4.2, thick: 2.6 },
    ],
    muzzle: [63, 6.9],
    port: [9, 6.3],
    fore: [26.8, 2.6],
    well: [9, 3.2],
    bolt: [26.8, 2.6],
    stock: 33.5,
    travel: { slide: 0, pump: 7.5 },
  },

  rifle: {
    pieces: [
      ...handle('sand'),
      { of: 'black', at: [[-9, 4.2], [-2, 3.6], [8, 3.6], [8.2, 1.6], [14.6, 1.6], [15, 3.6], [18, 4], [18, 8.2], [-9, 8.2]], wide: 3.4 },
      { of: 'black', at: box(4.6, 10.6, 5.7, 7.4), wide: 0.5, aside: 1.6 },
      { of: 'steel', at: box(-6.8, -4.6, 7.4, 8.1), wide: 4.6, moves: 'slide' },
      { of: 'black', at: box(-8, 41, 8.1, 9), wide: 1.8 },
      { of: 'sand', at: [[18, 4], [41, 4.4], [42, 5], [42, 8.2], [18, 8.2]], wide: 4.2 },
      ...[21, 26, 31, 36].map((x): Piece => ({ of: 'black', at: box(x, x + 3, 5.8, 6.8), wide: 4.3 })),
      // The stock
      { of: 'sand', at: [[-13, 7.9], [-13, 5], [-17, 3.6], [-29, -3.6], [-31, -3.6], [-31, 7.9]], wide: 3.4 },
      { of: 'rubber', at: [[-31, -3.8], [-32.4, -3.6], [-32.4, 8], [-31, 8]], wide: 3.6 },
      // The scope on its two feet
      { of: 'black', at: box(-3.4, -1.8, 8.8, 10.6), wide: 2 },
      { of: 'black', at: box(7.6, 9.2, 8.8, 10.6), wide: 2 },
      { of: 'black', at: [[46, 6.8], [47.4, 6.8], [47.1, 9.4], [46.4, 9.4]], wide: 1 },
      { of: 'steel', at: [[8.8, 3], [14, 3], [14.8, -3], [17, -9.6], [12, -11.6], [9.6, -4]], wide: 2.3, moves: 'mag' },
    ],
    tubes: [
      { of: 'black', from: -14, to: -8.6, up: 6.4, thick: 2.8 },
      { of: 'black', from: -7.4, to: 12, up: 11.6, thick: 3 },
      { of: 'black', from: -8.6, to: -5, up: 11.6, thick: 3.9 },
      { of: 'black', from: 9.6, to: 15, up: 11.6, thick: 4.4 },
      { of: 'glass', from: 14.9, to: 15.1, up: 11.6, thick: 3.8 },
      { of: 'glass', from: -8.7, to: -8.5, up: 11.6, thick: 3.2 },
      { of: 'steel', from: 41, to: 55, up: 6.4, thick: 1.6 },
      { of: 'black', from: 54, to: 58.6, up: 6.4, thick: 2.3 },
    ],
    muzzle: [60, 6.4],
    port: [7.6, 6.6],
    fore: [25.5, 4.2],
    well: [13, -6],
    bolt: [-5.6, 7.8],
    stock: 32.4,
    travel: { slide: 4, pump: 0 },
  },
}; // prettier-ignore

/** As they are drawn small, where the real dark colors would not be seen. */
const INK: Readonly<Record<Stuff, string>> = { steel: '#aab4bf', black: '#5b6570', rubber: '#3f4851', wood: '#b87745', sand: '#b3a07c', glass: '#8fd0f0' };

/** How far a gun reaches: along the barrel and up. */
export function sizeOf({ pieces, tubes }: GunShape): { from: number; to: number; low: number; high: number } {
  const corners: Corner[] = [
    ...pieces.flatMap((p) => p.at),
    ...tubes.flatMap(({ from, to, up, thick }): Corner[] => [
      [from, up - thick / 2],
      [to, up + thick / 2],
    ]),
  ];
  const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
  return { from: Math.min(...xs), to: Math.max(...xs), low: Math.min(...ys), high: Math.max(...ys) };
}

/** The gun from the side, as an SVG for wherever it is only shown small. `plain` draws all of it in the color of the text around it. */
export function gunPicture(id: GunId, plain = false): string {
  const shape = GUN_SHAPES[id];
  const { from, to, low, high } = sizeOf(shape);
  const n = (v: number): string => String(Math.round(v * 100) / 100);
  const fill = (of: Stuff): string => (plain ? 'currentColor' : INK[of]);
  const tubes = shape.tubes.map((t) => `<rect x="${n(t.from)}" y="${n(-t.up - t.thick / 2)}" width="${n(t.to - t.from)}" height="${n(t.thick)}" fill="${fill(t.of)}"/>`);
  // What sticks out to the left is behind everything else
  const pieces = [...shape.pieces]
    .filter((p) => !plain || !p.aside)
    .sort((a, b) => Math.sign(a.aside ?? 0) - Math.sign(b.aside ?? 0) || 0)
    .map((p) => `<path d="M${p.at.map(([x, y]) => `${n(x)} ${n(-y)}`).join('L')}Z" fill="${fill(p.of)}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(from - 0.5)} ${n(-high - 0.5)} ${n(to - from + 1)} ${n(high - low + 1)}" aria-hidden="true">${tubes.join('')}${pieces.join('')}</svg>`;
}

/** The same as a part of the page. */
export function pictureOf(id: GunId, plain = false): HTMLElement {
  const el = h('span', { class: 'gun-picture', data: { gun: id } });
  el.innerHTML = gunPicture(id, plain);
  return el;
}
