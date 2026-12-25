/**
 * Unpacks a .glb whose shapes are packed with Draco, for kit.py, which cannot read those.
 *
 *   node scripts/models/undraco.mjs <packed.glb> <plain.glb>
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

// three.js brings the decoder along, but not as something Node can import
const library = { exports: {} };
const code = readFileSync(createRequire(import.meta.url).resolve('three/examples/jsm/libs/draco/draco_decoder.js'), 'utf8');
new Function('module', 'exports', code)(library, library.exports);
const draco = await library.exports();
const [from, to] = process.argv.slice(2);
const file = readFileSync(from);
const start = 28 + file.readUInt32LE(12);
const gltf = JSON.parse(file.toString('utf8', 20, start - 8));
const chunks = [file.subarray(start, start + gltf.buffers[0].byteLength)];
let length = chunks[0].length;

const store = (array) => {
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const gap = Buffer.alloc((4 - (length % 4)) % 4);
  chunks.push(gap, bytes);
  gltf.bufferViews.push({ buffer: 0, byteOffset: length + gap.length, byteLength: bytes.length });
  length += gap.length + bytes.length;
  return gltf.bufferViews.length - 1;
};

for (const { primitives } of gltf.meshes) {
  for (const part of primitives) {
    const packed = part.extensions?.KHR_draco_mesh_compression;
    if (!packed) continue;
    const { byteOffset = 0, byteLength } = gltf.bufferViews[packed.bufferView];
    const decoder = new draco.Decoder();
    const buffer = new draco.DecoderBuffer();
    buffer.Init(new Int8Array(chunks[0].subarray(byteOffset, byteOffset + byteLength)), byteLength);
    const mesh = new draco.Mesh();
    const done = decoder.DecodeBufferToMesh(buffer, mesh);
    if (!done.ok()) throw new Error(done.error_msg());
    const numbers = (bytes, read, Kind) => {
      const at = draco._malloc(bytes);
      read(at);
      const out = new Kind(draco.HEAPU8.slice(at, at + bytes).buffer);
      draco._free(at);
      return out;
    };
    const faces = mesh.num_faces();
    const index = numbers(faces * 12, (at) => decoder.GetTrianglesUInt32Array(mesh, faces * 12, at), Uint32Array);
    Object.assign(gltf.accessors[part.indices], { bufferView: store(index), byteOffset: 0, componentType: 5125, count: index.length });
    for (const [name, id] of Object.entries(packed.attributes)) {
      const attribute = decoder.GetAttributeByUniqueId(mesh, id);
      const bytes = mesh.num_points() * attribute.num_components() * 4;
      const values = numbers(bytes, (at) => decoder.GetAttributeDataArrayForAllPoints(mesh, attribute, draco.DT_FLOAT32, bytes, at), Float32Array);
      Object.assign(gltf.accessors[part.attributes[name]], { bufferView: store(values), byteOffset: 0, componentType: 5126, count: mesh.num_points(), normalized: false });
    }
    delete part.extensions.KHR_draco_mesh_compression;
  }
}

for (const list of ['extensionsUsed', 'extensionsRequired']) gltf[list] = gltf[list]?.filter((name) => name !== 'KHR_draco_mesh_compression');
chunks.push(Buffer.alloc((4 - (length % 4)) % 4));
gltf.buffers[0].byteLength = length;
const json = Buffer.from(JSON.stringify(gltf));
const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')]);
const body = Buffer.concat(chunks);
const words = (...n) => Buffer.from(new Uint32Array(n).buffer);
writeFileSync(to, Buffer.concat([words(0x46546c67, 2, 28 + text.length + body.length, text.length, 0x4e4f534a), text, words(body.length, 0x004e4942), body]));
