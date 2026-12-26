import * as THREE from 'three';

/** Where one flame comes out of a vehicle (m), and how far up it points (radians). */
export interface Nozzle {
  x: number;
  y: number;
  z: number;
  up: number;
}

/** Which part of the picture a corner belongs to. */
const JET = 0;
const GLOW = 1;
const ROAD = 2;
/** Slices along a flame. */
const SLICES = 7;

const FLAME_VERTEX = /* glsl */ `
  attribute vec4 nozzle;
  attribute vec3 spot; // across -1 to 1, along 0 to 1, and which part it is
  uniform float power, burst, time, size;
  varying vec2 at;
  varying float part;
  varying float seed;
  void main() {
    at = spot.xy;
    part = spot.z;
    seed = nozzle.x * 7.3 + nozzle.y * 3.1;
    vec4 from = modelViewMatrix * vec4(nozzle.xyz, 1.0);
    if (part > ${ROAD - 0.5}) {
      // Light on the road behind
      from = modelViewMatrix * vec4(nozzle.x + spot.x * 1.9, nozzle.y, nozzle.z + (spot.y - 0.18) * 5.2, 1.0);
    } else {
      vec3 back = normalize((modelViewMatrix * vec4(0.0, sin(nozzle.w), cos(nozzle.w), 0.0)).xyz);
      if (part > ${GLOW - 0.5}) {
        // A bright spot where it comes out, which always faces the camera
        float wide = size * (0.21 + 0.2 * burst) * (0.92 + 0.08 * sin(time * 91.0 + seed));
        from.xyz += back * 0.08 * size + vec3(spot.x, spot.y * 2.0 - 1.0, 0.0) * wide;
        from.xyz *= 0.985;
      } else {
        // The flame turns around its own length to face the camera
        float flutter = 0.94 + 0.06 * sin(time * 67.0 + seed * 5.0) + 0.05 * sin(time * 113.0 + seed);
        float reach = size * (2.3 + 1.1 * burst) * mix(0.25, 1.0, power) * flutter;
        vec3 middle = from.xyz + back * reach * spot.y;
        middle.y += 0.10 * size * spot.y * spot.y; // hot, so it rises
        vec3 side = cross(back, normalize(middle));
        side = length(side) > 0.02 ? normalize(side) : vec3(1.0, 0.0, 0.0);
        from.xyz = middle + side * spot.x * size * (0.21 + 0.06 * burst);
      }
    }
    gl_Position = projectionMatrix * from;
  }`;

