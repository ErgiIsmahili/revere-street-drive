import * as THREE from 'three';
import { BIKE_SEATS } from '../data/seats';
import type { LookChoice } from '../net/protocol';
import { assetManager } from './assetManager';
import { cabinLight } from './carInterior';
import type { CarModelId } from './carModels';
import type { Feature, GameContext } from './context';
import { characterOf, cleanLook } from './looks';
import { seatsOf } from './measureCar';
import { loadPerson, personMaterial } from './people';
import { type Place, findPlace } from './places';
import { type Habit, takeSeat } from './posture';
import { Joint, Sitter } from './sitting';

/** What the vehicle is doing, for the body of whoever sits on it. */
export interface RiderMotion {
  /** m/s, negative in reverse. */
  speed: number;
  /** Front wheels, like CarController.steerAngle. */
  steer: number;
  braking: boolean;
  /** Bicycles: how far the cranks have turned, in radians. Whoever sits on one turns its cranks and pedals to it. */
  pedal?: number;
}

/** Somebody sitting in or on a vehicle. */
export interface Rider {
  update(dt: number, motion: RiderMotion): void;
  /** Takes them out of the vehicle again. */
  leave(): void;
}

/** A vehicle to sit in: the player's own (see CarController.cabin) or another player's. */
export interface Ride {
  car: CarModelId;
  /** People are added to this. Meters, nose toward -Z, tires on y = 0, moving with the suspension. */
  cabin: THREE.Object3D;
  /** The model, whose named parts say where people touch it. */
  body: THREE.Object3D;
}

/** Meters from the camera at which people are no longer drawn: behind glass, and out in the open. */
const GONE_INSIDE = 70;
const GONE_OUTSIDE = 160;
/** Nobody wants to look out through the back of the driver's head. */
const IN_THE_WAY = 0.62;

const _head = new THREE.Vector3();
const _around = new THREE.Sphere(new THREE.Vector3(), 1.8);

/** What the player sees, so that nobody is moved who cannot be seen. Everyone is while this is null, as in tests. */
let view: { camera: THREE.Camera; frustum: THREE.Frustum } | null = null;

/** True when this model has windows to look through, or no roof. */
function showsPeople({ car, body }: Ride): boolean {
  const seats = seatsOf(car);
  if (BIKE_SEATS[car] || (seats && !seats.roof)) return true;
  let clear = false;
  body.traverse((obj) => {
    const mat = (obj as THREE.Mesh).material as THREE.Material | undefined;
    if (mat?.name === 'glass' && mat.transparent) clear = true;
  });
  return clear;
}

/** What people wear, in the light they have in a car and out on a bicycle. Two dressed alike share it. */
const lit = new WeakMap<THREE.Material, { inside: THREE.MeshStandardMaterial; outside: THREE.MeshStandardMaterial }>();

function inTheLight(clothes: THREE.MeshStandardMaterial, outside: boolean): THREE.MeshStandardMaterial {
  let both = lit.get(clothes);
  if (!both) {
    both = { inside: clothes.clone(), outside: clothes.clone() };
    cabinLight(both.inside, 1.6, 1.6);
    // Out in the open that is only for the dark, where somebody in black on a black road would be gone
    cabinLight(both.outside, 0.6, 0);
    lit.set(clothes, both);
  }
  return outside ? both.outside : both.inside;
}

interface Figure {
  person: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  clothes: THREE.MeshStandardMaterial;
  /** Meters. */
  height: number;
  /** The box around the model, in its own units. */
  size: THREE.Box3;
}

/** The body of somebody who looks like that, in everyday clothes. Null when it cannot be had. */
async function loadFigure(look: LookChoice): Promise<Figure | null> {
  const { person: like, shirt } = cleanLook(look);
  const who = characterOf({ person: like });
  const id = who.person === 'hooper' ? 'hooper_street' : who.person;
  const asset = await loadPerson(id, true);
  if (!asset) return null;
  const person = assetManager.cloneSkinned(asset);
  const mesh = person.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
  if (!mesh) return null;
  const clothes = personMaterial(id, mesh.material as THREE.MeshStandardMaterial, { shirt });
  return { person, mesh, clothes, height: who.height, size: asset.bounds };
}

class SeatedPerson implements Rider {
  /** Not shown while the player is somewhere else. */
  public away = false;
  private figure: Figure | null = null;
  private sitter: Sitter | null = null;
  private place: Place | null = null;
  private habit: Habit | null = null;
  private outside = false;
  private waited = 0;
  private headShown = true;
  /** Counts the people asked for, since a later one can arrive first. */
  private asked = 0;
  private readonly seed = Math.random();

  constructor(
    private ride: Ride,
    private readonly seat: number,
    look: LookChoice
  ) {
    void this.become(look);
  }

