import * as THREE from 'three';
import { REVERE_CITY } from '../data/revereCity';
import { SpatialColliderGrid } from './cityBuilder';

export type CarModelId = 'coupe' | 'muscle' | 'van' | 'police';

interface CarSpec {
  name: string;
  bodyColor: number;
  stripeColor?: number;
  maxSpeed: number; // m/s (35 m/s ≈ 78 mph)
  accel: number;
  grip: number;
  turnRate: number;
  length: number;
  width: number;
  height: number;
  cabinScale: [number, number, number];
  cabinZ: number;
  isPolice?: boolean;
}

const CAR_SPECS: Record<CarModelId, CarSpec> = {
  coupe: {
    name: 'Coastal GT',
    bodyColor: 0xd9483b,
    maxSpeed: 37,
    accel: 24,
    grip: 7.4,
    turnRate: 2.35,
    length: 4.5,
    width: 2.0,
    height: 0.72,
    cabinScale: [1.65, 0.56, 2.05],
    cabinZ: 0.12,
  },
  muscle: {
    name: 'North Shore V8',
    bodyColor: 0x1d3557,
    stripeColor: 0xf1f5f9,
    maxSpeed: 41,
    accel: 27,
    grip: 5.8,
    turnRate: 2.25,
    length: 4.8,
    width: 2.1,
    height: 0.74,
    cabinScale: [1.72, 0.54, 1.95],
    cabinZ: 0.25,
  },
  van: {
    name: 'Beach Cruiser',
    bodyColor: 0x2a9d8f,
    stripeColor: 0xf4e9d8,
    maxSpeed: 31,
    accel: 18,
    grip: 8.2,
    turnRate: 2.1,
    length: 4.9,
    width: 2.15,
    height: 1.05,
    cabinScale: [1.98, 0.72, 3.3],
    cabinZ: 0.0,
  },
  police: {
    name: 'Revere PD',
    bodyColor: 0x181c22,
    stripeColor: 0xf8fafc,
    maxSpeed: 40,
    accel: 26,
    grip: 7.8,
    turnRate: 2.45,
    length: 4.75,
    width: 2.05,
    height: 0.76,
    cabinScale: [1.74, 0.58, 2.2],
    cabinZ: 0.08,
    isPolice: true,
  },
};

export interface DriveInputs {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  boost: boolean;
}

export class CarController {
  public group = new THREE.Group();
  public bodyPivot = new THREE.Group();

  public x = 0;
  public z = 0;
  public heading = 0; // 0 = -Z (North), +PI/2 = +X (East)
  public vx = 0;
  public vz = 0;
  public speed = 0; // signed forward speed m/s
  public steerAngle = 0;
  public boostEnergy = 1.0;
  public isDrifting = false;
  public isBoosting = false;
  public inWater = false;

  private modelId: CarModelId = 'coupe';
  private frontWheelPivots: THREE.Group[] = [];
  private wheelMeshes: THREE.Mesh[] = [];
  private brakeLightsMat: THREE.MeshBasicMaterial | null = null;
  private headlightBeams: THREE.Mesh[] = [];
  private policeRed: THREE.MeshBasicMaterial | null = null;
  private policeBlue: THREE.MeshBasicMaterial | null = null;

  // Drift smoke particle pool
  private smokeGroup = new THREE.Group();
  private smokePool: { mesh: THREE.Mesh; life: number; vx: number; vy: number; vz: number }[] = [];
  private smokeTimer = 0;

  // Direction arrow above car for Checkpoint Run
  public navArrow = new THREE.Group();

  constructor(scene: THREE.Scene) {
    this.group.add(this.bodyPivot);
    scene.add(this.group);
    scene.add(this.smokeGroup);
    this.initSmokePool();
    this.initNavArrow();
    this.setCarModel('coupe');
  }

