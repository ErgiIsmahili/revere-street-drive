import * as THREE from 'three';
import type { GameContext } from './context';
import type { RiggedHumanActor } from './humanCharacter';
import { makeActor } from './looks';
import { loadPerson, type PersonId } from './people';
import type { RideParty, RidePerson } from './rideParty';
import { seatRider, type Rider, type RiderMotion } from './riders';
import { createRadialGradientTexture } from './textures';

/** People are drawn within this distance, and kept until a little further (m). */
const SEEN = 150;
const KEPT = 175;
/** From this close on they wave at the car (m). */
const WAVES = 75;

/** One person on foot. */
interface Walker {
  root: THREE.Group;
  actor: RiggedHumanActor;
  /** The ground under them, looked up a few times a second. */
  floor: number;
  look: number;
  /** Waves in their own rhythm. */
  beat: number;
}

/** Draws the people of a ride: at the curb, walking, and in their seats. */
export class Passengers {
  private readonly walkers = new Map<RidePerson, Walker>();
  private readonly riders = new Map<RidePerson, Rider>();
  private readonly motion: RiderMotion = { speed: 0, steer: 0, braking: false };
  private readonly shadow: THREE.Mesh;
  private frame = 0;
  private known: RideParty | null = null;

  constructor(private readonly ctx: GameContext) {
    const geometry = new THREE.PlaneGeometry(0.92, 0.92);
    geometry.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        map: createRadialGradientTexture('rgba(6, 9, 15, 0.64)', 'rgba(6, 9, 15, 0.24)', 'rgba(6, 9, 15, 0)'),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    this.shadow.position.y = 0.02;
    // A new vehicle, or its real model in place of the stand-in: everybody sits down again
    ctx.car.onBody(() => this.empty());
  }

  /** `coming` is the party of the ride under way, `going` the one before it. */
  public update(dt: number, coming: RideParty | null, going: RideParty | null): void {
    this.frame++;
    if (coming !== this.known) {
      this.known = coming;
      // Downloaded on the way there, so that nobody turns up late
      for (const p of coming?.people ?? []) void loadPerson(p.look.person as PersonId);
    }
    const { car } = this.ctx;
    this.motion.speed = car.speed;
    this.motion.steer = car.steerAngle;
    this.motion.braking = car.isBraking;
    this.show(dt, coming);
    this.show(dt, going);
    for (const [p, w] of this.walkers) if (!coming?.people.includes(p) && !going?.people.includes(p)) this.drop(p, w);
    for (const p of this.riders.keys()) if (!coming?.people.includes(p) && !going?.people.includes(p)) this.stand(p);
  }

  /** How high somebody's head is, for the mark over it. */
  public headOf(p: RidePerson): number {
    return (this.walkers.get(p)?.floor ?? this.ctx.world.getWalkSurfaceY(p.x, p.z)) + 2.2;
  }

  private show(dt: number, party: RideParty | null): void {
    if (!party) return;
    for (let i = 0; i < party.people.length; i++) {
      const p = party.people[i];
      if (p.state === 'inside') {
        const w = this.walkers.get(p);
        if (w) this.drop(p, w);
        this.sit(p, dt);
      } else {
        this.stand(p);
        if (p.state !== 'gone') this.walk(p, i, dt);
      }
    }
  }

  private sit(p: RidePerson, dt: number): void {
    const { car } = this.ctx;
    let rider = this.riders.get(p);
    if (!rider) this.riders.set(p, (rider = seatRider({ car: car.getModelId(), cabin: car.cabin, body: car.body }, p.seat, p.look)));
    rider.update(dt, this.motion);
  }

  private stand(p: RidePerson): void {
    this.riders.get(p)?.leave();
    this.riders.delete(p);
  }

  private empty(): void {
    for (const p of [...this.riders.keys()]) this.stand(p);
  }

  private walk(p: RidePerson, i: number, dt: number): void {
    const { camera, world } = this.ctx;
    const far = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
    let w = this.walkers.get(p);
    if (w && far > KEPT) this.drop(p, w);
    if (far > (w ? KEPT : SEEN)) return;
    if (!w) {
      const actor = makeActor(p.look);
      const root = new THREE.Group();
      root.add(actor.container, this.shadow.clone());
      this.ctx.scene.add(root);
      w = { root, actor, floor: world.getWalkSurfaceY(p.x, p.z), look: 0, beat: i * 0.37 };
      root.position.y = w.floor;
      this.walkers.set(p, w);
    }
    w.root.visible = w.actor.ready;
    if ((w.look -= dt) <= 0) {
      w.look = 0.12;
      w.floor = world.getWalkSurfaceY(p.x, p.z, w.floor);
    }
    const y = w.floor + (p.top - w.floor) * p.climbed;
    w.root.position.set(p.x, w.root.position.y + (y - w.root.position.y) * Math.min(1, dt * 10), p.z);
    w.root.rotation.y = -p.heading;
    // Far away nobody sees every step
    const every = far < 45 ? 1 : far < 85 ? 2 : 3;
    if ((this.frame + i) % every !== 0) return;
    w.beat += dt * every * 1.5;
    const waves = (p.state === 'waiting' || p.climbed === 1) && p.pace === 0 && i % 3 === 0 && far < WAVES;
    w.actor.update({
      dt: dt * every,
      anim: p.pace > 2.4 ? 'jog' : p.pace > 0 ? 'walk' : 'idle',
      animSpeed: p.pace > 2.4 ? 1.05 : p.pace > 0 ? 1.1 : 1,
      sportsPose: waves ? 'wave' : 'none',
      posePhase: w.beat,
    });
  }

  private drop(p: RidePerson, w: Walker): void {
    this.walkers.delete(p);
    this.ctx.scene.remove(w.root);
    // Bodies and clothes are shared with everyone on the sidewalks; only the skeleton is their own
    w.root.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton.dispose());
  }
}
