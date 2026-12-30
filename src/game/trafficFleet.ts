import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CarCrowd, sendFirst } from './carCrowd';
import { OUT, TRUCK, buildDrivenTrucks, truckOf } from './garbageTruck';
import { CAR_SHAPES, NPC_CAR_FLEET, type StreetCarModel, addMotion, getVehicleContactShadowAssets, kindOf, loadStreetCar, paintOf, shadeSize, streetCarMaterial } from './npcVehicleFleet';
import { addMirroredSky } from './mirrorSky';
import { isPhoneMode } from './phoneMode';
import { showOnlyShadow, unseen } from './spatialChunks';
import { BUS, addSigns, buildBus, lineOf } from './trafficBus';
import { Lamps } from './trafficLamps';
import type { TrafficCar } from './trafficFlow';

/**
 * Draws the cars of the traffic. Every kind of car is drawn in one go: with all its detail right next to the player, a
 * third of that along the street, and as one of a few light shapes in the same colors further away. One mesh each has
 * all shadows, all lamps and all headlight beams. Nothing here is made or thrown away while driving.
 */

/** Up to here a car is drawn in full (m). */
const CLOSE = 18;
const CLOSE_ON_PHONES = 10;
/** Beyond this many meters the light shapes are enough, and beyond the second nobody sees a car's soft shadow. */
const NEAR = 58;
const SHADOWS = 150;
/** How far away the sun still throws shadows of cars. */
const SHADE = 120;
/** How far lamps and the light they throw on the street are drawn. */
const LAMPS = 320;
const BEAMS = 130;

/** The cars of one kind that are drawn alike. */
interface Row {
  crowd: CarCrowd;
  /** How the wheels of each car stand: rolled, steered, and how far the nose dips. */
  moves: THREE.InstancedBufferAttribute;
  /** Where the player ran into each car. */
  dents: THREE.InstancedBufferAttribute;
}

/** The buses, or the garbage trucks of one kind, that are drawn alike: `own` is what is different from one to the next. */
interface BigRow {
  crowd: CarCrowd;
  moves: THREE.InstancedBufferAttribute;
  own: THREE.InstancedBufferAttribute;
}
/** Of a kind of truck there are never more than this in view. */
const TRUCKS = 12;

const list = (size: number, most: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage);

const RED = new THREE.Color(0xff1420);
const DIM_RED = new THREE.Color(0x9c0812);
const AMBER = new THREE.Color(0xff8a00);
const WARM = new THREE.Color(0xfff0d2);

export class TrafficFleet {
  private readonly group = new THREE.Group();
  /** Drawn instead of the model until it has arrived, and far away. One for each of CAR_SHAPES. */
  private readonly light: CarCrowd[];
  /** The light shapes once more, for the shadows of all cars nearby: the models have more to draw than those need. */
  private readonly shade: CarCrowd[];
  private readonly near: ({ close: Row; mid: Row } | null)[] = NPC_CAR_FLEET.map(() => null);
  private readonly specs = NPC_CAR_FLEET;
  private readonly full = isPhoneMode() ? CLOSE_ON_PHONES : CLOSE;
  /** Buses with everything on them, and those further away. */
  private readonly buses: BigRow[];
  /** The same for each kind of garbage truck. */
  private readonly trucks: BigRow[][];
  private readonly lamps: Lamps;
  private readonly beams: CarCrowd;
  private readonly beamPaint: THREE.MeshBasicMaterial;
  private readonly busPaint: THREE.MeshStandardMaterial;
  /** The size of each light shape, to stretch it to that of a car. */
  private readonly shapes = CAR_SHAPES.map((shape) => (shape === 'sedan' ? { width: 1.84, height: 1.45, length: 4.52 } : { width: 1.96, height: 1.84, length: 4.72 }));
  private readonly shadows: CarCrowd;
  private night = 0;
  private scale = 1;

