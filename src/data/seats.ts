import type { CarModelId } from '../game/carModels';

/**
 * Where people sit in each vehicle and what their hands and feet reach, measured from the models. In meters, in
 * the vehicle's own space: x to the right, y up from the road, z back from the middle, so the nose is at -z.
 *
 * A model can say most of this itself with empty nodes (see the top of garageCars.ts), and those count for more
 * than the numbers here. A car that is not listed is worked out from its windows, see measureCar.ts.
 */
export type Point = readonly [x: number, y: number, z: number];

/** The inside of a car whose model is only a shell: seats, dashboard, doors and floor are built to fit it. */
export interface Cabin {
  floor: number;
  /** Where the feet end, the edge of the dashboard toward the driver, and the wall behind the last seats. */
  front: number;
  dash: number;
  rear: number;
  /** Where the dashboard meets the windshield, if that is further ahead than the feet. */
  cowl?: number;
  /** Heights of the dashboard's edge and of the bottom of the side windows. */
  dashTop: number;
  sill: number;
  /** How high the doors may be ahead of the dashboard's edge, where the hood is lower than the windows. */
  hood?: number;
  /** Half the width between the doors at the windows, from front to back: [z, x]. */
  sides: readonly (readonly [z: number, x: number])[];
  /** Where the rear window ends, if there is one. */
  rearWindow?: number;
  /** A cover behind the seats, under the rear window: from z to z, and its height at both. */
  shelf?: readonly [from: number, to: number, y: number, yRear: number];
  /** Color of the seats, and with some black in it of the dashboard and the doors. Dark hair needs something light behind it. */
  upholstery: number;
}

export interface CarSeats {
  /** Hip joints, about 10 cm above the cushion: the driver, whoever is next to them, then the back row from left to right. */
  seats: readonly Point[];
  /** How far the backrests lean back, in degrees: in front, and in the back row. */
  lean: readonly [front: number, rear: number];
  /**
   * How high heads may go, from front to back: [z, y]. Mostly just the ceiling. In the sedans it is lower, because
   * the chase camera only sees the front seats up to about 1.17 m through the rear window. Leave it out for an open car.
   */
  roof?: readonly (readonly [z: number, y: number])[];
  /**
   * The middle of the steering wheel, how many degrees its top leans away from the driver, and its size to the
   * middle of the rim. `inModel` is the size it has in the model, if that is too large for a real one.
   */
  wheel: { at: Point; lean: number; radius: number; inModel?: number };
  /** The gas, under the ball of the right foot, as far ahead as there is room. Shorter legs stop before it. */
  gas: Point;
  cabin?: Cabin;
}

/** For two-wheelers without named nodes. Left and right are the same, so only the right one is listed. */
export interface BikeSeats {
  /** Top of the saddle, where one sits, and behind that for a passenger. */
  saddle: Point;
  pillion?: Point;
  grip: Point;
  /** Under the ball of the foot. */
  peg: Point;
  pillionPeg?: Point;
}

const CAMRY: CarSeats = {
  seats: [[-0.37, 0.455, -0.05], [0.37, 0.455, -0.05], [-0.37, 0.5, 0.85], [0, 0.51, 0.85], [0.37, 0.5, 0.85]],
  lean: [22, 25],
  roof: [[0.4, 1.275], [0.8, 1.345], [1.33, 1.32]],
  wheel: { at: [-0.37, 0.82, -0.43], lean: 23, radius: 0.18 },
  gas: [-0.27, 0.32, -0.95],
  cabin: {
    floor: 0.215, front: -1.0, cowl: -1.12, dash: -0.64, rear: 1.3, dashTop: 0.965, sill: 0.955, rearWindow: 1.87, upholstery: 0x9a9ea3,
    sides: [[-1.02, 0.72], [-0.5, 0.735], [0.2, 0.74], [0.9, 0.73], [1.3, 0.68]],
    shelf: [1.29, 1.98, 0.9, 1.03],
  },
};

