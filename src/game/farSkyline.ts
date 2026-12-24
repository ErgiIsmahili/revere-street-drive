/**
 * What stands on the horizon: Boston to the southwest, and the headlands across the bay.
 *
 * Boston's towers stand at their real positions and heights (Wikipedia, "List of tallest buildings in Boston"). They are
 * five to eight miles off, past where the game stops drawing, so they are pushed back to just in front of the sky.
 * Their widths, colors and lit windows are typical, and the lower blocks between them are made up.
 *
 * Nahant, Winthrop and the Lynn shore are drawn the same way from their real hills and buildings, so they stay in
 * view across the water from Revere Beach.
 */
import * as THREE from 'three';
import { REVERE_CITY } from '../data/revereCity';

const { centerLat, centerLon } = REVERE_CITY.meta;
const PER_LON = 111320 * Math.cos((centerLat * Math.PI) / 180);
const place = (lat: number, lon: number): [number, number] => [(lon - centerLon) * PER_LON, (centerLat - lat) * 111319];

/** Height in feet, latitude, longitude, and width and depth in meters. */
const TOWERS: [number, number, number, number, number][] = [
  [790, 42.349273, -71.075093, 90, 32], // 200 Clarendon
  [749, 42.34716, -71.08249, 54, 54], // Prudential
  [742, 42.34572, -71.08394, 40, 40], // One Dalton
  [691, 42.354548, -71.05712, 62, 40], // Winthrop Center
  [685, 42.35576, -71.05944, 52, 36], // Millennium Tower
  [677, 42.351524, -71.054933, 48, 48], // South Station Tower
  [614, 42.35268, -71.0542077, 66, 26], // Federal Reserve
  [610, 42.362637, -71.060051, 60, 44],
  [601, 42.35853, -71.05838, 44, 40],
  [600, 42.35571, -71.05217, 46, 46],
  [591, 42.35498, -71.05623, 48, 42],
  [590, 42.35226, -71.056317, 50, 42],
  [554, 42.346467, -71.08152, 44, 36],
  [538, 42.3563387, -71.0519457, 44, 44],
  [525, 42.356827, -71.0554, 50, 46],
  [520, 42.356564, -71.056963, 50, 42],
  [519, 42.362289, -71.059624, 38, 28],
  [510, 42.3583988, -71.0561447, 50, 40],
  [509, 42.359269, -71.056474, 48, 40],
  [508, 42.3659738, -71.0611231, 56, 40],
  [505, 42.35844, -71.06083, 52, 36],
  [503, 42.3527546, -71.0584542, 48, 40],
  [500, 42.35933, -71.05747, 44, 36],
  [495, 42.3497978, -71.0732118, 48, 40],
  [495, 42.365457, -71.0622266, 34, 26],
  [489, 42.35596, -71.0579, 44, 36],
  [485, 42.365395, -71.0648903, 40, 26],
  [477, 42.35622, -71.05418, 56, 40],
  [475, 42.3528795, -71.0630298, 34, 30],
  [456, 42.353323, -71.052854, 50, 36],
  [452, 42.3551105, -71.0535284, 46, 40],
  [450, 42.35383, -71.05745, 60, 44],
  [446, 42.3535538, -71.0627897, 34, 30],
  [415, 42.3659189, -71.0634437, 40, 26],
  [400, 42.35415, -71.05443, 44, 40],
  [400, 42.358089, -71.049812, 30, 30], // Harbor Towers
];
/** The Custom House, with its stepped pointed top. */
const CUSTOM_HOUSE: [number, number] = [42.3590537, -71.05357];

/** Walls seen through miles of air: a mix of glass, stone and concrete. */
const WALLS = [0x5d6b78, 0x6f7882, 0x8a857c, 0x9a9287, 0x4f5d6b, 0x7a736b];

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  turn: number;
  top: number;
  low: number;
  color: number;
  /** Height of a pointed top. */
  point: number;
  /** Red light on the roof at night. */
  lamp: boolean;
}

interface Mood {
  haze: { value: THREE.Color };
  night: { value: number };
}

