import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Downloads that are not given up. Phones lose their signal for a moment all the time, and Safari drops what is on its
 * way when the player looks at another app. What could not be had is asked for again after a while, each time a little
 * later, and as soon as the connection or the player is back.
 *
 * No three.js in here, so it can be checked without a browser:
 *   npm run verify:downloads
 */

export interface Patience {
  /** Seconds until it is asked for again, one after the other. After the last one it is given up. */
  waits: readonly number[];
  /** Without any connection it waits until there is one, however long that takes. */
  untilOnline: boolean;
}

/** For things that something simple stands in for meanwhile. */
export const BACKGROUND: Patience = { waits: [1, 3, 8, 20, 45, 90], untilOnline: true };
/** For things the player is waiting for. They want to hear soon when it does not work. */
export const WAITING: Patience = { waits: [0.6, 2], untilOnline: false };

/** Left out on purpose, so there is no point in asking again. */
export class Skipped extends Error {}

/** The first moment after coming back, Safari still loses what is asked for (s). */
const SETTLE = 1;
/** A picture that keeps getting lost may be one too many for a phone's memory. Then the model has to do without. */
const PICTURE_TRIES = 3;

/** Everything that waits for its next try. */
const asleep = new Set<(called: boolean) => void>();

const wakeAll = (): void => void setTimeout(() => [...asleep].forEach((go) => go(true)), SETTLE * 1000);
// The checks have no browser, or only half of one
if (typeof window !== 'undefined') window.addEventListener?.('online', wakeAll);
if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', () => document.hidden || wakeAll());

/** Whether something else may come of it the next time. What the server does not have, it will not have later either. */
function mayWork(error: unknown): boolean {
  if (error instanceof Skipped) return false;
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === undefined || status >= 500 || status === 408 || status === 429;
}

/** Waits, or less long if it is called. Says whether it was. */
function nap(seconds: number, { untilOnline }: Patience, onNap?: (wake: () => void) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const go = (called: boolean): void => {
      clearTimeout(timer);
      asleep.delete(go);
      resolve(called);
    };
    const timer = setTimeout(() => (untilOnline && navigator.onLine === false) || go(false), seconds * 1000);
    asleep.add(go);
    onNap?.(() => go(true));
  });
}

/** Asks until it is had. Fails with the last problem when its patience is at an end. `onNap` is given a way to end a wait early. */
export async function keepAsking<T>(ask: () => Promise<T>, patience = BACKGROUND, onNap?: (wake: () => void) => void): Promise<T> {
  for (let tries = 0; ; ) {
    try {
      return await ask();
    } catch (error) {
      if (tries >= patience.waits.length || !mayWork(error)) throw error;
      // Being called means that things have changed, so it starts counting anew
      tries = (await nap(patience.waits[tries], patience, onNap)) ? 0 : tries + 1;
    }
  }
}

/** Loads a model with everything that belongs to it. */
export async function loadModel(
  loader: Pick<GLTFLoader, 'loadAsync'>,
  url: string,
  patience = BACKGROUND,
  { onProgress, onNap }: { onProgress?: (e: ProgressEvent) => void; onNap?: (wake: () => void) => void } = {}
): Promise<GLTF> {
  let tries = 0;
  let nearly: GLTF | null = null;
  try {
    return await keepAsking(async () => {
      const model = await loader.loadAsync(url, onProgress);
      // three.js lets a model through without a picture that got lost on the way, and it would stay without its colors
      const pictures: unknown[] = await model.parser.getDependencies('texture');
      if (pictures.every(Boolean) || ++tries >= PICTURE_TRIES) return model;
      nearly = model;
      throw new Error(`A picture of ${url} got lost`);
    }, patience, onNap);
  } catch (error) {
    if (nearly) return nearly;
    throw error;
  }
}

/** Loads a picture, or gives null. */
export function loadPicture(url: string, patience = BACKGROUND): Promise<HTMLImageElement | null> {
  const ask = () =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  return keepAsking(ask, patience).catch(() => null);
}
