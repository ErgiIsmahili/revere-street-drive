import * as THREE from 'three';
import { REVERE_CITY } from '../data/revereCity';
import { SpatialColliderGrid } from './cityBuilder';
import { createRadialGradientTexture } from './textures';

export type CarModelId = 'coupe' | 'muscle' | 'van' | 'police';

interface CarSpec {
  name: string;
  bodyColor: number;
  stripeColor?: number;
  underglowColor: number;
  maxSpeed: number;
  accel: number;
  grip: number;
  turnRate: number;
  length: number;
  width: number;
  height: number;
  cabinScale: [number, number, number];
  cabinZ: number;
  isPolice?: boolean;
  isVan?: boolean;
}

const CAR_SPECS: Record<CarModelId, CarSpec> = {
  coupe: {
    name: 'Coastal GT',
    bodyColor: 0xe63946,
    underglowColor: 0xff6b35,
    maxSpeed: 39,
    accel: 25.5,
    grip: 7.4,
    turnRate: 2.38,
    length: 4.55,
    width: 2.02,
    height: 0.66,
    cabinScale: [1.66, 0.52, 2.02],
    cabinZ: 0.16,
  },
  muscle: {
    name: 'North Shore V8',
    bodyColor: 0x16325b,
    stripeColor: 0xf8fafc,
    underglowColor: 0x38bdf8,
    maxSpeed: 42,
    accel: 28,
    grip: 5.7,
    turnRate: 2.28,
    length: 4.82,
    width: 2.12,
    height: 0.7,
    cabinScale: [1.74, 0.52, 1.96],
    cabinZ: 0.24,
  },
  van: {
    name: 'Beach Cruiser',
    bodyColor: 0x20a39e,
    stripeColor: 0xfaf0dc,
    underglowColor: 0x2dd4bf,
    maxSpeed: 32,
    accel: 19,
    grip: 8.2,
    turnRate: 2.12,
    length: 4.92,
    width: 2.16,
    height: 1.02,
    cabinScale: [1.98, 0.7, 3.3],
    cabinZ: 0.0,
    isVan: true,
  },
  police: {
    name: 'Revere PD',
    bodyColor: 0x12161c,
    stripeColor: 0xf8fafc,
    underglowColor: 0x3b82f6,
    maxSpeed: 41,
    accel: 27,
    grip: 7.8,
    turnRate: 2.48,
    length: 4.78,
    width: 2.06,
    height: 0.72,
    cabinScale: [1.74, 0.56, 2.2],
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
  public heading = 0;
  public vx = 0;
  public vz = 0;
  public speed = 0;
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
  private underglowMesh: THREE.Mesh | null = null;
  private exhaustFlames: THREE.Mesh[] = [];
  private carHeadLight: THREE.PointLight;
  private carTailLight: THREE.PointLight;
  private policeRed: THREE.MeshBasicMaterial | null = null;
  private policeBlue: THREE.MeshBasicMaterial | null = null;

  // Drift smoke & fading rubber skid mark pools
  private smokeGroup = new THREE.Group();
  private smokePool: { mesh: THREE.Mesh; life: number; vx: number; vy: number; vz: number }[] = [];
  private smokeTimer = 0;

  private skidGroup = new THREE.Group();
  private skidPool: { mesh: THREE.Mesh; life: number }[] = [];
  private skidCursor = 0;
  private skidTimer = 0;

  public navArrow = new THREE.Group();

  constructor(scene: THREE.Scene) {
    this.group.add(this.bodyPivot);

    // Real dynamic local PointLights casting headlight & brake glow onto Revere streets and houses!
    this.carHeadLight = new THREE.PointLight(0xffe8b8, 0, 26, 1.8);
    this.carHeadLight.position.set(0, 1.3, -3.4);
    this.group.add(this.carHeadLight);

    this.carTailLight = new THREE.PointLight(0xff2a38, 0, 11, 2.0);
    this.carTailLight.position.set(0, 0.9, 2.8);
    this.group.add(this.carTailLight);

    scene.add(this.group);
    scene.add(this.smokeGroup);
    scene.add(this.skidGroup);

    this.initSmokePool();
    this.initSkidPool();
    this.initNavArrow();
    this.setCarModel('coupe');
  }

  private initSmokePool(): void {
    const geom = new THREE.SphereGeometry(0.45, 7, 7);
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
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

  private initSkidPool(): void {
    const geom = new THREE.PlaneGeometry(0.32, 1.35);
    geom.rotateX(-Math.PI / 2);
    for (let i = 0; i < 120; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x0b0d10,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      this.skidGroup.add(mesh);
      this.skidPool.push({ mesh, life: 0 });
    }
  }

  private initNavArrow(): void {
    const shaft = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.16, 1.35),
      new THREE.MeshBasicMaterial({ color: 0xf5b942 })
    );
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.56, 0.95, 4),
      new THREE.MeshBasicMaterial({ color: 0xffebb0 })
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
    this.exhaustFlames = [];
    this.underglowMesh = null;
    this.policeRed = null;
    this.policeBlue = null;

    // Next-gen metallic clearcoat car paint reflecting the live sky environment map!
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: spec.bodyColor,
      roughness: 0.2,
      metalness: 0.62,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0d1924,
      roughness: 0.06,
      metalness: 0.9,
      clearcoat: 1.0,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.65,
      metalness: 0.35,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      roughness: 0.14,
      metalness: 0.95,
    });

    // Grounded Contact Ambient Occlusion Shadow right underneath the car
    const shadowTex = createRadialGradientTexture(
      'rgba(0,0,0,0.78)',
      'rgba(0,0,0,0.42)',
      'rgba(0,0,0,0)'
    );
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.width * 1.48, spec.length * 1.24),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.17;
    this.bodyPivot.add(contactShadow);

    // Coastal Neon Underglow (glows softly at Sunset & Midnight Neon!)
    const ugTex = createRadialGradientTexture(
      'rgba(255,255,255,0.85)',
      'rgba(255,255,255,0.3)',
      'rgba(255,255,255,0)'
    );
    this.underglowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.width * 1.65, spec.length * 1.2),
      new THREE.MeshBasicMaterial({
        color: spec.underglowColor,
        map: ugTex,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.underglowMesh.rotation.x = -Math.PI / 2;
    this.underglowMesh.position.y = 0.18;
    this.bodyPivot.add(this.underglowMesh);

    // Sculpted lower body + tapered sporty hood + side skirts
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width, spec.height, spec.length),
      paintMat
    );
    chassis.position.y = 0.4 + spec.height * 0.5;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.bodyPivot.add(chassis);

    // Sculpted side skirts & flared fender arches
    const skirtGeom = new THREE.BoxGeometry(spec.width + 0.08, 0.18, spec.length * 0.62);
    const skirt = new THREE.Mesh(skirtGeom, trimMat);
    skirt.position.set(0, 0.38, 0);
    this.bodyPivot.add(skirt);

    // Sport hood power-dome / sculpted deck
    if (!spec.isVan) {
      const hood = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width * 0.72, 0.12, spec.length * 0.34),
        paintMat
      );
      hood.position.set(0, 0.4 + spec.height + 0.02, -spec.length * 0.28);
      hood.rotation.x = 0.06;
      this.bodyPivot.add(hood);
    }

    // Racing / Police stripes
    if (spec.stripeColor !== undefined) {
      const stripeMat = new THREE.MeshPhysicalMaterial({
        color: spec.stripeColor,
        roughness: 0.25,
        clearcoat: 0.9,
      });
      if (spec.isPolice) {
        const doorBand = new THREE.Mesh(
          new THREE.BoxGeometry(spec.width + 0.04, spec.height * 0.92, spec.length * 0.45),
          stripeMat
        );
        doorBand.position.set(0, chassis.position.y, 0.05);
        this.bodyPivot.add(doorBand);
      } else {
        for (const sx of [-0.24, 0.24]) {
          const stripe = new THREE.Mesh(
            new THREE.BoxGeometry(0.2, 0.03, spec.length - 0.08),
            stripeMat
          );
          stripe.position.set(sx, 0.4 + spec.height + 0.03, 0);
          this.bodyPivot.add(stripe);
        }
      }
    }

    // Cabin greenhouse with raked windshield feel
    const [cw, ch, cl] = spec.cabinScale;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cl), glassMat);
    cabin.position.set(0, 0.4 + spec.height + ch * 0.44, spec.cabinZ);
    cabin.castShadow = true;
    this.bodyPivot.add(cabin);

    const roofCap = new THREE.Mesh(
      new THREE.BoxGeometry(cw * 0.95, 0.09, cl * 0.84),
      spec.isPolice
        ? new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.25, clearcoat: 0.8 })
        : paintMat
    );
    roofCap.position.set(0, 0.4 + spec.height + ch * 0.9, spec.cabinZ);
    this.bodyPivot.add(roofCap);

    // Side mirrors
    const mirrorGeom = new THREE.BoxGeometry(0.26, 0.14, 0.18);
    for (const side of [-1, 1]) {
      const mirror = new THREE.Mesh(mirrorGeom, paintMat);
      mirror.position.set(side * (spec.width * 0.5 + 0.1), 0.4 + spec.height + 0.12, -spec.length * 0.14);
      this.bodyPivot.add(mirror);
    }

    // Sport rear wing spoiler on Coastal GT & Muscle
    if (!spec.isVan && !spec.isPolice) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.92, 0.06, 0.28), paintMat);
      wing.position.set(0, 0.4 + spec.height + 0.24, spec.length * 0.44);
      for (const sx of [-0.62, 0.62]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.18), trimMat);
        strut.position.set(sx, 0.4 + spec.height + 0.12, spec.length * 0.44);
        this.bodyPivot.add(strut);
      }
      this.bodyPivot.add(wing);
    }

    // Front splitter, grille & rear diffuser
    const frontBumper = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + 0.08, 0.22, 0.26),
      trimMat
    );
    frontBumper.position.set(0, 0.42, -spec.length * 0.5 - 0.03);
    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width * 0.52, 0.22, 0.08),
      chromeMat
    );
    grille.position.set(0, 0.66, -spec.length * 0.5 - 0.01);
    const rearBumper = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + 0.08, 0.24, 0.26),
      trimMat
    );
    rearBumper.position.set(0, 0.42, spec.length * 0.5 + 0.03);
    this.bodyPivot.add(frontBumper, grille, rearBumper);

    // Twin chrome exhaust tips + glowing nitro boost flames!
    const pipeGeom = new THREE.CylinderGeometry(0.08, 0.08, 0.26, 8);
    pipeGeom.rotateX(Math.PI / 2);
    const flameGeom = new THREE.ConeGeometry(0.16, 1.15, 8);
    flameGeom.rotateX(Math.PI / 2);
    for (const sx of [-0.52, 0.52]) {
      const pipe = new THREE.Mesh(pipeGeom, chromeMat);
      pipe.position.set(sx, 0.36, spec.length * 0.5 + 0.12);
      this.bodyPivot.add(pipe);

      const flame = new THREE.Mesh(
        flameGeom,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      flame.position.set(sx, 0.36, spec.length * 0.5 + 0.72);
      flame.visible = false;
      this.bodyPivot.add(flame);
      this.exhaustFlames.push(flame);
    }

    // Bright bloom-triggering LED Headlights & Volumetric Ground Cones
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff8e0 });
    const hlGeom = new THREE.BoxGeometry(0.46, 0.16, 0.08);
    const coneTex = createRadialGradientTexture(
      'rgba(255,240,200,0.65)',
      'rgba(255,232,175,0.22)',
      'rgba(255,220,150,0)'
    );
    for (const side of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeom, hlMat);
      hl.position.set(side * (spec.width * 0.34), 0.72, -spec.length * 0.5 - 0.02);
      this.bodyPivot.add(hl);

      const beam = new THREE.Mesh(
        new THREE.PlaneGeometry(4.6, 20),
        new THREE.MeshBasicMaterial({
          map: coneTex,
          color: 0xffe9b5,
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(side * 0.75, 0.21, -spec.length * 0.5 - 9.8);
      this.bodyPivot.add(beam);
      this.headlightBeams.push(beam);
    }

    // Crisp LED Tail Light Bar (glows vividly under UnrealBloom!)
    this.brakeLightsMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
    const tlGeom = new THREE.BoxGeometry(0.54, 0.16, 0.09);
    for (const side of [-1, 1]) {
      const tl = new THREE.Mesh(tlGeom, this.brakeLightsMat);
      tl.position.set(side * (spec.width * 0.33), 0.74, spec.length * 0.5 + 0.02);
      this.bodyPivot.add(tl);
    }

    // Police lightbar
    if (spec.isPolice) {
      this.policeRed = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
      this.policeBlue = new THREE.MeshBasicMaterial({ color: 0x3b82f6 });
      const barY = 0.4 + spec.height + ch + 0.1;
      const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.12, 0.26), trimMat);
      barBase.position.set(0, barY, spec.cabinZ - 0.05);
      const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.17, 0.25), this.policeRed);
      redPod.position.set(-0.34, barY + 0.04, spec.cabinZ - 0.05);
      const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.17, 0.25), this.policeBlue);
      bluePod.position.set(0.34, barY + 0.04, spec.cabinZ - 0.05);
      this.bodyPivot.add(barBase, redPod, bluePod);
    }

    // 4 Wide Low-Profile Performance Wheels + Chrome Alloy Rims
    const wheelGeom = new THREE.CylinderGeometry(0.38, 0.38, 0.34, 16);
    wheelGeom.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.88 });
    const rimGeom = new THREE.CylinderGeometry(0.24, 0.24, 0.36, 12);
    rimGeom.rotateZ(Math.PI / 2);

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
      const rim = new THREE.Mesh(rimGeom, chromeMat);
      tire.add(rim);
      pivot.add(tire);
      this.bodyPivot.add(pivot);
      this.wheelMeshes.push(tire);
      if (isFront) this.frontWheelPivots.push(pivot);
    }
  }

  public setHeadlightsIntensity(nightLevel: number): void {
    for (const beam of this.headlightBeams) {
      (beam.material as THREE.MeshBasicMaterial).opacity = nightLevel * 1.45;
      beam.visible = nightLevel > 0.02;
    }
    this.carHeadLight.intensity = nightLevel * 38;
    if (this.underglowMesh) {
      (this.underglowMesh.material as THREE.MeshBasicMaterial).opacity =
        nightLevel > 0.25 ? 0.55 : nightLevel > 0.05 ? 0.25 : 0.06;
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

    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = Math.sin(this.heading);

    let vFwd = this.vx * fwdX + this.vz * fwdZ;
    let vLat = this.vx * rightX + this.vz * rightZ;

    const wantsBoost = inputs.boost && inputs.forward && this.boostEnergy > 0.04;
    this.isBoosting = wantsBoost;
    if (wantsBoost) {
      this.boostEnergy = Math.max(0, this.boostEnergy - dt * 0.34);
    } else {
      this.boostEnergy = Math.min(1, this.boostEnergy + dt * 0.16);
    }

    const boostMult = wantsBoost ? 1.4 : 1.0;
    const maxFwd = spec.maxSpeed * boostMult;
    const maxRev = -13.5;

    let accel = 0;
    if (inputs.forward) {
      accel = vFwd < -0.5 ? spec.accel * 2.1 : spec.accel * boostMult;
    } else if (inputs.backward) {
      accel = vFwd > 0.5 ? -spec.accel * 2.3 : -spec.accel * 0.72;
    }

    vFwd += accel * dt;
    if (inputs.handbrake) {
      vFwd *= Math.max(0, 1 - dt * 1.9);
    }

    const drag = inputs.forward || inputs.backward ? 0.22 : 1.35;
    vFwd *= Math.max(0, 1 - dt * drag);
    vFwd = Math.max(maxRev, Math.min(maxFwd, vFwd));

    const steerInput = (inputs.left ? -1 : 0) + (inputs.right ? 1 : 0);
    const targetSteer = steerInput * 0.52;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 12);

    const speedFactor = Math.min(1, Math.abs(vFwd) / 5.5);
    const highSpeedDamp = 1 / (1 + Math.abs(vFwd) * 0.018);
    const dirSign = vFwd >= -0.1 ? 1 : -1;
    const driftTurnBoost = inputs.handbrake ? 1.34 : 1.0;
    this.heading +=
      steerInput * spec.turnRate * speedFactor * highSpeedDamp * driftTurnBoost * dirSign * dt;

    const lateralGrip = inputs.handbrake ? 2.0 : spec.grip;
    vLat *= Math.max(0, 1 - dt * lateralGrip);

    this.isDrifting =
      (inputs.handbrake && Math.abs(vFwd) > 7 && Math.abs(steerInput) > 0) ||
      Math.abs(vLat) > 4.2;

    const nFwdX = Math.sin(this.heading);
    const nFwdZ = -Math.cos(this.heading);
    const nRightX = Math.cos(this.heading);
    const nRightZ = Math.sin(this.heading);

    this.vx = nFwdX * vFwd + nRightX * vLat;
    this.vz = nFwdZ * vFwd + nRightZ * vLat;

    let nextX = this.x + this.vx * dt;
    let nextZ = this.z + this.vz * dt;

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

    const beachEdgeX = 915 + Math.sin(nextZ * 0.0025) * 45;
    this.inWater = nextX > beachEdgeX;
    if (this.inWater) {
      this.vx *= Math.max(0, 1 - dt * 3.8);
      this.vz *= Math.max(0, 1 - dt * 3.8);
    }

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

    // Suspension roll/pitch + wheels
    const roll = THREE.MathUtils.clamp(-vLat * 0.013 - steerInput * speedFactor * 0.05, -0.11, 0.11);
    const pitch = THREE.MathUtils.clamp(-accel * 0.0024, -0.06, 0.06);
    this.bodyPivot.rotation.z += (roll - this.bodyPivot.rotation.z) * Math.min(1, dt * 10);
    this.bodyPivot.rotation.x += (pitch - this.bodyPivot.rotation.x) * Math.min(1, dt * 10);

    for (const pivot of this.frontWheelPivots) {
      pivot.rotation.y = -this.steerAngle;
    }
    const wheelSpin = (this.speed / 0.38) * dt;
    for (const w of this.wheelMeshes) {
      w.rotation.x -= wheelSpin;
    }

    // Vivid brake lights + tail glow light
    const braking = (inputs.backward && vFwd > 0.4) || inputs.handbrake;
    if (this.brakeLightsMat) {
      this.brakeLightsMat.color.setHex(braking ? 0xff3b3b : 0xb91c1c);
    }
    this.carTailLight.intensity = braking ? 12 : 3.2;

    // Animated blue-orange Nitro Boost exhaust flames!
    for (const flame of this.exhaustFlames) {
      flame.visible = this.isBoosting;
      if (this.isBoosting) {
        const flicker = 0.75 + Math.sin(elapsed * 48) * 0.35;
        flame.scale.set(1, 1, flicker);
        (flame.material as THREE.MeshBasicMaterial).color.setHex(
          Math.floor(elapsed * 30) % 2 === 0 ? 0x38bdf8 : 0xf97316
        );
      }
    }

    if (this.policeRed && this.policeBlue) {
      const flash = Math.floor(elapsed * 9) % 2 === 0;
      this.policeRed.color.setHex(flash ? 0xff2b2b : 0x3b0707);
      this.policeBlue.color.setHex(flash ? 0x111f45 : 0x3b82f6);
    }

    this.updateSmokeAndSkids(dt, nFwdX, nFwdZ, nRightX, nRightZ);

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

  private updateSmokeAndSkids(
    dt: number,
    fwdX: number,
    fwdZ: number,
    rightX: number,
    rightZ: number
  ): void {
    this.smokeTimer += dt;
    this.skidTimer += dt;

    if ((this.isDrifting || this.isBoosting) && Math.abs(this.speed) > 6 && this.smokeTimer > 0.04) {
      this.smokeTimer = 0;
      for (const side of [-0.85, 0.85]) {
        const slot = this.smokePool.find((p) => p.life <= 0);
        if (!slot) break;
        slot.life = 0.58;
        slot.mesh.visible = true;
        slot.mesh.position.set(
          this.x - fwdX * 1.65 + rightX * side,
          0.32,
          this.z - fwdZ * 1.65 + rightZ * side
        );
        slot.mesh.scale.setScalar(0.65);
        slot.vx = (Math.random() - 0.5) * 1.3;
        slot.vy = 1.2 + Math.random() * 0.8;
        slot.vz = (Math.random() - 0.5) * 1.3;
        const mat = slot.mesh.material as THREE.MeshBasicMaterial;
        mat.color.setHex(this.isBoosting ? 0xfdba74 : 0xe2e8f0);
      }
    }

    // Persistent fading black rubber tire skid marks during drifts!
    if (this.isDrifting && Math.abs(this.speed) > 7 && this.skidTimer > 0.045) {
      this.skidTimer = 0;
      for (const side of [-0.82, 0.82]) {
        const slot = this.skidPool[this.skidCursor];
        this.skidCursor = (this.skidCursor + 1) % this.skidPool.length;
        slot.life = 8.0;
        slot.mesh.visible = true;
        slot.mesh.position.set(
          this.x - fwdX * 1.45 + rightX * side,
          0.165,
          this.z - fwdZ * 1.45 + rightZ * side
        );
        slot.mesh.rotation.y = -this.heading;
        (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.58;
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
      const s = 1 + (0.58 - p.life) * 2.5;
      p.mesh.scale.setScalar(s);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.42, p.life * 0.82);
    }

    for (const sk of this.skidPool) {
      if (sk.life <= 0) continue;
      sk.life -= dt;
      if (sk.life <= 0) {
        sk.mesh.visible = false;
      } else if (sk.life < 2.0) {
        (sk.mesh.material as THREE.MeshBasicMaterial).opacity = (sk.life / 2.0) * 0.58;
      }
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
