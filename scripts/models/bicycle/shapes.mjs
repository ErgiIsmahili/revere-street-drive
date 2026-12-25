/**
 * Shapes for things made of bent tubes, turned parts and cut plates. Meters.
 *
 * A path is a list of points close together. Most shapes are rings of points along a path with a skin over
 * them; rings that a straight piece can replace are left out, so bends get the triangles and straights do not.
 */
import * as THREE from 'three';

export const v = (x, y, z) => new THREE.Vector3(x, y, z);
export const X = v(1, 0, 0);
const Y = v(0, 1, 0);
/** From a to b, t of the way. */
export const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

/** Points and triangles. Every triangle has a finish: 'paint', 'chrome', 'leather' ... */
export class Shape {
  points = [];
  normals = [];
  /** How much light and color each point keeps, on top of its finish: [r, g, b], 1 leaves it alone. */
  tints = [];
  /** [a, b, c, finish] */
  faces = [];

  /** Adds other shapes to this one. */
  add(...others) {
    for (const o of others.flat()) {
      const at = this.points.length;
      this.points.push(...o.points.map((p) => p.clone()));
      this.normals.push(...o.normals.map((n) => n.clone()));
      this.tints.push(...o.tints.map((t) => [...t]));
      for (const [a, b, c, f] of o.faces) this.faces.push([a + at, b + at, c + at, f]);
    }
    return this;
  }

  copy() {
    return new Shape().add(this);
  }

  move(matrix) {
    const turn = new THREE.Matrix3().getNormalMatrix(matrix);
    for (const p of this.points) p.applyMatrix4(matrix);
    for (const n of this.normals) n.applyMatrix3(turn).normalize();
    if (matrix.determinant() < 0) for (const f of this.faces) [f[1], f[2]] = [f[2], f[1]];
    return this;
  }

  shift(x, y, z) {
    return this.move(new THREE.Matrix4().makeTranslation(x, y, z));
  }

  /** The same on the other side of the bicycle. */
  mirrored() {
    return this.copy().move(new THREE.Matrix4().makeScale(-1, 1, 1));
  }

  /** Changes the color of points: `look(point, normal)` gives a number or [r, g, b]. */
  tint(look) {
    this.points.forEach((p, i) => {
      const t = look(p, this.normals[i]);
      this.tints[i] = this.tints[i].map((c, k) => c * (Array.isArray(t) ? t[k] : t));
    });
    return this;
  }

  /** Works out which way each point faces. Edges sharper than `crease` degrees stay sharp. */
  smooth(crease) {
    const limit = Math.cos((crease * Math.PI) / 180);
    const around = this.points.map(() => []);
    const normals = [];
    const e1 = v(0, 0, 0);
    const e2 = v(0, 0, 0);
    this.faces = this.faces.filter(([a, b, c]) => {
      e1.subVectors(this.points[b], this.points[a]);
      e2.subVectors(this.points[c], this.points[a]);
      return a !== b && b !== c && a !== c && e1.cross(e2).lengthSq() > 1e-20;
    });
    this.faces.forEach((f, i) => {
      normals.push(e1.subVectors(this.points[f[1]], this.points[f[0]]).cross(e2.subVectors(this.points[f[2]], this.points[f[0]])).clone().normalize());
      for (let k = 0; k < 3; k++) {
        const p = this.points[f[k]];
        const angle = e1.subVectors(this.points[f[(k + 1) % 3]], p).angleTo(e2.subVectors(this.points[f[(k + 2) % 3]], p));
        around[f[k]].push({ i, k, angle });
      }
    });
    const points = [];
    const facing = [];
    const tints = [];
    around.forEach((corners, at) => {
      const made = [];
      for (const { i, k } of corners) {
        const n = v(0, 0, 0);
        for (const o of corners) if (crease >= 180 || normals[o.i].dot(normals[i]) >= limit) n.addScaledVector(normals[o.i], o.angle);
        n.normalize();
        let same = made.find((m) => facing[m].dot(n) > 0.9995);
        if (same === undefined) {
          same = points.length;
          made.push(same);
          points.push(this.points[at].clone());
          facing.push(n);
          tints.push(this.tints[at] ?? [1, 1, 1]);
        }
        this.faces[i] = [...this.faces[i]];
        this.faces[i][k] = same;
      }
    });
    return Object.assign(this, { points, normals: facing, tints });
  }

