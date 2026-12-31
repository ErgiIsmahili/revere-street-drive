import * as THREE from 'three';

/**
 * What vehicles made by code are drawn with, such as the city bus (trafficBus.ts) and the garbage trucks (garbageTruck.ts):
 * their shape is collected by a Builder, and all of it is painted into one picture by a Painter.
 */

export type P3 = [number, number, number];

/** A piece of the picture, in pixels. */
export interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const tile = (x: number, y: number, w: number, h: number): Tile => ({ x, y, w, h });

/** What something is made of: its color, how rough and how metallic it is, and how it shines at night. */
export interface Ink {
  color: string;
  rough: number;
  metal?: number;
  light?: string;
}

export type Pt = readonly [number, number];

/** Paints all three pictures of a vehicle at once: what color everything is, how it shines, and what is lit at night. */
export class Painter {
  private readonly color: CanvasRenderingContext2D;
  private readonly feel: CanvasRenderingContext2D;
  private readonly light: CanvasRenderingContext2D;

  constructor(size: number, scale: number, ground: Ink) {
    const canvas = (s: number): CanvasRenderingContext2D => {
      const el = document.createElement('canvas');
      el.width = el.height = size * s;
      const g = el.getContext('2d')!;
      g.scale(s, s);
      return g;
    };
    this.color = canvas(scale);
    this.feel = canvas(scale / 2);
    this.light = canvas(scale / 2);
    this.box(ground, 0, 0, size, size);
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

/** Always the same numbers, so that every phone paints the same. */
export function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}


/** Collects the corners and triangles of a whole vehicle, which has one picture for all of it. `swatch` says where a plain color is in that. */
export class Builder<Plain extends string> {
  private readonly pos: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly wheel: number[] = [];
  private readonly sign: number[] = [];
  private readonly index: number[] = [];
  /** What the next corners belong to: a wheel, or a part that is different from one to the next. */
  public onWheel = 0;
  public isSign = 0;

  constructor(private readonly size: number, private readonly swatch: (name: Plain) => Tile) {}

  public corner([x, y, z]: P3, [nx, ny, nz]: P3, u: number, v: number): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.pos.push(x, y, z);
    this.normal.push(nx / l, ny / l, nz / l);
    this.uv.push(u / this.size, 1 - v / this.size);
    this.wheel.push(this.onWheel);
    this.sign.push(this.isSign);
    return this.pos.length / 3 - 1;
  }

  public face(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /**
   * A surface over a grid, smooth all over. `at` says where each point of it is, and in the picture. Seen from the side it faces,
   * i goes to the right and j goes up. `around` is for those that come back to where they start.
   */
  public grid(ni: number, nj: number, at: (i: number, j: number) => { at: P3; uv: [number, number] }, around = false): void {
    const points = Array.from({ length: (ni + 1) * (nj + 1) }, (_, k) => at(k % (ni + 1), Math.floor(k / (ni + 1))));
    const get = (i: number, j: number): P3 => points[j * (ni + 1) + i].at;
    const first = this.pos.length / 3;
    for (let j = 0; j <= nj; j++) {
      for (let i = 0; i <= ni; i++) {
        const [i0, i1] = around ? [(i + ni - 1) % ni, (i % ni) + 1] : [Math.max(0, i - 1), Math.min(ni, i + 1)];
        const [c, d] = [get(i, Math.max(0, j - 1)), get(i, Math.min(nj, j + 1))];
        let [a, b] = [get(i0, j), get(i1, j)];
        // Where all come together in one point, as in the middle of a wheel, the row next to it says which way it faces
        if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1e-6) [a, b] = [get(i0, j > 0 ? j - 1 : 1), get(i1, j > 0 ? j - 1 : 1)];
        const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const [vx, vy, vz] = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
        const p = points[j * (ni + 1) + i];
        this.corner(p.at, [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], ...p.uv);
      }
    }
    for (let j = 0; j < nj; j++) {
      for (let i = 0; i < ni; i++) {
        const a = first + j * (ni + 1) + i;
        this.face(a, a + 1, a + ni + 2);
        this.face(a, a + ni + 2, a + ni + 1);
      }
    }
  }

  /** A box around a middle, in one plain color. */
  public box(color: Plain, [x, y, z]: P3, [w, h, l]: P3, turn = 0): void {
    const g = new THREE.BoxGeometry(w, h, l).rotateY(turn).translate(x, y, z);
    this.plain(color, g);
  }

  /** A pipe from one point to another. */
  public tube(color: Plain, a: P3, b: P3, radius: number, sides = 6): void {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const way = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(radius, radius, way.length(), sides, 1, true).translate(0, way.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...a);
    this.plain(color, g);
  }

  /** Any other shape in one plain color. */
  public plain(color: Plain, g: THREE.BufferGeometry): void {
    const t = this.swatch(color);
    const [pos, normal] = [g.getAttribute('position'), g.getAttribute('normal')];
    const first = this.pos.length / 3;
    for (let i = 0; i < pos.count; i++) this.corner([pos.getX(i), pos.getY(i), pos.getZ(i)], [normal.getX(i), normal.getY(i), normal.getZ(i)], t.x + t.w / 2, t.y + t.h / 2);
    for (let i = 0; i < g.index!.count; i++) this.index.push(first + g.index!.getX(i));
    g.dispose();
  }

  /**
   * Every corner has to face somewhere. The light on one that does not is no number, and where the picture glows a single
   * dot like that turns all of it black.
   */
  private faceAll(): void {
    const { pos, normal, index } = this;
    const lost = new Set<number>();
    for (let i = 0; i < normal.length; i += 3) if (!(Math.hypot(normal[i], normal[i + 1], normal[i + 2]) > 1e-9)) lost.add(i / 3);
    if (lost.size === 0) return;
    const sum = new Map<number, P3>();
    for (let k = 0; k < index.length; k += 3) {
      const three = [index[k], index[k + 1], index[k + 2]];
      if (!three.some((i) => lost.has(i))) continue;
      const [a, b, c] = three.map((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
      const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]];
      const n: P3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const i of three) if (lost.has(i)) {
        const was = sum.get(i) ?? [0, 0, 0];
        sum.set(i, [was[0] + n[0], was[1] + n[1], was[2] + n[2]]);
      }
    }
    for (const i of lost) {
      const [x, y, z] = sum.get(i) ?? [0, 0, 0];
      const long = Math.hypot(x, y, z);
      const [nx, ny, nz] = long > 1e-9 ? [x / long, y / long, z / long] : [0, 1, 0];
      normal[i * 3] = nx;
      normal[i * 3 + 1] = ny;
      normal[i * 3 + 2] = nz;
    }
  }

  public done(): THREE.BufferGeometry {
    this.faceAll();
    const g = new THREE.BufferGeometry().setIndex(this.index);
    for (const [name, list, size] of [['position', this.pos, 3], ['normal', this.normal, 3], ['uv', this.uv, 2], ['wheel', this.wheel, 1], ['shifts', this.sign, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}
