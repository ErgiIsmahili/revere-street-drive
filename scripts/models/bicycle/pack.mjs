/**
 * Packs points and triangles the way EXT_meshopt_compression describes, which the game's model loader can read.
 * Both functions only write what that format allows; the decoder decides what it means.
 */

/**
 * Points: each byte of a point as its difference from the point before, sixteen at a time in as few bits as fit.
 * `stride` is the size of one point in bytes.
 */
export function packPoints(data, stride) {
  const count = data.length / stride;
  const out = [0xa0];
  const most = Math.min(256, (8192 / stride) & ~15);
  let before = data.subarray(0, stride);
  for (let from = 0; from < count; from += most) {
    const n = Math.min(most, count - from);
    const groups = Math.ceil(n / 16);
    for (let k = 0; k < stride; k++) {
      const steps = new Uint8Array(groups * 16);
      let last = before[k];
      for (let i = 0; i < n; i++) {
        const now = data[(from + i) * stride + k];
        const step = ((now - last) << 24) >> 24;
        steps[i] = (step << 1) ^ (step >> 7);
        last = now;
      }
      const sizes = new Uint8Array(Math.ceil(groups / 4));
      const body = [];
      for (let g = 0; g < groups; g++) {
        const group = steps.subarray(g * 16, g * 16 + 16);
        const [size, bytes] = packGroup(group);
        sizes[g >> 2] |= size << ((g & 3) * 2);
        body.push(...bytes);
      }
      out.push(...sizes, ...body);
    }
    before = data.subarray((from + n - 1) * stride, (from + n) * stride);
  }
  // The end holds the first point, and is at least 32 bytes long
  out.push(...new Uint8Array(Math.max(0, 32 - stride)), ...data.subarray(0, stride));
  return Buffer.from(out);
}

/** Sixteen small numbers in 0, 2, 4 or 8 bits each. Those that do not fit follow after, whole. */
function packGroup(group) {
  if (group.every((x) => x === 0)) return [0, []];
  let best = [3, [...group]];
  for (const [size, bits] of [[1, 2], [2, 4]]) {
    const full = (1 << bits) - 1;
    const bytes = [];
    for (let i = 0; i < 16; i += 8 / bits) {
      let b = 0;
      for (let k = 0; k < 8 / bits; k++) b = (b << bits) | Math.min(full, group[i + k]);
      bytes.push(b);
    }
    bytes.push(...group.filter((x) => x >= full));
    if (bytes.length < best[1].length) best = [size, bytes];
  }
  return best;
}

/** Common pairs of recently used points, as the format's own encoder has them. */
const PAIRS = [0x00, 0x76, 0x87, 0x56, 0x67, 0x78, 0xa9, 0x86, 0x65, 0x89, 0x68, 0x98, 0x01, 0x69, 0, 0];

/** Triangles: mostly "the edge from three triangles ago and the next new point", in one byte. */
export function packTriangles(index) {
  const codes = [];
  const data = [];
  const edges = [];
  const points = [];
  let next = 0;
  let last = 0;
  const number = (i) => {
    const step = i - last;
    let z = ((step << 1) ^ (step >> 31)) >>> 0;
    do {
      data.push((z & 127) | (z > 127 ? 128 : 0));
      z >>>= 7;
    } while (z);
    last = i;
  };
  const recent = (list, size, same) => {
    for (let k = 0; k < Math.min(size, list.length); k++) if (same(list[list.length - 1 - k])) return k;
    return -1;
  };
  const seen = (i) => recent(points, 16, (p) => p === i);
  for (let t = 0; t < index.length; t += 3) {
    const corners = [index[t], index[t + 1], index[t + 2]];
    let edge = -1;
    let turn = 0;
    for (let r = 0; r < 3 && edge < 0; r++) {
      edge = recent(edges, 15, ([p, q]) => p === corners[r] && q === corners[(r + 1) % 3]);
      if (edge >= 0) turn = r;
    }
    if (edge >= 0) {
      const [a, b, c] = [0, 1, 2].map((k) => corners[(turn + k) % 3]);
      const old = seen(c);
      let code = old >= 1 && old < 13 ? old : 15;
      if (code === 15 && c === next) {
        next++;
        code = 0;
      } else if (code === 15 && c + 1 === last) {
        code = 13;
        last = c;
      } else if (code === 15 && c === last + 1) {
        code = 14;
        last = c;
      }
      codes.push((edge << 4) | code);
      if (code === 15) number(c);
      if (code === 0 || code >= 13) points.push(c);
      edges.push([c, b], [a, c]);
      continue;
    }
    // A triangle that shares no recent edge. Start with a new point if it has one.
    const first = Math.max(0, corners.indexOf(next));
    const [a, b, c] = [0, 1, 2].map((k) => corners[(first + k) % 3]);
    const recentB = seen(b);
    const recentC = seen(c);
    const codeA = a === next ? (next++, 0) : 15;
    const place = (i, old) => (old >= 0 && old < 14 ? old + 1 : i === next ? (next++, 0) : 15);
    const codeB = place(b, recentB);
    const codeC = place(c, recentC);
    const pair = (codeB << 4) | codeC;
    const known = PAIRS.indexOf(pair);
    if (codeA === 0 && known >= 0 && known < 14) codes.push(0xf0 | known);
    else {
      codes.push(codeA === 0 ? 0xfe : 0xff);
      data.push(pair);
    }
    if (codeA === 15) number(a);
    if (codeB === 15) number(b);
    if (codeC === 15) number(c);
    points.push(a);
    if (codeB === 0 || codeB === 15) points.push(b);
    if (codeC === 0 || codeC === 15) points.push(c);
    edges.push([b, a], [c, b], [a, c]);
  }
  return Buffer.from([0xe1, ...codes, ...data, ...PAIRS]);
}
