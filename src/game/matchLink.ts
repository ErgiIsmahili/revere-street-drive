import type { PlayerId } from '../net/protocol';
import type { GameContext } from './context';
import type { MatchEvent, MatchLink } from './sportMatch';

/** Connects the sports engines of two players for the match `id`. */
export function linkMatch(ctx: GameContext, id: string, opponent: PlayerId): MatchLink {
  const where = { x: 0, y: 0, z: 0, heading: 0, jump: 0, speed: 0 };
  return {
    send: (event) => ctx.room.send({ part: 'match', type: 'play', match: id, at: ctx.clock(), event }, opponent),
    on: (hear) =>
      ctx.room.on('match', (msg, from) => {
        const event = msg.event as MatchEvent | undefined;
        if (from !== opponent || msg.type !== 'play' || msg.match !== id || typeof event?.type !== 'string') return;
        const age = typeof msg.at === 'number' ? ctx.clock() - msg.at : 0;
        hear(event, Math.min(2, Math.max(0, age)));
      }),
    opponent: () => {
      const pose = ctx.room.others.get(opponent)?.pose;
      if (pose?.kind !== 'foot') return null;
      const { x, y, z, heading, jump, speed } = pose;
      return Object.assign(where, { x, y, z, heading, jump, speed });
    },
    behind: () => ctx.room.others.get(opponent)?.behind ?? 0,
    opponentActor: () => ctx.others.actorOf(opponent),
  };
}
