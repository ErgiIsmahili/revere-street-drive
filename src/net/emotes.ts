import { EMOTES, type PlayerId } from './protocol';
import type { RoomPartMaker } from './referee';

/** Three quick ones, and then one every so many seconds. */
const BURST = 3;
const EVERY = 2.5;

/** How many emotes somebody may still say. The game keeps to it, and the room makes sure. */
export class EmotePace {
  private left = BURST;
  private countedAt = 0;

  constructor(private readonly every = EVERY) {}

  /** Uses one up, or says false when there is none left. `now` is in seconds. */
  public take(now: number): boolean {
    this.left = Math.min(BURST, this.left + Math.max(0, now - this.countedAt) / this.every);
    this.countedAt = now;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
}

/** Passes quick words on to everyone, and stops anyone from drowning the others in them. */
export const emoteRelay: RoomPartMaker = (room) => {
  const paces = new Map<PlayerId, EmotePace>();
  return {
    part: 'emote',
    left: (id) => void paces.delete(id),
    hear: (from, { type, id }) => {
      if (type !== 'say' || !EMOTES.some((e) => e.id === id)) return;
      // A little more generous than the game itself: a slow line can deliver two of them close together
      const pace = paces.get(from) ?? new EmotePace(EVERY * 0.6);
      paces.set(from, pace);
      if (pace.take(room.now())) room.sendAll({ part: 'emote', type: 'say', id, by: from }, from);
    },
  };
};
