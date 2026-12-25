/** Reads Draco-packed GLB files and writes small ones the way the garage's cars are packed. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const DRACO = join(dirname(fileURLToPath(import.meta.url)), '../../../public/draco');

/** Every shape in a Draco-packed GLB, as { material, index, POSITION, NORMAL, TEXCOORD_0 }. */
export async function readDraco(file) {
  const bytes = readFileSync(file);
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  const bin = bytes.subarray(28 + jsonLength);
  const draco = await loadDraco();
  const shapes = [];
  for (const prim of json.meshes.flatMap((m) => m.primitives)) {
    const packed = prim.extensions.KHR_draco_mesh_compression;
    const view = json.bufferViews[packed.bufferView];
    const data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const decoder = new draco.Decoder();
    const buffer = new draco.DecoderBuffer();
    buffer.Init(new Int8Array(data), data.length);
    const mesh = new draco.Mesh();
    const status = decoder.DecodeBufferToMesh(buffer, mesh);
    if (!status.ok()) throw new Error(status.error_msg());
    const copy = (bytesNeeded, fill, Heap, heap) => {
      const at = draco._malloc(bytesNeeded);
      fill(at);
      const out = new Heap(draco[heap].buffer, at, bytesNeeded / 4).slice();
      draco._free(at);
      return out;
    };
    const indexBytes = mesh.num_faces() * 12;
    const shape = {
      material: json.materials[prim.material].name.replace(/\.001$/, ''),
      index: copy(indexBytes, (at) => decoder.GetTrianglesUInt32Array(mesh, indexBytes, at), Uint32Array, 'HEAPU32'),
    };
    for (const [name, id] of Object.entries(packed.attributes)) {
      const attribute = decoder.GetAttributeByUniqueId(mesh, id);
      const size = mesh.num_points() * attribute.num_components() * 4;
      shape[name] = copy(size, (at) => decoder.GetAttributeDataArrayForAllPoints(mesh, attribute, draco.DT_FLOAT32, size, at), Float32Array, 'HEAPF32');
    }
    shapes.push(shape);
  }
  return { shapes, credit: json.asset.extras };
}

/** The decoder the game itself uses. It is an old-style script, so it cannot be imported from this project. */
function loadDraco() {
  const module = { exports: {} };
  const code = readFileSync(join(DRACO, 'draco_wasm_wrapper.js'), 'utf8');
  new Function('module', 'exports', 'require', '__dirname', code)(module, module.exports, createRequire(import.meta.url), DRACO);
  return module.exports({ wasmBinary: readFileSync(join(DRACO, 'draco_decoder.wasm')) });
}

