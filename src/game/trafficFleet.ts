import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FAR_COLORS, NPC_CAR_FLEET, type NormalizedCarAsset, getVehicleContactShadowAssets, loadNormalizedCarAsset } from './npcVehicleFleet';
import { showOnlyShadow, unseen } from './spatialChunks';
import { BUS, buildBus } from './trafficBus';
import { Lamps } from './trafficLamps';
import type { TrafficCar } from './trafficFlow';

/**
 * Draws the cars of the traffic. Every kind of car is drawn in one go: the detailed models up close, two light shapes
 * in the same colors further away, and one mesh each for all shadows, all lamps and all headlight beams. Nothing
 * here is made or thrown away while driving.
 */

interface Kind {
  id: string;
  /** Out of 100 cars, how many are of this kind. */
  share: number;
  suv: boolean;
  /** Colors its paint may be tinted in besides its own. Only light paint can be. */
  tints: number[];
}

/** White, black, gray and silver are what most people buy. */
const ANY = [0xffffff, 0xffffff, 0xb9bdc2, 0x3b3e44, 0x23252a, 0x7d838b, 0x8fa3bd, 0x2f4a72, 0x7c2230, 0x5d6b5a, 0xc9b99c];
const KINDS: Kind[] = [
  { id: 'sedan_silver', share: 24, suv: false, tints: ANY },
  { id: 'suv_white', share: 23, suv: true, tints: ANY },
  { id: 'sedan_black', share: 9, suv: false, tints: [] },
  { id: 'suv_gray', share: 9, suv: true, tints: [] },
  { id: 'sedan_red', share: 7, suv: false, tints: [] },
  { id: 'suv_blue', share: 7, suv: true, tints: [] },
  { id: 'pickup_blue', share: 6, suv: true, tints: [] },
  { id: 'hatchback_beige', share: 8, suv: false, tints: [0xffffff, 0xd8dde6, 0x9fb4c9, 0xc98f7a] },
  { id: 'minivan', share: 7, suv: true, tints: [] },
];

/** Beyond this many meters the light shapes are enough, and beyond the second nobody sees a car's soft shadow. */
const NEAR = 58;
const SHADOWS = 150;
/** How far away the sun still throws shadows of cars. */
const SHADE = 120;
/** How far lamps and the light they throw on the street are drawn. */
const LAMPS = 320;
const BEAMS = 130;

/** A mesh for many cars, and how many of them are in the picture this time. */
class Crowd {
  public count = 0;

  constructor(public readonly mesh: THREE.InstancedMesh) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  public begin(): void {
    this.count = 0;
  }

  public add(m: THREE.Matrix4, color?: THREE.Color): void {
    const { mesh } = this;
    if (this.count >= mesh.instanceMatrix.count) return;
    m.toArray(mesh.instanceMatrix.array, this.count * 16);
    if (color && mesh.instanceColor) color.toArray(mesh.instanceColor.array, this.count * 3);
    this.count++;
  }

  public end(): void {
    const { mesh, count } = this;
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    send(mesh.instanceMatrix, count);
    if (mesh.instanceColor) send(mesh.instanceColor, count);
  }
}

