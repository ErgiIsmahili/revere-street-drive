/**
 * The small things on the outside of a home or shop that show somebody lives there: air conditioners in the windows, meters
 * and pipes on the side wall, dishes, downspouts, chairs on the porch, a hoop at the end of the driveway, and the streaks the
 * rain leaves under the sills. Drawn only near the player, and not on phones. Where they are follows from where the building
 * stands, so everybody sees the same ones.
 */
import { season } from './season';
import { spotHash } from './wear';
import type { HouseBuilder } from './revereHouses';

type Rgb = [number, number, number];
type Face = 'f' | 'k' | 'l' | 'r';

// Linear colors
const SOOT: Rgb = [0.055, 0.048, 0.038];
const RUST: Rgb = [0.21, 0.085, 0.032];
const CREAM: Rgb = [0.6, 0.58, 0.52];
const GRAY: Rgb = [0.3, 0.31, 0.31];
const PIPE: Rgb = [0.2, 0.2, 0.19];
const WHITE: Rgb = [0.72, 0.72, 0.69];
const BLACK: Rgb = [0.02, 0.02, 0.022];
const CHAIRS: Rgb[] = [[0.68, 0.68, 0.65], [0.04, 0.14, 0.07], [0.5, 0.45, 0.36], [0.1, 0.1, 0.11]];

/** A window was hung: streaks under its sill, and on some an air conditioner, for as long as it is warm. */
export function windowThings(h: HouseBuilder, face: Face, x: number, y: number, w: number, tall: number, at: [number, number, number], z?: number): void {
  const luck = (k: number): number => spotHash(at[0], at[2], k + Math.round(at[1] * 2));
  if (h.clean) return;
  const old = luck(1);
  if (old < 0.62) h.stain('sill', face, x, y - 0.05, w + 0.16, 0.45 + 0.7 * luck(2), SOOT, 0.16 + 0.34 * (0.62 - old), z);
  // Not in wide windows, small ones or those anybody could reach from the street
  if (w > 1.3 || w < 0.8 || tall < 1.3 || y < 2.4) return;
  const share = (season() === 'winter' ? 0.012 : 0.13) * (face === 'f' ? 0.6 : 1);
  if (luck(3) > share) return;
  h.little(() => {
    h.stand(face, x, y + 0.03, 0.56, 0.38, 0.36, CREAM, 'vent', z);
    for (const s of [-1, 1]) h.hung(face, x + s * (w / 4 + 0.12), y + 0.03, w / 2 - 0.3, 0.38, 'solid', CREAM, 0.07, z);
  });
  h.stain('drip', face, x, y - 0.02, 0.5, 1.2, RUST, 0.45, z);
}

/** Meters in a row at the height of `y`, a pipe from them up to where the wires arrive, and the gas meter beside them. */
function meters(h: HouseBuilder, face: Face, x: number, step: number, count: number, y: number, ground: number, top: number, gas: boolean): void {
  h.little(() => {
    for (let i = 0; i < count; i++) {
      h.stand(face, x + i * step * 0.31, y, 0.25, 0.42, 0.1, GRAY);
      h.hung(face, x + i * step * 0.31, y + 0.13, 0.21, 0.21, 'meter', [1, 1, 1], 0.17);
    }
    h.stand(face, x, y + 0.42, 0.05, top - y - 0.42, 0.06, PIPE);
    h.stand(face, x, top - 0.12, 0.12, 0.16, 0.16, PIPE);
    h.stand(face, x, ground - 0.1, 0.05, y - ground + 0.1, 0.05, PIPE);
    if (!gas) return;
    const g = x + step * (count * 0.31 + 0.42);
    h.stand(face, g, ground + 0.32, 0.3, 0.34, 0.24, GRAY);
    h.stand(face, g - 0.09, ground - 0.1, 0.045, 1.0, 0.09, PIPE);
    h.stand(face, g + 0.09, ground + 0.6, 0.045, 0.3, 0.09, PIPE);
  });
  h.stain('smear', face, x + (count * step * 0.31) / 2, y, 1.0, y - ground + 0.1, SOOT, 0.3);
}