/** Takes a shape apart where nothing touches. Each piece is { id: 'material:number', index, position, normal, uv }. */
export function piecesOf({ material, index, POSITION, NORMAL, TEXCOORD_0 }) {
  const parent = Uint32Array.from({ length: POSITION.length / 3 }, (_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const corner = new Map();
  for (let i = 0; i < parent.length; i++) {
    const key = [0, 1, 2].map((a) => Math.round(POSITION[i * 3 + a] * 1e5)).join();
    if (corner.has(key)) parent[i] = corner.get(key);
    else corner.set(key, i);
  }
  for (let t = 0; t < index.length; t += 3) {
    for (const k of [1, 2]) parent[root(index[t + k])] = root(index[t]);
  }
  const lists = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const r = root(index[t]);
    if (!lists.has(r)) lists.set(r, []);
    lists.get(r).push(index[t], index[t + 1], index[t + 2]);
  }
  return [...lists.values()].map((corners, i) => ({
    id: `${material}:${i}`,
    material,
    ...compact({ index: Uint32Array.from(corners), position: POSITION, normal: NORMAL, uv: TEXCOORD_0 }),
  }));
}

/** Drops the points no triangle uses. Works on any set of per-point lists next to `index`. */
export function compact({ index, ...lists }) {
  const at = new Map();
  const used = [];
  const next = index.map((v) => {
    if (!at.has(v)) {
      at.set(v, used.length);
      used.push(v);
    }
    return at.get(v);
  });
  const out = { index: next };
  const points = lists.position.length / 3;
  for (const [name, list] of Object.entries(lists)) {
    if (!list) continue;
    const size = list.length / points;
    out[name] = new Float32Array(used.length * size);
    used.forEach((v, i) => out[name].set(list.subarray(v * size, v * size + size), i * size));
  }
  return out;
}

const FLOATS = { FLOAT: 5126, USHORT: 5123, SHORT: 5122, UBYTE: 5121 };

/**
 * Writes a GLB with meshopt compression. `nodes` is a tree of { name, position, rotation, extras, children, meshes }, a
 * mesh is { material, index, position, normal, uv, shade } with `shade` from 0 to 1 per point, and `materials`
 * and `images` ({ bytes, type }) are as in glTF.
 */
export function writeGLB(file, { nodes, materials, textures, images, samplers, credit, encoder }) {
  const json = {
    asset: { version: '2.0', generator: 'scripts/models/motorcycle', extras: credit },
    extensionsUsed: ['EXT_meshopt_compression', 'EXT_texture_webp', 'KHR_mesh_quantization'],
    extensionsRequired: ['EXT_meshopt_compression', 'EXT_texture_webp', 'KHR_mesh_quantization'],
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    materials,
    textures,
    samplers,
    images: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  const chunks = [];
  let size = 0;
  let unpacked = 0;
  const append = (bytes) => {
    const at = size;
    const rest = (4 - (bytes.length & 3)) & 3;
    chunks.push(bytes, Buffer.alloc(rest));
    size += bytes.length + rest;
    return at;
  };
  for (const { bytes, type } of images) {
    json.images.push({ bufferView: json.bufferViews.length, mimeType: type });
    json.bufferViews.push({ buffer: 0, byteOffset: append(bytes), byteLength: bytes.length });
  }
  const view = (data, count, stride, mode, filter) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const packed = encoder.encodeGltfBuffer(bytes, count, stride, mode, 0);
    const at = append(packed);
    json.bufferViews.push({
      buffer: 1,
      byteOffset: unpacked,
      byteLength: bytes.length,
      ...(mode === 'ATTRIBUTES' ? { byteStride: stride, target: 34962 } : { target: 34963 }),
      extensions: {
        EXT_meshopt_compression: { buffer: 0, byteOffset: at, byteLength: packed.length, byteStride: stride, mode, count, ...(filter && { filter }) },
      },
    });
    unpacked += (bytes.length + 3) & ~3;
    return json.bufferViews.length - 1;
  };
  const accessor = (bufferView, count, type, componentType, more) => {
    json.accessors.push({ bufferView, count, type, componentType, ...more });
    return json.accessors.length - 1;
  };

  const addMesh = (mesh) => {
    const { index, position, normal, uv, shade } = tidy(mesh, encoder);
    const count = position.length / 3;
    // Positions become whole numbers in a box around the shape, and the node scales them back
    const low = [1e9, 1e9, 1e9];
    const high = [-1e9, -1e9, -1e9];
    position.forEach((v, i) => {
      low[i % 3] = Math.min(low[i % 3], v);
      high[i % 3] = Math.max(high[i % 3], v);
    });
    const step = GRID;
    const base = low.map((v) => Math.floor(v / step));
    const whole = new Uint16Array(count * 4);
    for (let i = 0; i < count; i++) for (let a = 0; a < 3; a++) whole[i * 4 + a] = Math.round(position[i * 3 + a] / step) - base[a];
    const attributes = {
      POSITION: accessor(view(whole, count, 8, 'ATTRIBUTES'), count, 'VEC3', FLOATS.USHORT, {
        min: low.map((v, a) => Math.round(v / step) - base[a]),
        max: high.map((v, a) => Math.round(v / step) - base[a]),
      }),
    };
    const four = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) four.set(normal.subarray(i * 3, i * 3 + 3), i * 4);
    const bits = mesh.smooth ? 13 : 10;
    attributes.NORMAL = accessor(view(encoder.encodeFilterOct(four, count, 8, bits), count, 8, 'ATTRIBUTES', 'OCTAHEDRAL'), count, 'VEC3', FLOATS.SHORT, { normalized: true });
    if (uv) {
      const inside = uv.every((v) => v >= 0 && v <= 1);
      const list = inside ? Uint16Array.from(uv, (v) => Math.round(v * 65535)) : Float32Array.from(uv);
      attributes.TEXCOORD_0 = accessor(view(list, count, inside ? 4 : 8, 'ATTRIBUTES'), count, 'VEC2', inside ? FLOATS.USHORT : FLOATS.FLOAT, inside && { normalized: true });
    }
    if (shade) {
      const gray = new Uint8Array(count * 4);
      for (let i = 0; i < count; i++) gray.set([...Array(3).fill(Math.round(shade[i] * 255)), 255], i * 4);
      attributes.COLOR_0 = accessor(view(gray, count, 4, 'ATTRIBUTES'), count, 'VEC4', FLOATS.UBYTE, { normalized: true });
    }
    const small = Uint16Array.from(index);
    json.meshes.push({
      primitives: [{ attributes, indices: accessor(view(small, index.length, 2, 'TRIANGLES'), index.length, 'SCALAR', FLOATS.USHORT), material: mesh.material }],
    });
    json.nodes.push({ mesh: json.meshes.length - 1, translation: base.map((v) => v * step), scale: [step, step, step] });
    return json.nodes.length - 1;
  };
  const addNode = ({ name, position, rotation, extras, children = [], meshes = [] }) => {
    const node = { name, extras };
    if (position) node.translation = position;
    if (rotation) node.rotation = rotation;
    const below = [...meshes.map(addMesh), ...children.map(addNode)];
    if (below.length) node.children = below;
    json.nodes.push(node);
    return json.nodes.length - 1;
  };
  json.scenes[0].nodes = nodes.map(addNode);
  json.buffers = [{ byteLength: size }, { byteLength: unpacked, extensions: { EXT_meshopt_compression: { fallback: true } } }];

  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length & 3)) & 3, 32)]);
  const head = Buffer.alloc(20);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + text.length + size, 8);
  head.writeUInt32LE(text.length, 12);
  head.write('JSON', 16);
  const middle = Buffer.alloc(8);
  middle.writeUInt32LE(size, 0);
  middle.write('BIN\0', 4);
  writeFileSync(file, Buffer.concat([head, text, middle, ...chunks]));
}

