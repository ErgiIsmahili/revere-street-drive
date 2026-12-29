import type { CarModelId } from '../game/carModels';

export type VehicleKind = 'bicycle' | 'motorcycle' | 'car' | 'suv' | 'van' | 'limo' | 'supercar';

/** One thing the Garage sells. */
export interface VehicleInfo {
  id: CarModelId;
  name: string;
  kind: VehicleKind;
  /** In-game dollars. 0 for what everybody starts with, and for what cannot be bought. */
  price: number;
  /** Not for sale: who has to be beaten for it, see kings.ts. */
  from?: string;
  /** People it carries, the driver included. */
  seats: number;
  /** What a Midnight Ride in it pays, against a plain sedan. Bigger and fancier cars earn more. */
  fare: number;
  /** A few words under the name. */
  note: string;
}

/**
 * Everything the player can own, in the order the Garage shows it. The prices are worked out from about
 * $150 a minute of Midnight Rides in the Camry: a first new vehicle within half an hour, a supercar within
 * a few hours.
 */
export const VEHICLES: readonly VehicleInfo[] = [
  { id: 'camry', name: 'Toyota Camry', kind: 'car', price: 0, seats: 5, fare: 1, note: 'Your first car' },
  { id: 'bicycle', name: 'Bicycle', kind: 'bicycle', price: 0, seats: 1, fare: 0, note: 'For the beach path' },
  { id: 'yangwangu9', name: 'BYD Yangwang U9', kind: 'supercar', price: 0, from: 'Michael', seats: 2, fare: 1, note: 'Michael’s, all electric' },
  { id: 'supra', name: 'Toyota Supra', kind: 'supercar', price: 0, from: 'Sock', seats: 2, fare: 1, note: 'Sock’s old car' },
  { id: 'motorcycle', name: 'Ducati SuperSport', kind: 'motorcycle', price: 4500, seats: 2, fare: 0.9, note: 'Quick, and room for one more' },
  { id: 'chevyvan', name: 'Chevy van', kind: 'van', price: 15000, seats: 8, fare: 1.3, note: 'Room for the whole team' },
  { id: 'cruiser', name: 'Police cruiser', kind: 'car', price: 16000, seats: 5, fare: 1.1, note: 'Siren included' },
  { id: 'bmwx5', name: 'BMW X5', kind: 'suv', price: 25000, seats: 7, fare: 1.45, note: 'Seven seats, third row in back' },
  { id: 'shelbygt500', name: 'Ford Mustang Shelby GT500', kind: 'supercar', price: 28000, seats: 2, fare: 1.45, note: '760 hp, rear-wheel drive' },
  { id: 'jaguarftype', name: 'Jaguar F-Type', kind: 'supercar', price: 32000, seats: 2, fare: 1.5, note: 'R convertible' },
  { id: 'porsche911', name: 'Porsche 911', kind: 'supercar', price: 35000, seats: 2, fare: 1.5, note: 'Turbo S GT' },
  { id: 'amggt', name: 'Mercedes-AMG GT S', kind: 'supercar', price: 38000, seats: 2, fare: 1.5, note: 'Long nose, loud V8' },
  { id: 'ferrari458', name: 'Ferrari 458', kind: 'supercar', price: 55000, seats: 2, fare: 1.6, note: 'Italia' },
  { id: 'aventador', name: 'Lamborghini Aventador', kind: 'supercar', price: 70000, seats: 2, fare: 1.7, note: 'V12' },
  { id: 'mclarenp1', name: 'McLaren P1 GTR', kind: 'supercar', price: 85000, seats: 2, fare: 1.8, note: 'The fastest here' },
];

const BY_ID = new Map<string, VehicleInfo>(VEHICLES.map((v) => [v.id, v]));

export const vehicleInfo = (id: string): VehicleInfo | undefined => BY_ID.get(id);

/** What everybody owns from the start, the first car first. */
export const STARTERS: readonly CarModelId[] = VEHICLES.filter((v) => v.price === 0 && !v.from).map((v) => v.id);
