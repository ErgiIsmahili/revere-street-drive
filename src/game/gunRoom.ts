import * as THREE from 'three';
import { GUN_FITS } from '../data/gunFits';
import type { GunId } from '../data/guns';
import { GunModel } from './gunModel';
import { DARK, MIDDLE, MOST_PIXELS, SHARPEST, flat, floorPicture, free, grain, lightUp, lookFrom, paintPicture, type Stage } from './showroom';

/** Guns are shown this much larger than they are, so that they fill the same room as a car, and hang this high (m). */
const LARGER = 4.6;
const HIGH = 0.92;
/** Radians a second, and how they come in: from the right side, turned a little toward whoever looks. */
const TURNING = 0.42;
const AT_FIRST = -0.32;
/** Seconds the turn for a new owner takes. */
const GREETING = 1.5;

/** Across the screen, a gun takes up as many meters as it is long. The short ones look smaller, though not as small as they are. */
const widthOf = (id: GunId): number => {
  const [from, to] = GUN_FITS[id].box;
  return Math.max(1.34, ((to - from) / 100) * LARGER);
};

/**
 * Where the Armory shows a gun: hanging over a round stand in front of a wall of dark boards, and turning, under the same lights as the cars
 * in the Garage (showroom.ts). It is drawn in place of the city, on the same canvas. The gun is the one that is in the player's hand.
 */
export class GunRoom {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 60);
  private readonly light: THREE.WebGLRenderTarget;
  /** Turns, and slides along with a finger. */
  private readonly stand = new THREE.Group();
  private readonly shadow: THREE.Mesh;
  private gun: GunModel | null = null;
  private stage: Stage = { left: 0, top: 0, width: 1, height: 1 };
  private angle = AT_FIRST;
  private age = 0;
  private whirl = 0;
  private slid = 0;
  /** Pixels a meter takes up: now, and where that is going. */
  private zoom = 0;
  private wanted = 1;
  private sharpness = 0;
  private citySharpness: number;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.citySharpness = renderer.getPixelRatio();
    this.light = lightUp(renderer, this.scene);
    this.scene.background = new THREE.Color(DARK);
    const plate = flat(new THREE.CircleGeometry(1.15, 72), platePicture(), 0.004);
    this.shadow = flat(new THREE.PlaneGeometry(1, 1), shadowPicture(), 0.01);
    this.scene.add(boards(), flat(new THREE.CircleGeometry(13, 64), floorPicture(), 0), plate, this.shadow, this.stand);
    this.stand.position.y = HIGH;
  }

  /** Pixels across that a gun takes up on a stage, for the picture that is there before it. */
  public static pixels(id: GunId, stage: { width: number; height: number }): number {
    const [from, to] = GUN_FITS[id].box;
    return ((to - from) / 100) * LARGER * scaleOf(id, stage);
  }

  /**
   * Puts a gun there once it has been downloaded. False when it cannot be had, for example offline, or if something else was asked for in
   * the meantime.
   */
  public async show(id: GunId, onProgress?: (part: number) => void): Promise<boolean> {
    if (this.gun?.id === id) return this.stand.visible;
    this.gun?.dispose();
    const gun = (this.gun = new GunModel(id));
    this.stand.visible = this.shadow.visible = false;
    this.fit();
    if (!(await gun.load(onProgress)) || this.gun !== gun) {
      if (this.gun === gun) this.gun = null;
      return false;
    }
    this.stand.visible = this.shadow.visible = true;
    const { group } = gun;
    const [back, to, low, high] = GUN_FITS[id].box;
    // Up in the hand is up here, along the barrel is to the right, and its left side is away from whoever looks
    group.matrixAutoUpdate = false;
    group.matrix
      .makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1))
      .scale(new THREE.Vector3(LARGER, LARGER, LARGER))
      .setPosition((-(back + to) / 200) * LARGER, (-(low + high) / 200) * LARGER, 0);
    this.stand.add(group);
    gun.move(0, 9, null);
    this.shadow.scale.set(widthOf(id) * 1.1, 0.7, 1);
    this.angle = AT_FIRST;
    this.age = 0;
    return true;
  }

  /** Turns once around for its new owner. */
  public greet(): void {
    this.whirl = 1;
  }

  public slide(pixels: number): void {
    this.slid = pixels;
  }

  /** Which part of the page it should fill. */
  public setStage(stage: Stage): void {
    this.stage = stage;
    this.fit();
    this.zoom ||= this.wanted * 0.85;
  }

  public update(dt: number, still: boolean): void {
    this.age += dt;
    if (!still) this.angle += TURNING * Math.min(1, this.age / 1.2) * dt;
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
    this.stand.rotation.y = this.angle;
    this.stand.position.x = this.slid / this.zoom;
    this.shadow.position.x = this.stand.position.x;
    this.shadow.rotation.z = this.angle; // lies on its back

    const { toneMapping, toneMappingExposure } = renderer;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 2.3 * (1 - 0.7 * Math.exp(-this.age * 8));
    renderer.setRenderTarget(null);
    renderer.render(this.scene, camera);
    renderer.toneMapping = toneMapping;
    renderer.toneMappingExposure = toneMappingExposure;
  }

  /** Frees everything and gives the canvas back to the city. */
  public dispose(): void {
    // Its shapes belong to its file, which the player's hand may be using too
    this.gun?.dispose();
    this.gun = null;
    free(this.scene);
    this.light.dispose();
    this.renderer.setPixelRatio(this.citySharpness);
  }

  private fit(): void {
    if (!this.gun) return;
    this.wanted = scaleOf(this.gun.id, this.stage);
  }
}

