import * as THREE from 'three';
import { CarController } from './carController';
import { CAR_BODIES, type CarModelId } from './carModels';
import { forgetOldGarageCars, hasGarageFile, loadGarageCar } from './garageCars';
import { keepCrisp } from './phoneMode';

/** The color everything fades into, which is also that of the menus around it. */
export const DARK = '#0d131a';
/** How far away the camera stands (m). Far, like a long lens, so that cars keep their proportions. */
const DISTANCE = 11;
/** What the camera looks at (m above the floor), and from how far above that. */
const EYE = 0.72;
const TILT = THREE.MathUtils.degToRad(8);
/** Where that is in the stage, from its top. The same as for the pictures in src/styles/garage.css. */
export const MIDDLE = 0.56;
/** One vehicle costs little to draw, so it can be much sharper than the whole city, within a phone's memory. */
export const SHARPEST = 2;
export const MOST_PIXELS = 2_600_000;
/** Vehicles come in turned like this, which is how their small pictures show them. */
export const AS_PICTURED = Math.PI + 0.7;
/** Radians a second. */
const TURNING = 0.22;
/** Seconds the turn for a new owner takes. */
const GREETING = 1.5;

/** A place on the page, in CSS pixels. */
export interface Stage {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Meters across the small picture of a vehicle (scripts/garage/pictures.py), which is shown until the model is
 * there and has to match it. Wide enough for the height of a bicycle, too.
 */
export const pictureWidth = ({ length }: { length: number }): number => Math.max(3.2, length * 1.5);

/** Stands the camera where the Garage looks from, with so many pixels for each meter where the vehicle stands. */
export function lookFrom(camera: THREE.PerspectiveCamera, w: number, h: number, pixels: number): void {
  camera.aspect = w / h;
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / (pixels * DISTANCE)));
  camera.position.set(0, EYE + Math.sin(TILT) * DISTANCE, Math.cos(TILT) * DISTANCE);
  camera.lookAt(0, EYE, 0);
  camera.updateProjectionMatrix();
}

/** Switches the lights on, and the ones that glide over the paint, which are returned to be disposed of. */
export function lightUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene): THREE.WebGLRenderTarget {
  const sun = new THREE.DirectionalLight(0xfff1df, 2.1);
  sun.position.set(-3, 6, 5);
  const back = new THREE.DirectionalLight(0xc4dbff, 1.5);
  back.position.set(4, 4, -5);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const lamps = lampRoom();
  const shine = pmrem.fromScene(lamps, 0.02);
  pmrem.dispose();
  free(lamps);
  scene.environment = shine.texture;
  scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x20262e, 0.8), sun, back);
  return shine;
}

/**
 * Where the Garage shows a vehicle: on a turntable, in front of a roll-up door, under tube lights that glide
 * over the paint as it turns. It is drawn in place of the city, on the same canvas, so it looks the same at
 * night, in the rain or on the train, and costs a phone less than the street outside.
 *
 * The vehicle is a CarController that never drives, so what stands here is exactly what the player gets.
 */
