import { wadeDepth } from '../data/water';
import * as THREE from 'three';
import { REVERE_CITY, isOceanCoordinate } from '../data/revereCity';
import { getHeightNear, getStartHeight, getTerrainPitchRoll } from '../data/elevation';
import { SpatialColliderGrid } from './cityBuilder';
import { createRadialGradientTexture } from './textures';
import { CarDamage } from './carDamage';
import { BodyDef, CAR_BODIES, CarModelId, buildCarBody } from './carModels';
import { type LoadedGLB, assetManager } from './assetManager';
import { type Drivetrain, Legs, roadShade, swingStand, turnCranks } from './bicycle';
import { buildGarageCar, forgetOldGarageCars, garageCarLater, hasGarageFile, isStandardGarageCar, loadGarageCar, readyGarageCar } from './garageCars';
import { type NpcCarSpec, buildStreetCar, loadStreetCar } from './npcVehicleFleet';
import { EasyState, HandlingMode, RoadGuide, WantedTurn, createEasyState, stepEasyDriving } from './easyDriving';
import type { Solid } from './crashVoice';
import { STEERING_WHEEL } from './carInterior';
import type { Touch } from './impacts';
import { holdInside, isBlock } from './mapEnd';
import { isElectric } from './engines';
import { NitroFlames } from './nitro';
import { joinStreets } from './streetNetwork';
import { PilotPlan, stepAutopilot } from './autopilot';
import { type Siren, flashSiren } from './policeCar';

export type { CarModelId } from './carModels';

interface CarSpec {
  name: string;
  bodyColor: number;
  underglowColor: number;
  maxSpeed: number;
  accel: number;
  grip: number;
  turnRate: number;
  paintRoughness: number;
  plate: string;
  body: BodyDef;
  /** How far each exhaust tip is from the middle of the car, for the nitro flames. */
  pipeX: number;
}

/** The road surface sits this far above a car's own zero (m). */
const ROAD = 0.16;
const TAIL_RED = 0xff1e2d;
const NITRO_BLUE = new THREE.Color(0x3a6cff);
const LYING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
/** How far two-wheelers lean to the left while they stand: on the rider's foot, or on their stand. */
const RESTING = 0.075;

/** The car a new player starts in. */
export const DEFAULT_CAR: CarModelId = 'camry';

export const CAR_SPECS: Record<CarModelId, CarSpec> = {
  ferrari458: {
    name: 'Ferrari 458 Italia',
    bodyColor: 0xc8102e, // Rosso Corsa Metallic
    underglowColor: 0xff3b30,
    maxSpeed: 88.5, // ~198 mph real top speed (~222 mph w/ nitro)
    accel: 33,
    grip: 9.6,
    turnRate: 2.55,
    paintRoughness: 0.12,
    plate: '458 RVR',
    body: CAR_BODIES.ferrari458,
    pipeX: 0.16,
  },
  porsche911: {
    name: 'Porsche 911 Turbo S GT',
    bodyColor: 0xc5ccd6, // GT Silver Metallic
    underglowColor: 0xff6b35,
    maxSpeed: 91.6, // ~205 mph real top speed
    accel: 34,
    grip: 9.8,
    turnRate: 2.55,
    paintRoughness: 0.14,
    plate: '911 RVR',
    body: CAR_BODIES.porsche911,
    pipeX: 0.47,
  },
  amggt: {
    name: 'Mercedes-AMG GT S',
    bodyColor: 0x1b3b6f, // Brilliant Blue
    underglowColor: 0x60a5fa,
    maxSpeed: 86.3, // ~193 mph real top speed
    accel: 31,
    grip: 9.4,
    turnRate: 2.48,
    paintRoughness: 0.14,
    plate: 'AMG RVR',
    body: CAR_BODIES.amggt,
    pipeX: 0.57,
  },
  mclarenp1: {
    name: 'McLaren P1 GTR',
    bodyColor: 0xff6a00, // Papaya Orange
    underglowColor: 0xff8a1f,
    maxSpeed: 97.0, // ~217 mph real top speed
    accel: 36,
    grip: 10.0,
    turnRate: 2.58,
    paintRoughness: 0.12,
    plate: 'P1 RVR',
    body: CAR_BODIES.mclarenp1,
    pipeX: 0.07,
  },
  aventador: {
    name: 'Lamborghini Aventador',
    bodyColor: 0xeab308, // Giallo Orion
    underglowColor: 0xfacc15,
    maxSpeed: 97.0, // ~217 mph real top speed
    accel: 35,
    grip: 9.8,
    turnRate: 2.5,
    paintRoughness: 0.13,
    plate: 'V12 RVR',
    body: CAR_BODIES.aventador,
    pipeX: 0.09,
  },
  camry: {
    name: 'Toyota Camry XSE',
    bodyColor: 0x9b1b22, // Supersonic Red
    underglowColor: 0x60a5fa,
    maxSpeed: 60.4, // ~135 mph real top speed (~151 mph w/ nitro)
    accel: 21,
    grip: 8.8,
    turnRate: 2.28,
    paintRoughness: 0.18,
    plate: '4CM 871',
    body: CAR_BODIES.camry,
    pipeX: 0.56,
  },
  supra: {
    name: 'Toyota Supra',
    bodyColor: 0xeef0f1, // Super White
    underglowColor: 0xf97316,
    maxSpeed: 69.3, // ~155 mph, what the real one was held to
    accel: 25,
    grip: 9.2,
    turnRate: 2.4,
    paintRoughness: 0.14,
    plate: 'SOCK',
    body: CAR_BODIES.supra,
    pipeX: -0.46, // just one, on the left
  },
  cruiser: {
    name: 'Revere PD Cruiser',
    bodyColor: 0x111827, // Glossy Cruiser Black w/ White Doors
    underglowColor: 0x3b82f6,
    maxSpeed: 73.5, // ~164 mph pursuit interceptor
    accel: 27,
    grip: 9.2,
    turnRate: 2.42,
    paintRoughness: 0.15,
    plate: 'RPD 911',
    body: CAR_BODIES.cruiser,
    pipeX: 0.56,
  },
  chevyvan: {
    name: 'Chevy van',
    bodyColor: 0xe9e6dd, // Cream white
    underglowColor: 0xfbbf24,
    maxSpeed: 44.7, // ~100 mph
    accel: 15,
    grip: 7.6,
    turnRate: 1.9,
    paintRoughness: 0.2,
    plate: '8PA 151',
    body: CAR_BODIES.chevyvan,
    pipeX: 0.55,
  },
  bmwx5: {
    name: 'BMW X5',
    bodyColor: 0x1c4a78, // Phytonic Blue
    underglowColor: 0x60a5fa,
    maxSpeed: 61.7, // ~138 mph
    accel: 22.5,
    grip: 8.3,
    turnRate: 2.12,
    paintRoughness: 0.15,
    plate: '7RV 151',
    body: CAR_BODIES.bmwx5,
    pipeX: 0.57,
  },
  motorcycle: {
    name: 'Ducati SuperSport S',
    bodyColor: 0xd6131b, // Ducati red
    underglowColor: 0xef4444,
    maxSpeed: 76.5, // ~171 mph, a little more than the real one
    accel: 38,
    grip: 10.6,
    turnRate: 2.95,
    paintRoughness: 0.12,
    plate: 'MC 1871',
    body: CAR_BODIES.motorcycle,
    pipeX: 0.166,
  },
  bicycle: {
    name: 'Revere Coastal Bike',
    bodyColor: 0x18a39b, // Ocean Teal
    underglowColor: 0x38bdf8,
    maxSpeed: 10.2, // ~23 mph coastal sprint
    accel: 12,
    grip: 11.8,
    turnRate: 3.25,
    paintRoughness: 0.24,
    plate: 'BIKE',
    body: CAR_BODIES.bicycle,
    pipeX: 0,
  },
  shelbygt500: {
    name: 'Ford Mustang Shelby GT500',
    bodyColor: 0x0f4fb8, // Velocity Blue, under white stripes
    underglowColor: 0x3b82f6,
    maxSpeed: 80.5, // 180 mph, where Ford stops it
    accel: 31.5,
    grip: 8.7, // 760 hp, 4,200 pounds and only the rear wheels to put them down
    turnRate: 2.4,
    paintRoughness: 0.13,
    plate: '5GT 500',
    body: CAR_BODIES.shelbygt500,
    pipeX: 0.62,
  },
  jaguarftype: {
    name: 'Jaguar F-Type R',
    bodyColor: 0x073a1e, // British Racing Green
    underglowColor: 0x34d399,
    maxSpeed: 83.1, // 186 mph, where Jaguar stops it
    accel: 31,
    grip: 9.7, // all four wheels pull
    turnRate: 2.46,
    paintRoughness: 0.13,
    plate: '6JA 575',
    body: CAR_BODIES.jaguarftype,
    pipeX: 0.55,
  },
  yangwangu9: {
    name: 'BYD Yangwang U9',
    bodyColor: 0x7482b3, // the silvery blue it is mostly seen in
    underglowColor: 0x818cf8,
    maxSpeed: 85.8, // 192 mph
    accel: 36.5, // 0 to 60 in 2.2 seconds: a motor at each wheel, 1,287 hp together
    grip: 9.7, // and 5,456 pounds to hold on to the road
    turnRate: 2.44,
    paintRoughness: 0.13,
    plate: '8U9 203',
    body: CAR_BODIES.yangwangu9,
    pipeX: 0,
  },
};