function send(attribute: THREE.InstancedBufferAttribute, count: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

const RED = new THREE.Color(0xff1420);
const DIM_RED = new THREE.Color(0x9c0812);
const AMBER = new THREE.Color(0xff8a00);
const WARM = new THREE.Color(0xfff0d2);

export class TrafficFleet {
  private readonly group = new THREE.Group();
  /** Drawn instead of the model until it has arrived, and far away. By shape: sedan, SUV. */
  private readonly light: Crowd[];
  /** The light shapes once more, for the shadows of all cars nearby: the models have ten times as much to draw. */
  private readonly shade: Crowd[];
  private readonly near: (Crowd[] | null)[] = KINDS.map(() => null);
  /** How the wheels of each detailed car stand: rolled, steered, and how far the nose dips. Shared by its parts. */
  private readonly moves: (THREE.InstancedBufferAttribute | null)[] = KINDS.map(() => null);
  /** Where the player ran into each detailed car. */
  private readonly dents: (THREE.InstancedBufferAttribute | null)[] = KINDS.map(() => null);
  private readonly specs = KINDS.map((k) => NPC_CAR_FLEET.find((s) => s.id === k.id)!);
  private readonly buses: Crowd;
  private readonly busMoves: THREE.InstancedBufferAttribute;
  private readonly lamps: Lamps;
  private readonly beams: Crowd;
  private readonly beamPaint: THREE.MeshBasicMaterial;
  private readonly busPaint: THREE.MeshStandardMaterial;
  private readonly sizes = KINDS.map((k) => ({ width: k.suv ? 2.2 : 2, height: k.suv ? 1.86 : 1.46, length: k.suv ? 4.72 : 4.52 }));
  private readonly shapes = [{ height: 1.45, length: 4.52 }, { height: 1.86, length: 4.72 }];
  private readonly shadows: Crowd;
  private night = 0;
  private scale = 1;

  constructor(scene: THREE.Scene, private readonly most: number) {
    this.group.name = 'traffic';
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.25, envMapIntensity: 1.5 });
    this.light = [standIn(false), standIn(true)].map((geometry) => this.crowd(geometry, paint, true));
    this.shade = this.light.map(({ mesh }) => {
      const crowd = this.crowd(mesh.geometry, unseen, false);
      crowd.mesh.castShadow = true;
      showOnlyShadow(crowd.mesh, () => crowd.count);
      return crowd;
    });
    const { geom, mat } = getVehicleContactShadowAssets();
    this.shadows = this.crowd(geom, mat, false);
    const bus = buildBus();
    bringToLife(bus.material, BUS.wheels, BUS.wheelX, false);
    this.busMoves = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 3), 3).setUsage(THREE.DynamicDrawUsage);
    bus.geometry.setAttribute('moves', this.busMoves);
    // It has the same shader, but is too heavy to be dented
    bus.geometry.setAttribute('dent', new THREE.InstancedBufferAttribute(new Float32Array(this.most * 4), 4));
    this.buses = this.crowd(bus.geometry, bus.material, false);
    this.buses.mesh.castShadow = this.buses.mesh.receiveShadow = true;
    this.busPaint = bus.material;
    this.beamPaint = new THREE.MeshBasicMaterial({ map: beamTexture(), color: 0xffe9b5, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 });
    this.beams = this.crowd(new THREE.PlaneGeometry(6, 15).rotateX(-Math.PI / 2).translate(0, 0.08, -9.4), this.beamPaint, false);
    this.lamps = new Lamps(most * 6);
    this.group.add(this.lamps.mesh);
    scene.add(this.group);
    this.specs.forEach((spec, i) => void loadNormalizedCarAsset(spec).then((asset) => asset && this.arrived(i, asset)));
  }

  private crowd(geometry: THREE.BufferGeometry, material: THREE.Material, colored: boolean): Crowd {
    const mesh = new THREE.InstancedMesh(geometry, material, this.most);
    if (colored) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    return new Crowd(mesh);
  }

  private arrived(i: number, asset: NormalizedCarAsset): void {
    this.sizes[i] = { width: asset.width, height: asset.height, length: asset.length };
    const moves = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.moves[i] = moves;
    const dents = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.dents[i] = dents;
    this.near[i] = asset.parts.map(({ geom, mat }) => {
      const material = mat.clone();
      bringToLife(material, asset.spec.wheels, asset.wheelX, KINDS[i].tints.length > 0);
      // The same shape as the parked cars', which is on the graphics chip only once
      const own = new THREE.BufferGeometry().setIndex(geom.index);
      for (const name in geom.attributes) own.setAttribute(name, geom.attributes[name]);
      own.setAttribute('moves', moves);
      own.setAttribute('dent', dents);
      const crowd = this.crowd(own, material, KINDS[i].tints.length > 0);
      crowd.mesh.receiveShadow = true;
      return crowd;
    });
    if (!asset.far) return;
    // The light shape made from the model replaces the simple one
    const { mesh } = this.light[KINDS[i].suv ? 1 : 0];
    mesh.geometry.dispose();
    mesh.geometry = this.shade[KINDS[i].suv ? 1 : 0].mesh.geometry = asset.far;
    this.shapes[KINDS[i].suv ? 1 : 0] = { height: asset.height, length: asset.length };
  }

  /** From 0 by day to about 0.7 at night: lights go on, and glow the more the darker it is. */
  public setNight(night: number): void {
    this.night = night;
    this.beamPaint.opacity = night * 0.55;
    this.busPaint.emissiveIntensity = night * 0.9;
    this.lamps.setHalo(0.16 + night * 0.75);
  }

  public setScale(scale: number): void {
    this.scale = Math.max(0.6, Math.min(1.3, scale));
  }

  private readonly m = new THREE.Matrix4();
  private readonly simple = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly size = new THREE.Vector3();
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 7);
  private readonly color = new THREE.Color();

  /** Puts all cars in view into the picture, as seen from `eye`. `clock` makes the blinkers blink. */
  public draw(cars: readonly TrafficCar[], eye: THREE.Vector3, view: THREE.Frustum, clock: number): void {
    const { m, simple, at, turn, euler, size, ball, color, light, shade, near, moves, dents, buses, shadows, beams, lamps, tint } = this;
    for (const c of light) c.begin();
    for (const c of shade) c.begin();
    for (const list of near) if (list) for (const c of list) c.begin();
    buses.begin();
    shadows.begin();
    beams.begin();
    lamps.begin();
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.shown <= 0) continue;
      ball.center.set(c.x, c.y, c.z);
      if (!view.intersectsSphere(ball)) continue;
      const kind = kindOf(c.look);
      const spec = c.bus ? BUS : this.specs[kind];
      const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z);
      euler.set(c.pitch, -c.heading, -c.roll);
      turn.setFromEuler(euler);
      at.set(c.x, c.y, c.z);
      const { tints, suv } = KINDS[kind];
      const shape = suv ? 1 : 0;
      if (!c.bus) {
        const own = this.sizes[kind];
        simple.compose(at, turn, size.set(1, own.height / this.shapes[shape].height, own.length / this.shapes[shape].length));
        if (d < SHADE) shade[shape].add(simple);
      }
      m.compose(at, turn, size.set(1, 1, 1));
      tint.setHex(tints.length > 0 ? tints[Math.floor(((c.look * 997) % 1) * tints.length)] : 0xffffff);
      const models = d < NEAR * this.scale ? near[kind] : null;
      if (c.bus) {
        this.move(this.busMoves, buses.count, c, BUS.wheels[2]);
        buses.add(m);
      } else if (models) {
        this.move(moves[kind]!, models[0].count, c, this.specs[kind].wheels[2]);
        (dents[kind]!.array as Float32Array).set(c.dent, models[0].count * 4);
        for (const model of models) model.add(m, tint);
      } else {
        light[shape].add(simple, color.setHex(FAR_COLORS[KINDS[kind].id]).multiply(tint));
      }
      if (d < LAMPS) this.shine(c, spec.head, spec.tail, d, eye, clock);
      if (this.night > 0.05 && d < BEAMS) {
        if (c.bus) at.addScaledVector(this.ahead.set(c.fx, 0, c.fz), 2.9);
        beams.add(m.compose(at, turn, size.set(1, 1, 1)));
        at.set(c.x, c.y, c.z);
      }
      if (d < SHADOWS) {
        at.y += 0.02;
        shadows.add(m.compose(at, turn, c.bus ? size.set(1.3, 1, 2.2) : size.set(suv ? 1.06 : 0.96, 1, this.sizes[kind].length / 4.6)));
      }
    }
    for (const c of light) c.end();
    for (const c of shade) {
      c.end();
      c.mesh.count = 0; // until the shadows are drawn
    }
    for (let kind = 0; kind < near.length; kind++) {
      const list = near[kind];
      if (!list) continue;
      for (const c of list) c.end();
      if (list[0].count === 0) continue;
      send(moves[kind]!, list[0].count);
      send(dents[kind]!, list[0].count);
    }
    buses.end();
    if (buses.count > 0) send(this.busMoves, buses.count);
    shadows.end();
    beams.end();
    lamps.end();
  }
  private readonly ahead = new THREE.Vector3();

  /** Notes how the wheels of a car stand and how far its nose dips. */
  private move({ array }: THREE.InstancedBufferAttribute, i: number, c: TrafficCar, radius: number): void {
    array[i * 3] = -((c.driven / radius) % (Math.PI * 2));
    array[i * 3 + 1] = c.steer;
    array[i * 3 + 2] = c.dip;
  }
  private readonly tint = new THREE.Color();

  /** The lamps of a car that are lit and can be seen from where the viewer is. */
  private shine(c: TrafficCar, head: readonly number[], tail: readonly number[], d: number, eye: THREE.Vector3, clock: number): void {
    const { night } = this;
    // Which end is towards the viewer: 1 in front of it, -1 behind it
    const facing = ((eye.x - c.x) * c.fx + (eye.z - c.z) * c.fz) / Math.max(0.1, d);
    const climb = Math.tan(c.pitch);
    // Far lamps would be smaller than a dot of the screen
    const grow = Math.max(1, d / 75);
    const blink = c.blinker !== 0 && (clock * 1.5 + c.look * 7) % 1 < 0.55;
    for (let side = -1; side <= 1; side += 2) {
      if (facing < 0.25) {
        const [x, y, z] = tail;
        if (c.braking) this.lamp(c, climb, x * side, y, z, 0.5 * grow, RED, 1);
        else if (night > 0.2) this.lamp(c, climb, x * side, y, z, 0.42 * grow, DIM_RED, 0.8);
        if (blink && c.blinker === side) this.lamp(c, climb, (x + 0.03) * side, y - 0.13, z, 0.4 * grow, AMBER, 1);
      }
      if (facing > -0.25) {
        const [x, y, z] = head;
        if (night > 0.2) this.lamp(c, climb, x * side, y, z, (0.55 + 0.5 * Math.max(0, facing)) * grow, WARM, 1);
        if (blink && c.blinker === side) this.lamp(c, climb, (x + 0.12) * side, y - 0.02, z + 0.12, 0.4 * grow, AMBER, 1);
      }
    }
  }

  /** One lamp, at a place given from the middle of the car: right, up and back. */
  private lamp(c: TrafficCar, climb: number, x: number, y: number, z: number, size: number, color: THREE.Color, spot: number): void {
    this.lamps.add(c.x - c.fx * z - c.fz * x, c.y + y - climb * z, c.z - c.fz * z + c.fx * x, size, color, spot);
  }
}