const size = new THREE.Vector2();
/** Pixels a meter takes up when a gun fills a stage. The short ones leave less of the floor to be seen. */
const scaleOf = (id: GunId, stage: { width: number; height: number }): number => {
  const across = widthOf(id);
  return Math.max(1, Math.min((stage.width * 0.95) / (across * 1.12), (stage.height * 0.92) / (across < 1.5 ? 1.65 : 2)));
};

/** The stand: dark rubber with a steel edge. */
function platePicture(): THREE.Texture {
  return paintPicture(512, 512, (g) => {
    const ring = (r: number, color: string): void => {
      g.beginPath();
      g.arc(256, 256, r, 0, Math.PI * 2);
      g.fillStyle = color;
      g.fill();
    };
    ring(254, '#0f151b');
    ring(249, '#8c97a3');
    ring(243, '#4a545e');
    ring(236, '#2b333c');
    const light = g.createRadialGradient(256, 256, 10, 256, 256, 236);
    light.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    light.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = light;
    g.fillRect(0, 0, 512, 512);
  });
}

/** Soft, since it hangs high over the stand. */
function shadowPicture(): THREE.Texture {
  return paintPicture(256, 64, (g) => {
    g.filter = 'none';
    g.shadowColor = 'rgba(0, 0, 0, 0.75)';
    g.shadowBlur = 16;
    g.shadowOffsetX = 600;
    g.fillStyle = '#000';
    g.fillRect(24 - 600, 24, 208, 16);
  });
}

/** The wall behind it: dark boards with grooves between them, as in a shop, a rail along the top and a lamp on each side. */
function boards(): THREE.Mesh {
  const [w, h] = [1024, 320];
  const picture = paintPicture(w, h, (g) => {
    for (let y = 0; y < h; y += 32) {
      const board = g.createLinearGradient(0, y, 0, y + 32);
      board.addColorStop(0, '#6b4d34');
      board.addColorStop(0.12, '#553d2a');
      board.addColorStop(0.84, '#493424');
      board.addColorStop(0.9, '#120d09');
      board.addColorStop(1, '#1b130d');
      g.fillStyle = board;
      g.fillRect(0, y, w, 32);
      // The grain of the wood
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(${i % 2 ? '0, 0, 0' : '214, 160, 104'}, ${0.03 + Math.random() * 0.05})`;
        g.fillRect(Math.random() * w - 60, y + 2 + Math.random() * 24, 60 + Math.random() * 260, 1);
      }
    }
    const dark = g.createRadialGradient(w / 2, h * 0.72, 40, w / 2, h * 0.72, 430);
    dark.addColorStop(0, 'rgba(13, 19, 26, 0)');
    dark.addColorStop(0.45, 'rgba(13, 19, 26, 0.35)');
    dark.addColorStop(0.97, DARK);
    g.fillStyle = dark;
    g.fillRect(0, 0, w, h);
    // Behind the gun, which is dark itself
    const glow = g.createRadialGradient(w / 2, 222, 8, w / 2, 222, 250);
    glow.addColorStop(0, 'rgba(255, 203, 142, 0.62)');
    glow.addColorStop(0.35, 'rgba(255, 184, 116, 0.34)');
    glow.addColorStop(1, 'rgba(255, 170, 90, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    for (const x of [300, w - 300]) {
      const warm = g.createRadialGradient(x, 150, 2, x, 190, 130);
      warm.addColorStop(0, 'rgba(255, 210, 150, 0.6)');
      warm.addColorStop(0.2, 'rgba(255, 184, 104, 0.25)');
      warm.addColorStop(1, 'rgba(255, 160, 70, 0)');
      g.fillStyle = warm;
      g.fillRect(x - 140, 20, 280, 290);
      g.fillStyle = '#ffe9c6';
      g.fillRect(x - 16, 140, 32, 6);
    }
    grain(g, w, h, 3);
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(22, 6.9), new THREE.MeshBasicMaterial({ map: picture, toneMapped: false, dithering: true }));
  mesh.position.set(0, 3.44, -4.2);
  return mesh;
}
