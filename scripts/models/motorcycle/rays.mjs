/** Finds out whether a straight line through a pile of triangles is free. Used for shadows in corners. */

/** `corners` holds nine numbers per triangle. */
export function makeRayTester(corners) {
  const n = corners.length / 9;
  const order = Uint32Array.from({ length: n }, (_, i) => i);
  const low = new Float32Array(n * 3);
  const high = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    for (let a = 0; a < 3; a++) {
      const [p, q, r] = [corners[t * 9 + a], corners[t * 9 + 3 + a], corners[t * 9 + 6 + a]];
      low[t * 3 + a] = Math.min(p, q, r);
      high[t * 3 + a] = Math.max(p, q, r);
    }
  }
  // A tree of boxes: `first` is the first child, or the first triangle where `count` is not 0
  const box = new Float32Array(n * 12);
  const first = new Int32Array(n * 2);
  const count = new Int32Array(n * 2);
  let nodes = 1;
  const todo = [[0, 0, n]];
  while (todo.length) {
    const [id, from, to] = todo.pop();
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = from; i < to; i++) {
      for (let a = 0; a < 3; a++) {
        b[a] = Math.min(b[a], low[order[i] * 3 + a]);
        b[a + 3] = Math.max(b[a + 3], high[order[i] * 3 + a]);
      }
    }
    box.set(b, id * 6);
    if (to - from <= 4) {
      first[id] = from;
      count[id] = to - from;
      continue;
    }
    const cut = cheapestCut(order, low, high, from, to);
    let mid = from;
    if (cut) {
      for (let i = from; i < to; i++) {
        const t = order[i];
        if (low[t * 3 + cut.axis] + high[t * 3 + cut.axis] < cut.at * 2) {
          order[i] = order[mid];
          order[mid++] = t;
        }
      }
    }
    if (mid === from || mid === to) mid = (from + to) >> 1;
    first[id] = nodes;
    todo.push([nodes, from, mid], [nodes + 1, mid, to]);
    nodes += 2;
  }
  const tri = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) tri.set(corners.subarray(order[i] * 9, order[i] * 9 + 9), i * 9);

  const stack = new Int32Array(128);
  /** The distance to the nearest triangle that way, or `reach` when there is none. With `any`, the first one found. */
  return function hit(ox, oy, oz, dx, dy, dz, reach, any = true) {
    const [ix, iy, iz] = [1 / dx, 1 / dy, 1 / dz];
    let best = reach;
    let top = 0;
    stack[top++] = 0;
    while (top) {
      const id = stack[--top];
      const b = id * 6;
      let p = (box[b] - ox) * ix;
      let q = (box[b + 3] - ox) * ix;
      let near = Math.min(p, q);
      let far = Math.max(p, q);
      p = (box[b + 1] - oy) * iy;
      q = (box[b + 4] - oy) * iy;
      near = Math.max(near, Math.min(p, q));
      far = Math.min(far, Math.max(p, q));
      p = (box[b + 2] - oz) * iz;
      q = (box[b + 5] - oz) * iz;
      near = Math.max(near, Math.min(p, q), 0);
      far = Math.min(far, Math.max(p, q));
      if (far < near || near > best) continue;
      if (!count[id]) {
        stack[top++] = first[id];
        stack[top++] = first[id] + 1;
        continue;
      }
      for (let i = first[id], end = i + count[id]; i < end; i++) {
        const o = i * 9;
        const [ax, ay, az] = [tri[o], tri[o + 1], tri[o + 2]];
        const [ux, uy, uz] = [tri[o + 3] - ax, tri[o + 4] - ay, tri[o + 5] - az];
        const [vx, vy, vz] = [tri[o + 6] - ax, tri[o + 7] - ay, tri[o + 8] - az];
        const px = dy * vz - dz * vy;
        const py = dz * vx - dx * vz;
        const pz = dx * vy - dy * vx;
        const det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-14) continue;
        const [tx, ty, tz] = [ox - ax, oy - ay, oz - az];
        const u = (tx * px + ty * py + tz * pz) / det;
        if (u < -1e-5 || u > 1.00001) continue;
        const qx = ty * uz - tz * uy;
        const qy = tz * ux - tx * uz;
        const qz = tx * uy - ty * ux;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < -1e-5 || u + v > 1.00001) continue;
        const t = (vx * qx + vy * qy + vz * qz) / det;
        if (t > 1e-6 && t < best) {
          best = t;
          if (any) return best;
        }
      }
    }
    return best;
  };
}

/** Where to cut a group of triangles in two so that rays have the least to do, trying 12 places on each axis. */
function cheapestCut(order, low, high, from, to) {
  const CUTS = 12;
  let best = null;
  for (let axis = 0; axis < 3; axis++) {
    let [start, end] = [1e9, -1e9];
    for (let i = from; i < to; i++) {
      const c = (low[order[i] * 3 + axis] + high[order[i] * 3 + axis]) / 2;
      start = Math.min(start, c);
      end = Math.max(end, c);
    }
    if (end - start < 1e-9) continue;
    const bins = Array.from({ length: CUTS }, emptyBin);
    for (let i = from; i < to; i++) {
      const t = order[i];
      const c = (low[t * 3 + axis] + high[t * 3 + axis]) / 2;
      const bin = bins[Math.min(CUTS - 1, Math.floor(((c - start) / (end - start)) * CUTS))];
      bin.n++;
      for (let a = 0; a < 3; a++) {
        bin.low[a] = Math.min(bin.low[a], low[t * 3 + a]);
        bin.high[a] = Math.max(bin.high[a], high[t * 3 + a]);
      }
    }
    const after = [];
    for (let k = CUTS - 1, sum = emptyBin(); k > 0; k--) after[k] = sum = joinBins(sum, bins[k]);
    for (let k = 1, sum = emptyBin(); k < CUTS; k++) {
      sum = joinBins(sum, bins[k - 1]);
      if (!sum.n || !after[k].n) continue;
      const cost = surface(sum) * sum.n + surface(after[k]) * after[k].n;
      if (!best || cost < best.cost) best = { cost, axis, at: start + ((end - start) * k) / CUTS };
    }
  }
  return best;
}

const emptyBin = () => ({ n: 0, low: [1e9, 1e9, 1e9], high: [-1e9, -1e9, -1e9] });
const joinBins = (p, q) => ({
  n: p.n + q.n,
  low: p.low.map((v, a) => Math.min(v, q.low[a])),
  high: p.high.map((v, a) => Math.max(v, q.high[a])),
});
const surface = ({ low, high }) => {
  const [x, y, z] = [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
  return x * y + y * z + z * x;
};

/** `n` directions spread evenly in all directions, in an order that keeps any part of the list even too. */
export function directions(n) {
  const all = Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * i + 1) / n;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(i * 2.399963) * r, y, Math.sin(i * 2.399963) * r];
  });
  for (let i = n - 1; i > 0; i--) {
    const j = (i * 7919) % (i + 1);
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}
