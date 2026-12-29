import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Skipped } from './downloads';

/**
 * Keeps the game inside a phone's memory. iPhones close a page that uses roughly 1 to 1.5 GB, and the
 * full city used about that much. On phones and tablets this:
 *   - shrinks every picture before it is sent to the graphics chip,
 *   - loads 3D models one at a time instead of fifty at once,
 *   - forgets houses far behind you (see HouseStream in revereHouses.ts),
 *   - notices when the last visit crashed while loading, and starts lighter instead of crashing again.
 * Desktop is unaffected. Test on a computer with `?phone=1`; `?phone=0` turns it off on a phone.
 */

const BOOT_KEY = 'revere_phone_boot';
/** The game has to run this long before a visit counts as healthy. */
const HEALTHY_AFTER_MS = 20000;

let phone = false;
let light = false;
let crashes = 0;
/** Crash notes older than this are forgotten, so a one-off does not mean light mode forever. */
const FORGET_AFTER_MS = 3 * 24 * 3600 * 1000;

/** True on phones and tablets. */
export function isPhoneMode(): boolean {
  return phone;
}

/** True when the last visit ran out of memory: fewer extras and a shorter view. */
export function isLightMode(): boolean {
  return light;
}

function detectPhone(): boolean {
  const forced = new URLSearchParams(window.location.search).get('phone');
  if (forced === '1') return true;
  if (forced === '0') return false;
  if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) return true;
  // iPads call themselves Macs, but Macs have no touch screen
  return /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
}

function readBoot(): { crashes: number; loading: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(BOOT_KEY) ?? 'null') as { crashes?: number; loading?: boolean; at?: number } | null;
    if (!v || Date.now() - Number(v.at ?? 0) > FORGET_AFTER_MS) return { crashes: 0, loading: false };
    return { crashes: Number(v.crashes) || 0, loading: Boolean(v.loading) };
  } catch {
    return { crashes: 0, loading: false };
  }
}

function writeBoot(loading: boolean): void {
  try {
    localStorage.setItem(BOOT_KEY, JSON.stringify({ crashes, loading, at: Date.now() }));
  } catch {
    // Private browsing: the crash check just does not carry over
  }
}

type Picture = HTMLCanvasElement | HTMLImageElement | ImageBitmap;

const isCanvas = (p: unknown): p is HTMLCanvasElement => typeof HTMLCanvasElement !== 'undefined' && p instanceof HTMLCanvasElement;
const isImage = (p: unknown): p is HTMLImageElement => typeof HTMLImageElement !== 'undefined' && p instanceof HTMLImageElement;
const isBitmap = (p: unknown): p is ImageBitmap => typeof ImageBitmap !== 'undefined' && p instanceof ImageBitmap;

/** The longest side a picture may keep on a phone. */
function phoneSize(p: Picture, w: number, h: number): number {
  const long = Math.max(w, h);
  // Small lettering (shop signs, plates) goes blurry quickly, and is cheap
  if (long <= 128 || (Math.min(w, h) <= 128 && long <= 512)) return long;
  if (isCanvas(p)) return Math.min(light ? 512 : 1024, long / 2);
  // Photos and model skins. A person is about 150 pixels tall on a phone.
  if (long > 2048) return 1024;
  if (long > 1024) return light ? 512 : 1024;
  return Math.max(128, long / (light ? 4 : 2));
}

/** Pictures that must stay crisp or are painted again later (road lines). */
const crisp = new WeakSet<HTMLCanvasElement>();

export function keepCrisp(c: HTMLCanvasElement): void {
  crisp.add(c);
}

/**
 * Hands a full-size drawing's memory back once its small copy exists. Phones cap the total size of all
 * drawings on a page. Waits until the code that drew it has finished, since some of it reads it back.
 */
function giveBack(c: HTMLCanvasElement): void {
  setTimeout(() => {
    c.width = 0;
    c.height = 0;
  }, 0);
}

/** Small copies made so far, so a picture used by several materials is only shrunk once. */
const smallCopies = new WeakMap<object, HTMLCanvasElement>();
/** Size of each small copy. One that has since changed size was redrawn, and is shrunk again. */
const copySize = new WeakMap<HTMLCanvasElement, number>();

function shrinkTexture(tex: THREE.Texture): void {
  const p = tex.image as unknown;
  if (!isCanvas(p) && !isImage(p) && !isBitmap(p)) return;
  if (isCanvas(p) && (crisp.has(p) || copySize.get(p) === p.width)) return;
  const known = smallCopies.get(p);
  if (known && copySize.get(known) === known.width) {
    tex.image = known;
    return;
  }
  const w = p.width;
  const h = p.height;
  if (!w || !h) return;
  const scale = phoneSize(p, w, h) / Math.max(w, h);
  if (scale >= 1) return;
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(w * scale));
  small.height = Math.max(1, Math.round(h * scale));
  const ctx = small.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(p, 0, 0, small.width, small.height);
  copySize.set(small, small.width);
  smallCopies.set(p, small);
  tex.image = small;
  if (isCanvas(p)) giveBack(p);
  else if (isBitmap(p)) p.close();
}

