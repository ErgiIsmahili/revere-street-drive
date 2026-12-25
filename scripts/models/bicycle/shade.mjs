/**
 * Soft shade where parts are close together, kept in the points of the model. It costs nothing to draw, and
 * without it thin tubes look as if they float next to each other.
 */

/** Triangles sorted into boxes, to find quickly what a line runs into. */
class Boxes {
  constructor(triangles) {
    this.t = triangles;
    const n = triangles.length / 9;
    this.order = Uint32Array.from({ length: n }, (_, i) => i);
    this.middle = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) this.middle[i * 3 + k] = (triangles[i * 9 + k] + triangles[i * 9 + 3 + k] + triangles[i * 9 + 6 + k]) / 3;
    this.nodes = [];
    this.build(0, n);
  }

  build(from, to) {
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++)
      for (let c = 0; c < 9; c++) {
        const x = this.t[this.order[i] * 9 + c];
        if (x < box[c % 3]) box[c % 3] = x;
        if (x > box[3 + (c % 3)]) box[3 + (c % 3)] = x;
      }
    const node = { box, from, to, left: null, right: null };
    this.nodes.push(node);
    if (to - from > 4) {
      const size = [0, 1, 2].map((k) => box[3 + k] - box[k]);
      const k = size.indexOf(Math.max(...size));
      this.order.subarray(from, to).sort((a, b) => this.middle[a * 3 + k] - this.middle[b * 3 + k]);
      const half = (from + to) >> 1;
      node.left = this.build(from, half);
      node.right = this.build(half, to);
    }
    return node;
  }

  /** How far a line from o in direction d goes before it hits something, at most `far`. */
  hit(o, d, far) {
    const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
    const stack = [this.nodes[0]];
    while (stack.length) {
      const node = stack.pop();
      let near = 0;
      let end = far;
      for (let k = 0; k < 3; k++) {
        const a = (node.box[k] - o[k]) * inv[k];
        const b = (node.box[k + 3] - o[k]) * inv[k];
        near = Math.max(near, Math.min(a, b));
        end = Math.min(end, Math.max(a, b));
      }
      if (near > end) continue;
      if (node.left) {
        stack.push(node.left, node.right);
        continue;
      }
      for (let i = node.from; i < node.to; i++) far = Math.min(far, this.meet(this.order[i] * 9, o, d, far));
    }
    return far;
  }

  meet(at, o, d, far) {
    const t = this.t;
    const ax = t[at], ay = t[at + 1], az = t[at + 2];
    const e1x = t[at + 3] - ax, e1y = t[at + 4] - ay, e1z = t[at + 5] - az;
    const e2x = t[at + 6] - ax, e2y = t[at + 7] - ay, e2z = t[at + 8] - az;
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-14) return far;
    const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
    const u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) return far;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const w = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (w < 0 || u + w > 1) return far;
    const dist = (e2x * qx + e2y * qy + e2z * qz) / det;
    return dist > 1e-6 && dist < far ? dist : far;
  }
}

/** Directions spread evenly over the half of the sky a surface faces, more of them straight ahead. */
function directions(count) {
  return Array.from({ length: count }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / count);
    const a = i * 2.399963;
    return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)];
  });
}

/**
 * Darkens the points of `shapes` by how much of the sky the shapes in `around` hide from them.
 * `far` is how close something has to be to count. `depth(finish)` says how dark the darkest corner gets.
 */
export function shade(shapes, around, depth, { rays = 96, far = 0.16 } = {}) {
  const triangles = [];
  for (const s of around) for (const [a, b, c] of s.faces) for (const i of [a, b, c]) triangles.push(s.points[i].x, s.points[i].y, s.points[i].z);
  const boxes = new Boxes(Float64Array.from(triangles));
  const ways = directions(rays);
  for (const s of shapes) {
    const finish = [];
    for (const [a, b, c, f] of s.faces) finish[a] = finish[b] = finish[c] = f;
    s.points.forEach((p, i) => {
      const n = s.normals[i];
      const flat = Math.abs(n.x) < 0.8;
      // Two directions along the surface
      let tx = flat ? 0 : n.z, ty = flat ? -n.z : 0, tz = flat ? n.y : -n.x;
      const l = Math.hypot(tx, ty, tz);
      tx /= l; ty /= l; tz /= l;
      const bx = n.y * tz - n.z * ty, by = n.z * tx - n.x * tz, bz = n.x * ty - n.y * tx;
      const o = [p.x + n.x * 6e-4, p.y + n.y * 6e-4, p.z + n.z * 6e-4];
      let hidden = 0;
      for (const [x, y, z] of ways) {
        const d = [tx * x + bx * y + n.x * z, ty * x + by * y + n.y * z, tz * x + bz * y + n.z * z];
        const t = boxes.hit(o, d, far);
        hidden += (1 - t / far) ** 0.7;
      }
      const light = 1 - depth(finish[i]) * Math.min(1, (hidden / rays) * 1.15);
      s.tints[i] = s.tints[i].map((c) => c * light);
    });
  }
}
