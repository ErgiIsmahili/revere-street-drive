import * as THREE from 'three';
import { getHeightNear, getTerrainPitchRoll } from '../data/elevation';
import { wadeDepth } from '../data/water';
import type { CarPose, LookChoice } from '../net/protocol';
import { Legs, roadShade, turnCranks } from './bicycle';
import { CAR_SPECS, exhausts } from './carController';
import { jumped, rolled, wheelTurn } from './carMath';
import type { GameContext } from './context';
import type { Glimmer } from './glimmer';
import { isElectric } from './engines';
import { NitroFlames } from './nitro';
import { flashSiren } from './policeCar';
import { Presence } from './presence';
import type { RiderMotion } from './riders';
import { Seating } from './seating';
import { createRadialGradientTexture } from './textures';
import { type Parts, type Vehicle, VehicleBody } from './vehicleBody';

/** The road surface sits this far above a car's own zero (m), as in carController.ts. */
const ROAD = 0.16;
/** As fast as anything here goes (m/s). */
const TOP_SPEED = 125;
/** Further away than this nobody sees who is in a car (m). On a bicycle or motorcycle one does. */
const PEOPLE = 75;
/** How long a vehicle waits for its driver to be ready, so that they arrive together (s). */
const PATIENCE = 1.2;

const WARM = new THREE.Color(1, 0.86, 0.62);
const RED = new THREE.Color(1, 0.1, 0.13);
const BLUE = new THREE.Color(0.12, 0.32, 1);
const NITRO = new THREE.Color(0x2f6bff);