/** A small dish on an arm, looking up to the southwest like all of them. */
function dish(h: HouseBuilder, x: number, y: number, z: number, side: number): void {
  const [ux, uz] = h.fromWorld(-0.72, 0.69);
  const up = 0.55;
  const l = Math.hypot(1, up);
  // Across the dish, and up along it
  const [ax, az] = [-uz, ux];
  const [bx, by, bz] = [(-ux * up) / l, 1 / l, (-uz * up) / l];
  const [cx, cy, cz] = [x + side * 0.42, y + 0.32, z];
  const rim = (k: number): [number, number, number] => {
    const [s, c] = [Math.sin((k * Math.PI) / 4) * 0.3, Math.cos((k * Math.PI) / 4) * 0.34];
    return [cx + ax * s + bx * c, cy + by * c, cz + az * s + bz * c];
  };
  h.little(() => {
    const back: [number, number, number] = [cx - (ux / l) * 0.07, cy - (up / l) * 0.07, cz - (uz / l) * 0.07];
    for (let k = 0; k < 8; k += 2) h.panel('solid', back, rim(k), rim(k + 1), rim(k + 2), [0.46, 0.47, 0.48]);
    h.box(Math.min(x, x + side * 0.42), y + 0.2, z - 0.025, Math.max(x, x + side * 0.42), y + 0.25, z + 0.025, PIPE, '');
    h.box(x + side * 0.4 - 0.025, y + 0.2, z - 0.025, x + side * 0.4 + 0.025, y + 0.4, z + 0.025, PIPE, 'b');
  });
}

/** A stacking chair of plastic, facing the street. */
function chair(h: HouseBuilder, x: number, y: number, z: number, color: Rgb): void {
  h.little(() => {
    h.box(x - 0.24, y + 0.38, z - 0.22, x + 0.24, y + 0.42, z + 0.24, color);
    h.box(x - 0.24, y + 0.42, z - 0.26, x + 0.24, y + 0.84, z - 0.22, color, 'b');
    for (const s of [-1, 1]) {
      h.box(x + s * 0.26 - 0.03, y + 0.6, z - 0.24, x + s * 0.26 + 0.03, y + 0.63, z + 0.24, color);
      for (const [a, top] of [[-0.24, 0.6], [0.2, 0.6]]) h.box(x + s * 0.26 - 0.025, y, z + a, x + s * 0.26 + 0.025, y + top, z + a + 0.045, color, 'tb');
    }
  });
}

/** A hoop on a stand at the end of the driveway, its board to the street. */
function hoop(h: HouseBuilder, x: number, y: number, z: number): void {
  h.little(() => {
    h.box(x - 0.45, y, z - 0.5, x + 0.45, y + 0.18, z + 0.1, BLACK, 'b');
    h.box(x - 0.05, y + 0.18, z - 0.35, x + 0.05, y + 3.0, z - 0.25, BLACK, 'b');
    h.box(x - 0.04, y + 2.8, z - 0.25, x + 0.04, y + 2.88, z + 0.3, BLACK);
    h.box(x - 0.56, y + 2.65, z + 0.3, x + 0.56, y + 3.4, z + 0.34, WHITE);
    h.box(x - 0.26, y + 2.8, z + 0.335, x + 0.26, y + 3.18, z + 0.345, [0.45, 0.06, 0.03], 'k');
    h.box(x - 0.22, y + 2.84, z + 0.335, x + 0.22, y + 3.14, z + 0.35, WHITE, 'k');
    const orange: Rgb = [0.62, 0.13, 0.02];
    for (const [x0, z0, x1, z1] of [[-0.23, 0.36, 0.23, 0.39], [-0.23, 0.79, 0.23, 0.82], [-0.25, 0.36, -0.22, 0.82], [0.22, 0.36, 0.25, 0.82]]) h.box(x + x0, y + 2.74, z + z0, x + x1, y + 2.77, z + z1, orange);
  });
}

export interface Home {
  /** Where it stands in the city, which decides what it has. */
  at: [number, number];
  W: number;
  D: number;
  raise: number;
  eave: number;
  homes: number;
  /** Side the driveway is on, or 0, and how far back it goes. */
  drive: number;
  back: number;
  /** The front porch: from the wall to here, or null. */
  porch: number | null;
  doorX: number;
  paved: boolean;
  room: number;
  /** Height of the yard. */
  yard: (x: number, z: number) => number;
  /** Meters to the street, and whether another building is in the way. */
  street: (x: number, z: number) => number;
  blocked: (x: number, z: number, radius: number) => boolean;
}