  /** Turns the skin of a closed shape right side out. */
  outward() {
    let volume = 0;
    for (const [a, b, c] of this.faces) volume += this.points[a].dot(v(0, 0, 0).crossVectors(this.points[b], this.points[c]));
    if (volume < 0) {
      for (const f of this.faces) [f[1], f[2]] = [f[2], f[1]];
      for (const n of this.normals) n.negate();
    }
    return this;
  }
}

export const join = (...shapes) => new Shape().add(...shapes);

// ---------------------------------------------------------------- paths

/** A line through corners that are rounded like a bent tube. `radius` is one number, or one for each corner. */
export function bent(corners, radius = 0) {
  const out = [corners[0].clone()];
  for (let i = 1; i < corners.length - 1; i++) {
    const p = corners[i];
    const a = corners[i - 1].clone().sub(p);
    const b = corners[i + 1].clone().sub(p);
    const half = a.angleTo(b) / 2;
    const r = Array.isArray(radius) ? radius[i - 1] : radius;
    const back = Math.min(r / Math.tan(half), a.length() * 0.499, b.length() * 0.499);
    const real = back * Math.tan(half);
    a.normalize();
    b.normalize();
    if (real < 1e-5) {
      out.push(p.clone());
      continue;
    }
    const middle = p.clone().addScaledVector(a.clone().add(b).normalize(), real / Math.sin(half));
    const from = p.clone().addScaledVector(a, back).sub(middle);
    const to = p.clone().addScaledVector(b, back).sub(middle);
    const sweep = from.angleTo(to);
    const axis = from.clone().cross(to).normalize();
    const steps = Math.max(2, Math.ceil(sweep / 0.05));
    for (let k = 0; k <= steps; k++) out.push(from.clone().applyAxisAngle(axis, (sweep * k) / steps).add(middle));
  }
  out.push(corners[corners.length - 1].clone());
  return dense(out);
}

/** A soft curve through points. */
export function curve(points, closed = false, steps = 120) {
  const path = new THREE.CatmullRomCurve3(points, closed, 'centripetal').getSpacedPoints(steps);
  if (closed) path.pop();
  return path;
}

/** A curve that leaves `a` toward `b` and arrives at `d` from `c`, as a cable does. */
export const bezier = (a, b, c, d, steps = 90) => new THREE.CubicBezierCurve3(a, b, c, d).getSpacedPoints(steps);

/** Part of a circle around the X axis. Angles in degrees from straight up, positive toward the back. */
export function wheelArc(middle, radius, from, to, x = 0, step = 1.5) {
  const n = Math.max(2, Math.ceil(Math.abs(to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return v(middle.x + x, middle.y + Math.cos(a) * radius, middle.z + Math.sin(a) * radius);
  });
}

/** Adds points so that none are further apart than `gap`. */
export function dense(path, gap = 0.012) {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const n = Math.max(1, Math.ceil(path[i].distanceTo(path[i - 1]) / gap));
    for (let k = 1; k <= n; k++) out.push(path[i - 1].clone().lerp(path[i], k / n));
  }
  return out;
}

/** For each point how far along the path it is, 0 to 1. */
export function along(path) {
  const s = [0];
  for (let i = 1; i < path.length; i++) s.push(s[i - 1] + path[i].distanceTo(path[i - 1]));
  return s.map((d) => d / s[s.length - 1]);
}

export function lengthOf(path) {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += path[i].distanceTo(path[i - 1]);
  return sum;
}

/** The point at a share of the way, 0 to 1. */
export function pointAt(path, share, s = along(path)) {
  let i = 0;
  while (i < path.length - 2 && s[i + 1] < share) i++;
  return path[i].clone().lerp(path[i + 1], (share - s[i]) / (s[i + 1] - s[i]));
}

/** The piece of a path between two shares of its length. */
export function piece(path, from, to) {
  const s = along(path);
  const between = path.filter((_, i) => s[i] > from + 1e-6 && s[i] < to - 1e-6);
  return [pointAt(path, from, s), ...between.map((p) => p.clone()), pointAt(path, to, s)];
}

/** Directions along a path without twisting: t forward, n and b across. `up` says where n points at the start. */
export function frames(path, up = Y, closed = false) {
  const n = path.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
    const b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const t = b.clone().sub(a).normalize();
    let across;
    if (i === 0) {
      across = up.clone().addScaledVector(t, -up.dot(t));
      if (across.lengthSq() < 1e-4) across = X.clone().addScaledVector(t, -X.dot(t));
    } else {
      across = out[i - 1].n.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(out[i - 1].t, t));
      across.addScaledVector(t, -across.dot(t));
    }
    across.normalize();
    out.push({ p: path[i], t, n: across, b: v(0, 0, 0).crossVectors(t, across) });
  }
  return out;
}