export const CAR_SEATS: Partial<Record<CarModelId, CarSeats>> = {
  camry: CAMRY,
  cruiser: CAMRY,
  amggt: {
    seats: [[-0.37, 0.375, 0.4], [0.37, 0.375, 0.4]],
    lean: [23, 23],
    roof: [[-0.1, 1.13], [0.05, 1.195], [0.2, 1.235], [0.4, 1.262], [0.6, 1.268], [0.85, 1.24], [1.0, 1.215]],
    wheel: { at: [-0.37, 0.755, 0.005], lean: 21, radius: 0.175 },
    gas: [-0.28, 0.3, -0.52],
    cabin: {
      floor: 0.2, front: -0.62, dash: -0.2, rear: 0.86, dashTop: 0.87, sill: 0.9, rearWindow: 1.74, upholstery: 0x7d8187,
      sides: [[-0.6, 0.74], [0, 0.76], [0.6, 0.76], [0.95, 0.72]],
      shelf: [0.84, 1.66, 0.8, 0.89],
    },
  },
  supra: {
    seats: [[-0.335, 0.36, 0.1], [0.335, 0.36, 0.1]],
    lean: [23, 23],
    roof: [[-0.4, 1.0], [-0.2, 1.1], [0, 1.19], [0.1, 1.21], [0.3, 1.232], [0.45, 1.23], [0.7, 1.205], [0.9, 1.165]],
    wheel: { at: [-0.335, 0.755, -0.295], lean: 21, radius: 0.175 },
    gas: [-0.25, 0.29, -0.82],
    cabin: {
      floor: 0.2, front: -0.92, cowl: -0.8, dash: -0.5, rear: 0.6, dashTop: 0.865, sill: 0.885, hood: 0.8, rearWindow: 1.62, upholstery: 0x7d8187,
      sides: [[-0.9, 0.62], [-0.5, 0.65], [-0.2, 0.695], [0.3, 0.705], [0.7, 0.7]],
      shelf: [0.58, 1.68, 0.8, 0.92],
    },
  },
  mclarenp1: {
    seats: [[-0.32, 0.265, -0.1], [0.32, 0.265, -0.1]],
    lean: [27, 27],
    roof: [[-0.6, 0.965], [-0.33, 1.045], [-0.05, 1.083], [0.25, 1.055], [0.6, 0.995]],
    wheel: { at: [-0.32, 0.625, -0.5], lean: 20, radius: 0.165 },
    gas: [-0.25, 0.22, -1.1],
    cabin: {
      floor: 0.13, front: -1.2, dash: -0.72, rear: 0.46, dashTop: 0.72, sill: 0.725, upholstery: 0x7d8187,
      sides: [[-1.2, 0.62], [-0.6, 0.68], [0.1, 0.68], [0.5, 0.6]],
    },
  },
  porsche911: {
    seats: [[-0.345, 0.375, 0.185], [0.345, 0.375, 0.185]],
    lean: [19, 19],
    roof: [[-0.2, 1.2], [0, 1.205], [0.1, 1.25], [0.25, 1.266], [0.4, 1.258], [0.55, 1.243], [0.9, 1.185]],
    wheel: { at: [-0.342, 0.806, -0.252], lean: 15, radius: 0.166 },
    gas: [-0.26, 0.33, -0.84],
  },
  aventador: {
    // Ahead of the backrests: the steering wheel is far away, and further back nobody would show in the window
    seats: [[-0.465, 0.345, -0.13], [0.465, 0.345, -0.13]],
    lean: [25, 25],
    roof: [[-0.4, 1.09], [-0.2, 1.105], [0.1, 1.118], [0.4, 1.108], [0.7, 1.08]],
    wheel: { at: [-0.4, 0.738, -0.6], lean: 6, radius: 0.18, inModel: 0.208 },
    gas: [-0.36, 0.28, -1.15],
  },
  ferrari458: {
    seats: [[-0.36, 0.4, 0.075], [0.36, 0.4, 0.075]],
    lean: [20, 20],
    wheel: { at: [-0.36, 0.833, -0.305], lean: 19, radius: 0.167 },
    gas: [-0.28, 0.33, -0.95],
  },
  shelbygt500: {
    seats: [[-0.39, 0.445, 0.14], [0.39, 0.445, 0.14]],
    lean: [19, 19],
    roof: [[-0.2, 1.24], [0, 1.27], [0.1, 1.29], [0.3, 1.305], [0.65, 1.265], [0.9, 1.225]],
    wheel: { at: [-0.365, 0.866, -0.236], lean: 18, radius: 0.17 },
    gas: [-0.25, 0.37, -0.8],
  },
  yangwangu9: {
    seats: [[-0.38, 0.34, 0.02], [0.38, 0.34, 0.02]],
    lean: [25, 25],
    roof: [[-0.6, 1.1], [-0.4, 1.17], [-0.2, 1.21], [0, 1.235], [0.2, 1.235], [0.45, 1.21], [0.7, 1.17]],
    wheel: { at: [-0.38, 0.735, -0.4], lean: 20, radius: 0.172 },
    gas: [-0.28, 0.27, -0.95],
    cabin: {
      floor: 0.19, front: -1.05, cowl: -1.12, dash: -0.62, rear: 0.5, dashTop: 0.83, sill: 0.84, hood: 0.8, upholstery: 0x7d8187,
      sides: [[-1.05, 0.7], [-0.6, 0.72], [-0.2, 0.74], [0.2, 0.73], [0.6, 0.66]],
    },
  },
  jaguarftype: {
    seats: [[-0.36, 0.4, 0.28], [0.36, 0.4, 0.28]],
    lean: [23, 23],
    roof: [[-0.1, 1.2], [0, 1.245], [0.2, 1.28], [0.4, 1.29], [0.7, 1.275], [0.9, 1.24]],
    wheel: { at: [-0.36, 0.78, -0.115], lean: 21, radius: 0.175 },
    gas: [-0.27, 0.32, -0.64],
    cabin: {
      floor: 0.22, front: -0.74, cowl: -0.7, dash: -0.32, rear: 0.76, dashTop: 0.885, sill: 0.9, rearWindow: 1.33, upholstery: 0x8a5a35,
      sides: [[-0.74, 0.68], [-0.3, 0.72], [0.1, 0.725], [0.5, 0.72], [0.8, 0.7]],
      shelf: [0.74, 1.34, 0.86, 0.97],
    },
  },
  chevyvan: {
    seats: [[-0.404, 0.985, -0.93], [0.404, 0.985, -0.93], [-0.51, 1.0, 0.05], [0, 1.0, 0.05], [0.51, 1.0, 0.05], [-0.51, 1.0, 1.05], [0, 1.0, 1.05], [0.51, 1.0, 1.05]],
    lean: [19, 19],
    roof: [[-1.4, 1.88], [-1.1, 1.935], [1.8, 1.935]],
    wheel: { at: [-0.42, 1.3, -1.262], lean: 34, radius: 0.165 },
    gas: [-0.3, 0.75, -1.64],
  },
  bmwx5: {
    // The third row is low and short, for children and good friends
    seats: [[-0.4, 0.76, 0.02], [0.4, 0.76, 0.02], [-0.41, 0.77, 0.85], [0, 0.79, 0.85], [0.41, 0.77, 0.85], [-0.3, 0.73, 1.68], [0.3, 0.73, 1.68]],
    lean: [17, 20],
    roof: [[-0.3, 1.53], [0, 1.575], [0.3, 1.6], [0.9, 1.6], [1.2, 1.57], [1.5, 1.535], [1.8, 1.515], [2.0, 1.49]],
    wheel: { at: [-0.398, 1.111, -0.383], lean: 25, radius: 0.175 },
    gas: [-0.3, 0.46, -0.84],
  },
};

export const BIKE_SEATS: Partial<Record<CarModelId, BikeSeats>> = {
  motorcycle: { saddle: [0, 0.825, 0.25], pillion: [0, 0.99, 0.63], grip: [0.279, 0.955, -0.373], peg: [0.245, 0.36, 0.255], pillionPeg: [0.29, 0.535, 0.459] },
  bicycle: { saddle: [0, 0.9, 0.375], grip: [0.333, 1.027, -0.033], peg: [0.138, 0.313, 0.09] },
};
