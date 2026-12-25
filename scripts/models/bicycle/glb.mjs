/** Writes shapes to a GLB file: 16-bit positions, 8-bit directions and colors. */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const SHORT = 5122;
const BYTE = 5120;
const UBYTE = 5121;
const USHORT = 5123;
const VERTICES = 34962;
const TRIANGLES = 34963;

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function crc(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A PNG one row high. `pixels` are [r, g, b], 0 to 255. */
function strip(pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(pixels.length, 0);
  head.writeUInt32BE(1, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.from([0, ...pixels.flat()]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/**
 * `parts`: [{ name, parent, matrix, shape, slide }]. The matrix places the part in the world; its shape is
 * given in world coordinates too. `slide(i, p)` says where point i goes in one step of a moving part, such as a chain.
 *
 * `finishes`: name -> { color, metal, rough } or { material }. All of the first kind share one material, whose two
 * small pictures hold their colors and gloss, so a part of ten finishes is drawn in one go.
 */
export function writeGlb(file, { parts, empties, finishes, materials, about }) {
  const palette = Object.keys(finishes).filter((f) => !finishes[f].material);
  const chunks = [];
  let size = 0;
  const views = [];
  const accessors = [];
  const store = (buf, extra) => {
    const pad = Buffer.alloc((4 - (buf.length % 4)) % 4);
    views.push({ buffer: 0, byteOffset: size, byteLength: buf.length, ...extra });
    chunks.push(buf, pad);
    size += buf.length + pad.length;
    return views.length - 1;
  };
  const picture = (pixels) => ({ bufferView: store(strip(pixels)), mimeType: 'image/png' });
  const images = [
    picture(palette.map((f) => hex(finishes[f].color))),
    picture(palette.map((f) => [255, Math.round(finishes[f].rough * 255), Math.round(finishes[f].metal * 255)])),
  ];
  const gltf = {
    asset: { version: '2.0', generator: 'scripts/models/bicycle.mjs', extras: about },
    extensionsUsed: ['KHR_mesh_quantization'],
    extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'bicycle', children: [] }],
    meshes: [],
    materials: [
      {
        name: 'parts',
        doubleSided: true,
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } },
      },
      ...materials.map(({ name, color, metal, rough }) => ({
        name,
        doubleSided: true,
        pbrMetallicRoughness: { baseColorFactor: [...hex(color).map((c) => toLinear(c / 255)), 1], metallicFactor: metal, roughnessFactor: rough },
      })),
    ],
    samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }],
    images,
    textures: [{ sampler: 0, source: 0 }, { sampler: 0, source: 1 }],
  };
  const materialOf = (finish) => finishes[finish].material ?? 'parts';
  const tris = {};

  const primitive = (shape, name, inverse, slide) => {
    const ids = new Map();
    const index = [];
    const order = [];
    for (const [a, b, c, f] of shape.faces) {
      if (materialOf(f) !== name) continue;
      for (const i of [a, b, c]) {
        const key = `${i} ${f}`;
        if (!ids.has(key)) {
          ids.set(key, order.length);
          order.push([i, f]);
        }
        index.push(ids.get(key));
      }
    }
    if (!index.length) return null;
    const n = order.length;
    if (n > 65535) throw new Error('Too many points in one part');
    const textured = name === 'parts';
    const stride = textured ? 20 : 16;
    const buf = Buffer.alloc(n * stride);
    const min = [32767, 32767, 32767];
    const max = [-32767, -32767, -32767];
    const short = (x) => {
      if (Math.abs(x) > 1) throw new Error(`Point ${x} m from its part's origin; the format holds 1 m`);
      return Math.round(x * 32767);
    };
    const moved = slide ? Buffer.alloc(n * 8) : null;
    const moveMin = [32767, 32767, 32767];
    const moveMax = [-32767, -32767, -32767];
    order.forEach(([i, f], k) => {
      const p = shape.points[i].clone().applyMatrix4(inverse).toArray();
      const d = shape.normals[i].clone().transformDirection(inverse).toArray();
      const at = k * stride;
      p.forEach((x, c) => {
        buf.writeInt16LE(short(x), at + c * 2);
        min[c] = Math.min(min[c], short(x));
        max[c] = Math.max(max[c], short(x));
      });
      d.forEach((x, c) => buf.writeInt8(Math.round(x * 127), at + 8 + c));
      shape.tints[i].forEach((x, c) => (buf[at + 12 + c] = Math.round(Math.min(1, Math.max(0, x)) * 255)));
      buf[at + 15] = 255;
      if (textured) {
        buf[at + 16] = Math.round(((palette.indexOf(f) + 0.5) / palette.length) * 255);
        buf[at + 17] = 128;
      }
      if (moved)
        slide(i, shape.points[i]).toArray().forEach((x, c) => {
          moved.writeInt16LE(short(x), k * 8 + c * 2);
          moveMin[c] = Math.min(moveMin[c], short(x));
          moveMax[c] = Math.max(moveMax[c], short(x));
        });
    });
    const view = store(buf, { byteStride: stride, target: VERTICES });
    const access = (byteOffset, componentType, type, more = {}) => {
      accessors.push({ bufferView: view, byteOffset, componentType, count: n, type, normalized: true, ...more });
      return accessors.length - 1;
    };
    const attributes = { POSITION: access(0, SHORT, 'VEC3', { min, max }), NORMAL: access(8, BYTE, 'VEC3'), COLOR_0: access(12, UBYTE, 'VEC4') };
    if (textured) attributes.TEXCOORD_0 = access(16, UBYTE, 'VEC2');
    const out = { attributes, material: name === 'parts' ? 0 : 1 + materials.findIndex((m) => m.name === name) };
    if (moved) {
      accessors.push({ bufferView: store(moved, { byteStride: 8, target: VERTICES }), componentType: SHORT, count: n, type: 'VEC3', normalized: true, min: moveMin, max: moveMax });
      out.targets = [{ POSITION: accessors.length - 1 }];
    }
    accessors.push({ bufferView: store(Buffer.from(Uint16Array.from(index).buffer), { target: TRIANGLES }), componentType: USHORT, count: index.length, type: 'SCALAR' });
    out.indices = accessors.length - 1;
    tris[name] = (tris[name] ?? 0) + index.length / 3;
    return out;
  };

  const nodes = new Map([['', 0]]);
  const world = new Map([['', null]]);
  const place = (name, parent, matrix) => {
    const above = world.get(parent);
    const local = above ? above.clone().invert().multiply(matrix) : matrix.clone();
    const node = { name };
    const rounded = local.toArray().map((x) => Number(x.toFixed(7)) + 0);
    if (rounded.some((x, i) => x !== (i % 5 === 0 ? 1 : 0))) node.matrix = rounded;
    gltf.nodes.push(node);
    const at = gltf.nodes.length - 1;
    (gltf.nodes[nodes.get(parent)].children ??= []).push(at);
    nodes.set(name, at);
    world.set(name, matrix);
    return at;
  };
  for (const { name, parent = '', matrix, shape, slide } of parts) {
    const at = place(name, parent, matrix);
    if (!shape) continue;
    const inverse = matrix.clone().invert();
    for (const m of ['parts', ...materials.map((x) => x.name)]) {
      const made = primitive(shape, m, inverse, slide);
      if (!made) continue;
      gltf.meshes.push({ name: `${name}__${m}`, primitives: [made], ...(slide ? { weights: [0] } : {}) });
      gltf.nodes.push({ name: `${name}__${m}`, mesh: gltf.meshes.length - 1 });
      (gltf.nodes[at].children ??= []).push(gltf.nodes.length - 1);
    }
  }
  for (const { name, parent, matrix } of empties) place(name, parent, matrix);

  Object.assign(gltf, { accessors, bufferViews: views, buffers: [{ byteLength: size }] });
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + json.length + 8 + size, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  const middle = Buffer.alloc(8);
  middle.writeUInt32LE(size, 0);
  middle.write('BIN\0', 4);
  writeFileSync(file, Buffer.concat([head, json, middle, ...chunks]));
  return { bytes: 28 + json.length + size, triangles: tris };
}
