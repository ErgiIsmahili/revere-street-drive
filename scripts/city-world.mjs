/**
 * The whole city as the game builds it, without a browser: everything a car can run into, every parked car and every
 * street with its real width. Runs the game's own code (buildRevereWorld in cityBuilder.ts) with a stand-in for the page
 * it draws on. Takes about 20 seconds. Used by plan-races.mjs and verify-races.mjs.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A page on which nothing is seen: canvases keep no pictures, and no file ever arrives. */
function standInPage() {
  const nothing = new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator || k === 'then' ? undefined : nothing),
    set: () => true,
    apply: () => nothing,
    construct: () => nothing,
  });
  const pixels = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(4, Math.round(w) * Math.round(h) * 4)) });
  const context = (canvas) =>
    new Proxy(
      {
        canvas,
        measureText: (s) => ({ width: String(s).length * 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
        getImageData: (_x, _y, w, h) => pixels(w, h),
        createImageData: (w, h) => (typeof w === 'object' ? pixels(w.width, w.height) : pixels(w, h)),
      },
      { get: (t, k) => (k in t ? t[k] : nothing), set: (t, k, v) => ((t[k] = v), true) }
    );
  const element = (tag) => {
    const own = { tagName: tag.toUpperCase(), width: 300, height: 150, style: {}, dataset: {}, addEventListener() {}, removeEventListener() {}, remove() {}, append() {}, appendChild() {}, setAttribute() {}, toDataURL: () => '' };
    own.getContext = () => (own.ctx ??= context(own));
    return own;
  };
  class Image {
    addEventListener(what, hear) {
      if (what === 'error') setTimeout(() => hear(new Error('no pictures here')), 0);
    }
    removeEventListener() {}
    set src(_) {
      setTimeout(() => this.onerror?.(new Error('no pictures here')), 0);
    }
    decode() {
      return Promise.reject(new Error('no pictures here'));
    }
  }
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const page = {
    document: { createElement: element, createElementNS: (_, tag) => (tag === 'img' ? new Image() : element(tag)), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, body: element('body'), documentElement: element('html'), hidden: false, baseURI: 'http://localhost/' },
    window: globalThis,
    self: globalThis,
    Image,
    HTMLCanvasElement: class {},
    HTMLImageElement: Image,
    ImageData: class { constructor(a, b, c) { Object.assign(this, typeof a === 'number' ? pixels(a, b) : { data: a, width: b, height: c }); } },
    localStorage: store,
    sessionStorage: store,
    location: { href: 'http://localhost/', search: '', hash: '', protocol: 'http:', host: 'localhost', origin: 'http://localhost' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 0),
    cancelAnimationFrame: clearTimeout,
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    fetch: () => Promise.reject(new Error('no files here')),
  };
  for (const [name, value] of Object.entries(page)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

/** The game's own modules with the real three.js, bundled for node. `more` is anything else to export from them. */
export async function loadGame(more = '') {
  const { build } = createRequire(import.meta.url)('esbuild'); // comes with vite
  const tmp = mkdtempSync(join(tmpdir(), 'revere-world-'));
  const out = join(tmp, 'world.mjs');
  await build({
    stdin: {
      contents: `
        export { buildRevereWorld } from './src/game/cityBuilder';
        export { REVERE_CITY, REVERE_LANDMARKS, getRoadLaneSpec, getEffectiveRoadWidth, besideLanes, snapToNearestRoad, isOceanCoordinate } from './src/data/revereCity';
        export { getHeightNear, getTerrainHeight, getStartHeight } from './src/data/elevation';
        export * from './src/game/streetNetwork';
        export * from './src/game/easyDriving';
        ${more}`,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: out,
    logLevel: 'error',
    define: { 'import.meta.env': '{}', 'import.meta.url': '"http://localhost/"' },
    loader: Object.fromEntries(['.jpg', '.jpeg', '.png', '.webp', '.glb', '.hdr', '.css', '.bin'].map((e) => [e, 'empty'])),
  });
  standInPage();
  const game = await import(pathToFileURL(out).href);
  rmSync(tmp, { recursive: true, force: true });
  return game;
}

/** Builds the city. `collider` is what cars run into and `parkedCars` are those at the curb and in the lots. */
export async function buildCity(G) {
  const renderer = { capabilities: { getMaxAnisotropy: () => 1, isWebGL2: true, maxTextures: 16 } };
  return G.buildRevereWorld(renderer, undefined, true);
}