export function buildSkyline(parent: THREE.Object3D, mood: Mood): void {
  const R = random(41);
  const pick = (): number => WALLS[Math.floor(R() * WALLS.length)];
  const blocks: Block[] = [];
  for (const [feet, lat, lon, w, d] of TOWERS) {
    const [x, z] = place(lat, lon);
    // Back Bay's streets run at another angle from downtown's
    blocks.push({ x, z, w, d, turn: lon < -71.07 ? 0.28 : 0.5 + R() * 0.4, top: feet * 0.3048, low: 0, color: pick(), point: 0, lamp: feet > 520 });
  }
  const [cx, cz] = place(...CUSTOM_HOUSE);
  blocks.push({ x: cx, z: cz, w: 22, d: 22, turn: 0.4, top: 122, low: 0, color: 0xa39a8c, point: 0, lamp: false });
  blocks.push({ x: cx, z: cz, w: 17, d: 17, turn: 0.4, top: 128, low: 122, color: 0x8f8a80, point: 23, lamp: false });
  // The low city between the towers
  for (const [lat, lon, dLat, dLon, n, high] of [[42.3575, -71.0575, 0.0075, 0.0085, 70, 62], [42.349, -71.0765, 0.005, 0.0095, 34, 42], [42.3505, -71.0455, 0.004, 0.006, 26, 62], [42.3745, -71.0605, 0.0045, 0.008, 26, 20]]) {
    for (let i = 0; i < n; i++) {
      const [x, z] = place(lat + (R() - 0.5) * 2 * dLat, lon + (R() - 0.5) * 2 * dLon);
      blocks.push({ x, z, w: 34 + R() * 40, d: 28 + R() * 30, turn: R() * 1.5, top: high * (0.45 + R() * 0.85), low: 0, color: pick(), point: 0, lamp: false });
    }
  }
  drawBlocks(blocks, parent, mood);
}

function drawBlocks(blocks: Block[], parent: THREE.Object3D, mood: Mood): void {
  // Nearest last, since they are drawn in this order
  blocks.sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z));

  const pos: number[] = [];
  const side: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (const b of blocks) {
    c.setHex(b.color);
    const [u, v] = [Math.cos(b.turn), Math.sin(b.turn)];
    const corner = (p: number, q: number, y: number): [number, number, number] => [b.x + (u * p * b.w - v * q * b.d) / 2, y, b.z + (v * p * b.w + u * q * b.d) / 2];
    const faces: [number, number][][] = [[[-1, 1], [1, 1]], [[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]]];
    faces.forEach(([a, e], k) => {
      const at = pos.length / 3;
      const long = k % 2 ? b.d : b.w;
      const rise = b.top + b.point;
      const tip = b.point ? 0 : 1;
      pos.push(...corner(a[0], a[1], b.low), ...corner(e[0], e[1], b.low), ...corner(e[0] * tip, e[1] * tip, rise), ...corner(a[0] * tip, a[1] * tip, rise));
      // Facing southeast, toward the sun, is brighter
      const [nx, nz] = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2];
      const light = 0.72 + 0.28 * Math.max(0, (u * nx - v * nz) * 0.7 + (v * nx + u * nz) * 0.7);
      for (const [s, y] of [[0, b.low], [long, b.low], [long, rise], [0, rise]]) {
        side.push(s + k * 97 + (b.x % 211), y, b.lamp ? rise : 9999);
        color.push(c.r * light, c.g * light, c.b * light);
      }
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    });
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('side', new THREE.Float32BufferAttribute(side, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geom.setIndex(index);
  addPushedBack(geom, parent, mood, 2);
}

/** Draws shapes that lie past the end of the view, behind everything in the game and in front of the sky. */
function addPushedBack(geom: THREE.BufferGeometry, parent: THREE.Object3D, { haze, night }: Mood, order: number): void {
  const material = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uFarHaze: haze, uFarNight: night },
    vertexShader: `
      attribute vec3 side;
      attribute vec3 color;
      varying vec3 vSide;
      varying vec3 vWall;
      void main() {
        vSide = side;
        vWall = color;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        // Behind everything in the game, and in front of the sky
        gl_Position.z = gl_Position.w * 0.999995;
      }`,
    fragmentShader: `
      uniform vec3 fogColor;
      uniform vec3 uFarHaze;
      uniform float uFarNight;
      varying vec3 vSide;
      varying vec3 vWall;
      float farHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec2 cell = floor(vSide.xy / vec2(6.0, 8.0));
        vec2 size = fwidth(vSide.xy) / vec2(6.0, 8.0);
        float lit = mix(step(0.62, farHash(cell)), 0.38, smoothstep(0.6, 2.0, max(size.x, size.y)));
        vec3 wall = vWall * mix(0.55, 0.012, uFarNight);
        // Land has no windows, and is marked by a height below zero
        if (vSide.y < -50.0) lit = 0.0;
        vec3 glow = vec3(1.0, 0.76, 0.46) * lit * uFarNight * 0.42;
        glow += vec3(1.0, 0.06, 0.03) * step(vSide.z - 5.0, vSide.y) * step(vSide.y, vSide.z + 1.0) * uFarNight * 0.9;
        gl_FragColor = vec4(wall + glow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * uFarHaze, 0.72 - 0.5 * uFarNight + 1.3 * uFarNight * (1.0 - uFarNight));
      }`,
  });
  const mesh = new THREE.Mesh(geom, material);
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  parent.add(mesh);
}

