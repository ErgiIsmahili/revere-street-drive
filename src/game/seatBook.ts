/**
 * Who of the friends sits where in the player's own vehicle. The driver's game keeps this book and has the last
 * word, so that two people never end up in one seat. Seat 0 is the driver's. Plain logic, checked by
 * scripts/verify-friends.mjs.
 *
 * `others` are the seats of people who are not friends: passengers of Midnight Ride, who are already in the car or
 * on the way to it. Midnight Ride in turn keeps clear of `taken`.
 */
export class SeatBook {
  private readonly places = new Map<number, { who: string; since: number; aboard: boolean }>();

  constructor(
    /** Seconds that a seat is kept for a friend who has not got in yet. */
    private readonly patience = 6
  ) {}

  /** The seat a friend gets, the front one first, or the one they have already. Null when every seat is taken. */
  public give(who: string, seats: number, now: number, others: readonly number[] = []): number | null {
    const has = this.seatOf(who);
    if (has !== null) return has;
    for (let seat = 1; seat < seats; seat++) {
      if (this.places.has(seat) || others.includes(seat)) continue;
      this.places.set(seat, { who, since: now, aboard: false });
      return seat;
    }
    return null;
  }

  public seatOf(who: string): number | null {
    for (const [seat, place] of this.places) if (place.who === who) return seat;
    return null;
  }

  public leave(who: string): void {
    const seat = this.seatOf(who);
    if (seat !== null) this.places.delete(seat);
  }

  /** Seats that friends sit in, or are about to. */
  public get taken(): Iterable<number> {
    return this.places.keys();
  }

  public free(seats: number, others: readonly number[] = []): number {
    let free = 0;
    for (let seat = 1; seat < seats; seat++) if (!this.places.has(seat) && !others.includes(seat)) free++;
    return free;
  }

  /**
   * Brings the book in line with the seats friends say they are in, and returns those who have to get out:
   * whoever has no seat here, for example because the car is smaller now.
   */
  public check(aboard: ReadonlyMap<string, number>, seats: number, now: number, others: readonly number[] = []): string[] {
    for (const [seat, place] of this.places) {
      if (aboard.get(place.who) === seat) place.aboard = true;
      // Got out again, or never got in
      else if (place.aboard || now - place.since > this.patience) this.places.delete(seat);
    }
    const out: string[] = [];
    for (const [who, seat] of aboard) {
      if (seat < seats && this.places.get(seat)?.who === who) continue;
      // In a seat nobody gave them: they were in it before this game was started over
      const fits = Number.isInteger(seat) && seat > 0 && seat < seats && !others.includes(seat);
      if (fits && !this.places.has(seat) && this.seatOf(who) === null) this.places.set(seat, { who, since: now, aboard: true });
      else out.push(who);
    }
    for (const seat of this.places.keys()) if (seat >= seats) this.places.delete(seat);
    return out;
  }
}