/** Every texture announces new content through `needsUpdate`, so that is the one place to shrink it. */
function shrinkAllTextures(): void {
  const proto = THREE.Texture.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, 'needsUpdate');
  if (!original?.set) return;
  const set = original.set;
  Object.defineProperty(proto, 'needsUpdate', {
    configurable: true,
    set(this: THREE.Texture, value: boolean) {
      if (value === true) {
        try {
          shrinkTexture(this);
        } catch {
          // Keep the full-size picture
        }
      }
      set.call(this, value);
    },
  });
}

/**
 * Repacks finished city shapes: directions and colors fit in bytes, as the houses already store them.
 * Call before the first frame, while everything is still on the game's side.
 */
export function packShapes(root: THREE.Object3D): void {
  if (!phone) return;
  const packed = new Map<THREE.BufferAttribute, THREE.BufferAttribute>();
  const pack = (geom: THREE.BufferGeometry, name: 'normal' | 'color'): void => {
    const attr = geom.attributes[name];
    if (!(attr instanceof THREE.BufferAttribute) || attr.itemSize !== 3 || !(attr.array instanceof Float32Array) || attr.count === 0) return;
    let next = packed.get(attr);
    if (!next) {
      const from = attr.array;
      const n = attr.count;
      const signed = name === 'normal';
      if (!signed) for (let i = 0; i < from.length; i++) if (from[i] > 1) return;
      const to = signed ? new Int8Array(n * 4) : new Uint8Array(n * 4).fill(255);
      const unit = signed ? 127 : 255;
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) to[i * 4 + k] = Math.round(from[i * 3 + k] * unit);
      next = new THREE.BufferAttribute(to, 4, true);
      if (Object.prototype.hasOwnProperty.call(attr, 'onUploadCallback')) next.onUpload(attr.onUploadCallback);
      packed.set(attr, next);
    }
    geom.setAttribute(name, next);
  };
  const seen = new Set<THREE.BufferGeometry>();
  root.traverse((obj) => {
    const geom = (obj as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!(obj as THREE.Mesh).isMesh || !geom || seen.has(geom)) return;
    seen.add(geom);
    pack(geom, 'normal');
    pack(geom, 'color');
  });
}

/** Cars from the garage and guns, whose pictures are small and which the player is waiting for, and movements, which have none. */
const LIGHTWEIGHT = /models\/(garage\/|guns\/|ferrari|anims\/)/;

/** Models the player is waiting for. They go ahead of all others on a phone, and load in light mode too. */
const wanted = new Set<string>();

/** Call before asking for a model that the player is about to see up close. */
export function loadFirst(url: string): void {
  wanted.add(url);
}

/** Models download and unpack one after another, so their full-size pictures are never all in memory together. */
function loadModelsOneByOne(): void {
  const load = GLTFLoader.prototype.load;
  const waiting: { url: string; start: (done: () => void) => void }[] = [];
  let busy = false;
  const next = (): void => {
    if (busy || waiting.length === 0) return;
    busy = true;
    const first = waiting.findIndex((w) => wanted.has(w.url));
    const [{ start }] = waiting.splice(Math.max(0, first), 1);
    start(() => {
      busy = false;
      next();
    });
  };
  GLTFLoader.prototype.load = function (this: GLTFLoader, url, onLoad, onProgress, onError) {
    if (LIGHTWEIGHT.test(url)) {
      load.call(this, url, onLoad, onProgress, onError);
      return;
    }
    if (light && !wanted.has(url)) {
      // Simple stand-ins are already in place for everything else
      setTimeout(() => onError?.(new Skipped('Skipped in light mode')), 0);
      return;
    }
    waiting.push({
      url,
      start: (done) =>
        load.call(
          this,
          url,
          (gltf: GLTF) => {
            try {
              onLoad(gltf);
            } finally {
              // A short rest lets the phone reclaim memory and keeps driving smooth
              setTimeout(done, 60);
            }
          },
          onProgress,
          (err: unknown) => {
            onError?.(err as ErrorEvent);
            done();
          }
        ),
    });
    // Everything asked for in one go is in line before the first one is picked
    queueMicrotask(next);
  };
}

/** Call once, before anything is created. */
export function startPhoneMode(): void {
  phone = detectPhone();
  if (!phone) return;
  const last = readBoot();
  crashes = last.loading ? last.crashes + 1 : last.crashes;
  light = crashes > 0;
  writeBoot(true);
  // Leaving on purpose is not a crash. A crashed page never gets to say goodbye.
  window.addEventListener('pagehide', () => writeBoot(false));
  shrinkAllTextures();
  loadModelsOneByOne();
}

/** Call when the game is on screen. */
export function phoneModeReady(): void {
  if (!phone) return;
  window.setTimeout(() => writeBoot(false), HEALTHY_AFTER_MS);
}

/** The graphics chip gave up. Counts as a crash, so the reload starts lighter instead of looping. */
export function noteGraphicsCrash(): void {
  // Phones also take the graphics chip back from pages in the background, which is not a crash
  if (!phone || document.visibilityState !== 'visible') return;
  crashes++;
  writeBoot(false);
}

/** Stops the load, crash, reload loop: after a few crashes in a row the player decides when to try again. */
export function keepsCrashing(): boolean {
  return crashes >= 3;
}

/** The player picked a graphics level themselves, so give the full phone version another chance. */
export function forgetCrashes(): void {
  if (!phone) return;
  crashes = 0;
  writeBoot(false);
}