  constructor(scene: THREE.Scene, private readonly most: number) {
    this.group.name = 'traffic';
    const paint = streetCarMaterial({ lacquer: false });
    this.light = CAR_SHAPES.map((shape) => this.crowd(standIn(shape !== 'sedan'), paint, true));
    this.shade = this.light.map(({ mesh }) => {
      const crowd = this.crowd(mesh.geometry, unseen, false);
      crowd.mesh.castShadow = true;
      showOnlyShadow(crowd.mesh, () => crowd.count);
      return crowd;
    });
    const { geom, mat } = getVehicleContactShadowAssets();
    this.shadows = this.crowd(geom, mat, false);
    const bus = buildBus();
    bus.material.onBeforeCompile = (shader) => {
      addMotion(shader, { wheels: [...BUS.wheels, BUS.wheelX], moves: 'each', marked: true });
      addSigns(shader);
      addMirroredSky(shader);
    };
    bus.material.customProgramCacheKey = () => 'traffic-bus';
    this.buses = [bus.near, bus.far].map((geometry) => this.big(geometry, bus.material, ['line', list(1, this.most)], this.most));
    this.trucks = buildDrivenTrucks().map(({ near, far, material }) => [near, far].map((geometry) => this.big(geometry, material, ['tone', list(2, TRUCKS)], TRUCKS)));
    this.busPaint = bus.material;
    this.beamPaint = new THREE.MeshBasicMaterial({ map: beamTexture(), color: 0xffe9b5, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 });
    this.beams = this.crowd(new THREE.PlaneGeometry(6, 15).rotateX(-Math.PI / 2).translate(0, 0.08, -9.4), this.beamPaint, false);
    this.lamps = new Lamps(most * 6);
    this.group.add(this.lamps.mesh);
    scene.add(this.group);
    this.specs.forEach((spec, i) => void loadStreetCar(spec).then((model) => model && this.arrived(i, model)));
  }

  private crowd(geometry: THREE.BufferGeometry, material: THREE.Material, painted: boolean): CarCrowd {
    return CarCrowd.make(geometry, material, this.most, painted, this.group);
  }