export function homeThings(h: HouseBuilder, o: Home): void {
  const luck = (k: number): number => spotHash(o.at[0], o.at[1], k);
  const { W, D } = o;
  // Asked in the same order whether anything is drawn or not
  const free = [1, -1].map((s) => o.street(s * (W + 0.4), D - 0.8) > 0.9 && !o.blocked(s * (W + 0.45), D - 0.8, 0.1));
  const first = luck(1) < 0.5 ? 1 : -1;
  const side = free[first > 0 ? 0 : 1] ? first : free[first > 0 ? 1 : 0] ? -first : 0;
  if (side) {
    const face: Face = side > 0 ? 'r' : 'l';
    const ground = o.yard(side * (W + 0.1), D - 0.5);
    meters(h, face, D - 0.38, -1, Math.min(3, Math.max(1, o.homes)), Math.max(ground + 0.75, Math.min(1.25, o.raise + 0.35)), ground, o.eave - 0.25, luck(2) < 0.7);
    if (luck(3) < 0.2) dish(h, side * W, o.eave - 1.1, D - 0.95, side);
    // Phone and television cable, stapled along the corner
    h.little(() => h.stand(face, D - 0.2, ground + 0.4, 0.018, o.eave - ground - 0.7, 0.02, BLACK));
    if (luck(4) < 0.5) h.little(() => h.stand(face, -D * 0.15, ground + 0.5, 0.2, 0.2, 0.05, WHITE, 'vent'));
  }
  // Downspouts at the front corners, bent away from the wall at the foot
  for (const [i, s] of [1, -1].entries()) {
    if (luck(5 + i) > 0.6 || !free[i]) continue;
    const y = o.yard(s * (W + 0.1), D - 0.2);
    h.little(() => {
      h.stand(s > 0 ? 'r' : 'l', D - 0.1, y + 0.22, 0.08, o.eave - y - 0.4, 0.09, WHITE);
      h.box(s > 0 ? W + 0.02 : -W - 0.42, y + 0.12, D - 0.14, s > 0 ? W + 0.42 : -W - 0.02, y + 0.21, D - 0.06, WHITE, s > 0 ? 'l' : 'r');
    });
  }
  const outside = season() === 'winter' ? 0.4 : 1;
  if (luck(8) < 0.16 * outside) {
    const color = CHAIRS[Math.floor(luck(9) * CHAIRS.length)];
    const s = o.doorX > 0 ? -1 : 1;
    for (const i of luck(10) < 0.5 ? [0] : [0, 1]) {
      const x = s * (W - 0.55 - i * 0.75);
      if (Math.abs(x - o.doorX) < 1.3) continue;
      if (o.porch !== null) chair(h, x, o.raise, D + 0.42, color);
      else if (o.paved && o.room > 1.6) chair(h, x, o.yard(x, D + 0.5) + 0.04, D + 0.5, color);
    }
  }
  // At the far end of a driveway with room to shoot
  if (o.drive && D + 0.3 - o.back > 5.5 && luck(11) < 0.09) {
    const x = o.drive * (W + 1.55);
    hoop(h, x, o.yard(x, o.back + 0.4) + 0.05, o.back + 0.5);
  }
}

/** Along the side or back wall of a shop or an apartment building, `L` meters long. `homes` is how many meters it has. */
export function blockThings(h: HouseBuilder, L: number, ground: number, top: number, homes: number, at: [number, number], free: (x: number) => boolean): void {
  const luck = (k: number): number => spotHash(at[0], at[1], k);
  const ends = [L / 2 - 0.5, -L / 2 + 0.5];
  const clear = ends.map(free);
  const i = luck(1) < 0.5 ? 0 : 1;
  if (clear[i]) meters(h, 'f', ends[i], i ? 1 : -1, Math.min(6, homes), ground + 1.0, ground, top - 0.6, luck(2) < 0.7);
  // Rain pipes, rusty where they are fixed to the wall
  const pipes = Math.max(1, Math.round(L / 11));
  for (let k = 0; k < pipes; k++) {
    const x = ends[1 - i] + ((i ? -1 : 1) * k * L) / pipes;
    if (Math.abs(x) > L / 2 - 0.2 || luck(20 + k) < 0.35 || !clear[1 - i]) continue;
    h.little(() => h.stand('f', x, ground, 0.1, top - ground - 0.4, 0.12, luck(3) < 0.5 ? PIPE : CREAM));
    h.stain('smear', 'f', x, ground + 2.5, 0.9, 2.6, SOOT, 0.4);
  }
  for (let k = 0; k * 6 < L - 3; k++) if (luck(40 + k) < 0.3) h.stain('smear', 'f', -L / 2 + 1.5 + k * 6 + luck(60 + k) * 2, top - 0.2, 2.2, 3.0, SOOT, 0.32);
}
