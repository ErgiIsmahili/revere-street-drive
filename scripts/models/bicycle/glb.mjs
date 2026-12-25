/** Writes shapes to a GLB file: 16-bit positions, 8-bit directions and colors, packed (see pack.mjs). */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { packPoints, packTriangles } from './pack.mjs';

const BYTE = 5120;
const UBYTE = 5121;
const SHORT = 5122;
const USHORT = 5123;
const PACKED = 'EXT_meshopt_compression';

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function crc(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A PNG picture one row high. `pixels` are [r, g, b], 0 to 255. */
function strip(pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(pixels.length, 0);
  head.writeUInt32BE(1, 4);
  head.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.from([0, ...pixels.flat()]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** -1 to 1 m as a 16-bit number. */
function short(x) {
  if (Math.abs(x) > 1) throw new Error(`A point lies ${x} m from the origin of its part; the format holds 1 m`);
  return Math.round(x * 32767);
}

/** The points of one material in a shape, each once for every finish it has. */
function pick(shape, wanted) {
  const ids = new Map();
  const points = [];
  const index = [];
  for (const [a, b, c, finish] of shape.faces) {
    if (!wanted(finish)) continue;
    for (const i of [a, b, c]) {
      const key = `${i} ${finish}`;
      if (!ids.has(key)) {
        ids.set(key, points.length);
        points.push([i, finish]);
      }
      index.push(ids.get(key));
    }
  }
  if (points.length > 65535) throw new Error('Too many points in one part');
  return { points, index: Uint16Array.from(index) };
}

/**
 * `parts`: [{ name, parent, matrix, shape, slide, extras }]. The matrix places the part in the world, and its shape is given
 * in world coordinates too. `slide(i, p)` says how far point i goes in one step of a moving part, such as a chain, and
 * `extras` are notes for the game.
 * `empties` are named places without a shape.
 *
 * `finishes`: name -> { color, metal, rough } or { material }. All of the first kind share one material, whose two
 * small pictures hold their colors and gloss, so a part of ten finishes is drawn in one go. `thin` ones are left
 * out of the sun's shadow, which the game sees in the alpha of the vertex colors.
 */
export function writeGlb(file, { parts, empties, finishes, materials, about }) {
  const palette = Object.keys(finishes).filter((f) => !finishes[f].material);
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  let size = 0;
  let unpacked = 0;

  const append = (buf) => {
    const at = size;
    const pad = Buffer.alloc((4 - (buf.length % 4)) % 4);
    chunks.push(buf, pad);
    size += buf.length + pad.length;
    return at;
  };
  const storePacked = (packed, count, byteStride, mode, extra) => {
    const buffers = { buffer: 0, byteOffset: append(packed), byteLength: packed.length, byteStride, count, mode };
    const byteLength = count * byteStride;
    bufferViews.push({ buffer: 1, byteOffset: unpacked, byteLength, ...extra, extensions: { [PACKED]: buffers } });
    unpacked += Math.ceil(byteLength / 4) * 4;
    return bufferViews.length - 1;
  };
  const storePoints = (buf, stride) => storePacked(packPoints(buf, stride), buf.length / stride, stride, 'ATTRIBUTES', { byteStride: stride, target: 34962 });
  const accessor = (a) => accessors.push(a) - 1;
  const picture = (pixels) => {
    const png = strip(pixels);
    bufferViews.push({ buffer: 0, byteOffset: append(png), byteLength: png.length });
    return { bufferView: bufferViews.length - 1, mimeType: 'image/png' };
  };
  const images = [
    picture(palette.map((f) => hex(finishes[f].color))),
    picture(palette.map((f) => [255, Math.round(finishes[f].rough * 255), Math.round(finishes[f].metal * 255)])),
  ];

  const primitive = (shape, inverse, slide, material) => {
    const name = material?.name ?? 'parts';
    const { points, index } = pick(shape, (f) => (finishes[f].material ?? 'parts') === name);
    if (!index.length) return null;
    const count = points.length;
    const bounds = () => ({ min: [32767, 32767, 32767], max: [-32767, -32767, -32767] });
    const write = (buf, at, xyz, box) =>
      xyz.forEach((x, c) => {
        const s = short(x);
        buf.writeInt16LE(s, at + c * 2);
        box.min[c] = Math.min(box.min[c], s);
        box.max[c] = Math.max(box.max[c], s);
      });
    const stride = material ? 16 : 20;
    const buf = Buffer.alloc(count * stride);
    const box = bounds();
    points.forEach(([i, finish], k) => {
      const at = k * stride;
      write(buf, at, shape.points[i].clone().applyMatrix4(inverse).toArray(), box);
      shape.normals[i].clone().transformDirection(inverse).toArray().forEach((x, c) => buf.writeInt8(Math.round(x * 127), at + 8 + c));
      shape.tints[i].forEach((x, c) => (buf[at + 12 + c] = Math.round(Math.min(1, x) * 255)));
      buf[at + 15] = finishes[finish].thin ? 0 : 255;
      if (!material) buf.set([Math.round(((palette.indexOf(finish) + 0.5) / palette.length) * 255), 128], at + 16);
    });
    const bufferView = storePoints(buf, stride);
    const part = (byteOffset, componentType, type, more) => accessor({ bufferView, byteOffset, componentType, count, type, normalized: true, ...more });
    const attributes = { POSITION: part(0, SHORT, 'VEC3', box), NORMAL: part(8, BYTE, 'VEC3'), COLOR_0: part(12, UBYTE, 'VEC4') };
    if (!material) attributes.TEXCOORD_0 = part(16, UBYTE, 'VEC2');
    const indices = accessor({ bufferView: storePacked(packTriangles(index), index.length, 2, 'TRIANGLES', { target: 34963 }), componentType: USHORT, count: index.length, type: 'SCALAR' });
    const made = { attributes, indices, material: material ? 1 + materials.indexOf(material) : 0 };
    if (slide) {
      const moves = Buffer.alloc(count * 8);
      const reach = bounds();
      points.forEach(([i], k) => write(moves, k * 8, slide(i, shape.points[i]).toArray(), reach));
      made.targets = [{ POSITION: accessor({ bufferView: storePoints(moves, 8), componentType: SHORT, count, type: 'VEC3', normalized: true, ...reach }) }];
    }
    return made;
  };

  const nodes = [{ name: 'bicycle', children: [] }];
  const meshes = [];
  const placed = new Map([['', { at: 0, matrix: null }]]);
  const place = (name, parent, matrix, extras) => {
    const above = placed.get(parent);
    const local = above.matrix ? above.matrix.clone().invert().multiply(matrix) : matrix;
    const at = nodes.push({ name, matrix: local.toArray().map((x) => Number(x.toFixed(7)) + 0), extras }) - 1;
    (nodes[above.at].children ??= []).push(at);
    placed.set(name, { at, matrix });
    return at;
  };
  for (const { name, parent = '', matrix, shape, slide, extras } of parts) {
    const at = place(name, parent, matrix, extras);
    if (!shape) continue;
    for (const material of [null, ...materials]) {
      const made = primitive(shape, matrix.clone().invert(), slide, material);
      if (!made) continue;
      const called = `${name}__${material?.name ?? 'parts'}`;
      meshes.push({ name: called, primitives: [made], ...(slide && { weights: [0] }) });
      (nodes[at].children ??= []).push(nodes.push({ name: called, mesh: meshes.length - 1 }) - 1);
    }
  }
  for (const { name, parent, matrix } of empties) place(name, parent, matrix);

  const json = JSON.stringify({
    asset: { version: '2.0', generator: 'scripts/models/bicycle.mjs', extras: about },
    extensionsUsed: ['KHR_mesh_quantization', PACKED],
    extensionsRequired: ['KHR_mesh_quantization', PACKED],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes,
    meshes,
    materials: [
      { name: 'parts', doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } } },
      ...materials.map(({ name, color, rough }) => ({
        name,
        doubleSided: true,
        pbrMetallicRoughness: { baseColorFactor: [...hex(color).map((c) => toLinear(c / 255)), 1], metallicFactor: 0, roughnessFactor: rough },
      })),
    ],
    samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }],
    images,
    textures: [{ sampler: 0, source: 0 }, { sampler: 0, source: 1 }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: size }, { byteLength: unpacked, extensions: { [PACKED]: { fallback: true } } }],
  });
  const text = Buffer.from(json.padEnd(Math.ceil(Buffer.byteLength(json) / 4) * 4));
  const word = (...numbers) => Buffer.from(Uint32Array.from(numbers).buffer);
  const JSON_CHUNK = 0x4e4f534a;
  const BIN_CHUNK = 0x004e4942;
  const total = 28 + text.length + size;
  writeFileSync(file, Buffer.concat([word(0x46546c67, 2, total, text.length, JSON_CHUNK), text, word(size, BIN_CHUNK), ...chunks]));
  return total;
}
