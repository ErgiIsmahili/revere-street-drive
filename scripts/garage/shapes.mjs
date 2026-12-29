/** Reads the shapes of a car in public/models/garage, in meters and in the car's own space, for checks that run without a browser. */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = join(dirname(fileURLToPath(import.meta.url)), '../../public/models/garage');
const KINDS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const times = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[(i & 3) + k * 4] * b[(i >> 2) * 4 + k], 0));
function matrixOf({ matrix, translation: [x, y, z] = [0, 0, 0], rotation: [a, b, c, d] = [0, 0, 0, 1], scale: [i, j, k] = [1, 1, 1] }) {
  if (matrix) return matrix;
  return [
    (1 - 2 * (b * b + c * c)) * i, 2 * (a * b + c * d) * i, 2 * (a * c - b * d) * i, 0,
    2 * (a * b - c * d) * j, (1 - 2 * (a * a + c * c)) * j, 2 * (b * c + a * d) * j, 0,
    2 * (a * c + b * d) * k, 2 * (b * c - a * d) * k, (1 - 2 * (a * a + b * b)) * k, 0,
    x, y, z, 1,
  ];
}

/** Every part of the body, without the wheels and brakes: `material`, `points` and `normals` (three numbers each), `index`, and `matrix`, the way from its file's space. */
export async function bodyParts(name) {
  const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
  await MeshoptDecoder.ready;
  const file = readFileSync(join(folder, `${name}.glb`));
  const length = file.readUInt32LE(12);
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + length));
  const bin = file.subarray(28 + length);
  const views = gltf.bufferViews.map((view) => {
    const packed = view.extensions?.EXT_meshopt_compression;
    if (!packed) return bin.slice(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const out = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.byteStride, bin.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength), packed.mode, packed.filter ?? 'NONE');
    return out;
  });
  const read = (id) => {
    const { bufferView, byteOffset = 0, componentType, count, type, normalized } = gltf.accessors[id];
    const Kind = KINDS[componentType];
    const wide = SIZE[type];
    const stride = gltf.bufferViews[bufferView].byteStride ?? Kind.BYTES_PER_ELEMENT * wide;
    const unit = normalized ? 1 / (2 ** (Kind.BYTES_PER_ELEMENT * 8 - (componentType % 2 === 0 ? 1 : 0)) - 1) : 1;
    const from = new DataView(views[bufferView].buffer, views[bufferView].byteOffset);
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[componentType];
    const out = componentType === 5125 || (type === 'SCALAR' && !normalized) ? new Uint32Array(count * wide) : new Float32Array(count * wide);
    for (let i = 0; i < count; i++) for (let k = 0; k < wide; k++) out[i * wide + k] = from[get](byteOffset + i * stride + k * Kind.BYTES_PER_ELEMENT, true) * unit;
    return out;
  };
  const parts = [];
  const visit = (id, above) => {
    const node = gltf.nodes[id];
    if (/^wheel_|^caliper_..$|^steering_wheel$/.test(node.name ?? '')) return;
    const matrix = times(above, matrixOf(node));
    if (node.mesh !== undefined) {
      for (const { attributes, indices, material } of gltf.meshes[node.mesh].primitives) {
        const [points, normals] = [read(attributes.POSITION), read(attributes.NORMAL)];
        const m = matrix;
        for (let i = 0; i < points.length; i += 3) {
          const [x, y, z] = [points[i], points[i + 1], points[i + 2]];
          for (let k = 0; k < 3; k++) points[i + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
          const [a, b, c] = [normals[i], normals[i + 1], normals[i + 2]];
          const n = [0, 1, 2].map((k) => m[k] * a + m[4 + k] * b + m[8 + k] * c);
          const long = Math.hypot(...n) || 1;
          for (let k = 0; k < 3; k++) normals[i + k] = n[k] / long;
        }
        parts.push({ material: gltf.materials[material].name, points, normals, index: read(indices), matrix });
      }
    }
    for (const child of node.children ?? []) visit(child, matrix);
  };
  for (const id of gltf.scenes[gltf.scene ?? 0].nodes) visit(id, matrixOf({}));
  return parts;
}
