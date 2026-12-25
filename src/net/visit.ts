import type { ProfileStore } from '../game/profile';
import type { GameResult } from './matches';
import { PROTOCOL } from './protocol';
import { roomServer } from './server';
import type { FromRoom, ToRoom } from './wire';

/** How long a room may take to answer (ms). */
const ANSWER = 10_000;

/**
 * Looks in at a room the player has left, only to ask its referee how a game ended, and goes again. 'unknown'
 * when nobody there remembers it, 'later' when the room could not be reached.
 */
export function askHowItEnded(profile: ProfileStore, code: string, match: string): Promise<GameResult | 'unknown' | 'later'> {
  const server = roomServer();
  if (!server) return Promise.resolve('later');
  return new Promise((resolve) => {
    const socket = new WebSocket(`${server}/room/${code}`);
    const say = (msg: ToRoom): void => socket.send(JSON.stringify(msg));
    const done = (answer: GameResult | 'unknown' | 'later'): void => {
      window.clearTimeout(tooLong);
      resolve(answer);
      if (socket.readyState === WebSocket.OPEN) say({ t: 'bye' });
      socket.close();
    };
    const tooLong = window.setTimeout(() => done('later'), ANSWER);
    socket.onopen = () => say({ t: 'hi', v: PROTOCOL, key: profile.me.key, card: profile.card(), make: false });
    socket.onclose = () => done('later');
    socket.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as FromRoom;
      if (msg.t === 'no') return done(msg.why === 'missing' ? 'unknown' : 'later');
      if (msg.t === 'in') return say({ t: 'm', m: { part: 'match', type: 'quit', match } });
      // Only the referee's own word counts, which comes without an id
      if (msg.t !== 'm' || msg.id !== undefined || msg.m.part !== 'match' || msg.m.match !== match) return;
      if (msg.m.type === 'unknown') return done('unknown');
      if (msg.m.type !== 'result') return;
      say({ t: 'm', m: { part: 'match', type: 'settled', match } });
      done(msg.m as unknown as GameResult);
    };
  });
}