export class Showroom {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 60);
  private readonly car: CarController;
  private readonly plate: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly light: THREE.WebGLRenderTarget;
  /** Goes up each time another vehicle is asked for, so that late ones know they are not wanted any more. */
  private asked = 0;
  private age = 0;
  private angle = AS_PICTURED;
  /** How much of the turn for a new owner is left. */
  private whirl = 0;
  private stage: Stage = { left: 0, top: 0, width: 1, height: 1 };
  /** Pixels a meter takes up where the vehicle stands: now, and where that is going. */
  private zoom = 0;
  private wanted = 0;
  private size: { length: number; width: number };
  /** Pixels drawn for each on the page: here, and in the city, to go back to. */
  private sharpness = 0;
  private citySharpness: number;

  /** `inUse` is what the player is driving, whose model is never let go of. */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    first: CarModelId,
    private readonly inUse: () => CarModelId
  ) {
    this.citySharpness = renderer.getPixelRatio();
    this.car = new CarController(new THREE.Scene(), first);
    this.car.group.position.y = -0.16; // the road surface sits this far above the car's own zero
    this.car.bodyPivot.visible = false;
    this.size = CAR_BODIES[first];
    this.shadow = flat(new THREE.PlaneGeometry(1, 1), shadowPicture(), 0.17);
    this.car.group.add(this.shadow);
    this.plate = flat(new THREE.CircleGeometry(1, 96), platePicture(), 0.004);

    this.light = lightUp(renderer, this.scene);
    this.scene.background = new THREE.Color(DARK);
    this.scene.add(wall(), flat(new THREE.CircleGeometry(13, 64), floorPicture(), 0), this.plate, this.car.group);
    this.clear(first);
  }

  /** Empties the turntable, and steps back or closer for the next vehicle. */
  public clear(next: CarModelId): void {
    this.asked++;
    this.car.bodyPivot.visible = false;
    this.shadow.visible = false;
    this.size = CAR_BODIES[next];
    this.fit();
  }

  /**
   * Puts a vehicle on the turntable, once it has been downloaded. Resolves to false if it cannot be had, for
   * example offline, or if something else was asked for in the meantime.
   */
  public async show(id: CarModelId, paint: number | null, onProgress?: (part: number) => void): Promise<boolean> {
    this.clear(id);
    const { asked, car } = this;
    // The one before goes first, so that a phone never holds more than this one and the player's own
    if (id !== car.getModelId()) {
      car.takeOff();
      forgetOldGarageCars(this.inUse());
    }
    if (hasGarageFile(id) && !(await loadGarageCar(id, onProgress))) return false;
    if (asked !== this.asked) {
      setTimeout(() => forgetOldGarageCars(this.inUse(), car.getModelId())); // this one arrived too late to be wanted
      return false;
    }
    car.setCarModel(id, paint ?? undefined);
    await car.getModelReadyPromise();
    if (asked !== this.asked) return false;
    // Its shapes belong to the file, which the car on the street may be using too
    if (hasGarageFile(id)) car.body.userData.shared = true;
    this.takeOffLights();
    await this.prepare();
    if (asked !== this.asked) return false;
    car.bodyPivot.visible = true;
    this.shadow.visible = true;
    this.age = 0;
    this.angle = AS_PICTURED;
    return true;
  }

  public setPaint(color: number | null): void {
    this.car.setPaintColor(color ?? this.car.getFactoryColor());
  }

  /** Turns once around for its new owner, with the lights on. */
  public greet(): void {
    this.whirl = 1;
    this.car.setHeadlightsIntensity(1);
  }

  /** Slides the vehicle along with a finger, in pixels. */
  public slide(pixels: number): void {
    this.car.group.position.x = pixels / this.zoom;
  }

  /** Which part of the page the vehicle should fill. */
  public setStage(stage: Stage): void {
    this.stage = stage;
    this.fit();
    // The first look comes a step closer
    this.zoom ||= this.wanted * 0.85;
  }

  public update(dt: number, still: boolean): void {
    this.age += dt;
    // Starts where the picture left off
    if (!still) this.angle += TURNING * Math.min(1, this.age / 1.5) * dt;
    this.zoom += (this.wanted - this.zoom) * (1 - Math.exp(-7 * dt));
    if (this.whirl > 0 && !still) {
      const before = this.whirl ** 3;
      this.whirl = Math.max(0, this.whirl - dt / GREETING);
      this.angle += (before - this.whirl ** 3) * Math.PI * 2;
    }
  }

  public draw(): void {
    const { renderer, camera, stage } = this;
    const { x: w, y: h } = renderer.getSize(size);
    if (renderer.getPixelRatio() !== this.sharpness) this.citySharpness = renderer.getPixelRatio();
    this.sharpness = Math.max(this.citySharpness, Math.min(window.devicePixelRatio || 1, SHARPEST, Math.sqrt(MOST_PIXELS / (w * h))));
    if (renderer.getPixelRatio() !== this.sharpness) renderer.setPixelRatio(this.sharpness);
    lookFrom(camera, w, h, this.zoom);
    camera.setViewOffset(w, h, w / 2 - (stage.left + stage.width / 2), h / 2 - (stage.top + stage.height * MIDDLE), w, h);
    this.car.group.rotation.y = this.angle;
    this.plate.rotation.z = this.angle; // lies on its back

    const { toneMapping, toneMappingExposure } = renderer;
    renderer.toneMapping = THREE.NeutralToneMapping; // colors as they are, as in a catalog
    renderer.toneMappingExposure = 1 - 0.75 * Math.exp(-this.age * 7);
    renderer.setRenderTarget(null);
    renderer.render(this.scene, camera);
    renderer.toneMapping = toneMapping;
    renderer.toneMappingExposure = toneMappingExposure;
  }

  /** Frees everything and gives the canvas back to the city. */
  public dispose(): void {
    this.asked++;
    this.car.takeOff();
    forgetOldGarageCars(this.inUse());
    free(this.scene);
    this.light.dispose();
    this.renderer.setPixelRatio(this.citySharpness);
  }

  /** Pixels a meter takes up on a stage, so that a vehicle fits however it is turned. Bikes may look smaller than cars, though not as small as they are. */
  public static scale(size: { length: number; width: number }, stage: { width: number; height: number }): number {
    const across = Math.max(2.6, Math.hypot(size.length, size.width)) * 1.07;
    return Math.max(1, Math.min((stage.width * 0.95) / across, (stage.height * 0.9) / Math.max(2, size.length * 0.5)));
  }

  private fit(): void {
    const { length, width } = this.size;
    this.wanted = Showroom.scale(this.size, this.stage);
    this.plate.scale.setScalar(Math.max(3.05, length / 2 + 0.45));
    this.shadow.scale.set(width * 1.5, length * 1.24, 1);
    // There is daylight under a bike
    (this.shadow.material as THREE.Material).opacity = Math.min(1, width / 1.6);
  }

  /** The room has its own lights. A vehicle's would change how every other thing here has to be drawn. */
  private takeOffLights(): void {
    const lights: THREE.Object3D[] = [];
    this.car.group.traverse((part) => (part as THREE.Light).isLight && lights.push(part));
    for (const light of lights) light.removeFromParent();
  }

  /** Waits until the graphics chip can draw it without a pause. The small picture is up until then. */
  private async prepare(): Promise<void> {
    const { renderer, asked } = this;
    const { toneMapping } = renderer;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const materials = [...renderer.compile(this.car.group, this.camera, this.scene)];
    renderer.toneMapping = toneMapping;
    const ready = (material: THREE.Material): boolean =>
      (renderer.properties.get(material) as { currentProgram?: { isReady(): boolean } }).currentProgram?.isReady() ?? true;
    while (asked === this.asked && !materials.every(ready)) await new Promise((resolve) => setTimeout(resolve, 16));
  }
}