// ---------------------------------------------------------------- skins

/** Which rings are needed so that no point is further than `tolerance` from the full set. Buried points do not count. */
export function neededRings(rings, tolerance, keep = []) {
  const chosen = new Set([0, rings.length - 1, ...keep]);
  const middle = rings.map((r) => r.reduce((m, p) => m.add(p), v(0, 0, 0)).divideScalar(r.length));
  const s = [0];
  for (let i = 1; i < rings.length; i++) s.push(s[i - 1] + Math.max(1e-9, middle[i].distanceTo(middle[i - 1])));
  const q = v(0, 0, 0);
  const split = (a, b) => {
    if (b - a < 2) return;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = (s[i] - s[a]) / (s[b] - s[a]);
      for (let j = 0; j < rings[i].length; j++) {
        if (rings[i][j].buried) continue;
        const d = q.lerpVectors(rings[a][j], rings[b][j], t).distanceTo(rings[i][j]);
        if (d > worst) [worst, at] = [d, i];
      }
    }
    if (worst <= tolerance) return;
    chosen.add(at);
    split(a, at);
    split(at, b);
  };
  const fixed = [...chosen].sort((a, b) => a - b);
  for (let i = 1; i < fixed.length; i++) split(fixed[i - 1], fixed[i]);
  return [...chosen].sort((a, b) => a - b);
}

/**
 * Covers rings of points. `finish` is a name, or a function of the share along the path (0 to 1), the position in
 * the ring and the number of the ring that gives one, to change color along the way. Null leaves a hole.
 */
export function skin(rings, { finish, closedRing = true, closedPath = false, crease = 40, at = null }) {
  const shape = new Shape();
  const width = rings[0].length;
  for (const r of rings) shape.points.push(...r.map((p) => p.clone()));
  const name = typeof finish === 'function' ? finish : () => finish;
  const share = at ?? rings.map((_, i) => i / (rings.length - 1));
  const last = closedPath ? rings.length : rings.length - 1;
  for (let i = 0; i < last; i++) {
    const next = (i + 1) % rings.length;
    const s = closedPath ? (i + 0.5) / rings.length : (share[i] + share[next]) / 2;
    for (let j = 0; j < (closedRing ? width : width - 1); j++) {
      const k = (j + 1) % width;
      const [a, b, c, d] = [i * width + j, i * width + k, next * width + k, next * width + j];
      const f = name(s, j, i);
      if (!f) continue;
      shape.faces.push([a, b, c, f], [a, c, d, f]);
    }
  }
  return shape.smooth(crease);
}

/** Closes the end of a tube with a flat face. */
function lid(ring, finish, front) {
  const shape = new Shape();
  shape.points.push(...ring.map((p) => p.clone()));
  for (let j = 1; j < ring.length - 1; j++) shape.faces.push(front ? [0, j, j + 1, finish] : [0, j + 1, j, finish]);
  return shape.smooth(30);
}

/**
 * A rod or tube along a path. `r` is a number or a function of the share along the path, and may give
 * [across, sideways] for an oval. Ends: 'flat', 'round' or 'open'. A long one gets a ring `fade` from each end,
 * so that the shade where it is bolted on stays there.
 */
export function tube(path, { r, sides = 8, finish, ends = 'flat', up = Y, tolerance = 0.00025, keep = [], crease = 180, fade = 0.014 }) {
  const long = lengthOf(path);
  if (fade && long > fade * 6) {
    keep = [...keep, fade / long, 1 - fade / long];
    path = [...piece(path, 0, fade / long), ...piece(path, fade / long, 1 - fade / long).slice(1), path[path.length - 1]];
  }
  const s = along(path);
  const radius = typeof r === 'function' ? r : () => r;
  const f = frames(path, up);
  const ring = ({ p, n, b }, [rn, rb], out = null) =>
    Array.from({ length: sides }, (_, j) => {
      const a = (TAU * j) / sides;
      const q = p.clone().addScaledVector(n, Math.cos(a) * rn).addScaledVector(b, Math.sin(a) * rb);
      return out ? q.add(out) : q;
    });
  const size = (t) => {
    const got = radius(t);
    return Array.isArray(got) ? got : [got, got];
  };
  const rings = f.map((at, i) => ring(at, size(s[i])));
  const held = keep.map((k) => s.findIndex((d) => d >= k - 1e-6)).filter((i) => i >= 0);
  const need = neededRings(rings, tolerance, held);
  let used = need.map((i) => rings[i]);
  let share = need.map((i) => s[i]);
  if (ends === 'round') {
    const dome = (at, [rn, rb], way) =>
      [38, 78].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return ring(at, [rn * Math.cos(a), rb * Math.cos(a)], at.t.clone().multiplyScalar(way * Math.min(rn, rb) * Math.sin(a)));
      });
    used = [...dome(f[0], size(0), -1).reverse(), ...used, ...dome(f[f.length - 1], size(1), 1)];
    share = [0, 0, ...share, 1, 1];
  }
  const shape = skin(used, { finish, crease, at: share });
  if (ends === 'open') return shape;
  const name = typeof finish === 'function' ? finish : () => finish;
  return shape.add(lid(used[0], name(0, 0), false), lid(used[used.length - 1], name(1, 0), true));
}

