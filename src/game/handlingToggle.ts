import type { HandlingMode } from './easyDriving';
import { isShortcut, isTyping } from './inputManager';
import { readChoice, saveChoice } from './savedChoice';

const STORAGE_KEY = 'revere_handling';
const LABELS: Record<HandlingMode, string> = {
  easy: 'Easy Cruise: tap to change lanes, hold to turn',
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
    saveChoice(STORAGE_KEY, mode);
  };

  apply(readChoice(STORAGE_KEY) === 'classic' ? 'classic' : 'easy', false);

  buttons.forEach((b) => b.addEventListener('click', () => apply(b.dataset.handling === 'classic' ? 'classic' : 'easy', true)));
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyG' || e.repeat || isShortcut(e) || isTyping(e)) return;
    apply(car.handling === 'easy' ? 'classic' : 'easy', true);
  });
}
