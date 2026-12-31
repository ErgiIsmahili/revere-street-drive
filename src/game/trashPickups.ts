import * as THREE from 'three';
import { CarCrowd } from './carCrowd';
import { CART, LIP, STEP, WORK, type Work, newWork, workAt } from './pickupMoves';
import { isPhoneMode } from './phoneMode';
import type { Ground, Walker } from './streetPeople';
import { notePost, posts } from './streetSpots';
import type { TrafficCar } from './trafficFlow';
import { type Leg, type TrafficPlan, chance, pointOn, sinceStop } from './trafficPlan';
import { bump } from './trafficStreets';
import { HINGE, buildCarts } from './trashCart';

/**
 * Trash day: the blue carts and brown bins in front of the houses that a garbage truck stops for, and who empties them
 * into it. Where the trucks stop and when is in the timetable of the traffic (src/data/trashPickups.json), so everybody
 * in a room sees the same. What is done at a house is in pickupMoves.ts. Carts that somebody drives into fall over, in
 * that player's game only.
 */

/** How far away carts are drawn, and somebody at the back of a truck (m). */
const CARTS = 120;
const CREW = 110;
/** Seconds between looking for what is near, and the most of each that is drawn. */
const LOOK = 0.4;
const MOST = 40;
/** Tried one after the other where a pole or a tree is in the way (m along the curb). */
const NUDGES = [0, 0.5, -0.5, 1, -1, 1.5];
/** A cart that was knocked over stands up again once nobody is around (m). */
const FORGOTTEN = 160;
/** Later than this many seconds, a truck that something held up skips the house (s). */
const LATE = 0.6;

/** Something on the curb. */
interface Thing {
  x: number;
  y: number;
  z: number;
  /** Which way its front looks, like all headings. */
  heading: number;
  /** Set once a car ran into it: which way it fell and how far that got, where it is now, and how fast it slides. */
  hit: { dir: number; fall: number; x: number; z: number; vx: number; vz: number } | null;
}
interface House {
  cart: Thing;
  bin: Thing | null;
}
interface Truck {
  /** What it stands for right now, and how far behind the timetable the work on it is. */
  house: House | null;
  /** Seconds since the work there began. */
  at: number;
  lag: number;
  /** Nobody gets off here. */
  skips: boolean;
  seen: number;
  sounded: boolean;
}

/** A car that may run into carts, or into somebody who carries them. */
interface Driven {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  radius: number;
}
export interface PickupSounds {
  /** The hydraulics of a truck, `near` from 0 to 1. */
  tips(near: number, dx: number, dz: number): void;
  knocked(hard: number, dx: number, dz: number): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

export class TrashPickups {
  private readonly group = new THREE.Group();
  private readonly carts: CarCrowd;
  private readonly lids: CarCrowd;
  private readonly bins: CarCrowd;
  /** By leg, in the order of its stops. Laid out once the city is there. */
  private readonly houses = new Map<Leg, House[]>();
  private readonly all: Thing[] = [];
  private readonly near: House[] = [];
  private readonly trucks = new Map<number, Truck>();
  private readonly working: { c: TrafficCar; truck: Truck; d: number }[] = [];
  private readonly work: Work = newWork();
  private readonly me: Driven = { x: 0, y: 0, z: 0, heading: 0, speed: 0, radius: 1.7 };
  private readonly driven: Driven[] = [this.me];
  /** Pushed out of the way of cars, one for each of the crew. */
  private readonly aside: { x: number; z: number }[];
  private sinceLook = Infinity;
  private readonly inHand = new Set<Thing>();
  private frame = 0;
  private laid = false;

  constructor(
    scene: THREE.Scene,
    private readonly plan: TrafficPlan,
    private readonly ground: Ground,
    private readonly crew: readonly Walker[],
    private readonly sounds: PickupSounds
  ) {
    this.group.name = 'trash day';
    const { cart, lid, bin, material } = buildCarts();
    const crowd = (g: THREE.BufferGeometry): CarCrowd => {
      const made = CarCrowd.make(g, material, MOST, false, this.group);
      made.mesh.castShadow = !isPhoneMode();
      made.mesh.receiveShadow = true;
      return made;
    };
    this.carts = crowd(cart);
    this.lids = crowd(lid);
    this.bins = crowd(bin);
    this.aside = crew.map(() => ({ x: 0, z: 0 }));
    scene.add(this.group);
  }