  /** Puts somebody else in the seat, as soon as their model is here. */
  public async become(look: LookChoice): Promise<void> {
    const turn = ++this.asked;
    const figure = await loadFigure(look);
    if (turn !== this.asked || !figure) return;
    this.clear();
    this.figure = figure;
    this.sitter = new Sitter(figure.person, figure.height, figure.size);
    this.sit();
  }

  /** Another vehicle, or a different model of the same one. */
  public moveTo(ride: Ride): void {
    this.ride = ride;
    this.figure?.person.removeFromParent();
    this.sit();
  }

  private sit(): void {
    const { ride, sitter, figure } = this;
    this.place = null;
    if (!sitter || !figure || !showsPeople(ride)) return;
    this.place = findPlace(ride, this.seat);
    if (!this.place) return;
    this.outside = this.place.spot.roof(0) === Infinity;
    this.habit = takeSeat(sitter, this.place.spot, this.seed);
    figure.mesh.material = inTheLight(figure.clothes, this.outside);
    // A closed car throws its own shadow
    figure.mesh.castShadow = this.outside;
    figure.mesh.receiveShadow = true;
    sitter.pose(this.habit.update(0.001, { speed: 0, steer: 0, braking: false }, 0));
    this.place.steer(this.habit.wheelTurn, this.habit.wheelOut);
    // The box three.js would work out is that of somebody standing somewhere else
    figure.mesh.boundingSphere = sitter.around(new THREE.Sphere());
    ride.cabin.add(figure.person);
    this.waited = 1;
  }

  public update(dt: number, motion: RiderMotion): void {
    const { sitter, place, habit, figure, ride } = this;
    if (!sitter || !place || !habit || !figure) return;
    this.waited += dt;
    const { person } = figure;
    const world = ride.cabin.matrixWorld.elements;
    if (view) {
      const eye = view.camera.matrixWorld.elements;
      const far = Math.hypot(eye[12] - world[12], eye[13] - world[13], eye[14] - world[14]);
      person.visible = !this.away && far < (this.outside ? GONE_OUTSIDE : GONE_INSIDE);
      if (!person.visible) return;
      _around.center.set(world[12], world[13] + 0.8, world[14]);
      // Small on screen, a few times a second is enough
      if (this.waited < (far < 18 ? 0 : far < 40 ? 0.032 : 0.09) || !view.frustum.intersectsSphere(_around)) return;
      this.showHead(sitter.joint(Joint.Head, _head).applyMatrix4(ride.cabin.matrixWorld).distanceTo(view.camera.position) > IN_THE_WAY);
    } else person.visible = !this.away;

    place.follow(motion.pedal);
    const roll = -Math.asin(THREE.MathUtils.clamp(world[1], -1, 1));
    sitter.pose(habit.update(Math.min(0.1, this.waited), motion, roll));
    place.steer(habit.wheelTurn, habit.wheelOut);
    this.waited = 0;
  }

  private showHead(shown: boolean): void {
    if (shown === this.headShown || !this.sitter) return;
    this.headShown = shown;
    this.sitter.headBone.scale.setScalar(shown ? 1 : 0.001);
  }

  public leave(): void {
    this.asked++;
    this.clear();
  }

  private clear(): void {
    if (!this.figure) return;
    this.figure.person.removeFromParent();
    // The shape and the clothes are shared with everybody else who looks like this
    this.figure.mesh.skeleton.dispose();
    this.figure = null;
    this.sitter = null;
    this.place = null;
    this.headShown = true;
  }
}

/**
 * Sits somebody in a vehicle. Seat 0 is the driver's, 1 is next to them, and 2 and up are behind, from left to
 * right. Nobody is drawn in a seat the vehicle does not have, or behind windows one cannot see through.
 *
 * A model can say where people touch it with empty nodes named seat_0, seat_1 (what they sit on), grip_l and
 * grip_r (hands), foot_l and foot_r (feet). For models without them, src/data/seats.ts does.
 */
export function seatRider(ride: Ride, seat: number, look: LookChoice): Rider {
  return new SeatedPerson(ride, seat, look);
}

/** Shows the player in their own vehicle. */
export function mountRiders(ctx: GameContext): Feature {
  const { car, camera, profile } = ctx;
  const frustum = new THREE.Frustum();
  const toScreen = new THREE.Matrix4();
  view = { camera, frustum };

  const ride = (): Ride => ({ car: car.getModelId(), cabin: car.cabin, body: car.body });
  const me = new SeatedPerson(ride(), 0, profile.me.look);
  car.onBody(() => me.moveTo(ride()));
  profile.on(({ profile: { look }, changed }) => {
    if (changed.has('look')) void me.become(look);
  });
  const motion: RiderMotion = { speed: 0, steer: 0, braking: false, pedal: 0 };
  return {
    update: (dt) => {
      frustum.setFromProjectionMatrix(toScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      me.away = ctx.focus().on !== 'car';
      motion.speed = car.speed;
      motion.steer = car.steerAngle;
      motion.braking = car.isBraking;
      motion.pedal = car.pedal;
      me.update(dt, motion);
    },
  };
}
