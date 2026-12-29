import '../styles/settings.css';
import type { GameContext } from './context';
import type { PhoneApp } from './phone';

const SLIDERS = 'M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h11M19 17h1M17 15v4';

/** Driving feel, sound and graphics, and the way to the Weather app, as an app on the phone. The controls are in index.html, where main.ts finds them by id. */
export function mountSettings({ phone }: GameContext): PhoneApp {
  const app = phone.add({ id: 'settings', name: 'Settings', icon: SLIDERS, color: 'linear-gradient(160deg, #7d8894, #4a545f)', order: 70 });
  const controls = document.getElementById('settings')!;
  controls.classList.remove('hidden');
  app.page.append(controls);
  return app;
}
