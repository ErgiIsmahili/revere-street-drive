import type { ProfileStore } from '../game/profile';
import type { GameResult } from './matches';
import { PROTOCOL } from './protocol';
import { roomServer } from './server';
import type { FromRoom } from './wire';

/** How a game ended. 'unknown': the room does not know it. 'missing': the room is gone. 'later': it could not be reached. */
export type Answer = GameResult | 'unknown' | 'missing' | 'later';

/** How long a room may take to answer (ms). */
const PATIENCE = 10_000;

/** Looks in at a room the player has left, only to ask its referee how a game ended, and goes again. */
export function askHowItEnded(profile: ProfileStore, code: string, match: string): Promise<Answer> {
  const server = roomServer();
  if (!server) return Promise.resolve('later');
  return new Promise((resolve) => {
    const socket = new WebSocket(`${server}/room/${code}`);
    const say = (msg: object): void => socket.send(JSON.stringify(msg));
    // A page of its own for the room: it knows nothing of what was going on before
    const page = `visit${Math.random().toString(36).slice(2, 12)}`;
    const done = (answer: Answer): void => {
      window.clearTimeout(tooLong);
      resolve(answer);
      if (socket.readyState === WebSocket.OPEN) say({ t: 'bye' });
      socket.close();
    };
    const tooLong = window.setTimeout(() => done('later'), PATIENCE);
    socket.onopen = () => say({ t: 'hi', v: PROTOCOL, key: profile.me.key, card: profile.card(), make: false, page, got: 0 });
    socket.onclose = () => done('later');
    socket.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as FromRoom;
      if (msg.t === 'no') return done(msg.why === 'missing' ? 'missing' : 'later');
      if (msg.t === 'in') return say({ t: 'm', n: 1, m: { part: 'match', type: 'quit', match } });
      // Only the referee's own word counts, which comes without an id
      if (msg.t !== 'm' || msg.id !== undefined || msg.m.part !== 'match' || msg.m.match !== match) return;
      if (msg.m.type === 'unknown') return done('unknown');
      if (msg.m.type !== 'result' || !msg.m.sure) return;
      say({ t: 'm', n: 2, m: { part: 'match', type: 'settled', match } });
      done(msg.m as unknown as GameResult);
    };
  });
}
