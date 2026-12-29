import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GUNS, type GunId, type GunInfo } from '../data/guns';
import { loadingHand, magazineAt, pumpAt, type TwoHands } from './gunMoves';
import { GUN_SHAPES, type Piece, type Stuff } from './gunShapes';

const CM = 0.01;
/** Edges are broken this much, so that they catch the light. */
const EDGE = 0.18;
const LOOKS: Readonly<Record<Stuff, THREE.MeshStandardMaterialParameters>> = {
  steel: { color: 0x2b2f35, metalness: 0.75, roughness: 0.36 },
  black: { color: 0x191c20, metalness: 0.35, roughness: 0.55 },
  rubber: { color: 0x15171a, metalness: 0.02, roughness: 0.88 },
  wood: { color: 0x54301a, metalness: 0, roughness: 0.42 },
  sand: { color: 0x85734f, metalness: 0.02, roughness: 0.7 },
  glass: { color: 0x2f5f7d, metalness: 0.4, roughness: 0.06 },
};

/** Under the lamps of the Armory, where dark ones would only be an outline. */
const SHOWN: Partial<Record<Stuff, number>> = { steel: 0x7f8994, black: 0x3f464f, rubber: 0x2b2f35, wood: 0x7a4622, sand: 0x978359 };

export type GunStuff = Readonly<Record<Stuff, THREE.MeshStandardMaterial>>;
/**
 * What guns are made of. Those that are seen in one place share it. Bare metal only shows what it mirrors, so out in the city, where that is
 * nothing, it is a lighter gray instead of black.
 */
export const gunStuff = (mirrors: boolean): GunStuff =>
  Object.fromEntries(
    Object.entries(LOOKS).map(([of, look]) => {
      const stuff = new THREE.MeshStandardMaterial(look);
      const shown = SHOWN[of as Stuff];
      if (mirrors && shown) stuff.color.setHex(shown);
      if (!mirrors && look.metalness! > 0.1) {
        stuff.metalness *= 0.25;
        stuff.color.multiplyScalar(2.2);
      }
      return [of, stuff];
    })
  ) as unknown as GunStuff;

/** One flat piece, cut out along its outline. */
function cut({ at, wide, aside = 0 }: Piece): THREE.BufferGeometry {
  const [xs, ys] = [at.map((c) => c[0]), at.map((c) => c[1])];
  const edge = Math.min(EDGE, 0.2 * Math.min(wide, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))) * CM;
  const depth = wide * CM - edge * 2;
  const outline = new THREE.Shape(at.map(([along, up]) => new THREE.Vector2(up * CM, along * CM)));
  const solid = new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: true, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: 1, steps: 1 });
  solid.clearGroups();
  return solid.translate(0, 0, -depth / 2 - aside * CM);
}

/** A gun as it is seen, in the hand's own directions: the barrel runs along +Y, as straight fingers do, up is +X, and +Z is to the left. */
export class GunModel {
  public readonly group = new THREE.Group();
  public readonly muzzle = new THREE.Object3D();
  public readonly port = new THREE.Object3D();
  public readonly info: GunInfo;
  /** For the hands, or null for a gun that hangs in one of them. */
  public readonly hold: TwoHands | null;
  private readonly parts: Readonly<Record<NonNullable<Piece['moves']>, THREE.Group>> = { slide: new THREE.Group(), pump: new THREE.Group(), mag: new THREE.Group() };

  constructor(
    public readonly id: GunId,
    stuff: GunStuff
  ) {
    const shape = GUN_SHAPES[id];
    this.info = GUNS.find((g) => g.id === id)!;
    this.group.name = this.info.name;
    // One mesh for each material and each thing that moves
    const heaps = new Map<string, { on: THREE.Group; of: Stuff; solids: THREE.BufferGeometry[] }>();
    const add = (of: Stuff, moves: Piece['moves'], solid: THREE.BufferGeometry): void => {
      const key = `${of} ${moves}`;
      if (!heaps.has(key)) heaps.set(key, { on: moves ? this.parts[moves] : this.group, of, solids: [] });
      heaps.get(key)!.solids.push(solid);
    };
    for (const piece of shape.pieces) add(piece.of, piece.moves, cut(piece));
    for (const { of, from, to, up, thick, moves } of shape.tubes) {
      const tube = new THREE.CylinderGeometry((thick / 2) * CM, (thick / 2) * CM, (to - from) * CM, 18);
      add(of, moves, tube.toNonIndexed().translate(up * CM, ((from + to) / 2) * CM, 0));
      tube.dispose();
    }
    for (const { on, of, solids } of heaps.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(solids), stuff[of]);
      mesh.castShadow = true;
      on.add(mesh);
      for (const solid of solids) solid.dispose();
    }
    this.muzzle.position.set(shape.muzzle[1] * CM, shape.muzzle[0] * CM, 0);
    this.port.position.set(shape.port[1] * CM, shape.port[0] * CM, -0.02);
    this.group.add(...Object.values(this.parts), this.muzzle, this.port);

    const m = ([along, up]: readonly [number, number]): readonly [number, number] => [along * CM, up * CM];
    const shells = this.info.pellets > 1;
    this.hold = this.info.hands === 1 ? null : { fore: m(shape.fore), upright: shape.upright === true, well: m(shape.well), bolt: m(shape.bolt), stock: shape.stock * CM, shells, pump: 0, jolt: this.info.kick.up / GUNS[0].kick.up };
  }

  /** Moves what moves: `kick` goes from 1 to 0 after a shot, which was `since` seconds ago, and `load` from 0 to 1 while it is being loaded. */
  public move(kick: number, since: number, load: number | null): void {
    const { travel } = GUN_SHAPES[this.id];
    const { slide, pump, mag } = this.parts;
    // The slide goes back and forth faster than the arms
    const shot = Math.min(1, kick * 1.4) * (kick > 0.3 ? 1 : kick / 0.3);
    const pulled = load === null ? 0 : loadingHand(load, this.hold?.shells ?? false).pull;
    slide.position.y = -travel.slide * CM * Math.max(shot, pulled);
    if (this.hold && travel.pump) {
      this.hold.pump = travel.pump * CM * Math.max(pumpAt(since), pulled);
      pump.position.y = -this.hold.pump;
    }
    const out = this.hold?.shells ? 0 : magazineAt(load);
    mag.visible = out !== null;
    mag.position.x = -(out ?? 0) * 0.13;
  }

  /** Frees its shapes. What it is made of belongs to whoever brought it. */
  public dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((part) => (part as THREE.Mesh).geometry?.dispose());
  }
}
