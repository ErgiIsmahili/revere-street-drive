/** Walls along an irregular building outline, for landmarks whose plan is not a simple box. */
import * as THREE from 'three';
import { getFootprintElevationRange } from '../data/elevation';
import type { BuildingData } from '../data/revereCity';
import { put } from './landmarkKit';

export type V2 = [number, number];

export interface EdgeWall {
  L: number;
  ry: number;
  /** Point `t` meters along the wall and `off` meters out from it. */
  at: (t: number, off: number) => V2;
}

/** 1 or -1: which side of the outline's edges is outside. */
export function outward(ring: V2[]): number {
  let area = 0;
  ring.forEach(([x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    area += x * v - u * z;
  });
  return area > 0 ? 1 : -1;
}

export function edge(a: V2, c: V2, out: number): EdgeWall {
  const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const [dx, dz] = [(c[0] - a[0]) / L, (c[1] - a[1]) / L];
  const [nx, nz] = [dz * out, -dx * out];
  return { L, ry: Math.atan2(nx, nz), at: (t, off) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off] };
}

/** Edge `i` of an outline, measured from left to right for someone standing outside and facing it. */
export function facing(ring: V2[], i: number): EdgeWall {
  const out = outward(ring);
  const [a, c] = [ring[i], ring[(i + 1) % ring.length]];
  // Outside is to the left of a -> c when `out` is -1, so the wall already runs left to right
  return out > 0 ? edge(c, a, -out) : edge(a, c, out);
}

/** Group standing at (cx, cz), the outline measured from there, and how far walls must reach below y = 0. */
export function outlineFrame(b: BuildingData, cx: number, cz: number): { g: THREE.Group; deep: number; P: V2[] } {
  const ground = getFootprintElevationRange(b.p);
  const baseY = ground.avgY + (ground.maxY - ground.avgY) * 0.45;
  const g = new THREE.Group();
  g.position.set(cx, baseY, cz);
  return { g, deep: Math.max(1, baseY - ground.minY + 1.5), P: b.p.map(([x, z]): V2 => [x - cx, z - cz]) };
}

/** Box along a wall between two heights: bands, frames, doors, lintels. */
export function slab(g: THREE.Object3D, w: EdgeWall, m: THREE.Material, y0: number, y1: number, off: number, thick: number, from = 0, to = w.L): void {
  const [x, z] = w.at((from + to) / 2, off);
  put(g, new THREE.BoxGeometry(to - from, y1 - y0, thick), m, x, (y0 + y1) / 2, z, w.ry);
}

/** Flat wall face with its texture repeating every 2.4 m. */
export function face(g: THREE.Object3D, w: EdgeWall, m: THREE.Material, y0: number, y1: number, from = 0, to = w.L, off = 0): void {
  const L = to - from;
  const geo = new THREE.PlaneGeometry(L, y1 - y0);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * L) / 2.4, (uv.getY(i) * (y1 - y0)) / 2.4);
  const [x, z] = w.at((from + to) / 2, off);
  put(g, geo, m, x, (y0 + y1) / 2, z, w.ry, true);
}

/** Picture stretched over part of a wall. */
export function pane(g: THREE.Object3D, w: EdgeWall, m: THREE.Material, y0: number, y1: number, off: number, from: number, to: number): void {
  const [x, z] = w.at((from + to) / 2, off);
  put(g, new THREE.PlaneGeometry(to - from, y1 - y0), m, x, (y0 + y1) / 2, z, w.ry);
}

/** Flat roof over an outline. */
export function lid(g: THREE.Object3D, ring: V2[], m: THREE.Material, y: number): void {
  const geo = new THREE.ShapeGeometry(new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))));
  geo.rotateX(-Math.PI / 2);
  put(g, geo, m, 0, y, 0, 0, true);
}