const upTo: number[] = [];
KINDS.forEach((k, i) => upTo.push((upTo[i - 1] ?? 0) + k.share));

/** Which kind of car goes with a number from 0 to 1. */
export function kindOf(look: number): number {
  const at = look * upTo[upTo.length - 1];
  let i = 0;
  while (at >= upTo[i] && i < upTo.length - 1) i++;
  return i;
}

/**
 * Makes the wheels of a detailed car roll and steer and its body dip, all on the graphics chip, and lets the color of
 * an instance change only its paint: the light and colorless parts of the picture.
 */
function bringToLife(material: THREE.Material, [front, rear, radius]: readonly number[], wheelX: number, tinted: boolean): void {
  const wheels = { value: new THREE.Vector4(front, rear, radius, wheelX) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wheels = wheels;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float wheel;
        attribute vec3 moves;
        attribute vec4 dent;
        uniform vec4 wheels;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        mat3 rolled = mat3( 1.0 );
        vec3 hub = vec3( sign( position.x ) * wheels.w, wheels.z, wheel < 1.5 ? wheels.x : wheels.y );
        if ( wheel > 0.5 ) {
          float c = cos( moves.x ), s = sin( moves.x );
          rolled = mat3( 1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c );
          if ( wheel < 1.5 ) {
            c = cos( moves.y ), s = sin( moves.y );
            rolled = mat3( c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c ) * rolled;
          }
          objectNormal = rolled * objectNormal;
        }
        // Pushed in the most where it was hit, and creased a little. What hangs below the bumper stays
        vec2 fromHit = position.xz - dent.xy;
        float struck = ( 1.0 - smoothstep( 0.1, 0.85, length( fromHit ) ) ) * smoothstep( 0.3, 0.48, position.y ) * ( 1.0 - smoothstep( 0.7, 1.0, position.y ) ) * step( wheel, 0.5 );
        objectNormal.xz += fromHit * struck * dot( dent.zw, objectNormal.xz ) * 5.0;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if ( wheel > 0.5 ) transformed = hub + rolled * ( transformed - hub );
        else {
          transformed.xz += dent.zw * struck * ( 0.85 + 0.25 * sin( position.y * 31.0 + ( position.x + position.z ) * 19.0 ) );
          transformed.yz += vec2( transformed.z, 0.35 - transformed.y ) * moves.z;
        }`
      );
    if (!tinted) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#if defined( USE_COLOR )
        float high = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
        float low = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
        float isPaint = smoothstep( 0.16, 0.34, high ) * ( 1.0 - smoothstep( 0.3, 0.5, ( high - low ) / max( high, 0.01 ) ) );
        diffuseColor.rgb *= mix( vec3( 1.0 ), vColor, isPaint );
      #endif`
    );
  };
  material.customProgramCacheKey = () => (tinted ? 'traffic-tinted' : 'traffic');
}

