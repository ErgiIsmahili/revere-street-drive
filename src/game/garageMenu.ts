import { type CarController, type CarModelId } from './carController';
import { isPhoneMode } from './phoneMode';
import type { ProfileStore } from './profile';

/** How long the pointer rests on a car before its download starts, so sweeping past costs nothing. */
const REST_MS = 140;

/** Players who asked their browser to save data only download what they pick. */
function savesData(): boolean {
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

/** Garage menu buttons for the car and its paint. Both choices go into the player's save. */
export function mountGarageMenu(
  car: CarController,
  profile: ProfileStore,
  showToast: (msg: string, duration?: number) => void
): { refresh: () => void } {
  const cars = document.querySelectorAll<HTMLButtonElement>('#car-picker .car-card');
  const swatches = document.querySelectorAll<HTMLButtonElement>('#paint-picker .paint-swatch');
  /** A swatch's color, or null for the one that puts each car back in its own color. */
  const hex = (sw: HTMLButtonElement): number | null =>
    sw.dataset.color === 'factory' ? null : parseInt((sw.dataset.color ?? '').replace('#', ''), 16);

  /** Paint the player picked, which goes with them from car to car. Null for each car's own color. */
  let paint: number | null = profile.me.vehicle.paint;

  const refresh = (): void => {
    const id = car.onLoan() ? null : car.getModelId();
    cars.forEach((b) => b.classList.toggle('active', b.dataset.car === id));
    swatches.forEach((sw) => sw.classList.toggle('active', car.canPaint() && hex(sw) === paint));
  };
  /** Police cars keep their livery. */
  const paintFor = (id: CarModelId): number | undefined => (id === 'cruiser' || paint === null ? undefined : paint);

  if (paint !== null && car.getModelId() !== 'cruiser') car.setPaintColor(paint);
  refresh();

  let picks = 0;
  const pick = async (btn: HTMLButtonElement): Promise<void> => {
    const turn = ++picks;
    const id = btn.dataset.car as CarModelId;
    const name = btn.querySelector('.car-name')?.textContent ?? 'your new car';
    cars.forEach((b) => b.classList.remove('loading'));
    btn.style.setProperty('--loaded', '0');
    btn.classList.add('loading');
    const how = await car.pickCar(id, paintFor(id), (part) => btn.style.setProperty('--loaded', part.toFixed(3)));
    if (turn === picks) btn.classList.remove('loading');
    if (how === 'replaced') return;
    refresh();
    if (how === 'failed') {
      showToast(`Could not load the ${name}. Check your connection and try again.`, 2.8);
      return;
    }
    profile.change({ vehicle: { car: id, paint } });
    showToast(id === 'cruiser' ? 'Switched to Revere PD Cruiser — Press H for Siren & Lightbar!' : `Switched to ${name}`, 2.2);
  };

  cars.forEach((btn) => {
    btn.addEventListener('click', () => void pick(btn));
    // Resting on a car is a good sign it will be picked, so its download gets a head start
    if (isPhoneMode() || savesData()) return;
    let rest = 0;
    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') rest = window.setTimeout(() => car.prepareCar(btn.dataset.car as CarModelId), REST_MS);
    });
    btn.addEventListener('pointerleave', () => window.clearTimeout(rest));
  });

  swatches.forEach((sw) =>
    sw.addEventListener('click', () => {
      const color = hex(sw);
      if (Number.isNaN(color)) return;
      if (!car.canPaint()) {
        showToast('This one keeps its own colors. Pick a car in the Garage to paint it.', 2.6);
        return;
      }
      paint = color;
      profile.change({ vehicle: { ...profile.me.vehicle, paint } });
      car.setPaintColor(color ?? car.getFactoryColor());
      refresh();
      showToast(color === null ? 'Back to its own color' : `Resprayed: ${sw.title || sw.dataset.color}`, 1.6);
    })
  );

  return { refresh };
}