/** A profile drawn across a path: `profile(s)` gives [n, b] points at that share of the way. */
export function sweep(path, profile, { finish, up = Y, closedRing = false, crease = 40, tolerance = 0.00025, keep = [], lids = false }) {
  const s = along(path);
  const rings = frames(path, up).map(({ p, n, b }, i) => profile(s[i]).map(([x, y]) => p.clone().addScaledVector(n, x).addScaledVector(b, y)));
  const held = keep.map((k) => s.findIndex((d) => d >= k - 1e-6)).filter((i) => i >= 0);
  const need = neededRings(rings, tolerance, held);
  const shape = skin(need.map((i) => rings[i]), { finish, closedRing, crease, at: need.map((i) => s[i]) });
  if (!lids) return shape;
  const name = typeof finish === 'function' ? finish : () => finish;
  return shape.add(lid(rings[need[0]], name(0, 0), false), lid(rings[need[need.length - 1]], name(1, 0), true));
}

/** A turned part, like something made on a lathe: [how far along, radius] points turned around Y. */
export function lathe(profile, { sides = 20, finish, crease = 40, start = 0 }) {
  const rings = profile.map(([y, r]) =>
    Array.from({ length: sides }, (_, j) => {
      const a = start + (TAU * j) / sides;
      return v(Math.sin(a) * r, y, Math.cos(a) * r);
    })
  );
  // Points on the axis are one point
  const shape = new Shape();
  const index = [];
  rings.forEach((ring, i) => {
    const pole = profile[i][1] < 1e-7;
    index.push(ring.map((p, j) => (pole && j > 0 ? shape.points.length - 1 : shape.points.push(p) - 1)));
  });
  const name = typeof finish === 'function' ? finish : () => finish;
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      const [a, b, c, d] = [index[i][j], index[i][k], index[i + 1][k], index[i + 1][j]];
      const f = name((i + 0.5) / (rings.length - 1), i);
      if (a !== b) shape.faces.push([a, b, c, f]);
      if (c !== d) shape.faces.push([a, c, d, f]);
    }
  return shape.smooth(crease);
}

/** A flat outline cut from sheet, lying in X and Y with its thickness along Z, edges slightly broken by `bevel`. */
export function plate(outline, { thick, finish, holes = [], bevel = 0, edge = finish }) {
  const shape = new Shape();
  const loops = [outline, ...holes];
  const inset = (loop, by) => {
    if (!by) return loop;
    const way = THREE.ShapeUtils.area(loop) > 0 ? 1 : -1;
    return loop.map((p, i) => {
      const a = loop[(i + loop.length - 1) % loop.length];
      const b = loop[(i + 1) % loop.length];
      const d1 = new THREE.Vector2(p.x - a.x, p.y - a.y).normalize();
      const d2 = new THREE.Vector2(b.x - p.x, b.y - p.y).normalize();
      const n = new THREE.Vector2(-d1.y - d2.y, d1.x + d2.x);
      const scale = by / Math.max(0.35, (1 + d1.dot(d2)) / 2) / 2;
      return new THREE.Vector2(p.x + n.x * scale * way, p.y + n.y * scale * way);
    });
  };
  const small = loops.map((l, i) => inset(l, i === 0 ? bevel : -bevel));
  const cut = THREE.ShapeUtils.triangulateShape(small[0], small.slice(1));
  const flat = small.flat();
  for (const side of [1, -1]) {
    const at = shape.points.length;
    shape.points.push(...flat.map((p) => v(p.x, p.y, (side * thick) / 2)));
    for (const [a, b, c] of cut) shape.faces.push(side > 0 ? [at + a, at + b, at + c, finish] : [at + a, at + c, at + b, finish]);
  }
  loops.forEach((loop, l) => {
    const levels = bevel
      ? [[small[l], thick / 2], [loop, thick / 2 - bevel], [loop, bevel - thick / 2], [small[l], -thick / 2]]
      : [[loop, thick / 2], [loop, -thick / 2]];
    const at = shape.points.length;
    for (const [pts, z] of levels) shape.points.push(...pts.map((p) => v(p.x, p.y, z)));
    const n = loop.length;
    const way = THREE.ShapeUtils.area(loop) > 0 === (l === 0);
    for (let i = 0; i < levels.length - 1; i++)
      for (let j = 0; j < n; j++) {
        const [a, b, c, d] = [at + i * n + j, at + i * n + ((j + 1) % n), at + (i + 1) * n + ((j + 1) % n), at + (i + 1) * n + j];
        if (way) shape.faces.push([a, c, b, edge], [a, d, c, edge]);
        else shape.faces.push([a, b, c, edge], [a, c, d, edge]);
      }
  });
  return shape.smooth(38);
}