/** The light of two headlights on the street ahead. */
function beamTexture(): THREE.Texture {
  const [w, h] = [64, 128];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const image = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // 0 at the bumper, 1 at the far end
    const far = 1 - (y + 0.5) / h;
    let light = 0;
    for (const side of [-0.3, 0.3]) {
      const off = ((x + 0.5) / w) * 2 - 1 - side * (1 + far * 0.4);
      light += Math.exp(-((off / (0.16 + far * 0.42)) ** 2));
    }
    light *= Math.min(1, far * 9) * (1 - far) ** 1.3;
    const v = Math.min(255, light * 235);
    image.data.set([v, v, v, 255], (y * w + x) * 4);
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A plain car for the moments until the models arrive. Its body is white, to be tinted. */
function standIn(suv: boolean): THREE.BufferGeometry {
  const [length, width, belt, roof] = suv ? [4.72, 1.96, 1.06, 1.84] : [4.52, 1.84, 0.92, 1.45];
  const hl = length / 2;
  const slab = (outline: [number, number][], depth: number, shade: number): THREE.BufferGeometry => {
    const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 1, curveSegments: 1 });
    g.translate(0, 0, -(depth - 0.1) / 2);
    g.rotateY(-Math.PI / 2);
    return shaded(g, shade);
  };
  const nose = -hl;
  const parts = [
    slab([[nose + 0.12, 0.28], [hl - 0.12, 0.28], [hl - 0.04, 0.55], [hl - 0.1, belt - 0.05], [hl * (suv ? 0.9 : 0.62), belt], [-hl * 0.42, belt], [nose + 0.16, belt - 0.16], [nose + 0.04, 0.55]], width, 1),
    slab([[-hl * 0.46, belt - 0.02], [hl * (suv ? 0.88 : 0.62), belt - 0.02], [hl * (suv ? 0.74 : 0.34), roof - 0.05], [-hl * 0.14, roof - 0.05]], width * 0.86, 0.06),
    slab([[-hl * 0.16, roof - 0.06], [hl * (suv ? 0.76 : 0.36), roof - 0.06], [hl * (suv ? 0.7 : 0.3), roof], [-hl * 0.1, roof]], width * 0.82, 1),
  ];
  for (const x of [-1, 1]) for (const z of [-0.61, 0.6]) {
    const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10).rotateZ(Math.PI / 2).translate(x * (width / 2 - 0.1), 0.34, z * hl);
    parts.push(shaded(wheel.toNonIndexed(), 0.04));
  }
  const out = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
  parts.forEach((g) => g.dispose());
  return out;
}

function shaded(g: THREE.BufferGeometry, shade: number): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(shade), 3));
  return g;
}
