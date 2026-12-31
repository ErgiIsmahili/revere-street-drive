import type { Tank } from '../game/boost';
import type { CarModelId } from '../game/carModels';

/** What a vehicle can do, about as magazines measured the real one. src/game/drive.ts turns it into how it drives here. */
export interface Figures {
  /** Its top speed (mph), and how long it takes from 0 to 60 mph (s). */
  top: number;
  sixty: number;
  hp: number;
  lbs: number;
  /** How hard it can go around a bend, on a skidpad (g), and how far it takes to stop from 60 mph (ft). */
  side: number;
  stop: number;
  /** The wheels that pull. */
  drive: 'front' | 'rear' | 'all';
  /** How far its nose follows the wheel in town (rad/s), and how soon a slide is over (1/s). By feel. */
  turn: number;
  hold: number;
  /** How much more it holds at 150 mph, because the air presses it onto the road (g). Only what has wings for it. */
  press?: number;
  /** Its boost: how long it lasts, and how long it takes to come back (s). None in an electric car. Made up, to suit each. */
  boost: Tank | null;
}

/** Everything with an engine or a motor. The top speeds are where the makers stop them, or where they run out of power. */
export const FIGURES: Readonly<Record<Exclude<CarModelId, 'bicycle'>, Figures>> = {
  camry: { top: 135, sixty: 7, hp: 232, lbs: 3774, side: 0.85, stop: 118, drive: 'front', turn: 2.28, hold: 8.8, boost: { lasts: 2.5, refills: 18 } },
  // Who thinks of a bottle of nitrous thinks of one of these
  supra: { top: 155, sixty: 4.9, hp: 320, lbs: 3450, side: 0.95, stop: 118, drive: 'rear', turn: 2.4, hold: 9.2, boost: { lasts: 5, refills: 20 } },
  // A little faster than the real one, as it always was here
  motorcycle: { top: 171, sixty: 3.2, hp: 113, lbs: 463, side: 1.1, stop: 125, drive: 'rear', turn: 2.95, hold: 10.6, boost: { lasts: 2, refills: 12 } },
  chevyvan: { top: 100, sixty: 11, hp: 190, lbs: 4700, side: 0.68, stop: 155, drive: 'rear', turn: 1.9, hold: 7.6, boost: { lasts: 4, refills: 26 } },
  cruiser: { top: 164, sixty: 5.4, hp: 370, lbs: 4350, side: 0.84, stop: 122, drive: 'rear', turn: 2.42, hold: 9.2, boost: { lasts: 4, refills: 18 } },
  bmwx5: { top: 138, sixty: 4.8, hp: 375, lbs: 4950, side: 0.86, stop: 115, drive: 'all', turn: 2.12, hold: 8.3, boost: { lasts: 3, refills: 18 } },
  shelbygt500: { top: 180, sixty: 3.4, hp: 760, lbs: 4171, side: 1.04, stop: 104, drive: 'rear', turn: 2.4, hold: 8.7, boost: { lasts: 4, refills: 20 } },
  jaguarftype: { top: 186, sixty: 3.5, hp: 575, lbs: 3950, side: 0.97, stop: 108, drive: 'all', turn: 2.46, hold: 9.7, boost: { lasts: 3.5, refills: 17 } },
  porsche911: { top: 205, sixty: 2.9, hp: 530, lbs: 3500, side: 1.02, stop: 100, drive: 'all', turn: 2.55, hold: 9.8, press: 0.08, boost: { lasts: 3.5, refills: 16 } },
  amggt: { top: 193, sixty: 3.4, hp: 503, lbs: 3680, side: 1.01, stop: 103, drive: 'rear', turn: 2.48, hold: 9.4, boost: { lasts: 3.5, refills: 18 } },
  ferrari458: { top: 198, sixty: 3, hp: 562, lbs: 3450, side: 1.04, stop: 102, drive: 'rear', turn: 2.55, hold: 9.6, press: 0.05, boost: { lasts: 3, refills: 14 } },
  aventador: { top: 217, sixty: 2.9, hp: 691, lbs: 4085, side: 1.01, stop: 106, drive: 'all', turn: 2.5, hold: 9.8, press: 0.05, boost: { lasts: 3.5, refills: 16 } },
  // A car for the race track, on slicks. 660 kg of downforce at 150 mph, and a hybrid, which charges its own boost
  mclarenp1: { top: 217, sixty: 2.6, hp: 986, lbs: 3200, side: 1.35, stop: 92, drive: 'rear', turn: 2.58, hold: 10, press: 0.45, boost: { lasts: 3, refills: 10 } },
  // Nobody has published how it grips and stops, so that is a guess from its tires and its weight
  yangwangu9: { top: 192, sixty: 2.3, hp: 1287, lbs: 5456, side: 1, stop: 110, drive: 'all', turn: 2.44, hold: 9.7, boost: null },
};