const spot = new THREE.Vector3();
const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
/** The light headlights throw on the street. All friends' cars share it. */
const beamLight = new THREE.MeshBasicMaterial({ color: 0xffe9b5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

/**
 * A friend's vehicle. It goes where their game says it is, with wheels, bars, lights and people that move like
 * theirs. It has no weight: nothing bumps into it.
 */
export class FriendVehicle {
  public x = 0;
  public y = 0;
  public z = 0;
  public heading = 0;
  public readonly length: number;
  public readonly width: number;
  public readonly presence: Presence;
  private readonly group = new THREE.Group();
  /** People and models, tires on y = 0. */
  private readonly cabin = new THREE.Group();
  private readonly body: VehicleBody;
  private readonly seating = new Seating();
  private readonly motion: Required<RiderMotion> = { speed: 0, steer: 0, braking: false, pedal: 0 };
  private readonly legs = new Legs();
  private readonly two: boolean;
  private readonly shadow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly beams = new THREE.Mesh(flat, beamLight);
  private readonly flames: NitroFlames | null = null;
  /** What the police lights throw on the street. */
  private readonly siren: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private placed = false;
  /** Not there yet, there or on its way. Seconds are how long it still waits for its driver. */
  private arrival: number | 'preparing' | 'here' | null = null;
  private lookIn = 0;
  private smokeIn = 0;
  private markIn = 0;
  /** Where each tire's last mark ended, or null when it was not sliding. */
  private slid: { x: number; z: number }[] | null = null;

  constructor(
    private readonly ctx: GameContext,
    public readonly vehicle: Vehicle,
    color: string,
    private readonly glimmer: Glimmer,
    /** Somebody may be looking already. */
    near: boolean,
    /** It is new here, so it builds up from the ground. Otherwise it only fades in. */
    private readonly fresh: boolean
  ) {
    const { body } = CAR_SPECS[vehicle.id];
    this.length = vehicle.street?.targetLen ?? body.length;
    this.width = body.width;
    this.two = Boolean(body.isTwoWheeler);
    this.group.rotation.order = 'YXZ';
    this.cabin.position.y = ROAD;
    this.group.add(this.cabin);
    this.presence = new Presence(this.group, color, { wide: this.length * 1.35, high: 1.7 });

    const [front, rear] = body.wheelFracs.map((at) => (at - 0.5) * body.length);
    this.shadow = new THREE.Mesh(
      this.two ? roadShade(front, rear, !body.isBicycle).rotateX(-Math.PI / 2) : flat,
      new THREE.MeshBasicMaterial({
        map: createRadialGradientTexture('rgba(0,0,0,0.86)', 'rgba(0,0,0,0.48)', 'rgba(0,0,0,0)'),
        transparent: true,
        depthWrite: false,
        vertexColors: this.two,
        toneMapped: false, // tone mapping grays the picture's white border into a visible rectangle
      })
    );
    if (!this.two) this.shadow.scale.set(this.width * 1.46, 1, this.length * 1.22);
    this.shadow.position.y = ROAD + 0.005;
    beamLight.map ??= createRadialGradientTexture('rgba(255,240,200,0.65)', 'rgba(255,232,175,0.22)', 'rgba(255,220,150,0)');
    this.beams.scale.set(this.two ? 3.6 : 6.2, 1, 20);
    this.beams.position.set(0, ROAD + 0.05, -this.length / 2 - 9.8);
    if (!body.isBicycle) {
      const nozzles = (isElectric(vehicle.id, vehicle.street?.id) ? [] : exhausts(CAR_SPECS[vehicle.id], this.length)).map((pipe) => ({ ...pipe, y: pipe.y + ROAD }));
      this.flames = new NitroFlames(nozzles, this.two ? null : ROAD + 0.05, this.two ? 0.62 : 1);
    }
    if (vehicle.id === 'cruiser') {
      this.siren = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ map: beamLight.map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.siren.scale.set(11, 1, 13);
      this.siren.position.y = ROAD + 0.04;
      this.siren.visible = false;
    }
    for (const extra of [this.shadow, this.beams, this.siren, this.flames?.mesh]) {
      if (!extra) continue;
      extra.userData.free = true; // fades by itself, see Presence
      this.group.add(extra);
    }
    this.body = new VehicleBody(ctx, vehicle, this.presence, this.cabin, () => {
      this.arrival ??= PATIENCE;
      this.seating.move({ car: vehicle.id, cabin: this.cabin, body: this.body.parts!.root });
    });
    void this.body.load(near);
    ctx.scene.add(this.group);
  }

  /** Up to the roof, from the road (m). */
  public get height(): number {
    return this.body.height;
  }

  /** Puts people in it, by seat. `far` is how far away the player is (m). */
  public carry(people: ReadonlyMap<number, LookChoice>, far: number): void {
    const { parts } = this.body;
    // Nobody can look into cars from the street
    if (!parts || this.vehicle.street || (far > PEOPLE && !this.two)) this.seating.clear();
    else this.seating.seat({ car: this.vehicle.id, cabin: this.cabin, body: parts.root }, people);
  }

  /**
   * `driven` is false for a vehicle that was left standing. `far` is how far away the player is (m), and `want`
   * how much of it should be seen, 0 to 1.
   */
  public update(dt: number, pose: CarPose, driven: boolean, far: number, want: number): void {
    const { motion, presence, body } = this;
    this.follow(dt, pose);
    this.arrive(dt);
    presence.update(dt, this.y, this.arrival === 'here' ? want : 0);
    const { parts } = body;
    if (!parts || !this.group.visible) return;

    const night = this.ctx.car.headlights;
    const steer = -motion.steer * (CAR_SPECS[this.vehicle.id].body.barTurn ?? 1);
    for (const pivot of parts.frontPivots) pivot.rotation.y = steer;
    if (parts.tail) parts.tail.emissiveIntensity = motion.braking ? 2.2 : driven && night > 0.35 ? 1.05 : 0.42;
    if (parts.head) parts.head.emissiveIntensity = driven ? 0.7 + night * 3.4 : 0.5;
    this.shadow.material.opacity = presence.shown;
    if (this.two) this.balance(pose);
    this.beams.visible = driven && night > 0.05 && presence.shown > 0.6;
    beamLight.opacity = night * 0.45;
    this.flames?.update(dt, pose.boosting && driven, night);
    if (driven && presence.shown > 0.6 && !presence.arriving) this.glow(dt, pose, parts, night);
    else if (this.siren) this.siren.visible = false;

    this.seating.update(dt, motion);
    body.seenFrom(far);
    this.lookIn -= dt;
    if (this.lookIn < 0 && this.seating.size > 0) {
      // People load by themselves, and have to go see-through together with the rest
      this.lookIn = 0.3;
      presence.adopt(this.cabin);
    }
  }

  private follow(dt: number, pose: CarPose): void {
    const { motion, group } = this;
    const { parts } = this.body;
    const moved = this.placed && jumped(this, pose, dt, TOP_SPEED);
    const turn = this.placed && !moved ? wheelTurn(rolled(this, pose), CAR_SPECS[this.vehicle.id].body.wheelR) : 0;
    if (moved && this.arrival === 'here') this.presence.arrive();
    this.placed = true;
    this.x = pose.x;
    this.z = pose.z;
    this.heading = pose.heading;
    // Between two messages the road may dip or rise, so the tires go by the ground here
    const ground = getHeightNear(pose.x, pose.z, pose.y);
    this.y = ground - wadeDepth(pose.x, pose.z, ground);
    group.position.set(this.x, this.y, this.z);
    group.rotation.set(pose.pitch, -pose.heading, pose.roll);
    // They rest their legs while they slow down
    this.legs.step(dt, pose.speed, !pose.braking && pose.speed > motion.speed - 0.5 * dt);
    motion.speed = pose.speed;
    motion.steer = pose.steer;
    motion.braking = pose.braking;
    motion.pedal = this.legs.turned;
    if (!parts) return;
    for (const wheel of parts.wheels) wheel.rotation.x += turn;
    if (parts.crank) turnCranks(parts, motion.pedal);
  }

  /** Two-wheelers lean around where their tires touch the road, and stand on the rear wheel with their nose in the air. */
  private balance({ x, z, heading, pitch, roll }: CarPose): void {
    const { group, shadow, beams } = this;
    const { length, wheelFracs } = CAR_SPECS[this.vehicle.id].body;
    const road = getTerrainPitchRoll(x, z, heading, 1.15, this.y);
    const nose = pitch - road.pitch;
    const lift = (wheelFracs[1] - 0.5) * length * Math.max(0, Math.sin(nose) - 0.03); // a little is only the suspension
    group.position.sub(spot.set(0, ROAD, 0).applyEuler(group.rotation)); // the group turns around a point below the road
    group.position.y += ROAD + lift;
    // Shade and light stay flat on the road
    shadow.rotation.set(-nose, 0, -roll - road.roll, 'ZXY');
    shadow.position.y = ROAD + 0.005 - lift;
    beams.rotation.copy(shadow.rotation);
    beams.position.y = ROAD + 0.05 - lift + Math.tan(nose) * beams.position.z;
  }

  /** Once the model is ready, waits a moment for whoever sits in it. Then both build up from the ground. */
  private arrive(dt: number): void {
    if (typeof this.arrival !== 'number') return;
    this.arrival -= dt;
    let seated = this.seating.size === 0;
    this.cabin.traverse((node) => (seated ||= (node as THREE.SkinnedMesh).isSkinnedMesh === true));
    if (!seated && this.arrival > 0) return;
    this.arrival = 'preparing';
    this.presence.adopt(this.cabin);
    void this.ctx.prepare(this.cabin).then(() => {
      this.arrival = 'here';
      if (this.fresh) this.presence.arrive();
    });
  }

  /** Lamps, siren and nitro. */
  private glow(dt: number, pose: CarPose, parts: Parts, night: number): void {
    const { siren } = this;
    const { head, tail, siren: bar } = this.body.lamps;
    const { isBicycle } = CAR_SPECS[this.vehicle.id].body;
    const red = (pose.braking ? 0.4 : 0) + night * 0.45;
    const small = isBicycle ? 0.4 : 1;
    if (night > 0.05) for (const at of head) this.lamp(at, 1.1 * small, WARM, night);
    if (red > 0.05) for (const at of tail) this.lamp(at, (0.6 + night * (pose.braking ? 0.7 : 0.25)) * small, RED, red);

    const time = this.ctx.clock();
    if (siren && bar && parts.siren) {
      const on = pose.siren || pose.boosting;
      const blue = flashSiren(parts.siren, on, time);
      siren.visible = on;
      if (on) {
        const color = blue ? BLUE : RED;
        this.lamp(blue ? bar.blue : bar.red, 1.2, color, 1.2);
        siren.material.color.copy(color).multiplyScalar(0.05 + night * 0.4);
      }
    }
    if (this.flames && this.flames.power > 0.05) this.lamp(spot.set(0, 0.3, this.length / 2 + 0.5), 2.4, NITRO, this.flames.glow * (0.25 + night * 0.5));
    if (!isBicycle && Math.abs(pose.speed) > 6 && pose.drifting) this.burn(dt);
    else this.slid = null;
  }

  /** Light at a place on the vehicle, measured from the road below its middle. */
  private lamp(at: THREE.Vector3, size: number, color: THREE.Color, strength: number): void {
    spot.set(at.x, at.y + ROAD, at.z).applyEuler(this.group.rotation).add(this.group.position);
    this.glimmer.light(spot.x, spot.y, spot.z, size, color, strength);
  }

  /** Smoke from the rear tires, and marks where they slide. */
  private burn(dt: number): void {
    const { glimmer, two } = this;
    const [fx, fz] = [Math.sin(this.heading), -Math.cos(this.heading)];
    const back = two ? 0.7 : 1.5;
    const tires = two ? [0] : [-0.8, 0.8];
    this.smokeIn -= dt;
    this.markIn -= dt;
    if (this.smokeIn <= 0) {
      this.smokeIn = 0.07;
      for (const side of tires) glimmer.puff(this.x - fx * back - fz * side, this.y + ROAD + 0.25, this.z - fz * back + fx * side, two ? 0.7 : 1);
    }
    if (this.markIn <= 0 || !this.slid) {
      this.markIn = 0.07;
      const now = tires.map((side) => ({ x: this.x - fx * back - fz * side, z: this.z - fz * back + fx * side }));
      this.slid?.forEach((from, i) => {
        // Not across a jump
        if (Math.hypot(now[i].x - from.x, now[i].z - from.z) < 12) glimmer.mark(from.x, from.z, now[i].x, now[i].z, this.y);
      });
      this.slid = now;
    }
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.seating.clear();
    this.shadow.material.dispose();
    if (this.shadow.geometry !== flat) this.shadow.geometry.dispose();
    this.siren?.material.dispose();
    this.flames?.dispose();
    void this.body.dispose().then(() => this.presence.dispose());
  }
}