  /** Puts the carts out. `parked` are cars that stand on driveways and at curbs. */
  public layOut(parked: readonly { x: number; z: number }[]): void {
    if (this.laid) return;
    this.laid = true;
    const [p, q] = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
    for (const round of this.plan.rounds) {
      if (!round.pickup) continue;
      for (const leg of round.legs) {
        if (!leg.pickups) continue;
        leg.lay();
        const side = leg.way.half - leg.way.lanes[leg.inLane] + CART.in;
        this.houses.set(leg, leg.pickups.map(({ s }, k) => {
          const put = (along: number, off: number): boolean => {
            pointOn(leg.lane, along, side + off, p);
            pointOn(leg.lane, along + 0.5, side + off, q);
            if (this.ground.touches(p.x, p.z, 0.34) || parked.some((o) => Math.abs(o.x - p.x) < 4 && Math.hypot(o.x - p.x, o.z - p.z) < 2.6)) return false;
            for (let i = 0; i < posts.length; i += 3) if (Math.abs(posts[i] - p.x) < 1.5 && Math.hypot(posts[i] - p.x, posts[i + 1] - p.z) < posts[i + 2] + 0.45) return false;
            return true;
          };
          const thing = (turn: number): Thing => {
            // Its front looks at the street
            const made = { x: p.x, y: this.ground.height(p.x, p.z), z: p.z, heading: Math.atan2(q.x - p.x, p.z - q.z) - Math.PI / 2 + turn, hit: null };
            notePost(p.x, p.z, 0.3);
            this.all.push(made);
            return made;
          };
          const at = s - CART.behind;
          if (!NUDGES.some((nudge) => put(at + nudge, 0))) put(at, 0);
          const [one, two] = [chance(round.id, k, 21), chance(leg.way.id, k, 22)];
          const cart = thing((one - 0.5) * 0.16);
          // Most of them recycle. The bin stands where nobody has to walk around it
          const bin = two < 0.7 && put(at - 0.95 - one * 0.5, 0.05) ? thing((two - 0.35) * 0.7) : null;
          return { cart, bin };
        }));
      }
    }
  }

  /** `cars` are those of the traffic, `me` is the player's own, and `others` are those of other players. */
  public update(dt: number, clock: number, cars: readonly TrafficCar[], me: Omit<Driven, 'radius'>, others: readonly Driven[], eye: THREE.Vector3, view: THREE.Frustum): void {
    if (!this.laid) return;
    this.frame++;
    if ((this.sinceLook += dt) >= LOOK) {
      this.sinceLook = 0;
      this.look(eye);
    }
    const { near, carts, lids, bins, working, driven } = this;
    const own = this.me;
    own.x = me.x;
    own.y = me.y;
    own.z = me.z;
    own.heading = me.heading;
    own.speed = me.speed;
    driven.length = 1;
    for (let i = 0; i < others.length; i++) driven.push(others[i]);
    this.knock(dt, driven, eye);

    working.length = 0;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c.round.pickup || c.shown < 0.6) continue;
      const d = Math.hypot(c.x - eye.x, c.z - eye.z);
      if (d < CREW) working.push({ c, truck: this.follow(c, clock), d });
    }
    working.sort((a, b) => a.d - b.d);