/** Whether the Garage can paint it. Police cars keep their livery, and some bikes' colors are part of their model. */
export function takesPaint(id: CarModelId): boolean {
  return id !== 'cruiser' && (!CAR_BODIES[id].isTwoWheeler || isStandardGarageCar(id));
}

/** Metallic paint under clear lacquer that reflects the sky. Without a color, the one this vehicle is sold in. */
export function carPaint(id: CarModelId, color?: number): THREE.MeshPhysicalMaterial {
  const spec = CAR_SPECS[id];
  return new THREE.MeshPhysicalMaterial({
    color: color ?? spec.bodyColor,
    roughness: Math.max(0.15, spec.paintRoughness + 0.03),
    metalness: id === 'ferrari458' ? 0.56 : id === 'bicycle' ? 0.2 : 0.54,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    ior: 1.52,
    envMapIntensity: 2.35,
  });
}

/** Where the nitro flames of a vehicle come out, from the road under its middle (m), and how far up they point. */
export function exhausts({ body, pipeX }: CarSpec, length = body.length): { x: number; y: number; z: number; up: number }[] {
  if (body.pipes) return body.pipes.map(([y, z, up]) => ({ x: pipeX, y, z, up }));
  return [-pipeX, pipeX].map((x) => ({ x, y: body.exhaustY - ROAD, z: length / 2, up: 0 }));
}

function disposeObjectTree(root: THREE.Object3D): void {
  if (root.userData.shared) return; // other cars in the city use the same shapes
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        // Plates and badges are drawn for this car alone
        const { map } = m as THREE.MeshBasicMaterial;
        if (map instanceof THREE.CanvasTexture) map.dispose();
        m.dispose();
      }
    }
  });
}

