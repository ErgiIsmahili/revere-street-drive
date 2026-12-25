/**
 * Parts that have grown into one: tubes brazed into a frame, a forged stem or crank.
 *
 * Each bar is a tube along a path. Where bars meet, the space between them is filled with a smooth fillet. To
 * draw that, every bar gets its ordinary rings of points, and each point is pushed out until it reaches the
 * surface all bars have together. Two bars then share the fillet between them, facing the same way, and no
 * seam shows.
 */
import * as THREE from 'three';
import { Shape, along, frames, neededRings, skin, v } from './shapes.mjs';

const q = v(0, 0, 0);
const d = v(0, 0, 0);

/** A tube as part of a weld. `r` as in tube(). `cut` ends it flat instead of round. */
class Bar {
  constructor(path, { r, up, cut = false }) {
    this.share = along(path);
    this.frames = frames(path, up);
    this.cut = cut;
    const radius = typeof r === 'function' ? r : () => r;
    this.sizes = this.share.map((s) => {
      const got = radius(s);
      return Array.isArray(got) ? got : [got, got];
    });
    this.widest = Math.max(...this.sizes.flat());
    this.box = new THREE.Box3().setFromPoints(path);
  }

  /** How far outside the bar a point is; negative inside. */
  distance(p) {
    const f = this.frames;
    let best = Infinity;
    let at = 0;
    let part = 0;
    for (let i = 0; i < f.length - 1; i++) {
      d.subVectors(f[i + 1].p, f[i].p);
      const t = Math.min(1, Math.max(0, q.subVectors(p, f[i].p).dot(d) / d.lengthSq()));
      const far = q.addScaledVector(d, -t).lengthSq();
      if (far < best) [best, at, part] = [far, i, t];
    }
    const a = f[at];
    q.lerpVectors(a.p, f[at + 1].p, part).subVectors(p, q);
    const rn = this.sizes[at][0] + (this.sizes[at + 1][0] - this.sizes[at][0]) * part;
    const rb = this.sizes[at][1] + (this.sizes[at + 1][1] - this.sizes[at][1]) * part;
    const n = q.dot(a.n);
    const b = q.dot(a.b);
    if (this.cut && ((at === 0 && part === 0) || (at === f.length - 2 && part === 1))) {
      // Past a flat end
      const t = Math.abs(q.dot(a.t));
      const side = Math.hypot(n, b) - rn;
      return side > 0 ? Math.hypot(side, t) : t;
    }
    const out = q.length();
    if (rn === rb || out < 1e-9) return out - rn;
    const across = Math.hypot(n, b) || 1e-9;
    return out - 1 / Math.hypot(n / across / rn, b / across / rb);
  }
}

export class Weld {
  bars = [];

  /** `fillet` is about how far a fillet reaches from the corner it fills. */
  constructor(fillet) {
    this.fillet = fillet;
  }

  bar(path, options) {
    const bar = new Bar(path, options);
    this.bars.push(bar);
    return bar;
  }

  distance(p) {
    const k = this.fillet;
    let all = Infinity;
    for (const bar of this.bars) {
      if (bar.box.distanceToPoint(p) - bar.widest > Math.min(all, 1) + k) continue;
      const one = bar.distance(p);
      const h = Math.max(0, k - Math.abs(all - one)) / k;
      all = Math.min(all, one) - (h * h * k) / 4;
    }
    return all;
  }

  /** Straight out of the common surface. */
  facing(p) {
    const e = 0.0002;
    const n = v(0, 0, 0);
    const probe = v(0, 0, 0);
    for (const axis of ['x', 'y', 'z']) {
      probe.copy(p)[axis] += e;
      n[axis] = this.distance(probe);
      probe[axis] -= 2 * e;
      n[axis] -= this.distance(probe);
    }
    return n.normalize();
  }

  /**
   * From `middle` toward `way`, the first point on the common surface at least `r` out. Points that would have to
   * go much further are inside another bar; they stay behind and count as `buried`.
   */
  reach(middle, way, r) {
    const most = r + this.fillet * 0.5;
    const p = v(0, 0, 0);
    for (let k = 0; k < 60 && r < most; k++) {
      const left = -this.distance(p.copy(middle).addScaledVector(way, r));
      if (left < 2e-6) break;
      r += left;
    }
    p.copy(middle).addScaledVector(way, Math.min(r, most));
    p.buried = r >= most;
    return p;
  }

  /** The skin of one bar, up to and including its share of the fillets. Bars with a flat end get a face there. */
  skin(bar, { sides = 14, finish, tolerance = 0.0003, keep = [] }) {
    const rings = bar.frames.map(({ p, n, b }, i) =>
      Array.from({ length: sides }, (_, j) => {
        const a = (Math.PI * 2 * j) / sides;
        const [rn, rb] = bar.sizes[i];
        const way = v(0, 0, 0).addScaledVector(n, Math.cos(a) * rn).addScaledVector(b, Math.sin(a) * rb);
        const r = way.length();
        return this.reach(p, way.divideScalar(r), r);
      })
    );
    const out = rings.map((ring) => ring.some((p) => !p.buried));
    const from = Math.max(0, out.indexOf(true) - 1);
    const to = Math.min(rings.length, out.lastIndexOf(true) + 2);
    const seen = rings.slice(from, to);
    const share = bar.share.slice(from, to);
    const held = keep.map((k) => share.findIndex((s) => s >= k)).filter((i) => i >= 0);
    const need = neededRings(seen, tolerance, held);
    const name = typeof finish === 'function' ? finish : () => finish;
    const shape = skin(need.map((i) => seen[i]), {
      crease: 180,
      at: need.map((i) => share[i]),
      finish: (s, j, i) => {
        const [a, b] = [seen[need[i]], seen[need[i + 1]]];
        const k = (j + 1) % sides;
        return a[j].buried && a[k].buried && b[j].buried && b[k].buried ? null : name(s, j);
      },
    });
    shape.normals = shape.points.map((p) => this.facing(p));
    if (bar.cut) shape.add(this.face(rings[0], finish, false), this.face(rings[rings.length - 1], finish, true));
    return shape;
  }

  face(ring, finish, front) {
    const shape = new Shape();
    shape.points.push(...ring.map((p) => p.clone()));
    const name = typeof finish === 'function' ? finish(front ? 1 : 0, 0) : finish;
    for (let j = 1; j < ring.length - 1; j++) shape.faces.push(front ? [0, j, j + 1, name] : [0, j + 1, j, name]);
    return shape.smooth(30);
  }
}