/** How exactly positions are kept, in meters. All shapes share one grid, so that seams between them stay closed. */
const GRID = 0.00004;

/** Puts triangles and points in the order that packs and draws best. */
function tidy({ index, position, normal, uv, shade }, encoder) {
  const order = Uint32Array.from(index);
  const [remap, count] = encoder.reorderMesh(order, true, true);
  const move = (list, size) => {
    if (!list) return undefined;
    const out = new Float32Array(count * size);
    for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < size; k++) out[remap[i] * size + k] = list[i * size + k];
    return out;
  };
  return { index: order, position: move(position, 3), normal: move(normal, 3), uv: move(uv, 2), shade: move(shade, 1) };
}

/** A picture one pixel high, given as [r, g, b] from 0 to 255 per pixel. */
export function png(pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const ends = Buffer.alloc(8);
    ends.writeUInt32BE(data.length, 0);
    ends.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
  };
  const size = Buffer.alloc(13);
  size.writeUInt32BE(pixels.length, 0);
  size.writeUInt32BE(1, 4);
  size.set([8, 2], 8);
  const mark = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([mark, chunk('IHDR', size), chunk('IDAT', deflateSync(Buffer.from([0, ...pixels.flat()]))), chunk('IEND', Buffer.alloc(0))]);
}