  private initSmokePool(): void {
    const geom = new THREE.SphereGeometry(0.45, 7, 7);
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xd9dde2,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      this.smokeGroup.add(mesh);
      this.smokePool.push({ mesh, life: 0, vx: 0, vy: 0, vz: 0 });
    }
  }

  private initNavArrow(): void {
    const shaft = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.16, 1.35),
      new THREE.MeshBasicMaterial({ color: 0xf5b942 })
    );
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.56, 0.95, 4),
      new THREE.MeshBasicMaterial({ color: 0xffe08a })
    );
    tip.rotation.x = -Math.PI / 2;
    tip.rotation.y = Math.PI / 4;
    tip.position.z = -1.0;

    this.navArrow.add(shaft, tip);
    this.navArrow.position.set(0, 3.4, 0);
    this.navArrow.visible = false;
    this.group.add(this.navArrow);
  }

  public setCarModel(id: CarModelId): void {
    this.modelId = id;
    const spec = CAR_SPECS[id];

    while (this.bodyPivot.children.length > 0) {
      this.bodyPivot.remove(this.bodyPivot.children[0]);
    }
    this.frontWheelPivots = [];
    this.wheelMeshes = [];
    this.headlightBeams = [];
    this.policeRed = null;
    this.policeBlue = null;

    const paintMat = new THREE.MeshStandardMaterial({
      color: spec.bodyColor,
      roughness: 0.28,
      metalness: 0.45,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x16222c,
      roughness: 0.1,
      metalness: 0.85,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x1f242b,
      roughness: 0.75,
      metalness: 0.2,
    });

    // Lower chassis
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width, spec.height, spec.length),
      paintMat
    );
    chassis.position.y = 0.42 + spec.height * 0.5;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.bodyPivot.add(chassis);

    // Optional racing / police stripe or two-tone roof
    if (spec.stripeColor !== undefined) {
      const stripeMat = new THREE.MeshStandardMaterial({
        color: spec.stripeColor,
        roughness: 0.32,
        metalness: 0.25,
      });
      if (spec.isPolice) {
        const doorBand = new THREE.Mesh(
          new THREE.BoxGeometry(spec.width + 0.03, spec.height * 0.92, spec.length * 0.46),
          stripeMat
        );
        doorBand.position.set(0, chassis.position.y, 0.05);
        this.bodyPivot.add(doorBand);
      } else {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.46, 0.04, spec.length - 0.06),
          stripeMat
        );
        stripe.position.set(0, 0.42 + spec.height + 0.01, 0);
        this.bodyPivot.add(stripe);
      }
    }

    // Cabin greenhouse
    const [cw, ch, cl] = spec.cabinScale;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cl), glassMat);
    cabin.position.set(0, 0.42 + spec.height + ch * 0.46, spec.cabinZ);
    cabin.castShadow = true;
    this.bodyPivot.add(cabin);

    // Roof cap
    const roofCap = new THREE.Mesh(
      new THREE.BoxGeometry(cw * 0.96, 0.1, cl * 0.88),
      spec.isPolice
        ? new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
        : paintMat
    );
    roofCap.position.set(0, 0.42 + spec.height + ch * 0.94, spec.cabinZ);
    this.bodyPivot.add(roofCap);

    // Front & rear bumpers
    const bumperGeom = new THREE.BoxGeometry(spec.width + 0.06, 0.26, 0.26);
    const frontBumper = new THREE.Mesh(bumperGeom, trimMat);
    frontBumper.position.set(0, 0.46, -spec.length * 0.5 - 0.02);
    const rearBumper = new THREE.Mesh(bumperGeom, trimMat);
    rearBumper.position.set(0, 0.46, spec.length * 0.5 + 0.02);
    this.bodyPivot.add(frontBumper, rearBumper);

    // Headlights
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff4d4 });
    const hlGeom = new THREE.BoxGeometry(0.42, 0.18, 0.08);
    for (const side of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeom, hlMat);
      hl.position.set(side * (spec.width * 0.33), 0.72, -spec.length * 0.5 - 0.02);
      this.bodyPivot.add(hl);

      // Ground light cone for dusk/night
      const beam = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 16),
        new THREE.MeshBasicMaterial({
          color: 0xffe8b0,
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(side * 0.72, 0.22, -spec.length * 0.5 - 8.2);
      this.bodyPivot.add(beam);
      this.headlightBeams.push(beam);
    }

    // Brake lights
    this.brakeLightsMat = new THREE.MeshBasicMaterial({ color: 0x991b1b });
    const tlGeom = new THREE.BoxGeometry(0.46, 0.18, 0.08);
    for (const side of [-1, 1]) {
      const tl = new THREE.Mesh(tlGeom, this.brakeLightsMat);
      tl.position.set(side * (spec.width * 0.33), 0.74, spec.length * 0.5 + 0.02);
      this.bodyPivot.add(tl);
    }

    // Police lightbar
    if (spec.isPolice) {
      this.policeRed = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      this.policeBlue = new THREE.MeshBasicMaterial({ color: 0x3b82f6 });
      const barY = 0.42 + spec.height + ch + 0.1;
      const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.26), trimMat);
      barBase.position.set(0, barY, spec.cabinZ - 0.05);
      const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.24), this.policeRed);
      redPod.position.set(-0.32, barY + 0.04, spec.cabinZ - 0.05);
      const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.24), this.policeBlue);
      bluePod.position.set(0.32, barY + 0.04, spec.cabinZ - 0.05);
      this.bodyPivot.add(barBase, redPod, bluePod);
    }

    // 4 Spinning 3D Wheels
    const wheelGeom = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14);
    wheelGeom.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
    const rimGeom = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 10);
    rimGeom.rotateZ(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.3,
      metalness: 0.8,
    });

    const wheelOffsets: [number, number, boolean][] = [
      [-spec.width * 0.5 + 0.06, -spec.length * 0.31, true],
      [spec.width * 0.5 - 0.06, -spec.length * 0.31, true],
      [-spec.width * 0.5 + 0.06, spec.length * 0.31, false],
      [spec.width * 0.5 - 0.06, spec.length * 0.31, false],
    ];

    for (const [wx, wz, isFront] of wheelOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, 0.38, wz);
      const tire = new THREE.Mesh(wheelGeom, tireMat);
      const rim = new THREE.Mesh(rimGeom, rimMat);
      tire.add(rim);
      pivot.add(tire);
      this.bodyPivot.add(pivot);
      this.wheelMeshes.push(tire);
      if (isFront) this.frontWheelPivots.push(pivot);
    }
  }

  public setHeadlightsIntensity(nightLevel: number): void {
    for (const beam of this.headlightBeams) {
      (beam.material as THREE.MeshBasicMaterial).opacity = nightLevel;
      beam.visible = nightLevel > 0.02;
    }
  }

  public teleport(x: number, z: number, heading: number): void {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.steerAngle = 0;
    this.inWater = false;
    this.syncTransform();
  }

  public update(
    dt: number,
    elapsed: number,
    inputs: DriveInputs,
    collider: SpatialColliderGrid,
    checkpoint: { x: number; z: number } | null
  ): void {
    const spec = CAR_SPECS[this.modelId];

    // Forward unit vector in world XZ (heading 0 => North = (0, -1), +PI/2 => East = (+1, 0))
    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = Math.sin(this.heading);

    // Decompose current velocity into local forward & lateral
    let vFwd = this.vx * fwdX + this.vz * fwdZ;
    let vLat = this.vx * rightX + this.vz * rightZ;

    // Turbo Boost
    const wantsBoost = inputs.boost && inputs.forward && this.boostEnergy > 0.04;
    this.isBoosting = wantsBoost;
    if (wantsBoost) {
      this.boostEnergy = Math.max(0, this.boostEnergy - dt * 0.34);
    } else {
      this.boostEnergy = Math.min(1, this.boostEnergy + dt * 0.16);
    }

    const boostMult = wantsBoost ? 1.38 : 1.0;
    const maxFwd = spec.maxSpeed * boostMult;
    const maxRev = -13;

    // Throttle & Brake
    let accel = 0;
    if (inputs.forward) {
      accel = vFwd < -0.5 ? spec.accel * 2.1 : spec.accel * boostMult;
    } else if (inputs.backward) {
      accel = vFwd > 0.5 ? -spec.accel * 2.3 : -spec.accel * 0.72;
    }

    vFwd += accel * dt;

    // Handbrake
    if (inputs.handbrake) {
      vFwd *= Math.max(0, 1 - dt * 1.9);
    }

    // Natural rolling resistance + aerodynamic drag
    const drag = inputs.forward || inputs.backward ? 0.22 : 1.35;
    vFwd *= Math.max(0, 1 - dt * drag);
    vFwd = Math.max(maxRev, Math.min(maxFwd, vFwd));

    // Steering
    const steerInput = (inputs.left ? -1 : 0) + (inputs.right ? 1 : 0);
    const targetSteer = steerInput * 0.52;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 12);

    const speedFactor = Math.min(1, Math.abs(vFwd) / 5.5);
    const highSpeedDamp = 1 / (1 + Math.abs(vFwd) * 0.018);
    const dirSign = vFwd >= -0.1 ? 1 : -1;
    const driftTurnBoost = inputs.handbrake ? 1.32 : 1.0;
    this.heading +=
      steerInput * spec.turnRate * speedFactor * highSpeedDamp * driftTurnBoost * dirSign * dt;

    // Lateral tire grip (lower during handbrake drift!)
    const lateralGrip = inputs.handbrake ? 2.1 : spec.grip;
    vLat *= Math.max(0, 1 - dt * lateralGrip);

    this.isDrifting =
      (inputs.handbrake && Math.abs(vFwd) > 7 && Math.abs(steerInput) > 0) ||
      Math.abs(vLat) > 4.2;

    // Recompose world velocity using updated heading
    const nFwdX = Math.sin(this.heading);
    const nFwdZ = -Math.cos(this.heading);
    const nRightX = Math.cos(this.heading);
    const nRightZ = Math.sin(this.heading);

    this.vx = nFwdX * vFwd + nRightX * vLat;
    this.vz = nFwdZ * vFwd + nRightZ * vLat;

    // Integrate position
    let nextX = this.x + this.vx * dt;
    let nextZ = this.z + this.vz * dt;

    // World boundary clamp (keep inside Revere playable district)
    const halfW = REVERE_CITY.meta.worldW * 0.5 - 16;
    const halfD = REVERE_CITY.meta.worldD * 0.5 - 16;
    if (nextX < -halfW) {
      nextX = -halfW;
      this.vx = Math.abs(this.vx) * 0.3;
    } else if (nextX > halfW) {
      nextX = halfW;
      this.vx = -Math.abs(this.vx) * 0.3;
    }
    if (nextZ < -halfD) {
      nextZ = -halfD;
      this.vz = Math.abs(this.vz) * 0.3;
    } else if (nextZ > halfD) {
      nextZ = halfD;
      this.vz = -Math.abs(this.vz) * 0.3;
    }

    // Gentle ocean surf slowdown if you drive far onto the Atlantic shoreline
    const beachEdgeX = 915 + Math.sin(nextZ * 0.0025) * 45;
    this.inWater = nextX > beachEdgeX;
    if (this.inWater) {
      this.vx *= Math.max(0, 1 - dt * 3.8);
      this.vz *= Math.max(0, 1 - dt * 3.8);
    }

    // Building collision resolution
    const col = collider.resolveCircle(nextX, nextZ, 1.45);
    if (col.hit) {
      nextX = col.x;
      nextZ = col.z;
      const vn = this.vx * col.nx + this.vz * col.nz;
      if (vn < 0) {
        this.vx -= 1.25 * vn * col.nx;
        this.vz -= 1.25 * vn * col.nz;
        this.vx *= 0.72;
        this.vz *= 0.72;
      }
    }

    this.x = nextX;
    this.z = nextZ;
    this.speed = this.vx * nFwdX + this.vz * nFwdZ;

    // Visual animations: suspension body roll/pitch, spinning wheels, brake lights, police flashers
    const roll = THREE.MathUtils.clamp(-vLat * 0.012 - steerInput * speedFactor * 0.045, -0.1, 0.1);
    const pitch = THREE.MathUtils.clamp(-accel * 0.0022, -0.055, 0.055);
    this.bodyPivot.rotation.z += (roll - this.bodyPivot.rotation.z) * Math.min(1, dt * 10);
    this.bodyPivot.rotation.x += (pitch - this.bodyPivot.rotation.x) * Math.min(1, dt * 10);

    for (const pivot of this.frontWheelPivots) {
      pivot.rotation.y = -this.steerAngle;
    }
    const wheelSpin = (this.speed / 0.38) * dt;
    for (const w of this.wheelMeshes) {
      w.rotation.x -= wheelSpin;
    }

    if (this.brakeLightsMat) {
      const braking = (inputs.backward && vFwd > 0.4) || inputs.handbrake;
      this.brakeLightsMat.color.setHex(braking ? 0xff2a2a : 0x7f1d1d);
    }

    if (this.policeRed && this.policeBlue) {
      const flash = Math.floor(elapsed * 8) % 2 === 0;
      this.policeRed.color.setHex(flash ? 0xff2b2b : 0x450a0a);
      this.policeBlue.color.setHex(flash ? 0x172554 : 0x3b82f6);
    }

    // Drift smoke particles
    this.updateSmoke(dt, nFwdX, nFwdZ, nRightX, nRightZ);

    // Checkpoint guide arrow
    if (checkpoint) {
      this.navArrow.visible = true;
      const toAngle = Math.atan2(checkpoint.x - this.x, -(checkpoint.z - this.z));
      this.navArrow.rotation.y = -(toAngle - this.heading);
      this.navArrow.position.y = 3.35 + Math.sin(elapsed * 5) * 0.16;
    } else {
      this.navArrow.visible = false;
    }

    this.syncTransform();
  }

  private updateSmoke(
    dt: number,
    fwdX: number,
    fwdZ: number,
    rightX: number,
    rightZ: number
  ): void {
    this.smokeTimer += dt;
    if ((this.isDrifting || this.isBoosting) && Math.abs(this.speed) > 6 && this.smokeTimer > 0.045) {
      this.smokeTimer = 0;
      for (const side of [-0.85, 0.85]) {
        const slot = this.smokePool.find((p) => p.life <= 0);
        if (!slot) break;
        slot.life = 0.55;
        slot.mesh.visible = true;
        slot.mesh.position.set(
          this.x - fwdX * 1.65 + rightX * side,
          0.32,
          this.z - fwdZ * 1.65 + rightZ * side
        );
        slot.mesh.scale.setScalar(0.6);
        slot.vx = (Math.random() - 0.5) * 1.2;
        slot.vy = 1.2 + Math.random() * 0.8;
        slot.vz = (Math.random() - 0.5) * 1.2;
        const mat = slot.mesh.material as THREE.MeshBasicMaterial;
        mat.color.setHex(this.isBoosting ? 0xfdba74 : 0xdbe2ea);
      }
    }

    for (const p of this.smokePool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const s = 1 + (0.55 - p.life) * 2.4;
      p.mesh.scale.setScalar(s);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.45, p.life * 0.85);
    }
  }

  private syncTransform(): void {
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = -this.heading;
  }

  public getSpeedMph(): number {
    return Math.round(Math.abs(this.speed) * 2.23694);
  }
}
