import type { CarController, CarModelId } from './carController';
import { CAR_BODIES } from './carModels';
import { readChoice, saveChoice } from './savedChoice';

const CAR_KEY = 'revere_car';
const PAINT_KEY = 'revere_paint';

/** Garage menu buttons for the car and its paint. Both choices are remembered on this device. */
export function mountGarageMenu(
  car: CarController,
  showToast: (msg: string, duration?: number) => void
): { refresh: () => void } {
  const cars = document.querySelectorAll<HTMLButtonElement>('#car-picker .chip-btn');
  const swatches = document.querySelectorAll<HTMLButtonElement>('#paint-picker .paint-swatch');
  const hex = (sw: HTMLButtonElement): number => parseInt((sw.dataset.color ?? '').replace('#', ''), 16);

  /** Paint the player picked, which goes with them from car to car. Null for each car's own color. */
  const saved = Number(readChoice(PAINT_KEY) ?? Number.NaN);
  let paint: number | null = [...swatches].some((sw) => hex(sw) === saved) ? saved : null;

  const refresh = (): void => {
    const id = car.onLoan() ? null : car.getModelId();
    cars.forEach((b) => b.classList.toggle('active', b.dataset.car === id));
    const color = car.canPaint() ? car.getPaintColor() : null;
    swatches.forEach((sw) => sw.classList.toggle('active', hex(sw) === color));
  };

  const drive = (id: CarModelId): void => {
    car.setCarModel(id, id === 'cruiser' || paint === null ? undefined : paint); // police cars keep their livery
    refresh();
  };

  const last = readChoice(CAR_KEY);
  if (last && Object.hasOwn(CAR_BODIES, last) && last !== car.getModelId()) drive(last as CarModelId);
  else if (paint !== null) car.setPaintColor(paint);
  refresh();

  cars.forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.dataset.car as CarModelId;
      drive(id);
      saveChoice(CAR_KEY, id);
      showToast(
        id === 'cruiser'
          ? 'Switched to Revere PD Cruiser — Press H for Siren & Lightbar!'
          : `Switched to ${btn.textContent}`,
        2.2
      );
    })
  );

  swatches.forEach((sw) =>
    sw.addEventListener('click', () => {
      const color = hex(sw);
      if (!Number.isFinite(color)) return;
      if (!car.canPaint()) {
        showToast('This one keeps its own colors. Pick a car in the Garage to paint it.', 2.6);
        return;
      }
      paint = color;
      saveChoice(PAINT_KEY, String(color));
      car.setPaintColor(color);
      refresh();
      showToast(`Resprayed: ${sw.title || sw.dataset.color}`, 1.6);
    })
  );

  return { refresh };
}
