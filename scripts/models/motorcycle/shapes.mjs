/** Small tools for shapes. A piece is { id, group, look, index, position, normal, uv }, in meters. */

export function count(pieces) {
  return pieces.reduce((sum, p) => sum + p.index.length / 3, 0);
}

/** Calls `f` with every point of a flat list of them, and returns the list of what it gave back. */
export function each3(list, f) {
  const out = new Float32Array(list.length);
  for (let i = 0; i < list.length; i += 3) out.set(f(list.subarray(i, i + 3)), i);
  return out;
}

/** The three corners of every triangle one after the other, for makeRayTester(). */
export function cornersOf(pieces) {
  const out = new Float32Array(count(pieces) * 9);
  let at = 0;
  for (const { index, position } of pieces) {
    for (const v of index) {
      out.set(position.subarray(v * 3, v * 3 + 3), at);
      at += 3;
    }
  }
  return out;
}

/** Which way the triangle at `t` in the index faces. As long as it is large. */
export function facing(index, position, t) {
  const [a, b, c] = [0, 1, 2].map((k) => index[t + k] * 3);
  const u = [0, 1, 2].map((k) => position[b + k] - position[a + k]);
  const v = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

/** Soft all over: at each point the average of the triangles around it. */
function softNormals(index, position) {
  const normal = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const n = facing(index, position, t);
    for (let k = 0; k < 9; k++) normal[index[t + Math.floor(k / 3)] * 3 + (k % 3)] += n[k % 3];
  }
  return each3(normal, (n) => {
    const size = Math.hypot(...n) || 1;
    return n.map((v) => v / size);
  });
}

/**
 * New normals for machined and cast parts, whose own ones no longer fit once small triangles are gone: large faces
 * stay flat, soft bends stay soft, and anything sharper than 50 degrees becomes an edge.
 */
export function crisp(piece) {
  const { index, position, uv } = piece;
  const faces = Array.from({ length: index.length / 3 }, (_, t) => facing(index, position, t * 3));
  const sizes = faces.map((f) => Math.hypot(...f) || 1);
  const place = (v) => [0, 1, 2].map((a) => Math.round(position[v * 3 + a] * 2e5)).join();
  const around = new Map();
  index.forEach((v, i) => {
    const key = place(v);
    if (!around.has(key)) around.set(key, []);
    around.get(key).push(Math.floor(i / 3));
  });
  const out = { index: new Uint32Array(index.length), position: [], normal: [], uv: [] };
  const made = new Map();
  index.forEach((v, i) => {
    const t = Math.floor(i / 3);
    const n = [0, 0, 0];
    for (const other of around.get(place(v))) {
      const [f, own] = [faces[other], faces[t]];
      const bend = (f[0] * own[0] + f[1] * own[1] + f[2] * own[2]) / (sizes[other] * sizes[t]);
      if (bend > 0.643) f.forEach((x, a) => (n[a] += x));
    }
    const size = Math.hypot(...n) || 1;
    const picture = uv ? [uv[v * 2], uv[v * 2 + 1]] : [];
    const key = [place(v), ...n.map((x) => Math.round((x / size) * 50)), ...picture].join();
    if (!made.has(key)) {
      made.set(key, out.position.length / 3);
      out.position.push(...position.subarray(v * 3, v * 3 + 3));
      out.normal.push(...n.map((x) => x / size));
      out.uv.push(...picture);
    }
    out.index[i] = made.get(key);
  });
  return { ...piece, index: out.index, position: Float32Array.from(out.position), normal: Float32Array.from(out.normal), uv: uv && Float32Array.from(out.uv) };
}

/**
 * A piece from a grid of points, `across` of them in each row. `at(i, j)` gives a point and its place on the
 * texture. Seen from outside, rows run from left to right and lie on top of each other. `closed` ones go around.
 */
export function gridOf(across, rows, at, { closed = false, ...about }) {
  const points = Array.from({ length: across * rows }, (_, n) => at(n % across, Math.floor(n / across)));
  const index = [];
  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i < (closed ? across : across - 1); i++) {
      const [a, b] = [j * across + i, j * across + ((i + 1) % across)];
      index.push(a, b, a + across, b, b + across, a + across);
    }
  }
  const position = Float32Array.from(points.flatMap(([x, y, z]) => [x, y, z]));
  const uv = Float32Array.from(points.flatMap(([, , , u = 0, v = 0]) => [u, v]));
  return { index: Uint32Array.from(index), position, normal: softNormals(index, position), uv, ...about };
}
