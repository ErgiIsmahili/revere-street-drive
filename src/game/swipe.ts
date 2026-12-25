/** A swipe this long goes to the next one (pixels). */
const FAR_ENOUGH = 42;

export interface Swipe {
  /** Call every frame: lets go of what was only pushed a little, so that it slides back. */
  update(dt: number): void;
}

/**
 * Lets a finger or the mouse push what is in `el` to one side, and on to the next one. Buttons in it stay buttons.
 * Turn off the browser's own gestures there with `touch-action`.
 */
export function onSwipe(
  el: HTMLElement,
  hear: {
    /** Follow the finger. */
    slide(pixels: number): void;
    /** 1 for the next, -1 for the one before. */
    go(by: number): void;
    /** Whether there is one on that side. */
    has(by: number): boolean;
  }
): Swipe {
  let finger: { id: number; x: number } | null = null;
  let pushed = 0;
  const push = (pixels: number): void => {
    pushed = pixels;
    hear.slide(pixels);
  };
  const side = (pixels: number): number => (pixels < 0 ? 1 : -1);

  el.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('button')) return;
    finger = { id: e.pointerId, x: e.clientX };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger?.id) return;
    const by = e.clientX - finger.x;
    // Pulls back at the ends
    push(hear.has(side(by)) ? by : by * 0.25);
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerId !== finger?.id) return;
    finger = null;
    const by = side(pushed);
    if (Math.abs(pushed) < FAR_ENOUGH || !hear.has(by)) return;
    push(0);
    hear.go(by);
  });
  el.addEventListener('pointercancel', () => (finger = null));

  return {
    update: (dt) => {
      if (!finger && pushed) push(Math.abs(pushed) < 0.5 ? 0 : pushed * Math.exp(-14 * dt));
    },
  };
}
