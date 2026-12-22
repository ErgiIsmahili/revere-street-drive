import { DriveInputs } from './carController';

export interface InputActions {
  onEscape: () => void;
  onToggleOnFoot: () => void;
  onCycleCamera: () => void;
  onCycleTime: () => void;
  onCycleMapLayer: () => void;
  onHorn: () => void;
  onToggleAudio: () => void;
  onResetOrBall: () => void;
  onSpecialAction?: () => void;
  onTouchHorn: () => void;
  onTouchReset: () => void;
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
  public specialHeld = false; // Q: Basketball Crossover / Steal | Tennis Lob
  public stepBackHeld = false; // X: Basketball Step-Back | Tennis Slice/Drop Shot
  public spinMoveHeld = false; // V: Basketball 360 Spin / Rebound | Tennis Diving Lunge
  public pumpFakeHeld = false; // B / G: Basketball Pump Fake / Hands-Up Contest

  constructor(actions: InputActions, isTouchDevice: boolean) {
    const setKey = (code: string, down: boolean) => {
      if (code === 'KeyW' || code === 'ArrowUp') this.drive.forward = down;
      if (code === 'KeyS' || code === 'ArrowDown') this.drive.backward = down;
      if (code === 'KeyA' || code === 'ArrowLeft') this.drive.left = down;
      if (code === 'KeyD' || code === 'ArrowRight') this.drive.right = down;
      if (code === 'Space') this.drive.handbrake = down;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.drive.boost = down;
      if (code === 'KeyQ') this.specialHeld = down;
      if (code === 'KeyX') this.stepBackHeld = down;
      if (code === 'KeyV') this.spinMoveHeld = down;
      if (code === 'KeyB' || code === 'KeyG') this.pumpFakeHeld = down;
    };

    window.addEventListener('keydown', (e) => {
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }
      setKey(e.code, true);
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
        actions.onResetOrBall();
      } else if (e.code === 'KeyQ') {
        actions.onSpecialAction?.();
      }
    });

    window.addEventListener('keyup', (e) => setKey(e.code, false));
    window.addEventListener('blur', () => {
      this.drive.forward = false;
      this.drive.backward = false;
      this.drive.left = false;
      this.drive.right = false;
      this.drive.handbrake = false;
      this.drive.boost = false;
      this.specialHeld = false;
      this.stepBackHeld = false;
      this.spinMoveHeld = false;
      this.pumpFakeHeld = false;
    });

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

    const bindHoldButton = (id: string, key: keyof DriveInputs) => {
      const el = document.getElementById(id)!;
      const activePointers = new Set<number>();
      const sync = () => {
        const held = activePointers.size > 0;
        this.drive[key] = held;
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

    document.getElementById('touch-horn')!.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      actions.onTouchHorn();
    });

    document.getElementById('touch-reset')!.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      actions.onTouchReset();
    });
  }
}
