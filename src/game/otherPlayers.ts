import type { PlayerId } from '../net/protocol';
import type { Feature, GameContext } from './context';
import type { RiggedHumanActor } from './humanCharacter';
import { ownPose } from './ownPose';

/** Draws everyone else in the room, and tells the room what the player is doing. */
export interface OtherPlayers extends Feature {
  /** Where someone is drawn right now, or null while there is nothing to draw. */
  positionOf(id: PlayerId): { x: number; y: number; z: number; heading: number; on: 'car' | 'foot' | 'train' } | null;
  /** Their body while they are on foot, for whoever needs their hands: the ball at the courts. */
  actorOf(id: PlayerId): RiggedHumanActor | null;
  /** Shows a few words over someone's head or car for a moment. Also over the player's own. */
  say(id: PlayerId, text: string): void;
  /** Cars that others are driving, for traffic and the autopilot to stop behind. */
  readonly cars: readonly { x: number; y: number; z: number; heading: number; speed: number }[];
}

export function mountOtherPlayers(ctx: GameContext): OtherPlayers {
  return {
    cars: [],
    positionOf: (id) => {
      const pose = ctx.room.others.get(id)?.pose;
      return !pose || pose.kind === 'passenger' ? null : { x: pose.x, y: pose.y, z: pose.z, heading: pose.heading, on: pose.kind };
    },
    actorOf: () => null,
    say: () => {},
    update: () => ctx.room.move(ownPose(ctx)),
  };
}
