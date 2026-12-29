import * as THREE from 'three';
import type { RaceGate } from '../data/raceCourses';
import { getHeightNear } from '../data/elevation';
import { GpsLine, type WayAhead } from './gpsLine';
import type { RaceWay } from './raceWay';

const YELLOW = '#ffd23f';
const POST = 5.6;
const BANNER = 1.25;
/** Light that stands over the posts, so that the next gate is seen over the cars and around a bend (m). */
const BEAM = 26;
/** Painted road markings are 0.15 above the ground. */
const LIFT = 0.17;

/** Yellow on asphalt with chevrons, or a checkered flag. Repeats once for each meter and a quarter. */
function paint(finish: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = finish ? '#ffffff' : '#17191c';
  ctx.fillRect(0, 0, 128, 128);
  if (finish) {
    ctx.fillStyle = '#17191c';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) ctx.fillRect(x * 32, y * 32, 32, 32);
  } else {
    ctx.fillStyle = YELLOW;
    ctx.beginPath();
    for (const [x, y] of [[64, 24], [104, 80], [104, 106], [64, 52], [24, 106], [24, 80]]) ctx.lineTo(x, y);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Bright at the bottom and gone at the top. */
function glow(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const image = ctx.createImageData(32, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 32; x++) {
      const across = 1 - Math.abs(x - 15.5) / 16;
      image.data.set([255, 255, 255, 255 * across ** 2 * (y / 63) ** 1.6], (y * 32 + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return new THREE.CanvasTexture(c);
}

/** Two posts with a banner between them. */
class Gate {
  public readonly group = new THREE.Group();
  private readonly posts: THREE.Mesh[] = [];
  private readonly beams: THREE.Mesh[] = [];
  private readonly banner: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly light: THREE.MeshBasicMaterial;
  private readonly solid: THREE.MeshBasicMaterial;

  constructor(private readonly paints: { chevron: THREE.Texture; flag: THREE.Texture; glow: THREE.Texture }) {
    this.solid = new THREE.MeshBasicMaterial({ color: YELLOW, transparent: true });
    this.light = new THREE.MeshBasicMaterial({ color: YELLOW, map: paints.glow, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const post = new THREE.CylinderGeometry(0.17, 0.24, POST, 10);
    const beam = new THREE.PlaneGeometry(1.5, BEAM);
    for (let i = 0; i < 2; i++) {
      this.posts.push(new THREE.Mesh(post, this.solid));
      this.beams.push(new THREE.Mesh(beam, this.light));
    }
    this.banner = new THREE.Mesh(new THREE.PlaneGeometry(1, BANNER), new THREE.MeshBasicMaterial({ map: paints.chevron, transparent: true, side: THREE.DoubleSide }));
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1, BANNER * 1.6),
      new THREE.MeshBasicMaterial({ map: paints.flag, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.group.add(...this.posts, ...this.beams, this.banner, this.ground);
    this.group.name = 'RaceGate';
    this.group.visible = false;
  }

  /** `level` is about how high the street is, for where two of them cross. `near` is the one to go through next. */
  public stand({ x, z, heading, width }: RaceGate, level: number, finish: boolean, near: boolean): void {
    const { group, banner, ground } = this;
    const y = getHeightNear(x, z, level);
    group.visible = true;
    group.position.set(x, y, z);
    group.rotation.y = -heading;
    const [rx, rz] = [Math.cos(heading), Math.sin(heading)];
    this.posts.forEach((post, i) => {
      const side = ((i ? 1 : -1) * width) / 2;
      const down = getHeightNear(x + rx * side, z + rz * side, y) - y;
      post.position.set(side, down + POST / 2, 0);
      this.beams[i].position.set(side, down + BEAM / 2, 0);
    });
    banner.scale.x = width;
    banner.position.y = POST - BANNER / 2;
    this.stretch(banner.geometry, width / BANNER);
    banner.material.map = finish ? this.paints.flag : this.paints.chevron;
    ground.visible = finish;
    ground.scale.x = width;
    ground.position.y = LIFT;
    this.stretch(ground.geometry, width / BANNER, 1.6);
    const seen = near ? 1 : 0.45;
    this.solid.opacity = banner.material.opacity = seen;
    this.light.opacity = near ? 0.85 : 0.3;
  }

  /** So that the pattern keeps its shape on a wide gate. */
  private stretch(shape: THREE.BufferGeometry, across: number, along = 1): void {
    const uv = shape.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, i % 2 ? across : 0, i < 2 ? along : 0);
    uv.needsUpdate = true;
  }
}

/** What a race puts on the street: the next two gates, and a line that shows the way. */
export class RaceMarks {
  private readonly gates: Gate[];
  private readonly line: GpsLine;
  private readonly ahead: WayAhead & { at: number; way: RaceWay | null; laid: number };
  private shown = '';

  constructor(scene: THREE.Scene) {
    const paints = { chevron: paint(false), flag: paint(true), glow: glow() };
    this.gates = [new Gate(paints), new Gate(paints)];
    for (const { group } of this.gates) scene.add(group);
    this.line = new GpsLine(scene, '#e0a800');
    this.ahead = {
      ...{ at: 0, way: null, laid: 0 },
      get route() {
        return this.way;
      },
      get along() {
        return this.at;
      },
      get version() {
        return this.laid;
      },
      lineAhead(out, spacing, _behind, reach) {
        return this.way!.lineAhead(this.at, out, spacing, reach);
      },
    };
  }

  /** `at`: how far along the player is, and `through` how many gates. `y`: how high their car is. */
  public update(way: RaceWay, through: number, at: number, y: number): void {
    const { ahead, gates } = this;
    if (ahead.way !== way) {
      ahead.way = way;
      ahead.laid++;
    }
    ahead.at = at;
    this.line.update(ahead, y);
    const now = `${way.course.id} ${through}`;
    if (now === this.shown) return;
    this.shown = now;
    gates.forEach((gate, i) => {
      const n = through + i;
      if (n >= way.gates) gate.group.visible = false;
      else gate.stand(way.gate(n), y, n === way.gates - 1, i === 0);
    });
  }

  public hide(): void {
    this.shown = '';
    this.ahead.way = null;
    this.line.update(this.ahead, 0);
    for (const { group } of this.gates) group.visible = false;
  }
}
