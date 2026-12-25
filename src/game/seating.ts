import type { LookChoice } from '../net/protocol';
import { cleanLook } from './looks';
import { type Ride, type Rider, type RiderMotion, seatRider } from './riders';

/** The people in one vehicle: friends in the player's, or anyone in a friend's. */
export class Seating {
  private readonly places = new Map<number, { look: string; rider: Rider }>();
  private body: unknown = null;

  /** Puts exactly these people in it, by seat. */
  public seat(ride: Ride, people: ReadonlyMap<number, LookChoice>): void {
    if (this.body !== ride.body) this.move(ride);
    for (const [seat, { look, rider }] of this.places) {
      if (people.has(seat) && JSON.stringify(people.get(seat)) === look) continue;
      rider.leave();
      this.places.delete(seat);
    }
    for (const [seat, look] of people) {
      if (!this.places.has(seat)) this.places.set(seat, { look: JSON.stringify(look), rider: seatRider(ride, seat, cleanLook(look)) });
    }
  }

  /** The same people, with another model around them. */
  public move(ride: Ride): void {
    this.body = ride.body;
    for (const [seat, place] of this.places) {
      place.rider.leave();
      place.rider = seatRider(ride, seat, cleanLook(JSON.parse(place.look)));
    }
  }

  public get size(): number {
    return this.places.size;
  }

  public update(dt: number, motion: RiderMotion): void {
    for (const { rider } of this.places.values()) rider.update(dt, motion);
  }

  public clear(): void {
    for (const { rider } of this.places.values()) rider.leave();
    this.places.clear();
  }
}