const size = new THREE.Vector2();

/** Frees everything in it, what it is made of included. */
export function free(root: THREE.Object3D): void {
  root.traverse((part) => {
    const { geometry, material } = part as THREE.Mesh;
    geometry?.dispose();
    for (const m of material ? [material].flat() : []) {
      (m as THREE.MeshBasicMaterial).map?.dispose();
      m.dispose();
    }
  });
}

/** What shines in the paint: two tubes overhead, and wide soft lights low on each side for the long lines along the doors. */
function lampRoom(): THREE.Scene {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x10151b);
  const lamp = (color: number, strength: number, w: number, h: number, x: number, y: number, z: number): void => {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide })
    );
    panel.position.set(x, y, z);
    panel.lookAt(0, 0.6, 0);
    room.add(panel);
  };
  lamp(0xffffff, 12, 10, 0.5, 0, 5, 1.8);
  lamp(0xffffff, 12, 10, 0.5, 0, 5, -1.8);
  lamp(0xffe2bd, 3.2, 5, 1.5, -8, 2, 2);
  lamp(0xd6e6ff, 3, 5, 1.5, 8, 2, 0);
  lamp(0xffffff, 1.6, 12, 0.8, 0, 1.6, 9);
  lamp(0xffffff, 1.2, 8, 0.8, 0, 2.4, -9);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 24), new THREE.MeshBasicMaterial({ color: 0x1a2027 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.2;
  room.add(ground);
  return room;
}

/** Something lying on the floor. The room is painted with its light already in it, so it is drawn just as painted. */
export function flat(shape: THREE.BufferGeometry, map: THREE.Texture, above: number): THREE.Mesh {
  const mesh = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ map, transparent: above > 0, depthWrite: above === 0, toneMapped: false, dithering: true }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = above;
  // Before the vehicle's own shadow and lights, which are see-through too
  mesh.renderOrder = above - 1;
  return mesh;
}

export function paintPicture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext('2d')!);
  keepCrisp(canvas);
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 4;
  return picture;
}

/** Fine grain, without which such dark, slow changes of color show as steps. */
export function grain(g: CanvasRenderingContext2D, w: number, h: number, strength: number): void {
  const pixels = g.getImageData(0, 0, w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const by = (Math.random() - 0.5) * strength;
    for (let k = 0; k < 3; k++) pixels.data[i + k] += by;
  }
  g.putImageData(pixels, 0, 0);
}

