import { DriveInputs } from './carController';
import { Joystick, pressesOf, type Stick } from './joystick';

export interface InputActions {
  onEscape: () => void;
  onToggleOnFoot: () => void;
  onCycleCamera: () => void;
  onCycleTime: () => void;
  onCycleMapLayer: () => void;
  onHorn: () => void;
  onToggleAudio: () => void;
  onReset: () => void;
  onSpecialAction?: () => void;
  onTouchHorn: () => void;
  onTouchReset: () => void;
}

/** Browser and system shortcuts such as Cmd+R, which are not meant for the game. */
export function isShortcut(e: KeyboardEvent): boolean {
  return e.ctrlKey || e.metaKey || e.altKey;
}

/** Keys pressed in a text field are for that field. */
export function isTyping(e: KeyboardEvent): boolean {
  return e.target instanceof HTMLElement && e.target.matches('input:not([type=checkbox]), textarea, select');
}

/**
 * Unified keyboard + multi-touch input manager for driving, walking, basketball, and tennis.
 */
export class InputManager {
  public readonly drive: DriveInputs = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: false,
    boost: false,
  };
  public passHeld = false; // Z: Pass, or ask for the ball (with teammates)
  public specialHeld = false; // Q: Basketball Cross / Step-Back / Steal | Tennis Slice / Lob
  public jumpBlockHeld = false; // E: On-court Jump / Block / Rebound | Tennis Diving Lunge
  /** When a key for a stroke, a shot or a jump last went down or up (ms, as performance.now()). */
  public changedAt = -Infinity;
  private readonly holds = new Set<string>();
  private joystick: Joystick | null = null;
  /** Lets go of a button on the screen, for each of them. */
  private readonly touches: (() => void)[] = [];
  /** Sprint is held on the screen. */
  private sprints = false;

  /** While anyone holds the controls, nothing the player presses moves the game: a full-screen page is open. */
  public hold(by: string, on: boolean): void {
    if (on) {
      this.holds.add(by);
      this.letGo();
    } else this.holds.delete(by);
  }

  public get held(): boolean {
    return this.holds.size > 0;
  }

  /** Where the joystick on the screen is pushed, or null when it is not. */
  public get stick(): Stick | null {
    return this.joystick?.at ?? null;
  }

  /** Thumbs that are still down no longer count: other controls are on the screen now. */
  public switchControls(): void {
    this.joystick?.letGo();
    for (const letGo of this.touches) letGo();
  }

  private useStick(): void {
    const { stick } = this;
    // One thumb is enough to run straight ahead
    const ahead = { forward: this.sprints, backward: false, left: false, right: false };
    Object.assign(this.drive, stick && !this.held ? pressesOf(stick) : ahead);
  }

  private letGo(): void {
    this.joystick?.letGo();
    this.sprints = false;
    this.drive.forward = false;
    this.drive.backward = false;
    this.drive.left = false;
    this.drive.right = false;
    this.drive.handbrake = false;
    this.drive.boost = false;
    this.specialHeld = this.passHeld = false;
    this.jumpBlockHeld = false;
  }

  constructor(actions: InputActions, isTouchDevice: boolean) {
    const setKey = ({ code, timeStamp }: KeyboardEvent, down: boolean) => {
      const was = code === 'Space' ? this.drive.handbrake : code === 'KeyQ' ? this.specialHeld : code === 'KeyE' ? this.jumpBlockHeld : down;
      if (was !== down) this.changedAt = timeStamp;
      if (code === 'KeyW' || code === 'ArrowUp') this.drive.forward = down;
      if (code === 'KeyS' || code === 'ArrowDown') this.drive.backward = down;
      if (code === 'KeyA' || code === 'ArrowLeft') this.drive.left = down;
      if (code === 'KeyD' || code === 'ArrowRight') this.drive.right = down;
      if (code === 'Space') this.drive.handbrake = down;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.drive.boost = down;
      if (code === 'KeyQ') this.specialHeld = down;
      if (code === 'KeyZ') this.passHeld = down;
      if (code === 'KeyE') this.jumpBlockHeld = down;
    };

    window.addEventListener('keydown', (e) => {
      // Letting go of a key while Cmd is down goes unreported on a Mac, so it would also stay stuck
      if (isShortcut(e) || this.held || isTyping(e)) return;
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }
      setKey(e, true);
      if (e.repeat) return;

      if (e.code === 'Escape') {
        actions.onEscape();
      } else if (e.code === 'KeyE') {
        actions.onToggleOnFoot();
      } else if (e.code === 'KeyC') {
        actions.onCycleCamera();
      } else if (e.code === 'KeyT') {
        actions.onCycleTime();
      } else if (e.code === 'KeyM') {
        actions.onCycleMapLayer();
      } else if (e.code === 'KeyH') {
        actions.onHorn();
      } else if (e.code === 'KeyU') {
        actions.onToggleAudio();
      } else if (e.code === 'KeyR') {
        actions.onReset();
      } else if (e.code === 'KeyQ') {
        actions.onSpecialAction?.();
      }
    });

    window.addEventListener('keyup', (e) => setKey(e, false));
    window.addEventListener('blur', () => this.letGo());

    const touchControls = document.getElementById('touch-controls')!;
    const toggleTouchInput = document.getElementById('toggle-touch') as HTMLInputElement;
    const setTouchVisible = (show: boolean) => {
      touchControls.classList.toggle('hidden', !show);
      toggleTouchInput.checked = show;
    };
    setTouchVisible(isTouchDevice);
    toggleTouchInput.addEventListener('change', () => setTouchVisible(toggleTouchInput.checked));

    // Block accidental iOS Safari pinch/double-tap zoom on the driving HUD
    const blockZoomGesture = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', blockZoomGesture, { passive: false });
    document.addEventListener('gesturechange', blockZoomGesture, { passive: false });
    document.addEventListener('gestureend', blockZoomGesture, { passive: false });

    const area = document.getElementById('stick')!;
    this.joystick = new Joystick(area, area.querySelector('.stick-base')!, area.querySelector('.stick-knob')!, () => this.useStick());

    const bindHoldButton = (id: string, key: keyof DriveInputs) => {
      const el = document.getElementById(id)!;
      const activePointers = new Set<number>();
      const sync = () => {
        const held = activePointers.size > 0 && !this.held;
        this.drive[key] = held;
        if (id === 'touch-sprint') {
          this.sprints = held;
          this.useStick();
        }
        el.classList.toggle('pressed', held);
      };
      const on = (e: PointerEvent) => {
        e.preventDefault();
        activePointers.add(e.pointerId);
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        sync();
      };
      const off = (e: PointerEvent) => {
        e.preventDefault();
        activePointers.delete(e.pointerId);
        sync();
      };
      this.touches.push(() => {
        if (activePointers.size === 0) return;
        activePointers.clear();
        sync();
      });
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('lostpointercapture', off);
    };

    bindHoldButton('touch-left', 'left');
    bindHoldButton('touch-right', 'right');
    bindHoldButton('touch-gas', 'forward');
    bindHoldButton('touch-brake', 'backward');
    bindHoldButton('touch-drift', 'handbrake');
    bindHoldButton('touch-boost', 'boost');
    bindHoldButton('touch-jump', 'handbrake');
    bindHoldButton('touch-sprint', 'boost');

    document.getElementById('touch-horn')!.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!this.held) actions.onTouchHorn();
    });

    for (const id of ['touch-reset', 'touch-car']) {
      document.getElementById(id)!.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!this.held) actions.onTouchReset();
      });
    }
  }
}