const FLAME_FRAGMENT = /* glsl */ `
  uniform float power, burst, time, night;
  varying vec2 at;
  varying float part;
  varying float seed;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec3 light;
    float cover = 0.0;
    if (part > ${ROAD - 0.5}) {
      vec2 p = vec2(at.x, (at.y - 0.3) * 1.5);
      float near = max(0.0, 1.0 - length(p));
      light = mix(vec3(0.10, 0.28, 1.0), vec3(1.0, 0.46, 0.14), smoothstep(0.35, 0.95, at.y)) * near * near * mix(0.22, 0.85, night) * (0.8 + 0.2 * sin(time * 74.0) * sin(time * 47.0) + 0.5 * burst);
    } else if (part > ${GLOW - 0.5}) {
      float r = length(vec2(at.x, at.y * 2.0 - 1.0));
      float soft = max(0.0, 1.0 - r);
      light = vec3(0.25, 0.6, 2.2) * soft * soft * soft * 0.6 + vec3(1.2, 1.7, 2.6) * smoothstep(0.34, 0.0, r);
      cover = 0.3 * soft * soft;
    } else {
      float along = clamp(at.y, 0.0, 1.0); // at the rim it can come out a hair past 1, and a root of less than nothing turns the whole screen black
      // Licks of fire race down the flame and tear up its edge
      float lick = noise(vec2(at.x * 1.6 + seed, along * 3.4 - time * 15.0)) * 0.65 + noise(vec2(at.x * 3.7 - seed, along * 8.0 - time * 27.0)) * 0.35;
      float shape = smoothstep(0.0, 0.10, along + 0.055) * pow(1.0 - along, 0.62) * (0.72 + 0.28 * lick);
      float across = abs(at.x) / max(0.02, shape);
      float body = exp(-across * across * 2.6) * smoothstep(1.02, 0.72, along + (0.5 - lick) * 0.5);
      float core = exp(-across * across * 16.0) * smoothstep(0.5, 0.04, along);
      // Bright beads in the core, as behind a jet
      float beads = pow(max(0.0, 0.5 + 0.5 * cos(along * 33.0 - 0.6)), 5.0) * core * (1.0 - along) * 1.6;
      vec3 blue = mix(vec3(0.05, 0.26, 1.9), vec3(0.34, 0.14, 1.6), along);
      vec3 fire = mix(vec3(1.7, 0.46, 0.02), vec3(1.3, 0.13, 0.01), along);
      light = mix(blue, fire, smoothstep(0.26, 0.66, along + (lick - 0.5) * 0.6 - burst * 0.1)) * body;
      light += vec3(1.1, 1.7, 2.7) * (core * 0.8 + beads);
      cover = body * 0.7;
    }
    // Brighter than white, so that it glows where the screen effects are on
    gl_FragColor = vec4(max(light, 0.0) * power, clamp(cover * power, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** What the nitro looks like behind a vehicle: a blue jet with fire at its end out of each pipe, and its light on the road. */
export class NitroFlames {
  public readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** From 0 to 1: how much of it there is. */
  public power = 0;
  private burst = 0;
  private lit = false;

  /** `road` is how high the road is under the vehicle, or null for one that leans. `size` is 1 for a car. */
  constructor(nozzles: readonly Nozzle[], road: number | null, size: number) {
    const from: number[] = [];
    const spots: number[] = [];
    const faces: number[] = [];
    const strip = ({ x, y, z, up }: Nozzle, part: number, slices: number): void => {
      const first = spots.length / 3;
      for (let i = 0; i <= slices; i++) {
        for (const side of [-1, 1]) {
          from.push(x, y, z, up);
          spots.push(side, i / slices, part);
        }
        const k = first + i * 2;
        if (i < slices) faces.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    };
    if (road !== null && nozzles.length > 0) strip({ x: 0, y: road, z: Math.max(...nozzles.map(({ z }) => z)), up: 0 }, ROAD, 1);
    for (const nozzle of nozzles) {
      strip(nozzle, JET, SLICES);
      strip(nozzle, GLOW, 1);
    }
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3)); // three.js asks for one
    shape.setAttribute('spot', new THREE.Float32BufferAttribute(spots, 3));
    shape.setAttribute('nozzle', new THREE.Float32BufferAttribute(from, 4));
    shape.setIndex(faces);
    this.mesh = new THREE.Mesh(
      shape,
      new THREE.ShaderMaterial({
        vertexShader: FLAME_VERTEX,
        fragmentShader: FLAME_FRAGMENT,
        uniforms: { power: { value: 0 }, burst: { value: 0 }, time: { value: 0 }, night: { value: 0 }, size: { value: size } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        // It covers a little of what is behind it, or its blue would be lost on a bright street
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  /** How strong its light is right now, flickering. */
  public get glow(): number {
    return this.power * (0.85 + 0.15 * Math.sin(this.mesh.material.uniforms.time.value * 74) + this.burst * 0.8);
  }

  public update(dt: number, on: boolean, night: number): void {
    // It shoots out when it lights, and once more when it goes out
    if (on !== this.lit) {
      this.burst = on ? 1 : Math.max(this.burst, 0.6);
      this.lit = on;
    }
    this.power += ((on ? 1 : 0) - this.power) * (1 - Math.exp(-(on ? 26 : 11) * dt));
    this.burst *= Math.exp(-4.5 * dt);
    this.mesh.visible = this.power > 0.02;
    if (!this.mesh.visible) return;
    const { uniforms } = this.mesh.material;
    uniforms.power.value = this.power;
    uniforms.burst.value = this.burst;
    uniforms.time.value = (uniforms.time.value + dt) % 64;
    uniforms.night.value = night;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Points of a trail, how many seconds of driving it holds at most, and how far it reaches (m). */
const POINTS = 22;
const TRAIL = 0.4;
const LONG = 5.2;

/** Red streaks that the tail lights leave behind on the way into the boost, like a long exposure. */
export class LightTrails {
  public readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly at: THREE.BufferAttribute;
  private readonly tint: THREE.BufferAttribute;
  /** Where the lights were, the newest first, and how strong they left a trace. */
  private readonly past: { points: THREE.Vector3[]; strong: number }[] = [];
  private power = 0;
  private wait = 0;
  private readonly side = new THREE.Vector3();
  private readonly way = new THREE.Vector3();

  constructor(private readonly lights: number) {
    const corners = lights * POINTS * 2;
    const shape = new THREE.BufferGeometry();
    this.at = new THREE.BufferAttribute(new Float32Array(corners * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(corners * 4), 4).setUsage(THREE.DynamicDrawUsage);
    shape.setAttribute('position', this.at);
    shape.setAttribute('color', this.tint);
    const faces: number[] = [];
    for (let l = 0; l < lights; l++) {
      for (let i = 0; i < POINTS - 1; i++) {
        const k = (l * POINTS + i) * 2;
        faces.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    shape.setIndex(faces);
    this.mesh = new THREE.Mesh(
      shape,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        // Covers some of the street, on which plain added light would turn pink
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  /** `lights` are the tail lights in the world. */
  public update(dt: number, on: boolean, lights: readonly THREE.Vector3[], camera: THREE.Vector3): void {
    this.power += ((on ? 1 : 0) - this.power) * (1 - Math.exp(-(on ? 7 : 5) * dt));
    const { past, mesh } = this;
    mesh.visible = this.power > 0.02;
    if (!mesh.visible) {
      past.length = 0;
      return;
    }
    this.wait -= dt;
    if (this.wait <= 0 || past.length === 0) {
      this.wait = TRAIL / (POINTS - 1);
      const old = past.length >= POINTS ? past.pop()! : { points: lights.map(() => new THREE.Vector3()), strong: 0 };
      past.unshift(old);
    }
    // The newest point stays on the car until the next one takes over
    past[0].points.forEach((p, l) => p.copy(lights[l]));
    past[0].strong = this.power;
    if (past.length > 1 && past[0].points[0].distanceTo(past[1].points[0]) > 12) past.length = 1; // it was put somewhere else
    const { side, way } = this;
    for (let l = 0; l < this.lights; l++) {
      for (let i = 0; i < POINTS; i++) {
        const now = past[Math.min(i, past.length - 1)].points[l];
        const next = past[Math.min(i + 1, past.length - 1)].points[l];
        const before = past[Math.min(Math.max(0, i - 1), past.length - 1)].points[l];
        side.crossVectors(way.subVectors(before, next), side.subVectors(camera, now));
        const behind = now.distanceTo(past[0].points[l]);
        const wide = 0.034 * Math.max(0.15, 1 - behind / LONG);
        if (side.lengthSq() > 1e-8) side.setLength(wide);
        const k = (l * POINTS + i) * 2;
        this.at.setXYZ(k, now.x + side.x, now.y + side.y, now.z + side.z);
        this.at.setXYZ(k + 1, now.x - side.x, now.y - side.y, now.z - side.z);
        const left = i < past.length ? Math.max(0, 1 - behind / LONG) ** 1.4 * past[i].strong : 0;
        this.tint.setXYZW(k, 1.3 * left, 0.05 * left, 0.04 * left, 0.75 * left);
        this.tint.setXYZW(k + 1, 1.3 * left, 0.05 * left, 0.04 * left, 0.75 * left);
      }
    }
    this.at.needsUpdate = this.tint.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const STREAKS = 70;

const STREAK_VERTEX = /* glsl */ `
  attribute vec4 seed;
  uniform float gone, much, tall;
  varying float light;
  varying float across;
  void main() {
    // Around the line of sight, never right in front, and coming at the camera
    float turn = seed.x * 6.2832;
    float away = mix(2.6, 8.5, seed.y);
    float far = 62.0 - mod(seed.z * 62.0 + gone * (0.8 + 0.5 * seed.w), 62.0);
    float reach = 1.6 + 5.0 * much;
    vec3 p = vec3(cos(turn) * away, sin(turn) * away * tall, -far - position.y * reach);
    p.xy += normalize(vec2(-sin(turn), cos(turn))) * position.x * 0.014 * (1.0 + 0.045 * far);
    across = position.x;
    light = much * smoothstep(62.0, 38.0, far) * smoothstep(1.5, 9.0, far) * (0.35 + 0.65 * seed.w) * (1.0 - position.y);
    gl_Position = projectionMatrix * vec4(p, 1.0);
  }`;

const STREAK_FRAGMENT = /* glsl */ `
  uniform float night;
  varying float light;
  varying float across;
  void main() {
    gl_FragColor = vec4(mix(vec3(0.95, 0.98, 1.0), vec3(0.45, 0.62, 1.0), night) * light * max(0.0, 1.0 - across * across) * mix(0.34, 0.24, night), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Wind that rushes past the camera while the boost is on. */
export class SpeedLines {
  public readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private much = 0;

  constructor() {
    const shape = new THREE.InstancedBufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    shape.setIndex([0, 1, 2, 1, 3, 2]);
    const seeds = new Float32Array(STREAKS * 4);
    // Spread evenly instead of by chance, which would leave holes
    for (let i = 0; i < STREAKS; i++) seeds.set([(i * 0.618034) % 1, (i * 0.754878) % 1, (i * 0.569840) % 1, (i * 0.819173) % 1], i * 4);
    shape.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    shape.instanceCount = STREAKS;
    this.mesh = new THREE.Mesh(
      shape,
      new THREE.ShaderMaterial({
        vertexShader: STREAK_VERTEX,
        fragmentShader: STREAK_FRAGMENT,
        uniforms: { gone: { value: 0 }, much: { value: 0 }, tall: { value: 1 }, night: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  /** `speed` in m/s. `aspect` is how wide the picture is for its height. */
  public update(dt: number, on: boolean, speed: number, aspect: number, night: number): void {
    const goal = on ? Math.min(1, Math.max(0, (speed - 6) / 26)) : 0;
    this.much += (goal - this.much) * (1 - Math.exp(-(goal > this.much ? 7 : 4) * dt));
    this.mesh.visible = this.much > 0.02;
    if (!this.mesh.visible) return;
    const { uniforms } = this.mesh.material;
    uniforms.gone.value = (uniforms.gone.value + dt * (speed * 1.3 + 25)) % 100000;
    uniforms.much.value = this.much;
    uniforms.tall.value = Math.min(1.4, Math.max(0.62, 1 / aspect));
    uniforms.night.value = night;
  }
}
