import * as THREE from 'three';
import { REVERE_CITY } from '../data/revereCity';
import { isLightMode, isPhoneMode } from './phoneMode';
import { TrafficFleet } from './trafficFleet';
import { type Someone, type TrafficCar, TrafficFlow } from './trafficFlow';
import { TrafficPlan } from './trafficPlan';
import { bump, carSize } from './trafficStreets';

export type { TrafficCar } from './trafficFlow';

/** The most cars around the player. */
const MOST = { light: 24, phone: 45, desktop: 70 };
/** How far away traffic can be seen (m), at the usual view distance. */
const REACH = 400;

/** Whether a car ran into the player's or the other way round, which way that pushes the player's, and which one it was. */
export interface TrafficHit {
  hit: boolean;
  pushX: number;
  pushZ: number;
  who: TrafficCar | null;
}

interface Mover {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
}

/**
 * The city's traffic: the cars near the player, from a plan that is the same for everyone in a room (trafficPlan.ts),
 * how they get along with whoever is on the street (trafficFlow.ts), and what they look like (trafficFleet.ts).
 */
export class TrafficSystem {
  /** The cars around the player. Always the same list. */
  public readonly cars: readonly TrafficCar[];
  private readonly flow: TrafficFlow;
  private readonly fleet: TrafficFleet;
  private readonly strangers: Someone[] = [];
  private readonly result: TrafficHit = { hit: false, pushX: 0, pushZ: 0, who: null };
  /** What the camera looked at last. */
  private readonly view = new THREE.Frustum();
  private readonly toScreen = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 9);

  constructor(scene: THREE.Scene, private readonly camera: THREE.Camera) {
    const most = isLightMode() ? MOST.light : isPhoneMode() ? MOST.phone : MOST.desktop;
    this.flow = new TrafficFlow(this.plan, most, (x, y, z) => {
      this.ball.center.set(x, y, z);
      return this.view.intersectsSphere(this.ball);
    });
    this.fleet = new TrafficFleet(scene, most + 12);
    this.cars = this.flow.cars;
  }

  /** Where the timetable has every car, at any time. */
  public readonly plan = new TrafficPlan(REVERE_CITY.roads);

  /** How far away there are cars right now (m). */
  public get sight(): number {
    return this.flow.sight;
  }

  public setViewDistanceScale(scale: number): void {
    this.flow.setReach(REACH * Math.max(0.7, Math.min(1.1, scale + 0.15)));
    this.fleet.setScale(scale);
  }

  /** From 0 by day to about 0.7 at night, and in between at sunset and in the rain. */
  public setNightOpacity(opacity: number): void {
    this.fleet.setNight(opacity);
    this.flow.setQuiet(opacity > 0.6 ? 1 : 0);
  }

  /** Keeps a stretch of street free of traffic, until it is called with null. */
  public close(place: { x: number; z: number; reach: number } | null): void {
    this.flow.close(place);
  }

  /**
   * Moves everyone. `clock` is in seconds and the same for everybody in the room. `me` is the player's car, `walker`
   * the player when they are out of it, and `others` are cars that other players are driving. Says whether a car ran
   * into the player's, and which way that pushes it.
   */
  public update(
    dt: number,
    clock: number,
    me: Mover,
    walker: { x: number; y: number; z: number; on: 'foot' | 'other' } | null,
    others: readonly (Mover & { radius: number })[]
  ): TrafficHit {
    const { strangers, result, cars } = this;
    strangers.length = 0;
    this.add(me, 2.3, 0.95);
    for (let i = 0; i < others.length; i++) {
      const { long, wide } = carSize(others[i].radius);
      this.add(others[i], long, wide);
    }
    if (walker?.on === 'foot') this.add({ x: walker.x, y: walker.y, z: walker.z, heading: 0, speed: 0 }, 0.3, 0.3);
    const { x, z } = walker ?? me;
    const { camera, view, toScreen } = this;
    view.setFromProjectionMatrix(toScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.flow.update(dt, clock, x, z, strangers);
    this.fleet.draw(cars, camera.position, view, clock);

    result.hit = false;
    result.pushX = result.pushZ = 0;
    result.who = null;
    if (walker) return result;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (Math.abs(c.x - me.x) + Math.abs(c.z - me.z) > 12 || Math.abs(c.y - me.y) > 3) continue;
      const push = bump(c, me.x, me.z);
      if (!push) continue;
      this.flow.hit(c);
      result.hit = true;
      result.who = c;
      result.pushX += push.x;
      result.pushZ += push.z;
    }
    return result;
  }

  private readonly spare: Someone[] = [];
  private add(who: Mover, long: number, wide: number): void {
    const { strangers, spare } = this;
    const s = (spare[strangers.length] ??= { x: 0, y: 0, z: 0, heading: 0, speed: 0, long, wide });
    s.x = who.x;
    s.y = who.y;
    s.z = who.z;
    s.heading = who.heading;
    s.speed = who.speed;
    s.long = long;
    s.wide = wide;
    strangers.push(s);
  }
}