  private big(geometry: THREE.BufferGeometry, material: THREE.Material, [name, own]: [string, THREE.InstancedBufferAttribute], most: number): BigRow {
    const moves = list(3, most);
    geometry.setAttribute('moves', moves);
    geometry.setAttribute(name, own);
    // It has the shader of the cars, but is too heavy to be dented
    geometry.setAttribute('dent', new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4));
    const crowd = CarCrowd.make(geometry, material, most, false, this.group);
    crowd.mesh.castShadow = crowd.mesh.receiveShadow = true;
    return { crowd, moves, own };
  }

  private arrived(i: number, { spec, close, mid, far }: StreetCarModel): void {
    const material = streetCarMaterial({ motion: { wheels: spec.wheels, moves: 'each' } });
    const row = (geometry: THREE.BufferGeometry): Row => {
      const [moves, dents] = [list(3, this.most), list(4, this.most)];
      // The same shape as the parked cars', which is on the graphics chip only once
      const own = new THREE.BufferGeometry().setIndex(geometry.index);
      for (const name in geometry.attributes) own.setAttribute(name, geometry.attributes[name]);
      own.boundingBox = geometry.boundingBox;
      own.boundingSphere = geometry.boundingSphere;
      own.setAttribute('moves', moves);
      own.setAttribute('dent', dents);
      const crowd = this.crowd(own, material, true);
      crowd.mesh.receiveShadow = true;
      return { crowd, moves, dents };
    };
    this.near[i] = { close: row(close), mid: row(mid) };
    if (!far) return;
    // The light shape made from the model replaces the simple one
    const shape = CAR_SHAPES.indexOf(spec.shape);
    const { mesh } = this.light[shape];
    mesh.geometry.dispose();
    mesh.geometry = this.shade[shape].mesh.geometry = far;
    this.shapes[shape] = { width: spec.width, height: spec.height, length: spec.targetLen };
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
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 8);
  private readonly color = new THREE.Color();

  /** Puts all cars in view into the picture, as seen from `eye`. `clock` makes the blinkers blink. */
  public draw(cars: readonly TrafficCar[], eye: THREE.Vector3, view: THREE.Frustum, clock: number): void {
    const { m, simple, at, turn, euler, size, ball, color, light, shade, near, buses, trucks, shadows, beams, lamps } = this;
    for (const c of light) c.begin();
    for (const c of shade) c.begin();
    for (const rows of near) {
      rows?.close.crowd.begin();
      rows?.mid.crowd.begin();
    }
    for (const { crowd } of buses) crowd.begin();
    for (const rows of trucks) for (const { crowd } of rows) crowd.begin();
    shadows.begin();
    beams.begin();
    lamps.begin();
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.shown <= 0) continue;
      ball.center.set(c.x, c.y, c.z);
      if (!view.intersectsSphere(ball)) continue;
      const kind = kindOf(c.look);
      const own = this.specs[kind];
      const truck = c.truck ? truckOf(c.look, c.round.pickup) : null;
      const spec = truck ? TRUCK[OUT[truck.which].kind] : c.big ? BUS : own;
      const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z);
      euler.set(c.pitch, -c.heading, -c.roll);
      turn.setFromEuler(euler);
      at.set(c.x, c.y, c.z);
      const shape = CAR_SHAPES.indexOf(own.shape);
      if (!c.big) {
        const { width, height, length } = this.shapes[shape];
        simple.compose(at, turn, size.set(own.width / width, own.height / height, own.targetLen / length));
        if (d < SHADE) shade[shape].add(simple);
      }
      m.compose(at, turn, size.set(1, 1, 1));
      const models = d < NEAR * this.scale ? near[kind] : null;
      if (c.big) {
        const { crowd, moves, own: mark } = (truck ? trucks[truck.which] : buses)[d < NEAR * this.scale ? 0 : 1];
        const { count } = crowd;
        if (!truck || count < TRUCKS) {
          this.move(moves, count, c, spec.wheels[2]);
          if (truck) (mark.array as Float32Array).set([truck.white, truck.number], count * 2);
          else mark.array[count] = lineOf(c.look);
          crowd.add(m);
        }
      } else {
        color.setHex(paintOf(own, (c.look * 997) % 1));
        if (models) {
          const { crowd, moves, dents } = d < this.full * this.scale ? models.close : models.mid;
          this.move(moves, crowd.count, c, own.wheels[2]);
          (dents.array as Float32Array).set(c.dent, crowd.count * 4);
          crowd.add(m, color);
        } else light[shape].add(simple, color);
      }
      if (d < LAMPS) this.shine(c, spec.head, spec.tail, d, eye, clock);
      if (this.night > 0.05 && d < BEAMS) {
        if (c.big) at.addScaledVector(this.ahead.set(c.fx, 0, c.fz), c.long - 2.3);
        beams.add(m.compose(at, turn, size.set(1, 1, 1)));
        at.set(c.x, c.y, c.z);
      }
      if (d < SHADOWS) {
        at.y += 0.02;
        shadows.add(m.compose(at, turn, c.big ? size.set(1.35, 1, c.long * 0.426) : size.set(shadeSize(own)[0], 1, shadeSize(own)[1])));
      }
    }
    for (const c of light) c.end();
    for (const c of shade) {
      c.end();
      c.mesh.count = 0; // until the shadows are drawn
    }
    for (const rows of near) {
      if (!rows) continue;
      for (const { crowd, moves, dents } of [rows.close, rows.mid]) {
        crowd.end();
        if (crowd.count === 0) continue;
        sendFirst(moves, crowd.count);
        sendFirst(dents, crowd.count);
      }
    }
    for (const rows of [buses, ...trucks]) {
      for (const { crowd, moves, own } of rows) {
        crowd.end();
        if (crowd.count === 0) continue;
        sendFirst(moves, crowd.count);
        sendFirst(own, crowd.count);
      }
    }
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
  /** The lamps of a car that are lit and can be seen from where the viewer is. */
  private shine(c: TrafficCar, head: readonly number[], tail: readonly number[], d: number, eye: THREE.Vector3, clock: number): void {
    const { night } = this;
    // Which end is towards the viewer: 1 in front of it, -1 behind it
    const facing = ((eye.x - c.x) * c.fx + (eye.z - c.z) * c.fz) / Math.max(0.1, d);
    const climb = Math.tan(c.pitch);
    // Far lamps would be smaller than a dot of the screen
    const grow = Math.max(1, d / 75);
    const blink = (c.blinker !== 0 || c.hazards) && (clock * 1.5 + c.look * 7) % 1 < 0.55;
    for (let side = -1; side <= 1; side += 2) {
      const blinks = blink && (c.hazards || c.blinker === side);
      if (facing < 0.25) {
        const [x, y, z] = tail;
        if (c.braking) this.lamp(c, climb, x * side, y, z, 0.5 * grow, RED, 1);
        else if (night > 0.2) this.lamp(c, climb, x * side, y, z, 0.42 * grow, DIM_RED, 0.8);
        if (blinks) this.lamp(c, climb, (x + 0.03) * side, y - 0.13, z, 0.4 * grow, AMBER, 1);
      }
      if (facing > -0.25) {
        const [x, y, z] = head;
        if (night > 0.2) this.lamp(c, climb, x * side, y, z, (0.55 + 0.5 * Math.max(0, facing)) * grow, WARM, 1);
        if (blinks) this.lamp(c, climb, (x + 0.12) * side, y - 0.02, z + 0.12, 0.4 * grow, AMBER, 1);
      }
    }
  }

  /** One lamp, at a place given from the middle of the car: right, up and back. */
  private lamp(c: TrafficCar, climb: number, x: number, y: number, z: number, size: number, color: THREE.Color, spot: number): void {
    this.lamps.add(c.x - c.fx * z - c.fz * x, c.y + y - climb * z, c.z - c.fz * z + c.fx * x, size, color, spot);
  }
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
  const feel = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) feel.set(shade === 1 ? [0.2, 0.34, 1, 0] : [0, 0.3, 0, 0], i * 4);
  g.setAttribute('feel', new THREE.BufferAttribute(feel, 4));
  return g;
}
