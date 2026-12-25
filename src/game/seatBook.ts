/**
 * Who sits where in one vehicle. The driver's game keeps the book for the player's own and has the last word,
 * so that two people never end up in one seat. Seat 0 is the driver's. Plain logic, checked by
 * scripts/verify-friends.mjs.
 */
export class SeatBook {
  private readonly places = new Map<number, { who: string; since: number; aboard: boolean; guest: boolean }>();

  constructor(
    /** Seconds that a seat is kept for a friend who has not got in yet. */
    private readonly patience = 6
  ) {}

  /** The seat somebody gets, the front one first, or the one they have already. Null when every seat is taken. */
  public give(who: string, seats: number, now: number): number | null {
    const has = this.seatOf(who);
    if (has !== null) return has;
    for (let seat = 1; seat < seats; seat++) {
      if (this.places.has(seat)) continue;
      this.places.set(seat, { who, since: now, aboard: false, guest: true });
      return seat;
    }
    return null;
  }

  /** Like give(), for people the game itself puts in the car. They stay until leave(). */
  public seat(who: string, seats: number): number | null {
    const seat = this.give(who, seats, 0);
    if (seat !== null) this.places.get(seat)!.guest = false;
    return seat;
  }

  public seatOf(who: string): number | null {
    for (const [seat, place] of this.places) if (place.who === who) return seat;
    return null;
  }

  public leave(who: string): void {
    const seat = this.seatOf(who);
    if (seat !== null) this.places.delete(seat);
  }

  public free(seats: number): number {
    let free = 0;
    for (let seat = 1; seat < seats; seat++) if (!this.places.has(seat)) free++;
    return free;
  }

  /**
   * Brings the book in line with the seats friends say they are in, and returns those who have to get out:
   * whoever has no seat here, for example because the car is smaller now.
   */
  public check(aboard: ReadonlyMap<string, number>, seats: number, now: number): string[] {
    for (const [seat, place] of this.places) {
      if (!place.guest) continue;
      const here = aboard.get(place.who) === seat;
      if (here) place.aboard = true;
      // Got out again, or never got in
      else if (place.aboard || now - place.since > this.patience) this.places.delete(seat);
    }
    const out: string[] = [];
    for (const [who, seat] of aboard) {
      if (seat < seats && this.places.get(seat)?.who === who) continue;
      // In a seat nobody gave them: they were in it before this game was started over
      if (seat > 0 && seat < seats && Number.isInteger(seat) && !this.places.has(seat) && this.seatOf(who) === null) {
        this.places.set(seat, { who, since: now, aboard: true, guest: true });
      } else out.push(who);
    }
    for (const [seat] of this.places) if (seat >= seats) this.places.delete(seat);
    return out;
  }
}