    this.inHand.clear();
    for (const c of [carts, lids, bins]) c.begin();
    for (let i = 0; i < this.crew.length; i++) this.show(this.crew[i], this.aside[i], working[i], dt, driven, eye);
    for (const { cart, bin } of near) {
      if (!this.inHand.has(cart)) this.stand(cart, carts, lids, view);
      if (bin) this.stand(bin, bins, null, view);
    }
    for (const c of [carts, lids, bins]) c.end();
  }

  /** What is close enough to be seen. */
  private look(eye: THREE.Vector3): void {
    this.near.length = 0;
    for (const list of this.houses.values()) for (const house of list) if (Math.abs(house.cart.x - eye.x) < CARTS && Math.hypot(house.cart.x - eye.x, house.cart.z - eye.z) < CARTS && this.near.length < MOST) this.near.push(house);
    for (const thing of this.all) if (thing.hit && Math.hypot(thing.x - eye.x, thing.z - eye.z) > FORGOTTEN) thing.hit = null;
    for (const [id, truck] of this.trucks) if (this.frame - truck.seen > 2) this.trucks.delete(id);
  }

  /** Which house a truck stands for, and how far along the work there is. */
  private follow(c: TrafficCar, clock: number): Truck {
    let truck = this.trucks.get(c.round.id);
    const first = !truck || this.frame - truck.seen > 2;
    if (!truck) this.trucks.set(c.round.id, (truck = { house: null, at: 0, lag: 0, skips: false, seen: 0, sounded: false }));
    truck.seen = this.frame;
    const { pickups } = c.leg;
    const k = pickups && c.v < 0.2 ? pickups.findIndex((p) => Math.abs(p.s - c.s) < 0.7) : -1;
    const house = k < 0 ? null : this.houses.get(c.leg)![k];
    if (house !== truck.house) {
      truck.house = house;
      truck.sounded = truck.skips = false;
      if (house) {
        const now = sinceStop(c.leg, k, clock);
        // Whoever comes by sees them in the middle of it. One that comes late starts from the beginning, if there is time
        truck.lag = first || now < LATE ? 0 : now;
        truck.skips = !first && now + WORK > pickups![k].stay + LATE;
      }
    }
    if (truck.house && k >= 0) truck.at = sinceStop(c.leg, k, clock) - truck.lag;
    return truck;
  }

  private readonly m = new THREE.Matrix4();
  private readonly n = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly more = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 1.3);

  /** Puts one of the crew where the work on the closest trucks has them, and the cart they hold. */
  private show(who: Walker, aside: { x: number; z: number }, job: { c: TrafficCar; truck: Truck; d: number } | undefined, dt: number, driven: readonly Driven[], eye: THREE.Vector3): void {
    who.active = job !== undefined;
    if (!job) return;
    const { c, truck } = job;
    const { work } = this;
    const { house } = truck;
    const cart = house && !truck.skips && !house.cart.hit ? house.cart : null;
    let [cx, cz] = [0, 0];
    if (cart) {
      const [dx, dz] = [cart.x - c.x, cart.z - c.z];
      cx = dz * c.fx - dx * c.fz;
      cz = -(dx * c.fx + dz * c.fz);
    }
    workAt(cart ? truck.at : 0, cx, cz, work);
    const place = (x: number, z: number): void => {
      this.at.set(c.x - c.fz * x - c.fx * z, 0, c.z + c.fx * x - c.fz * z);
    };
    place(work.x, work.z);
    let { x, z } = this.at;
    // Out of the way of whoever drives there
    let [tx, tz] = [0, 0];
    if (work.up < 0.5) for (const o of driven) {
      if (Math.abs(o.x - x) + Math.abs(o.z - z) > 12 || Math.abs(o.y - c.y) > 3) continue;
      const push = bump(o, x + tx, z + tz, 0.42);
      if (push) [tx, tz] = [tx + push.x, tz + push.z];
    }
    const quick = Math.min(1, dt * 12);
    aside.x += (tx - aside.x) * quick;
    aside.z += (tz - aside.z) * quick;
    x += aside.x;
    z += aside.z;
    const street = c.y;
    const step = street - Math.tan(c.pitch) * STEP.z + STEP.up;
    const y = work.up >= 1 ? step : this.ground.height(x, z, street) * (1 - work.up) + step * work.up;
    who.renderX = x;
    who.renderY = y;
    who.renderZ = z;
    who.heading = c.heading + work.face;
    who.pace = work.up >= 1 || !cart ? 0 : Math.min(1.6, Math.abs(work.gone - who.gone) / Math.max(1e-3, dt));
    who.gone = cart ? work.gone : 0;
    who.arms = work.holds ? 'push' : null;
    if (!cart || !work.moved) return;

    // The cart in their hands
    this.inHand.add(cart);
    place(work.cartX, work.cartZ);
    const { m, n, at, turn, more, one } = this;
    const heading = c.heading + work.cartFace;
    const from = this.ground.height(at.x, at.z, street);
    at.y = work.over > 0 ? street : from;
    turn.setFromAxisAngle(UP, -heading);
    m.compose(at, turn, one);
    if (work.lean > 0) m.multiply(n.compose(at.set(0, 0.125, 0.23), more.setFromAxisAngle(RIGHT, work.lean), one)).multiply(n.makeTranslation(0, -0.125, -0.23));
    if (work.over > 0) m.multiply(n.compose(at.set(0, LIP.up, LIP.front), more.setFromAxisAngle(RIGHT, -work.over), one)).multiply(n.makeTranslation(0, -LIP.up, -LIP.front));
    this.carts.add(m);
    // Upside down, the lid hangs
    this.lids.add(m.multiply(n.compose(at.set(0, HINGE.up, HINGE.back), more.setFromAxisAngle(RIGHT, Math.max(0, work.over - 1.3)), one)));
    if (!truck.sounded && truck.at > 7.2) {
      truck.sounded = true;
      if (truck.at < 8 && job.d < 70) this.sounds.tips((1 - job.d / 70) ** 1.5, c.x - eye.x, c.z - eye.z);
    }
  }

  /** Something that stands on the curb, or lies there. */
  private stand(thing: Thing, crowd: CarCrowd, lids: CarCrowd | null, view: THREE.Frustum): void {
    const { m, n, at, turn, more, one, ball } = this;
    const { hit } = thing;
    ball.center.set(hit?.x ?? thing.x, thing.y + 0.5, hit?.z ?? thing.z);
    if (!view.intersectsSphere(ball)) return;
    turn.setFromAxisAngle(UP, -thing.heading);
    m.compose(at.set(hit?.x ?? thing.x, thing.y, hit?.z ?? thing.z), turn, one);
    if (hit) {
      // Over its edge on the far side
      const edge = 0.27 * Math.min(1, hit.fall * 2);
      const [dx, dz] = [Math.sin(hit.dir), -Math.cos(hit.dir)];
      more.setFromAxisAngle(at.set(dz, 0, -dx), hit.fall);
      n.makeRotationFromQuaternion(more).setPosition(at.set(hit.x + dx * edge, thing.y + 0.02, hit.z + dz * edge));
      m.compose(at.set(-dx * edge, 0, -dz * edge), turn, one).premultiply(n);
    }
    crowd.add(m);
    lids?.add(m.multiply(n.compose(at.set(0, HINGE.up, HINGE.back), more.setFromAxisAngle(RIGHT, hit ? hit.fall * 0.5 : 0), one)));
  }

  /** What cars drive into falls over and slides on a little. Whoever drives on pushes it along. */
  private knock(dt: number, driven: readonly Driven[], eye: THREE.Vector3): void {
    for (const { cart, bin } of this.near) for (const thing of [cart, bin]) {
      if (!thing || this.inHand.has(thing)) continue;
      const { hit } = thing;
      if (hit) {
        hit.fall = Math.min(Math.PI / 2, hit.fall + dt * (3 + Math.hypot(hit.vx, hit.vz) * 0.6));
        hit.x += hit.vx * dt;
        hit.z += hit.vz * dt;
        const v = Math.hypot(hit.vx, hit.vz);
        const left = v > 7 * dt ? 1 - (7 * dt) / v : 0;
        hit.vx *= left;
        hit.vz *= left;
      }
      const [x, z] = hit ? [hit.x, hit.z] : [thing.x, thing.z];
      for (const o of driven) {
        if (Math.abs(o.x - x) + Math.abs(o.z - z) > 7 || Math.abs(o.y - thing.y) > 2) continue;
        const push = bump(o, x, z, 0.3);
        if (!push) continue;
        const [fx, fz] = [Math.sin(o.heading) * o.speed, -Math.cos(o.heading) * o.speed];
        const [vx, vz] = [fx * 0.62 + push.x * 5, fz * 0.62 + push.z * 5];
        if (hit) Object.assign(hit, { x: x + push.x, z: z + push.z, vx, vz });
        else {
          thing.hit = { dir: Math.atan2(vx, -vz), fall: 0.05, x: x + push.x * 0.5, z: z + push.z * 0.5, vx, vz };
          this.sounds.knocked(Math.min(1, Math.abs(o.speed) / 18), x - eye.x, z - eye.z);
        }
        break;
      }
    }
  }
}
