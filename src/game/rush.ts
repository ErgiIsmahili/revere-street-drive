import * as THREE from 'three';
import type { CarController } from './carController';
import { LightTrails, SpeedLines } from './nitro';

/** What the boost does to the picture around the player's own vehicle: light trails and wind. The flames belong to the car. */
export class Rush {
  /** From 0 to 1, for the blur at the edges of the screen. */
  public blur = 0;
  private readonly trails: LightTrails;
  private readonly wind = new SpeedLines();
  private readonly lamps = [new THREE.Vector3(), new THREE.Vector3()];

  constructor(scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera, private readonly car: CarController) {
    this.trails = new LightTrails(this.lamps.length);
    scene.add(this.trails.mesh, this.wind.mesh);
  }

  /** Call after the camera moved. `aboard` is the friend whose vehicle the player sits in. `still` is for a camera that does not ride along. */
  public update(dt: number, aboard: { boosting: boolean; speed: number } | null, driving: boolean, still: boolean): void {
    const { car, camera } = this;
    const own = driving && !aboard && car.isBoosting;
    const on = own || Boolean(aboard?.boosting);
    const speed = Math.abs(aboard ? aboard.speed : car.speed);
    car.tailLamps(this.lamps);
    this.trails.update(dt, own && speed > 5 && !car.isBicycle(), this.lamps, camera.position);
    this.wind.update(dt, on && !still, speed, camera.aspect, car.headlights);
    const goal = on && !still ? Math.min(1, speed / 30) : 0;
    this.blur += (goal - this.blur) * (1 - Math.exp(-(goal > this.blur ? 6 : 4) * dt));
  }
}
