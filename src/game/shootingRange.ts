import * as THREE from 'three';
import { BARRIER, BARRIERS, CONTAINER, CONTAINERS, RANGE, TARGETS, onRange } from '../data/range';
import type { CityWorld } from './cityBuilder';
import { BOARD, PLATE, type RangeRound, type Target } from './rangeRound';

/** The range as it is seen: boards and steel plates on posts, containers behind them and barriers to stand behind. */

/** Further away than this it is not drawn (m). */
const SEEN = 320;
/** How far a target leans back when it is down. */
const FLAT = 1.48;

/** Thin upright ribs, as on the sides of a container. */
function ribs(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [64, 8];
  const c = canvas.getContext('2d')!;
  const shades = c.createLinearGradient(0, 0, 64, 0);
  for (const [at, light] of [[0, 205], [0.3, 255], [0.5, 225], [0.8, 150], [1, 205]]) shades.addColorStop(at, `rgb(${light},${light},${light})`);
  c.fillStyle = shades;
  c.fillRect(0, 0, 64, 8);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(CONTAINER.long / 0.28, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The outline of somebody from the waist up, around their middle. */
function boardShape(grow: number): THREE.Shape {
  const { half, chest, head, headRadius } = BOARD;
  const [w, top, low] = [half.across + grow, chest + half.up + grow, chest - half.up - grow];
  const neck = 0.075 + grow;
  const r = headRadius + grow;
  const side = Math.asin(Math.min(1, neck / r));
  const s = new THREE.Shape();
  s.moveTo(-w, low);
  s.lineTo(w, low);
  s.lineTo(w, top - 0.14);
  s.quadraticCurveTo(w, top, w - 0.14, top);
  s.lineTo(neck, top);
  s.absarc(0, head, r, -Math.PI / 2 + side, Math.PI * 1.5 - side, false);
  s.lineTo(-neck, top);
  s.lineTo(-w + 0.14, top);
  s.quadraticCurveTo(-w, top, -w, top - 0.14);
  return s;
}

export class ShootingRange {
  private readonly group = new THREE.Group();
  private readonly hinges: { target: Target; hinge: THREE.Group }[] = [];

  constructor(
    private readonly round: RangeRound,
    world: CityWorld
  ) {
    this.group.name = 'Range';
    this.buildTargets(world);
    this.buildYard(world);
  }

  /** Everything of it, to be put into the city. */
  public get root(): THREE.Group {
    return this.group;
  }

  public update(x: number, z: number): void {
    const near = Math.hypot(x - RANGE.x, z - RANGE.z) < SEEN;
    this.group.visible = near;
    if (!near) return;
    for (const { target, hinge } of this.hinges) {
      hinge.position.set(target.x, target.y, target.z);
      const shake = target.shaken < 0.4 ? Math.sin(target.shaken * 55) * 0.07 * (1 - target.shaken / 0.4) : 0;
      // Falls over faster and faster, and comes to rest with a small bounce
      const fall = target.up ? target.down : target.down ** 2;
      hinge.rotation.x = -(FLAT * fall + shake);
    }
  }

  private buildTargets(world: CityWorld): void {
    const paint = (color: number, roughness = 0.6): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });
    const [white, yellow, orange, dark, steel] = [paint(0xf1efe8), paint(0xffd23f), paint(0xff5a1c), paint(0x2b2f35), new THREE.MeshStandardMaterial({ color: 0xd8dade, metalness: 0.35, roughness: 0.45 })];
    const flat = { depth: 0.014, bevelEnabled: false, curveSegments: 14 };
    const back = new THREE.ExtrudeGeometry(boardShape(0.012), flat);
    const face = new THREE.ShapeGeometry(boardShape(-0.012), 14);
    const [ring, dot] = [new THREE.RingGeometry(0.115, 0.15, 28), new THREE.CircleGeometry(0.055, 20)];
    const headDot = new THREE.CircleGeometry(0.05, 18);
    const plate = new THREE.CylinderGeometry(PLATE.radius, PLATE.radius, 0.014, 30);
    plate.rotateX(Math.PI / 2);
    const plateDot = new THREE.CircleGeometry(0.07, 22);
    const leg = (high: number): THREE.BoxGeometry => {
      const g = new THREE.BoxGeometry(0.045, high, 0.03);
      g.translate(0, high / 2, -0.025);
      return g;
    };
    const [boardLeg, plateLeg] = [leg(BOARD.chest - BOARD.half.up + 0.1), leg(PLATE.middle)];
    const foot = new THREE.BoxGeometry(0.5, 0.05, 0.3);
    foot.translate(0, 0.025, -0.03);
    const add = (to: THREE.Group, g: THREE.BufferGeometry, m: THREE.Material, y = 0, z = 0, large = 1): void => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(0, y, z);
      mesh.scale.setScalar(large);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
    };
    for (const target of this.round.all) {
      const hinge = new THREE.Group();
      // Their faces look back to where the player stands
      hinge.rotation.order = 'YXZ';
      hinge.rotation.y = -target.faces;
      if (target.spot.kind === 'plate') {
        const { large = 1, high = PLATE.middle } = target.spot;
        add(hinge, high === PLATE.middle ? plateLeg : leg(high), dark);
        // Bright orange can be told from houses and trees far away
        add(hinge, plate, target.far ? orange : steel, high, 0.012, large);
        add(hinge, plateDot, target.far ? white : yellow, high, 0.012 + 0.012 * large, large);
      } else {
        for (const x of [-0.16, 0.16]) {
          const post = new THREE.Mesh(boardLeg, dark);
          post.position.x = x;
          post.castShadow = true;
          hinge.add(post);
        }
        add(hinge, back, dark, 0, -0.008);
        add(hinge, face, white, 0, 0.009);
        add(hinge, ring, yellow, BOARD.chest + 0.08, 0.012);
        add(hinge, dot, yellow, BOARD.chest + 0.08, 0.012);
        add(hinge, headDot, yellow, BOARD.head, 0.012);
      }
      add(hinge, foot, dark);
      this.hinges.push({ target, hinge });
      this.group.add(hinge);
    }
    // The rails of those that move
    for (const { ahead, right, slides } of TARGETS) {
      if (!slides) continue;
      const { x, z } = onRange(ahead - 0.03, right);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(slides.by * 2 + 0.9, 0.03, 0.12), dark);
      rail.position.set(x, world.getWalkSurfaceY(x, z) + 0.012, z);
      rail.rotation.y = -RANGE.heading;
      this.group.add(rail);
    }
  }

  private buildYard({ collider, getWalkSurfaceY }: CityWorld): void {
    const map = ribs();
    const { long, wide, high } = CONTAINER;
    const box = new THREE.BoxGeometry(long, high, wide);
    for (const { ahead, right, turn, color, on } of CONTAINERS) {
      const { x, z } = onRange(ahead, right);
      const mesh = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ map, color, roughness: 0.75, metalness: 0.2 }));
      mesh.position.set(x, getWalkSurfaceY(x, z) + high / 2 + (on ? high : 0), z);
      mesh.rotation.y = -RANGE.heading - turn;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      solid(collider, x, z, RANGE.heading + turn, long, wide, on ? high * 2 : high);
    }
    const { long: length, wide: width, high: height } = BARRIER;
    const profile = new THREE.Shape(([[-0.5, 0], [0.5, 0], [0.5, 0.09], [0.21, 0.4], [0.13, 1], [-0.13, 1], [-0.21, 0.4], [-0.5, 0.09]] as const).map(([a, b]) => new THREE.Vector2(a * width, b * height)));
    const barrier = new THREE.ExtrudeGeometry(profile, { depth: length, bevelEnabled: false });
    barrier.translate(0, 0, -length / 2);
    barrier.rotateY(Math.PI / 2);
    const concrete = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.95 });
    for (const { ahead, right, turn } of BARRIERS) {
      const { x, z } = onRange(ahead, right);
      const mesh = new THREE.Mesh(barrier, concrete);
      mesh.position.set(x, getWalkSurfaceY(x, z), z);
      mesh.rotation.y = -RANGE.heading - turn;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      solid(collider, x, z, RANGE.heading + turn, length, 0.36, height);
    }
  }
}

/** Something to run into and to hide behind, `long` across the way it faces. */
function solid(collider: CityWorld['collider'], x: number, z: number, heading: number, long: number, wide: number, top: number): void {
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const pts = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]): [number, number] => {
    const [across, ahead] = [(a * long) / 2, (b * wide) / 2];
    return [x + c * across + s * ahead, z + s * across - c * ahead];
  });
  const [xs, zs] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
  collider.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts, top });
}
