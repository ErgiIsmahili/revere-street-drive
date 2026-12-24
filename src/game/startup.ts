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

let release: () => void = () => {};

/** Settles once the game is playable. */
export const gameStarted: Promise<void> = new Promise((resolve) => {
  release = resolve;
});

export function markGameStarted(): void {
  release();
}
