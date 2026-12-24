/**
 * Keeps startup responsive: lets the loading bar repaint between build stages, and holds back
 * models nobody needs until the first frame of the game is on screen.
 */

/** Lets the browser draw once. Hidden tabs never draw, so a timer makes sure loading still finishes there. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const go = (): void => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 60);
  });
}

/** How long the page may be kept busy in one go, in milliseconds. */
const SLICE = 40;
let since = performance.now();
const turns: (() => void)[] = [];
const bell = new MessageChannel();
bell.port1.onmessage = () => {
  since = performance.now();
  turns.shift()?.();
};

/**
 * Call often from long loops while the city is being built. Every so often it lets the browser do its own
 * work, such as playing the loading film. Costs next to nothing in between, and does not wait for a frame.
 */
export function breathe(): Promise<void> | void {
  if (performance.now() - since < SLICE) return;
  return new Promise((resolve) => {
    turns.push(resolve);
    bell.port2.postMessage(0);
  });
}

let release: () => void = () => {};

/** Settles once the game is playable. */
export const gameStarted: Promise<void> = new Promise((resolve) => {
  release = resolve;
});

export function markGameStarted(): void {
  release();
}