/** A pool of light on concrete. */
export function floorPicture(): THREE.Texture {
  return paintPicture(512, 512, (g) => {
    const light = g.createRadialGradient(256, 256, 10, 256, 256, 256);
    light.addColorStop(0, '#5a636d');
    light.addColorStop(0.28, '#3a434d');
    light.addColorStop(0.62, '#1a222b');
    light.addColorStop(1, DARK);
    g.fillStyle = light;
    g.fillRect(0, 0, 512, 512);
    grain(g, 512, 512, 3);
  });
}

/** The turntable: a steel plate with bolts around its edge, which show that it turns. */
function platePicture(): THREE.Texture {
  const c = 512;
  return paintPicture(c * 2, c * 2, (g) => {
    const light = g.createRadialGradient(c, c, 20, c, c, c);
    light.addColorStop(0, '#606a74');
    light.addColorStop(1, '#454e58');
    const ring = (r: number, color: string, width: number): void => {
      g.beginPath();
      g.arc(c, c, r, 0, Math.PI * 2);
      g.strokeStyle = color;
      g.lineWidth = width;
      g.stroke();
    };
    g.beginPath();
    g.arc(c, c, c - 3, 0, Math.PI * 2);
    g.fillStyle = light;
    g.fill();
    ring(c - 7, 'rgba(12, 17, 23, 0.85)', 6);
    ring(c - 13, 'rgba(255, 255, 255, 0.12)', 2);
    ring(c - 58, 'rgba(12, 17, 23, 0.28)', 2);
    g.fillStyle = 'rgba(12, 17, 23, 0.55)';
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.beginPath();
      g.arc(c + Math.cos(a) * (c - 35), c + Math.sin(a) * (c - 35), 4.5, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Soft, and darkest under the middle of the vehicle. Drawn off to the side, so that only the blur lands on the picture. */
function shadowPicture(): THREE.Texture {
  return paintPicture(128, 256, (g) => {
    g.shadowColor = 'rgba(0, 0, 0, 1)';
    g.shadowBlur = 24;
    g.shadowOffsetX = 400;
    g.fillStyle = '#000';
    for (let i = 0; i < 2; i++) g.fillRect(26 - 400, 32, 76, 192);
  });
}

/** The roll-up door behind it, with a lamp on each side. */
function wall(): THREE.Mesh {
  const [w, h] = [1024, 320];
  const picture = paintPicture(w, h, (g) => {
    g.fillStyle = '#1a2129';
    g.fillRect(0, 0, w, h);
    const [from, to] = [368, 656];
    for (let y = 0; y < h; y += 16) {
      const slat = g.createLinearGradient(0, y, 0, y + 16);
      slat.addColorStop(0, '#303a45');
      slat.addColorStop(0.5, '#262f39');
      slat.addColorStop(0.86, '#141a21');
      slat.addColorStop(1, '#35404b');
      g.fillStyle = slat;
      g.fillRect(from, y, to - from, 16);
    }
    g.fillStyle = '#0f151b';
    g.fillRect(from - 12, 0, 12, h);
    g.fillRect(to, 0, 12, h);
    const dark = g.createRadialGradient(w / 2, h + 20, 40, w / 2, h + 20, 540);
    dark.addColorStop(0, 'rgba(13, 19, 26, 0)');
    dark.addColorStop(0.42, 'rgba(13, 19, 26, 0.3)');
    dark.addColorStop(0.95, DARK);
    g.fillStyle = dark;
    g.fillRect(0, 0, w, h);
    for (const x of [from - 40, to + 40]) {
      const warm = g.createRadialGradient(x, 216, 2, x, 238, 120);
      warm.addColorStop(0, 'rgba(255, 206, 140, 0.55)');
      warm.addColorStop(0.18, 'rgba(255, 180, 96, 0.26)');
      warm.addColorStop(1, 'rgba(255, 160, 70, 0)');
      g.fillStyle = warm;
      g.fillRect(x - 130, 60, 260, 260);
      g.fillStyle = '#ffe6bd';
      g.fillRect(x - 5, 204, 10, 14);
    }
    grain(g, w, h, 3);
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(22, 6.9), new THREE.MeshBasicMaterial({ map: picture, toneMapped: false, dithering: true }));
  mesh.position.set(0, 3.45, -6.5);
  return mesh;
}
