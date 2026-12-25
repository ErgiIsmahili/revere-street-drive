/** Where a joystick is pushed: to the right and ahead, together never further than 1. */
export interface Stick {
  x: number;
  y: number;
}

/** The four directions, as arrow keys say them. */
export interface Presses {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
}

/** What a joystick means for whoever drives. */
export interface StickDrive extends Presses {
  /** How far the wheel is held over, and how far the gas is down, 0 to 1. */
  wheel?: number;
  gas?: number;
}

/** Closer to the middle than this is a thumb that only rests there. */
const REST = 0.16;
/** Sideways: from here on it steers, until it is back in here. Straight ahead the street is followed. */
const STEERS = { from: 0.34, until: 0.27, full: 0.82 };
/** Down: from here on it brakes and reverses. A thumb that means "sideways" is often a little below the middle. */
const BRAKES = -0.52;
const COASTS = -0.36;
/** A direction counts as pressed up to 67.5 degrees away from it, so that there are eight, as on a keyboard. */
const EIGHTH = 0.383;

const NOTHING: StickDrive = { forward: false, backward: false, left: false, right: false, wheel: undefined, gas: undefined };
const clamp = (v: number, from: number, to: number): number => Math.max(from, Math.min(to, v));

/** Up is gas, down is brake and reverse, sideways steers with some gas. `steering`: it already did a moment ago. */
export function drivesWith(stick: Stick | null, steering = false): StickDrive {
  const push = stick ? Math.hypot(stick.x, stick.y) : 0;
  if (!stick || push === 0) return NOTHING;
  const [x, y] = [stick.x / push, stick.y / push];
  const over = Math.abs(stick.x);
  const steers = over > (steering ? STEERS.until : STEERS.from);
  const forward = y > COASTS;
  return {
    forward,
    backward: y < BRAKES,
    left: steers && x < 0,
    right: steers && x > 0,
    wheel: steers ? clamp(0.3 + (0.7 * (over - STEERS.until)) / (STEERS.full - STEERS.until), 0.3, 1) : undefined,
    gas: forward ? clamp(push / 0.8, 0.25, 1) * clamp(0.8 + y * 0.6, 0.6, 1) : undefined,
  };
}

/** The same as pressing arrow keys, for everything on foot that asks about one direction. */
export function pressesOf({ x, y }: Stick): Presses {
  const push = Math.hypot(x, y) || 1;
  return { forward: y / push > EIGHTH, backward: y / push < -EIGHTH, left: x / push < -EIGHTH, right: x / push > EIGHTH };
}

/** A joystick pushed this far already runs at full speed. */
export const FULL_PUSH = 0.8;

/** Which way somebody on foot is told to go, on a court seen from behind. */
export function headingFor({ stick, forward, backward, left, right }: Presses & { stick?: Stick | null }): { ahead: number; right: number } {
  return stick ? { ahead: stick.y, right: stick.x } : { ahead: (forward ? 1 : 0) - (backward ? 1 : 0), right: (right ? 1 : 0) - (left ? 1 : 0) };
}

/**
 * A joystick on the screen, for one thumb. It waits in the corner. A thumb that lands next to it has it right there,
 * and one that slides too far takes it along, so nobody has to look where it is.
 */
export class Joystick {
  /** Null while nobody pushes it. */
  public at: Stick | null = null;
  private finger: number | null = null;
  /** The middle of it, from the corner of the area for the thumb (px). */
  private middle = { x: 0, y: 0 };
  private corner = { x: 0, y: 0 };
  /** How far the knob goes (px). */
  private travel = 40;

  /** `area` is where a thumb may land. In it are the `base` and, in that, the `knob`. */
  constructor(
    private readonly area: HTMLElement,
    private readonly base: HTMLElement,
    private readonly knob: HTMLElement,
    private readonly changed: () => void
  ) {
    area.addEventListener('pointerdown', (e) => this.touch(e));
    area.addEventListener('pointermove', (e) => e.pointerId === this.finger && this.push(e));
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) area.addEventListener(end, (e) => e.pointerId === this.finger && this.letGo());
  }

  public letGo(): void {
    if (this.finger === null) return;
    this.finger = null;
    this.at = null;
    this.area.classList.remove('pressed');
    this.base.style.translate = this.knob.style.translate = '';
    this.changed();
  }

  private touch(e: PointerEvent): void {
    e.preventDefault();
    if (this.finger !== null) return;
    const [area, base] = [this.area.getBoundingClientRect(), this.base.getBoundingClientRect()];
    this.finger = e.pointerId;
    // Not every browser can keep a touch that slides out
    try {
      this.area.setPointerCapture(e.pointerId);
    } catch {}
    const half = base.width / 2;
    this.travel = half * 0.66;
    this.corner = { x: base.left + half, y: base.top + half };
    this.middle = { x: 0, y: 0 };
    const [x, y] = [e.clientX - this.corner.x, e.clientY - this.corner.y];
    if (Math.hypot(x, y) > half) {
      // Stays on the screen as a whole
      this.middle = { x: Math.max(area.left + half - this.corner.x, x), y: Math.min(area.bottom - half - this.corner.y, y) };
    }
    this.area.classList.add('pressed');
    this.push(e);
  }

  private push(e: PointerEvent): void {
    const { middle, corner, travel } = this;
    let [dx, dy] = [e.clientX - corner.x - middle.x, e.clientY - corner.y - middle.y];
    const far = Math.hypot(dx, dy);
    const most = travel * 1.7;
    if (far > most) {
      const along = 1 - most / far;
      middle.x += dx * along;
      middle.y += dy * along;
      [dx, dy] = [dx * (1 - along), dy * (1 - along)];
    }
    const push = Math.min(1, far / travel);
    const scale = far > 0 ? push / Math.min(far, most) : 0;
    const [x, y] = [dx * scale, dy * scale];
    this.base.style.translate = `${middle.x.toFixed(1)}px ${middle.y.toFixed(1)}px`;
    this.knob.style.translate = `${(x * travel).toFixed(1)}px ${(y * travel).toFixed(1)}px`;
    const meant = push > REST ? (push - REST) / (1 - REST) / push : 0;
    this.at = meant > 0 ? { x: x * meant, y: -y * meant } : null;
    this.changed();
  }
}