/** Parts of a model that move by themselves, and are not dented with the body. */
function looseParts(root: THREE.Object3D, wheels: readonly THREE.Object3D[]): THREE.Object3D[] {
  const others: THREE.Object3D[] = [];
  root.traverse((part) => {
    if (part.name === STEERING_WHEEL || part.name.startsWith('caliper_')) others.push(part);
  });
  return [...wheels, ...others];
}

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
  /** The light on the road around a two-wheeler, which stays there while it leans or lifts its nose. */
  private readonly onRoad = new THREE.Group();

  public x = 0;
  public y = 0;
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
  public sirenActive = false;
  /** The brake lights are on. */
  public isBraking = false;
  /** False while the player walks, takes the T or rides along with a friend. */
  public occupied = true;

  /** Tilt of the road under the car, in radians. The body tilts on top of that (bodyPivot). */
  public slopePitch = 0;
  public slopeRoll = 0;
  private steerSmoothed = 0;
  private yawVel = 0;
  private throttleSmoothed = 0;
  private brakeSmoothed = 0;
  private driftBlend = 0;
  public impactShake = 0;
  /** What it ran into or slid along during the last update, or null. See crashes.ts. */
  public touch: Touch | null = null;
  private readonly touching: Touch = { what: 'brick', into: 0, along: 0, nx: 0, nz: 0 };
  /** Dents, scratches and broken lamps. */
  public readonly damage = new CarDamage();

  /** 'easy' = momentum + road guide (easyDriving.ts), 'classic' = the original handling below. G switches. */
  public handling: HandlingMode = 'easy';
  private easy: EasyState = createEasyState();
  private streets: RoadGuide | null = null;
  /** Sorting out the streets takes a moment, which the car on show in the Garage does without: it never drives. */
  private get roadGuide(): RoadGuide {
    return (this.streets ??= new RoadGuide(joinStreets(REVERE_CITY.roads)));
  }

  private modelId: CarModelId = DEFAULT_CAR;
  private streetCar: NpcCarSpec | null = null;
  private modelLoadGen = 0;
  private pickTicket = 0;
  private modelReadyPromise: Promise<void> = Promise.resolve();
  private paintMat: THREE.MeshPhysicalMaterial | null = null;
  private frontWheelPivots: THREE.Object3D[] = [];
  private wheelMeshes: THREE.Object3D[] = [];
  private drivetrain: Drivetrain | null = null;
  private readonly legs = new Legs();
  /** Under the car. */
  private shade: THREE.Mesh | null = null;
  private brakeLightsMat: THREE.MeshBasicMaterial | null = null;
  private glbBrakeMat: THREE.MeshStandardMaterial | null = null;
  private glbHeadlightMat: THREE.MeshStandardMaterial | null = null;
  private siren: Siren | null = null;
  private sirenLight: THREE.PointLight | null = null;
  private headlightBeams: THREE.Mesh[] = [];
  private underglowMesh: THREE.Mesh | null = null;
  private flames: NitroFlames | null = null;
  private carHeadLight: THREE.SpotLight;
  private carHeadTarget: THREE.Object3D;
  private carTailLight: THREE.PointLight;
  private nightLevel = 0;

  // Drift smoke & fading rubber skid mark pools
  private smokeGroup = new THREE.Group();
  private smokePool: { mesh: THREE.Sprite; size: number; life: number; vx: number; vy: number; vz: number }[] = [];
  private smokeTimer = 0;

  private skidGroup = new THREE.Group();
  private skidPool: { mesh: THREE.Mesh; life: number }[] = [];
  private skidCursor = 0;
  private skidTimer = 0;

  public navArrow = new THREE.Group();

  /**
   * Where people sit: moves with the body, in meters, nose toward -Z, tires on y = 0. Stays when the model
   * is swapped, so whoever is in it has to hear about that through onBody().
   */
  public readonly cabin = new THREE.Group();
  /** The model on screen. Look in it for parts by name. */
  public body: THREE.Object3D = new THREE.Group();
  private readonly bodyEars: (() => void)[] = [];

  /** Calls `hear` each time a different model is on screen: a new vehicle, or the real one in place of its stand-in. */
  public onBody(hear: () => void): void {
    this.bodyEars.push(hear);
  }

  /** What it can do and how big it is. */
  public get vehicle(): Readonly<CarSpec> {
    return CAR_SPECS[this.modelId];
  }

  private showBody(body: THREE.Object3D): void {
    this.body = body;
    for (const hear of this.bodyEars) hear();
  }

  /** How far down the gas pedal is, 0 to 1. */
  public get throttle(): number {
    return this.handling === 'easy' || this.pilot ? this.easy.throttle : this.throttleSmoothed;
  }

  /** How far a bicycle's cranks have turned, in radians. */
  public get pedal(): number {
    return this.legs.turned;
  }

  /** Where the tail lights are in the world, the left and the right. */
  public tailLamps(into: readonly THREE.Vector3[]): void {
    const { body } = CAR_SPECS[this.modelId];
    const [x, y, z] = this.streetCar?.tail ?? [body.isTwoWheeler ? 0.05 : body.width * 0.35, body.tailY, body.length / 2 - 0.05];
    this.group.updateMatrixWorld();
    into.forEach((lamp, i) => this.bodyPivot.localToWorld(lamp.set(i === 0 ? -x : x, y + ROAD, z)));
  }

  /** How bright the headlights are, 0 by day. All cars follow it. */
  public get headlights(): number {
    return this.nightLevel;
  }

  /** A car found on the street, which looks like this one of the traffic. */
  public get streetModel(): NpcCarSpec | null {
    return this.streetCar;
  }

  public isTwoWheeler(): boolean {
    return Boolean(CAR_SPECS[this.modelId].body.isTwoWheeler);
  }

  public isBicycle(): boolean {
    return Boolean(CAR_SPECS[this.modelId].body.isBicycle);
  }

  constructor(scene: THREE.Scene, startCar: CarModelId = DEFAULT_CAR) {
    this.group.add(this.bodyPivot, this.onRoad);
    this.cabin.position.y = 0.16; // the road surface sits this far above the car's own zero
    this.bodyPivot.add(this.cabin);

    // Real forward automotive LED SpotLight casting crisp headlight beams onto Revere streets & buildings at Night!
    this.carHeadLight = new THREE.SpotLight(0xfff1d6, 0, 58, Math.PI * 0.28, 0.72, 1.45);
    this.carHeadLight.position.set(0, 1.05, -2.1);
    this.carHeadTarget = new THREE.Object3D();
    this.carHeadTarget.position.set(0, 0.0, -24.0);
    this.carHeadLight.target = this.carHeadTarget;
    this.group.add(this.carHeadLight, this.carHeadTarget);

    // Subtle ground-skimming crimson brake glow behind the rear diffuser (positioned back so it NEVER glares on chrome exhausts!)
    this.carTailLight = new THREE.PointLight(TAIL_RED, 0, 10, 1.8);
    this.carTailLight.position.set(0, 0.46, 3.6);
    this.group.add(this.carTailLight);

    scene.add(this.group);
    scene.add(this.smokeGroup);
    scene.add(this.skidGroup);

    this.initSmokePool();
    this.initSkidPool();
    this.initNavArrow();
    this.damage.onLamps = () => this.setHeadlightsIntensity(this.nightLevel);
    this.setCarModel(startCar);
  }

  public getModelId(): CarModelId {
    return this.modelId;
  }

  /** The turn the GPS is about to ask for, so that Easy Cruise takes that street and not one next to it. */
  public setWantedTurn(turn: WantedTurn | null): void {
    this.roadGuide.wanted = turn;
  }

  public hasSiren(): boolean {
    return this.modelId === 'cruiser';
  }

  public toggleSiren(): boolean {
    if (!this.hasSiren()) {
      this.sirenActive = false;
      return false;
    }
    this.sirenActive = !this.sirenActive;
    return this.sirenActive;
  }

  public getModelReadyPromise(): Promise<void> {
    return this.modelReadyPromise;
  }

  /** False for cars found on the street too. */
  public canPaint(): boolean {
    return !this.streetCar && takesPaint(this.modelId);
  }

  /** Whether this is a car taken off the street rather than one from the garage. */
  public onLoan(): boolean {
    return this.streetCar !== null;
  }

  /** The color this car leaves the factory in. */
  public getFactoryColor(): number {
    return CAR_SPECS[this.modelId].bodyColor;
  }

  public getPaintColor(): number {
    return this.paintMat?.color.getHex() ?? 0;
  }

  public setPaintColor(hex: number): void {
    if (this.paintMat) {
      this.paintMat.color.setHex(hex);
    }
  }

  private initSmokePool(): void {
    const map = createRadialGradientTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.5)', 'rgba(255,255,255,0)');
    for (let i = 0; i < 40; i++) {
      const mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map, opacity: 0, depthWrite: false }));
      mesh.visible = false;
      this.smokeGroup.add(mesh);
      this.smokePool.push({ mesh, size: 1, life: 0, vx: 0, vy: 0, vz: 0 });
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

  /**
   * Switches to a garage car without a gap: the current car keeps driving while the new one downloads,
   * then they trade places between two frames. Resolves to false if that did not happen, because the
   * download failed or the player went for a different car in the meantime.
   */
  public async pickCar(id: CarModelId, paintHex?: number, onProgress?: (part: number) => void): Promise<'done' | 'failed' | 'replaced'> {
    const ticket = ++this.pickTicket;
    if (hasGarageFile(id)) {
      const asset = await loadGarageCar(id, onProgress);
      if (ticket !== this.pickTicket) {
        setTimeout(() => forgetOldGarageCars(this.modelId), 0); // this one arrived too late to be wanted
        return 'replaced';
      }
      if (!asset) return 'failed';
    }
    this.setCarModel(id, paintHex);
    await this.modelReadyPromise;
    forgetOldGarageCars(this.modelId);
    return 'done';
  }

  /** Takes the model off, so that its file can be let go of. For the one on show in the Garage: the player's car always has one. */
  public takeOff(): void {
    this.damage.drop();
    for (const part of [...this.bodyPivot.children, ...this.onRoad.children]) {
      if (part === this.cabin) continue;
      disposeObjectTree(part);
      part.removeFromParent();
    }
    this.body = new THREE.Group();
    this.frontWheelPivots = [];
    this.wheelMeshes = [];
  }

  /** Switches cars. A `streetCar` drives like the given model but looks like the car found on the street. */
  public setCarModel(id: CarModelId, customPaintHex?: number, streetCar?: NpcCarSpec): void {
    this.modelId = id;
    this.streetCar = streetCar ?? null;
    const loadGen = ++this.modelLoadGen;
    this.pickTicket++; // a car still on its way would replace this one
    const spec = CAR_SPECS[id];
    const d = spec.body;
    const L = d.length;
    const W = d.width;

    this.takeOff();
    this.drivetrain = null;
    this.headlightBeams = [];
    this.flames = null;
    this.underglowMesh = null;
    this.glbBrakeMat = null;
    this.glbHeadlightMat = null;
    this.siren = null;
    this.sirenLight = null;
    if (id !== 'cruiser') this.sirenActive = false;

    const paintMat = carPaint(id, customPaintHex);
    this.paintMat = paintMat;

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x071019,
      roughness: 0.03,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 2.4,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.58, metalness: 0.3, envMapIntensity: 1.2 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.16, metalness: 0.94, envMapIntensity: 2.0 });
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff8e0 });
    this.brakeLightsMat = new THREE.MeshBasicMaterial({ color: 0xcc1d28 });

    // Grounded contact shadow (sized cleanly for 2-wheelers vs cars)
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: createRadialGradientTexture('rgba(0,0,0,0.86)', 'rgba(0,0,0,0.48)', 'rgba(0,0,0,0)'),
      transparent: true,
      depthWrite: false,
      vertexColors: Boolean(d.isTwoWheeler),
      toneMapped: false, // tone mapping grays the picture's white border into a visible rectangle
    });
    const contactShadow = new THREE.Mesh(
      d.isTwoWheeler ? roadShade((d.wheelFracs[0] - 0.5) * L, (d.wheelFracs[1] - 0.5) * L, !d.isBicycle) : new THREE.PlaneGeometry(W * 1.46, L * 1.22),
      contactShadowMat
    );
    contactShadow.position.y = 0.165;
    // A two-wheeler arrives leaning on its stand, which its rider then swings up. In the Garage it stays like that.
    this.bodyPivot.rotation.z = d.isTwoWheeler ? RESTING : 0;
    this.bodyPivot.position.x = Math.sin(this.bodyPivot.rotation.z) * ROAD;
    contactShadow.quaternion.copy(this.bodyPivot.quaternion).invert().multiply(LYING);
    this.shade = contactShadow;
    this.bodyPivot.add(contactShadow);

    const road = d.isTwoWheeler ? this.onRoad : this.bodyPivot;
    // Subtle night-only underglow (hidden during clear daytime!)
    if (!d.isBicycle) {
      this.underglowMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(d.isTwoWheeler ? W * 1.35 : W * 1.56, L * 1.12),
        new THREE.MeshBasicMaterial({
          color: spec.underglowColor,
          map: createRadialGradientTexture('rgba(255,255,255,0.85)', 'rgba(255,255,255,0.3)', 'rgba(255,255,255,0)'),
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      this.underglowMesh.rotation.x = -Math.PI / 2;
      this.underglowMesh.position.y = 0.17;
      road.add(this.underglowMesh);
    }

    // Sculpted procedural hero body (instant frame-1 display & offline fallback)
    const fallbackHolder = new THREE.Group();
    this.bodyPivot.add(fallbackHolder);
    // A garage car that is already here goes straight on, and needs no stand-in
    const ready = streetCar ? null : readyGarageCar(id);
    const built = ready
      ? { wheels: [], roofY: 1.2, frontZ: -L * 0.5, rearZ: L * 0.5, exhaustY: d.exhaustY, headY: d.headY }
      : buildCarBody(
          fallbackHolder,
          d,
          {
            paint: paintMat,
            glass: glassMat,
            trim: trimMat,
            chrome: chromeMat,
            head: hlMat,
            tail: this.brakeLightsMat,
          },
          spec.plate
        );
    if (!ready) this.showBody(fallbackHolder);
    if (built.pedalCrank) this.drivetrain = { crank: built.pedalCrank, pedals: built.pedals ?? [], cog: null, chain: null };
    for (const w of built.wheels) {
      this.wheelMeshes.push(w.tire);
      if (w.front) this.frontWheelPivots.push(w.pivot);
    }

    const replaceStandIn = (body: THREE.Object3D): void => {
      this.bodyPivot.remove(fallbackHolder);
      fallbackHolder.traverse((obj) => (obj as THREE.Mesh).geometry?.dispose());
      this.bodyPivot.add(body);
      this.showBody(body);
    };

    const showGarageCar = (asset: NonNullable<typeof ready>): void => {
      const car = buildGarageCar(asset, paintMat);
      car.root.position.y = 0.16; // the road surface sits this far above the car's own zero
      replaceStandIn(car.root);
      this.frontWheelPivots = car.frontPivots;
      this.wheelMeshes = car.wheels;
      this.drivetrain = car.crank || car.stand ? car : null;
      if (this.drivetrain) swingStand(this.drivetrain, true, Infinity);
      this.glbBrakeMat = car.tail;
      this.glbHeadlightMat = car.head;
      this.siren = car.siren;
      this.damage.fit(car.root, d, { paint: paintMat, head: car.head, tail: car.tail, lens: car.lens }, looseParts(car.root, car.wheels));
      this.setHeadlightsIntensity(this.nightLevel);
    };

    // Upgrade Ferrari 458 Italia to real Draco-compressed 3D GLB model with clearcoat paint & spinning wheels
    if (streetCar) {
      this.modelReadyPromise = loadStreetCar(streetCar).then((model) => {
        if (loadGen !== this.modelLoadGen || !model) return;
        const { root, wheels, frontPivots } = buildStreetCar(model, customPaintHex ?? streetCar.paints[0]);
        root.position.y = 0.16;
        root.userData.shared = true;
        replaceStandIn(root);
        this.damage.fit(root, d, null, []);
        this.frontWheelPivots = frontPivots;
        this.wheelMeshes = wheels;
      });
    } else if (ready) {
      showGarageCar(ready);
      this.modelReadyPromise = Promise.resolve();
    } else if (isStandardGarageCar(id)) {
      const show = (asset: LoadedGLB | null): void => {
        if (loadGen === this.modelLoadGen && asset) showGarageCar(asset);
      };
      this.modelReadyPromise = loadGarageCar(id).then((asset) => {
        show(asset);
        // The simple one drives until the real one can be had after all
        if (!asset) void garageCarLater(id).then(show);
      });
    } else if (id === 'ferrari458') {
      const show = (asset: LoadedGLB | null, aoTex: THREE.Texture | null): void => {
        if (loadGen !== this.modelLoadGen || !asset) return;
        const glbRoot = assetManager.cloneStatic(asset);
        glbRoot.scale.setScalar(1.04);
        glbRoot.position.set(0, 0.16, 0.08);

        const glbGlassMat = new THREE.MeshPhysicalMaterial({
          color: 0x060d15,
          metalness: 0.18,
          roughness: 0.03,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          transparent: true,
          opacity: 0.78,
          envMapIntensity: 2.5,
        });
        const glbBrakeMat = new THREE.MeshStandardMaterial({
          color: 0x7a040c,
          emissive: 0xd90410,
          emissiveIntensity: 0.45,
          roughness: 0.12,
          metalness: 0.12,
        });
        const glbHeadMat = new THREE.MeshStandardMaterial({
          color: 0xfff8e6,
          emissive: 0xfff0cc,
          emissiveIntensity: 0.9,
          roughness: 0.1,
          metalness: 0.1,
        });
        this.glbBrakeMat = glbBrakeMat;
        this.glbHeadlightMat = glbHeadMat;

        glbRoot.traverse((obj) => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const mesh = obj as THREE.Mesh;
          const m = mesh.material as THREE.MeshStandardMaterial | undefined;
          const matName = m?.name || '';
          const nodeName = mesh.name || '';
          const isExterior =
            matName === 'Body_Color' ||
            nodeName === 'body' ||
            matName === 'Tires' ||
            /wheel|rim|tire/i.test(nodeName);
          mesh.castShadow = isExterior;
          mesh.receiveShadow = true;
          if (matName === 'Body_Color' || nodeName === 'body') {
            mesh.material = paintMat;
          } else if (matName === 'Glass_Gray' || nodeName === 'glass') {
            mesh.material = glbGlassMat;
          } else if (matName === 'Taillight_Glass' || nodeName === 'lights_red') {
            mesh.material = glbBrakeMat;
          } else if (matName === 'Projector_Glass' || matName === 'Turn_Signal_LED') {
            mesh.material = glbHeadMat;
          } else if (m && m.isMeshStandardMaterial) {
            m.envMapIntensity = Math.max(m.envMapIntensity ?? 1, 1.8);
          }
        });

        // Wire real steering pivots (front) & wheel rotation (all 4) on ferrari.glb
        const glbFrontPivots: THREE.Group[] = [];
        const glbWheels: THREE.Object3D[] = [];
        for (const wName of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const) {
          const wObj = glbRoot.getObjectByName(wName);
          if (!wObj || !wObj.parent) continue;
          if (wName === 'wheel_fl' || wName === 'wheel_fr') {
            const steerPivot = new THREE.Group();
            steerPivot.name = `${wName}_steer_pivot`;
            steerPivot.position.copy(wObj.position);
            wObj.parent.add(steerPivot);
            wObj.position.set(0, 0, 0);
            steerPivot.add(wObj);
            glbFrontPivots.push(steerPivot);
          }
          glbWheels.push(wObj);
        }

        if (aoTex) {
          contactShadowMat.map = aoTex;
          contactShadowMat.blending = THREE.MultiplyBlending;
          contactShadowMat.premultipliedAlpha = false;
          contactShadowMat.transparent = true;
          contactShadowMat.opacity = 0.88;
          contactShadowMat.needsUpdate = true;
          contactShadow.geometry.dispose();
          contactShadow.geometry = new THREE.PlaneGeometry(2.68, 5.25);
        }

        replaceStandIn(glbRoot);
        if (glbWheels.length > 0) {
          this.frontWheelPivots = glbFrontPivots;
          this.wheelMeshes = glbWheels;
        }
        this.damage.fit(glbRoot, d, { paint: paintMat, head: glbHeadMat, tail: glbBrakeMat }, looseParts(glbRoot, glbWheels));
      };
      const shade = (): Promise<THREE.Texture | null> => assetManager.loadTexture('./models/ferrari_ao.png');
      this.modelReadyPromise = Promise.all([loadGarageCar(id), shade()]).then(([asset, aoTex]) => {
        show(asset, aoTex);
        if (!asset) void garageCarLater(id).then(async (late) => show(late, await shade()));
      });
    } else {
      this.modelReadyPromise = Promise.resolve();
    }

    if (id === 'cruiser') {
      this.sirenLight = new THREE.PointLight(0x3b82f6, 0, 22, 1.8);
      this.sirenLight.position.set(0, 2.2, 0.3);
      this.bodyPivot.add(this.sirenLight);
    }

    // Nitro flames, one out of each exhaust pipe
    if (!d.isBicycle) {
      const nozzles = (isElectric(id, streetCar?.id) ? [] : exhausts(spec)).map((pipe) => ({ ...pipe, y: pipe.y + ROAD }));
      this.flames = new NitroFlames(nozzles, d.isTwoWheeler ? null : 0.22, d.isTwoWheeler ? 0.62 : 1);
      this.bodyPivot.add(this.flames.mesh);
    }

    // Night headlight ground cones
    const coneTex = createRadialGradientTexture(
      'rgba(255,240,200,0.65)',
      'rgba(255,232,175,0.22)',
      'rgba(255,220,150,0)'
    );
    for (const side of d.isTwoWheeler ? [0] : [-1, 1]) {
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
      beam.position.set(side * 0.75, 0.21, built.frontZ - 9.8);
      road.add(beam);
      this.headlightBeams.push(beam);
    }
    this.carHeadLight.position.set(0, built.headY + 0.32, built.frontZ - 0.1);
    this.carHeadTarget.position.set(0, 0.0, built.frontZ - 26.0);
    // Keep tail PointLight well behind the rear diffuser so it casts road glow without glaring on chrome exhausts
    this.carTailLight.position.set(0, d.isBicycle ? 0.7 : 0.44, built.rearZ + (d.isBicycle ? 0.5 : 1.35));
    this.setHeadlightsIntensity(this.nightLevel);
  }

  public setHeadlightsIntensity(nightLevel: number): void {
    this.nightLevel = nightLevel;
    let lit = 0;
    for (const beam of this.headlightBeams) {
      const shines = this.damage.shines('head', beam.position.x);
      (beam.material as THREE.MeshBasicMaterial).opacity = nightLevel * 0.36;
      beam.visible = nightLevel > 0.05 && shines;
      if (shines) lit++;
    }
    // One lamp less is easy to see, but the road never goes dark
    this.carHeadLight.intensity = nightLevel * 135 * (0.5 + (0.5 * lit) / Math.max(1, this.headlightBeams.length));
    if (this.glbHeadlightMat) {
      this.glbHeadlightMat.emissiveIntensity = 0.7 + nightLevel * 3.4;
    }
    if (this.underglowMesh) {
      (this.underglowMesh.material as THREE.MeshBasicMaterial).opacity =
        nightLevel > 0.55 ? 0.16 : nightLevel > 0.2 ? 0.06 : 0.0;
    }
  }

  /** Seconds on the road since it was put somewhere, at the start, by a reset or by a jump. crashes.ts counts them. */
  public sincePut = 0;

  public teleport(x: number, z: number, heading: number): void {
    this.sincePut = 0;
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.y = getStartHeight(x, z, heading);
    const sl = getTerrainPitchRoll(x, z, heading, 2.2, this.y);
    this.slopePitch = sl.pitch;
    this.slopeRoll = sl.roll;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.steerAngle = 0;
    this.steerSmoothed = 0;
    this.yawVel = 0;
    this.throttleSmoothed = 0;
    this.brakeSmoothed = 0;
    this.driftBlend = 0;
    this.impactShake = 0;
    this.damage.mend();
    this.inWater = false;
    this.resetEasyDriving();
    this.syncTransform();
  }

  public setHandling(mode: HandlingMode): void {
    this.handling = mode;
    this.steerSmoothed = 0;
    this.yawVel = 0;
    this.driftBlend = 0;
    this.resetEasyDriving();
  }

  /** What the autopilot wants, while it is driving; null when the player is. */
  private pilot: PilotPlan | null = null;
  private readonly pilotInputs: DriveInputs = { forward: false, backward: false, left: false, right: false, handbrake: false, boost: false };

  public setPilot(plan: PilotPlan | null): void {
    // Whoever takes over starts with the wheel straight
    if ((plan === null) !== (this.pilot === null)) this.resetEasyDriving();
    this.pilot = plan;
  }

  private resetEasyDriving(): void {
    this.easy = createEasyState();
    this.roadGuide.release();
  }

  /** Easy handling: easyDriving.ts works out heading and velocity, then the shared code below moves the car. */
  private updateEasy(
    dt: number,
    elapsed: number,
    inputs: DriveInputs,
    collider: SpatialColliderGrid,
    checkpoint: { x: number; z: number } | null
  ): void {
    const spec = CAR_SPECS[this.modelId];
    const s = this.easy;
    const pilot = this.pilot;
    if (pilot) inputs = this.pilotInputs;
    this.impactShake = Math.max(0, this.impactShake - dt * 0.85);
    this.isBoosting = inputs.boost && inputs.forward && this.boostEnergy > 0.04;
    this.boostEnergy = this.isBoosting
      ? Math.max(0, this.boostEnergy - dt * 0.34)
      : Math.min(1, this.boostEnergy + dt * (this.isDrifting ? 0.3 : 0.16));

    s.x = this.x;
    s.z = this.z;
    s.heading = this.heading;
    s.vx = this.vx;
    s.vz = this.vz;
    if (pilot) {
      if (this.isBicycle()) pilot.speed = Math.min(pilot.speed, 8);
      stepAutopilot(s, pilot, dt);
      // For the brake lights
      inputs.forward = s.throttle > 0;
      inputs.backward = s.brake > 0 || pilot.speed === 0;
    } else {
      const moving = Math.hypot(s.vx, s.vz) > 0.35 || inputs.forward || inputs.backward;
      stepEasyDriving(
        s,
        inputs,
        { accel: spec.accel, maxSpeed: spec.maxSpeed, grip: spec.grip, isBicycle: this.isBicycle() },
        this.isBoosting,
        moving ? Math.sin(this.slopePitch) * 4.6 : 0,
        this.roadGuide,
        dt
      );
    }
    this.heading = s.heading;
    this.yawVel = s.yaw;
    this.driftBlend = s.drift;

    const fwdX = Math.sin(s.heading);
    const fwdZ = -Math.cos(s.heading);
    const vFwd = s.vx * fwdX + s.vz * fwdZ;
    const vLat = s.vx * -fwdZ + s.vz * fwdX;
    this.isDrifting = Math.abs(vFwd) > 6 && (Math.abs(vLat) > 2.6 || (s.drift > 0.35 && Math.abs(s.steer) > 0.2));

    // Front wheels show the angle that matches the turn; the body leans with the cornering force
    const absV = Math.max(2.5, Math.abs(vFwd));
    const wheel = THREE.MathUtils.clamp(Math.atan2(s.yaw * 2.7, absV) / 0.52 + s.steer * 0.25 - vLat * 0.03 * s.drift, -1, 1);
    this.steerSmoothed += (wheel - this.steerSmoothed) * (1 - Math.exp(-14 * dt));
    this.steerAngle = this.steerSmoothed * 0.52;
    const lean = THREE.MathUtils.clamp((s.yaw * vFwd) / 17, -1, 1);
    this.moveAndAnimate(dt, elapsed, inputs, collider, checkpoint, vFwd, vLat, s.accelNow, lean);
  }

  public update(
    dt: number,
    elapsed: number,
    inputs: DriveInputs,
    collider: SpatialColliderGrid,
    checkpoint: { x: number; z: number } | null
  ): void {
    if (this.handling === 'easy' || this.pilot) {
      this.updateEasy(dt, elapsed, inputs, collider, checkpoint);
      return;
    }
    const spec = CAR_SPECS[this.modelId];
    const expAlpha = (rate: number) => 1 - Math.exp(-rate * dt);

    this.impactShake = Math.max(0, this.impactShake - dt * 0.85);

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

    const boostMult = wantsBoost ? 1.12 : 1.0;
    const maxFwd = spec.maxSpeed * boostMult;
    const maxRev = this.isBicycle() ? -2.5 : -16.0;

    // Progressive throttle & brake pedal feel (smooth build instead of binary snap)
    this.throttleSmoothed += ((inputs.forward ? 1 : 0) - this.throttleSmoothed) * expAlpha(inputs.forward ? 7.5 : 10.0);
    this.brakeSmoothed += ((inputs.backward ? 1 : 0) - this.brakeSmoothed) * expAlpha(9.0);

    let accel = 0;
    if (this.throttleSmoothed > 0.01) {
      const speedRatio = Math.max(0, Math.min(1, vFwd / maxFwd));
      const torqueCurve = 1.12 - speedRatio * 0.62;
      accel +=
        vFwd < -0.5
          ? spec.accel * 2.2 * this.throttleSmoothed
          : spec.accel * torqueCurve * (wantsBoost ? 1.45 : 1.0) * this.throttleSmoothed;
    }
    if (this.brakeSmoothed > 0.01) {
      accel +=
        vFwd > 0.5
          ? -(spec.accel * 2.3 + Math.abs(vFwd) * 0.55) * this.brakeSmoothed
          : -spec.accel * 0.72 * this.brakeSmoothed;
    }

    vFwd += accel * dt;
    // Subtle hill gravity component when driving on slopes (Beachmont Hill / West Revere)
    if (Math.abs(vFwd) > 0.35 || inputs.forward || inputs.backward) {
      vFwd -= Math.sin(this.slopePitch) * 4.6 * dt;
    }

    const steerInput = (inputs.left ? -1 : 0) + (inputs.right ? 1 : 0);
    if (inputs.handbrake) {
      // Preserve drift momentum while steering & sliding; firm stop when braking straight!
      const hbDrag = steerInput !== 0 && Math.abs(vFwd) > 6 ? 0.72 : 3.4;
      vFwd *= Math.max(0, 1 - dt * hbDrag);
    }

    // Natural coasting: gentle rolling resistance + realistic quadratic aerodynamic drag
    if (!inputs.forward && !inputs.backward) {
      vFwd *= Math.max(0, 1 - dt * 0.22);
      if (Math.abs(vFwd) < 0.35 && !inputs.handbrake) {
        vFwd = 0;
      }
    }
    vFwd -= 0.00018 * vFwd * Math.abs(vFwd) * dt * 60;
    vFwd = Math.max(maxRev, Math.min(maxFwd, vFwd));

    // Weighty steering rack: crisp turn-in, snappy self-centering return & faster counter-steer!
    const steerRate =
      steerInput === 0
        ? 14.0
        : Math.sign(steerInput) !== Math.sign(this.steerSmoothed) && Math.abs(this.steerSmoothed) > 0.05
        ? 15.0
        : 9.0;
    this.steerSmoothed += (steerInput - this.steerSmoothed) * expAlpha(steerRate);
    this.steerAngle = this.steerSmoothed * 0.52;

    // Smooth Forza-style drift transition (0 = full grip, 1 = controlled power slide)
    const wantsDrift = inputs.handbrake && Math.abs(vFwd) > 5.5 && !this.isBicycle();
    this.driftBlend += ((wantsDrift ? 1 : 0) - this.driftBlend) * expAlpha(7.5);

    const speedFactor = Math.min(1, Math.abs(vFwd) / 5.5);
    const highSpeedDamp = 1 / (1 + Math.abs(vFwd) * 0.028);
    const dirSign = vFwd >= -0.1 ? 1 : -1;
    const driftTurnBoost = 1 + this.driftBlend * 0.34;
    const targetYawVel =
      this.steerSmoothed * spec.turnRate * speedFactor * highSpeedDamp * driftTurnBoost * dirSign;
    this.yawVel += (targetYawVel - this.yawVel) * expAlpha(this.driftBlend > 0.2 ? 6.5 : 11.5);
    this.heading += this.yawVel * dt;

    const lateralGrip = THREE.MathUtils.lerp(spec.grip, 2.35, this.driftBlend);
    vLat *= Math.exp(-lateralGrip * dt);

    this.isDrifting =
      (this.driftBlend > 0.25 && Math.abs(vFwd) > 7 && Math.abs(this.steerSmoothed) > 0.12) ||
      Math.abs(vLat) > 4.4;
    if (this.isDrifting && !wantsBoost) {
      // Reward clean drifts with gentle Nitro refill!
      this.boostEnergy = Math.min(1, this.boostEnergy + dt * 0.14);
    }

    this.moveAndAnimate(dt, elapsed, inputs, collider, checkpoint, vFwd, vLat, accel, this.steerSmoothed * speedFactor);
  }

  /** Shared by both handling modes: moves the car, resolves walls and water, and animates the body. */
  private moveAndAnimate(
    dt: number,
    elapsed: number,
    inputs: DriveInputs,
    collider: SpatialColliderGrid,
    checkpoint: { x: number; z: number } | null,
    vFwd: number,
    vLat: number,
    accel: number,
    lean: number
  ): void {
    const expAlpha = (rate: number) => 1 - Math.exp(-rate * dt);
    const nFwdX = Math.sin(this.heading);
    const nFwdZ = -Math.cos(this.heading);
    const nRightX = Math.cos(this.heading);
    const nRightZ = Math.sin(this.heading);

    this.vx = nFwdX * vFwd + nRightX * vLat;
    this.vz = nFwdZ * vFwd + nRightZ * vLat;

    // Substep movement & collisions at high speeds (185+ mph) to prevent tunneling through houses
    const stepDist = Math.hypot(this.vx * dt, this.vz * dt);
    const substeps = Math.max(1, Math.min(6, Math.ceil(stepDist / 1.15)));
    const subDt = dt / substeps;
    let nextX = this.x;
    let nextZ = this.z;
    const { length, width } = CAR_BODIES[this.modelId];
    this.touch = null;

    for (let step = 0; step < substeps; step++) {
      const [wasX, wasZ] = [nextX, nextZ];
      nextX += this.vx * subDt;
      nextZ += this.vz * subDt;

      const end = holdInside(nextX, nextZ, wasX, wasZ, length / 2 + 0.1, width / 2 + 0.1, this.heading);
      if (end) {
        nextX = end.x;
        nextZ = end.z;
        const vn = this.vx * end.nx + this.vz * end.nz;
        this.feel(isBlock(nextX, nextZ) ? 'brick' : 'rail', end.nx, end.nz, vn);
        if (vn < 0) {
          this.vx -= 1.3 * vn * end.nx;
          this.vz -= 1.3 * vn * end.nz;
          if (vn < -1.5) this.impactShake = Math.min(0.24, Math.max(this.impactShake, -vn * 0.016));
        }
      }

      const colRadius = this.isBicycle() ? 0.6 : this.isTwoWheeler() ? 0.78 : 1.45;
      const col = collider.resolveCircle(nextX, nextZ, colRadius, this.y);
      if (col.hit) {
        nextX = col.x;
        nextZ = col.z;
        const vn = this.vx * col.nx + this.vz * col.nz;
        this.feel(col.what, col.nx, col.nz, vn);
        if (vn < 0) {
          // Clean glancing wall-scrape response: minimal bounce & preserve slide momentum on shallow hits!
          const impactMag = -vn;
          this.vx -= 1.06 * vn * col.nx;
          this.vz -= 1.06 * vn * col.nz;
          const keepTangential = impactMag < 5 ? 0.94 : Math.max(0.60, 0.94 - (impactMag - 5) * 0.025);
          this.vx *= keepTangential;
          this.vz *= keepTangential;
          this.impactShake = Math.min(0.24, Math.max(this.impactShake, impactMag * 0.016));
        }
      }
    }

    this.inWater = isOceanCoordinate(nextX, nextZ);
    if (this.inWater) {
      this.vx *= Math.max(0, 1 - dt * 3.8);
      this.vz *= Math.max(0, 1 - dt * 3.8);
    }

    this.x = nextX;
    this.z = nextZ;
    const ground = getHeightNear(this.x, this.z, this.y);
    this.y = ground - wadeDepth(this.x, this.z, ground);
    const slope = getTerrainPitchRoll(this.x, this.z, this.heading, this.isTwoWheeler() ? 1.15 : 2.2, this.y);
    const slLerp = expAlpha(13);
    this.slopePitch += (slope.pitch - this.slopePitch) * slLerp;
    this.slopeRoll += (slope.roll - this.slopeRoll) * slLerp;
    this.speed = this.vx * nFwdX + this.vz * nFwdZ;

    // Suspension roll (or realistic lean INTO turns on motorcycle & bicycle!), pitch & road heave
    let roll = 0;
    let pitch = 0;
    let lift = 0;
    const resting = this.isTwoWheeler() && Math.abs(vFwd) < 0.3 ? RESTING : 0;
    if (this.isBicycle()) {
      roll = THREE.MathUtils.clamp(-lean * 1.2, -0.4, 0.4) + resting;
      pitch = THREE.MathUtils.clamp(-accel * 0.0022, -0.05, 0.05);
    } else if (this.isTwoWheeler()) {
      // As far as a real one for the same turn, until the fairing would touch the road, and not all at once
      const { z } = this.bodyPivot.rotation;
      const turn = THREE.MathUtils.clamp(-Math.atan(lean * 1.2) + vLat * 0.02, -0.6, 0.6) + resting;
      roll = z + (turn - z) * 0.55;
      const wheelie = this.isBoosting && vFwd > 8 ? 0.16 : 0;
      pitch = THREE.MathUtils.clamp(accel * 0.0008, -0.03, 0.03) + wheelie;
      // With its nose in the air it stands on the rear wheel. A little up and down is only the suspension
      const { length, wheelFracs } = CAR_BODIES[this.modelId];
      lift = (wheelFracs[1] - 0.5) * length * Math.max(0, Math.sin(this.bodyPivot.rotation.x) - 0.03);
    } else {
      roll = THREE.MathUtils.clamp(-vLat * 0.014 + lean * 0.056, -0.125, 0.125);
      pitch = THREE.MathUtils.clamp(-accel * 0.0030 - (inputs.handbrake && vFwd > 5 ? 0.025 : 0), -0.075, 0.075);
    }
    this.bodyPivot.rotation.z += (roll - this.bodyPivot.rotation.z) * expAlpha(10);
    this.bodyPivot.rotation.x += (pitch - this.bodyPivot.rotation.x) * expAlpha(11);
    const speedBump =
      Math.abs(this.speed) > 4
        ? Math.sin(elapsed * (12 + Math.min(22, Math.abs(this.speed) * 0.45))) *
          Math.min(0.016, Math.abs(this.speed) * 0.00035)
        : 0;
    const squatY = this.isBicycle()
      ? speedBump * 0.6
      : (this.isTwoWheeler() ? lift : THREE.MathUtils.clamp(-Math.abs(accel) * 0.00065, -0.032, 0)) + speedBump;
    // Two-wheelers lean around where their tires touch the road
    const tilt = this.isTwoWheeler() ? this.bodyPivot.rotation.z : 0;
    this.bodyPivot.position.x = Math.sin(tilt) * ROAD;
    this.bodyPivot.position.y += (squatY + (1 - Math.cos(tilt)) * ROAD - this.bodyPivot.position.y) * expAlpha(14);
    if (this.shade) {
      // The shade stays flat on the road
      const { position, quaternion } = this.shade;
      quaternion.copy(this.bodyPivot.quaternion).invert();
      position.set(0, ROAD + 0.005, 0).sub(this.bodyPivot.position).applyQuaternion(quaternion);
      quaternion.multiply(LYING);
    }

    for (const pivot of this.frontWheelPivots) {
      pivot.rotation.y = -this.steerAngle * (CAR_BODIES[this.modelId].barTurn ?? 1);
    }
    const wheelR = CAR_SPECS[this.modelId].body.wheelR;
    const wheelSpin = (this.speed / wheelR) * dt;
    for (const w of this.wheelMeshes) {
      w.rotation.x -= wheelSpin;
    }

    if (this.drivetrain) {
      // The autopilot rests its throttle while it holds a speed, but legs have to keep going for that
      const pilot = this.pilot;
      this.legs.step(dt, this.speed, pilot ? pilot.speed > 1 && this.speed < pilot.speed + 0.4 : inputs.forward && !inputs.handbrake);
      turnCranks(this.drivetrain, this.legs.turned);
      swingStand(this.drivetrain, !this.occupied, dt);
    }

    // Vivid LED brake lights + realistic night/braking road tail glow (zero daytime bumper hotspot!)
    const braking = (inputs.backward && vFwd > 0.4) || inputs.handbrake;
    this.isBraking = braking;
    if (this.brakeLightsMat) {
      this.brakeLightsMat.color.setHex(braking ? 0xff3844 : 0xcc1d28);
    }
    if (this.glbBrakeMat) {
      this.glbBrakeMat.emissiveIntensity = braking
        ? 2.2
        : this.nightLevel > 0.35
        ? 1.05
        : 0.42;
    }
    const nightTail = this.nightLevel > 0.3 ? this.nightLevel * 2.4 : 0;
    const glow = CAR_BODIES[this.modelId].tailGlow ?? 1;
    this.carTailLight.intensity = this.isBicycle()
      ? nightTail * 0.07
      : braking
      ? 5.8 * glow
      : nightTail * glow;

    this.carTailLight.color.setHex(TAIL_RED);
    if (this.flames) {
      this.flames.update(dt, this.isBoosting, this.nightLevel);
      const { glow } = this.flames;
      if (glow > 0.02) {
        this.carTailLight.color.lerp(NITRO_BLUE, Math.min(1, glow * 1.4));
        this.carTailLight.intensity += glow * (1.2 + this.nightLevel * 3.5);
      }
    }

    if (this.siren && this.sirenLight) {
      const on = this.sirenActive || this.isBoosting;
      const blue = flashSiren(this.siren, on, elapsed);
      this.sirenLight.color.setHex(blue ? 0x3b82f6 : 0xef4444);
      this.sirenLight.intensity = on ? 22 : 0;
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

  /** Notes what it runs into. Of several things in one frame, the one it hits the hardest. */
  private feel(what: Solid, nx: number, nz: number, vn: number): void {
    const { touching } = this;
    if (this.touch && touching.into >= -vn) return;
    touching.what = what;
    touching.into = Math.max(0, -vn);
    touching.along = Math.abs(this.vx * nz - this.vz * nx);
    touching.nx = nx;
    touching.nz = nz;
    this.touch = touching;
  }

  /** A puff of dust in the color of what it came off. */
  public puff(x: number, y: number, z: number, size: number, color: number): void {
    const slot = this.smokePool.find(({ life }) => life <= 0);
    if (!slot) return;
    slot.life = 0.58;
    slot.size = size;
    slot.mesh.visible = true;
    slot.mesh.material.color.setHex(color);
    slot.mesh.position.set(x, y, z);
    slot.vx = (Math.random() - 0.5) * 2.2;
    slot.vy = 0.5 + Math.random() * 0.9;
    slot.vz = (Math.random() - 0.5) * 2.2;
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
    const isBike = this.isBicycle();
    const isMoto = this.isTwoWheeler() && !isBike;
    const tireOffsets = isMoto ? [0] : [-0.85, 0.85];
    const skidOffsets = isMoto ? [0] : [-0.82, 0.82];

    if (!isBike && this.isDrifting && Math.abs(this.speed) > 6 && this.smokeTimer > 0.04) {
      this.smokeTimer = 0;
      for (const side of tireOffsets) {
        let slot: (typeof this.smokePool)[number] | undefined;
        for (let i = 0; i < this.smokePool.length; i++) {
          if (this.smokePool[i].life <= 0) {
            slot = this.smokePool[i];
            break;
          }
        }
        if (!slot) break;
        slot.life = 0.58;
        slot.mesh.visible = true;
        slot.mesh.material.color.setHex(0xffffff);
        const backDist = isMoto ? 0.72 : 1.65;
        const sx = this.x - fwdX * backDist + rightX * side;
        const sz = this.z - fwdZ * backDist + rightZ * side;
        slot.mesh.position.set(sx, getHeightNear(sx, sz, this.y) + 0.32, sz);
        slot.size = isMoto ? 0.6 : 1.2;
        slot.vx = (Math.random() - 0.5) * 1.3;
        slot.vy = 1.2 + Math.random() * 0.8;
        slot.vz = (Math.random() - 0.5) * 1.3;
      }
    }

    // Persistent fading black rubber tire skid marks during drifts!
    if (!isBike && this.isDrifting && Math.abs(this.speed) > 7 && this.skidTimer > 0.04) {
      this.skidTimer = 0;
      for (const side of skidOffsets) {
        const slot = this.skidPool[this.skidCursor];
        this.skidCursor = (this.skidCursor + 1) % this.skidPool.length;
        slot.life = 11.5;
        slot.mesh.visible = true;
        const backDist = isMoto ? 0.68 : 1.45;
        const kx = this.x - fwdX * backDist + rightX * side;
        const kz = this.z - fwdZ * backDist + rightZ * side;
        slot.mesh.position.set(kx, getHeightNear(kx, kz, this.y) + 0.165, kz);
        slot.mesh.rotation.order = 'YXZ';
        slot.mesh.rotation.set(this.slopePitch, -this.heading, -this.slopeRoll);
        slot.mesh.scale.x = isMoto ? 0.5 : 1; // as wide as the tire
        (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.66;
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
      p.mesh.scale.setScalar(s * p.size);
      p.mesh.material.opacity = Math.min(0.42, p.life * 0.82);
    }

    for (const sk of this.skidPool) {
      if (sk.life <= 0) continue;
      sk.life -= dt;
      if (sk.life <= 0) {
        sk.mesh.visible = false;
      } else if (sk.life < 2.5) {
        (sk.mesh.material as THREE.MeshBasicMaterial).opacity = (sk.life / 2.5) * 0.66;
      }
    }
  }

  private syncTransform(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.slopePitch, -this.heading, -this.slopeRoll);
  }

  public getSpeedMph(): number {
    return Math.round(Math.abs(this.speed) * 2.23694);
  }
}