/** The parts of the coast seen across the bay: west, north, east and south edges, and the smallest building worth drawing there. */
const HEADLANDS: [number, number, number, number, number][] = [
  [4300, -2600, 7700, 900, 110], // Nahant
  [2500, -6100, 7500, -3300, 330], // Lynn
  [900, 3300, 2500, 5600, 140], // Winthrop
];

/** `groundAt` gives the height and color of the land, or null over water. */
export function buildHeadlands(parent: THREE.Object3D, mood: Mood, groundAt: (x: number, z: number) => { y: number; color: number } | null, buildings: Omit<Block, 'point' | 'lamp'>[]): void {
  const step = 70;
  const pos: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (const [x0, z0, x1, z1] of HEADLANDS) {
    const [n, m] = [Math.ceil((x1 - x0) / step), Math.ceil((z1 - z0) / step)];
    const first = pos.length / 3;
    const dry: boolean[] = [];
    for (let j = 0; j <= m; j++) {
      for (let i = 0; i <= n; i++) {
        const [x, z] = [x0 + i * step, z0 + j * step];
        const g = groundAt(x, z);
        dry.push(g !== null);
        pos.push(x, g ? g.y : -2, z);
        c.setHex(g?.color ?? 0x8d8268);
        color.push(c.r, c.g, c.b);
      }
    }
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        if (![a, a + 1, a + n + 1, a + n + 2].some((k) => dry[k])) continue;
        index.push(first + a, first + a + n + 1, first + a + 1, first + a + 1, first + a + n + 1, first + a + n + 2);
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('side', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(-99), 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geom.setIndex(index);
  addPushedBack(geom, parent, mood, 1);
  drawBlocks(
    buildings
      .filter((b) => HEADLANDS.some(([x0, z0, x1, z1, least]) => b.x > x0 && b.x < x1 && b.z > z0 && b.z < z1 && (b.w * b.d > least || b.top - b.low > 14)))
      .map((b) => ({ ...b, point: 0, lamp: false })),
    parent,
    mood
  );
}

/** The Tobin Bridge, whose green steel stands over Chelsea. Its line is mapped; its shape is simplified. */
export function buildTobinBridge(parent: THREE.Object3D, hazy: (material: THREE.MeshStandardMaterial) => void): void {
  const [x0, z0] = [-4390, 3985];
  const [x1, z1] = [-4150, 3675];
  const len = Math.hypot(x1 - x0, z1 - z0);
  const [u, v] = [(x1 - x0) / len, (z1 - z0) / len];
  const mid: [number, number] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const parts: THREE.Matrix4[] = [];
  const turn = new THREE.Matrix4().makeRotationY(Math.atan2(-v, u));
  /** A bar from one point to another, in meters along the bridge, up and across. */
  const bar = (a: [number, number], b: [number, number], across: number, thick: number, wide = thick): void => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const m = new THREE.Matrix4().makeTranslation(mid[0], 0, mid[1]).multiply(turn)
      .multiply(new THREE.Matrix4().makeTranslation((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, across))
      .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(dy, dx)))
      .multiply(new THREE.Matrix4().makeScale(Math.hypot(dx, dy), thick, wide));
    parts.push(m);
  };
  // Two decks, high over the river and coming down to the streets on either side
  const deck = (s: number): number => 41 - 27 * Math.max(0, (Math.abs(s) - 230) / 620);
  for (let s = -850; s < 850; s += 50) {
    for (const drop of [0, 6.5]) bar([s, deck(s) - drop], [s + 50, deck(s + 50) - drop], 0, 1.4, 14);
    if (Math.abs(s) > 230) bar([s, -2], [s, deck(s)], 0, 2.2, 9);
  }
  // Steel rising to a peak over each river pier
  const top = (s: number): number => 41 + 9 + 27 * Math.max(0, 1 - Math.abs(Math.abs(s) - 122) / 105);
  for (const side of [-7, 7]) {
    for (let s = -230; s < 230; s += 23) {
      bar([s, top(s)], [s + 23, top(s + 23)], side, 1.5);
      bar([s, 35], [s, top(s)], side, 0.9);
      bar(((s + 230) / 23) % 2 ? [s, top(s)] : [s, 35], ((s + 230) / 23) % 2 ? [s + 23, 35] : [s + 23, top(s + 23)], side, 0.9);
    }
    for (const s of [-122, 122]) bar([s, -4], [s, 41], side, 5);
  }
  const material = new THREE.MeshStandardMaterial({ color: 0x5f7a68, roughness: 0.8 });
  hazy(material);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, parts.length);
  parts.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.computeBoundingSphere();
  parent.add(mesh);
}