/** Outline points as plate() takes them. */
export const flat = (points) => points.map(([x, y]) => new THREE.Vector2(x, y));

/** A flat outline with round corners. */
export function rounded(corners, radius, steps = 3) {
  return corners.flatMap((p, i) => {
    const a = new THREE.Vector2(...corners[(i + corners.length - 1) % corners.length]);
    const b = new THREE.Vector2(...corners[(i + 1) % corners.length]);
    const q = new THREE.Vector2(...p);
    const r = Array.isArray(radius) ? radius[i] : radius;
    const from = q.clone().add(a.sub(q).setLength(r));
    const to = q.clone().add(b.sub(q).setLength(r));
    return Array.from({ length: steps + 1 }, (_, k) => {
      const t = k / steps;
      return from.clone().multiplyScalar((1 - t) ** 2).addScaledVector(q, 2 * t * (1 - t)).addScaledVector(to, t * t);
    });
  });
}

/** A block with rounded edges. */
export function block(x, y, z, { finish, round = 0.002 }) {
  return plate(rounded([[-x / 2, -y / 2], [x / 2, -y / 2], [x / 2, y / 2], [-x / 2, y / 2]], round, 2), { thick: z, finish, bevel: round * 0.6 });
}

/** A wire wound around Y. */
export function coil({ radius, wire, height, turns, sides = 6, steps = 14, finish }) {
  const n = Math.round(turns * steps);
  const path = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const a = TAU * turns * t;
    // The first and last turn lie flat
    const flatEnd = Math.min(1, Math.max(0, (t * turns - 0.5) / (turns - 1)));
    return v(Math.cos(a) * radius, flatEnd * height, Math.sin(a) * radius);
  });
  return tube(path, { r: wire, sides, finish, tolerance: 0, fade: 0 });
}

// ---------------------------------------------------------------- placing

/** A matrix that puts Y along `direction` at `place`. `front` says where Z should point. */
export function facing(place, direction, front = null) {
  const y = direction.clone().normalize();
  const hint = front ?? (Math.abs(y.z) < 0.9 ? v(0, 0, 1) : X);
  const x = v(0, 0, 0).crossVectors(y, hint).normalize();
  const z = v(0, 0, 0).crossVectors(x, y);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(place);
}

/** A matrix for flat plates seen from the side: their X runs toward the back, their thickness across. */
export const sideways = (x, y = 0, z = 0) => new THREE.Matrix4().makeBasis(v(0, 0, 1), Y, v(-1, 0, 0)).setPosition(x, y, z);

/** A nut or bolt head with six sides. */
export function nut(place, direction, { across, high, finish = 'chrome', dome = 0 }) {
  const r = across / Math.sqrt(3);
  const shape = lathe([[0, r], [high, r * 0.94], [high, 0]], { sides: 6, finish, crease: 20 });
  if (dome) shape.add(lathe([[high * 0.96, r * 0.76], [high + dome, 0]], { sides: 7, finish, crease: 90 }));
  return shape.move(facing(place, direction));
}

/** A low round head, as on a rivet or a button bolt. */
export function rivet(place, direction, { r, high, finish, sides = 7 }) {
  return lathe([[0, r], [high * 0.62, r * 0.78], [high, 0]], { sides, finish, crease: 70 }).move(facing(place, direction));
}
