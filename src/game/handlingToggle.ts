import type { HandlingMode } from './easyDriving';

const STORAGE_KEY = 'revere_handling';
const LABELS: Record<HandlingMode, string> = {
  easy: 'Easy Cruise: tap to change lanes, hold to take the next street',
  classic: 'Original handling',
};

/** Garage menu buttons and the G key for switching driving feel. The choice is remembered on this device. */
export function mountHandlingToggle(
  car: { handling: HandlingMode; setHandling(mode: HandlingMode): void },
  showToast: (msg: string, duration?: number) => void
): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('#handling-picker .chip-btn');
  const apply = (mode: HandlingMode, announce: boolean) => {
    car.setHandling(mode);
    buttons.forEach((b) => b.classList.toggle('active', b.dataset.handling === mode));
    if (!announce) return;
    showToast(LABELS[mode], 2.6);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Private browsing: the switch still works, it just is not remembered
    }
  };

  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  apply(saved === 'classic' ? 'classic' : 'easy', false);

  buttons.forEach((b) => b.addEventListener('click', () => apply(b.dataset.handling === 'classic' ? 'classic' : 'easy', true)));
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyG' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    apply(car.handling === 'easy' ? 'classic' : 'easy', true);
  });
}
