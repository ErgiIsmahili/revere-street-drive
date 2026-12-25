import * as THREE from 'three';
import { MONEY } from '../data/money';
import type { GameContext } from './context';
import { dollars } from './dom';
import { hintCard } from './parkCards';
import type { ParkMarks } from './parkMarks';
import type { ParkCourt } from './parkSpots';
import { readChoice, saveChoice } from './savedChoice';

const SHOWN_KEY = 'revere_park_shown';
/** From this close to a spot, on foot, the way to it is shown (m). */
const NEAR = 24;
/** Whoever has seen it for this long and does something else knows by now (s). */
const LONG_ENOUGH = 40;

const looks = new THREE.Vector3();

/** Shows somebody who walks onto a court for the first time where the spot is, with an arrow on the ground. */
export class ParkHint {
  private card: (ReturnType<typeof hintCard> & { of: ParkCourt }) | null = null;
  private shown = 0;
  private knows = readChoice(SHOWN_KEY) !== null;

  constructor(
    private readonly ctx: GameContext,
    private readonly marks: ParkMarks
  ) {}

  /** Call every frame with the closest spot, or null while the player has other things to do. */
  public update(dt: number, near: ParkCourt | null): void {
    if (this.knows) return;
    const { player, tennis, camera } = this.ctx;
    const court = near && (player.activeCourt || tennis.activeCourt || Math.hypot(near.x - player.x, near.z - player.z) < NEAR) ? near : null;
    if (this.card?.of !== court) this.show(court);
    if (!court) return;
    camera.getWorldDirection(looks);
    this.card!.turn(Math.atan2(court.x - player.x, -(court.z - player.z)) - Math.atan2(looks.x, -looks.z));
    this.marks.point(player, court);
    this.shown += dt;
    if (this.shown > LONG_ENOUGH) this.learned();
  }

  /** They have been on a spot, so they never need this again. */
  public learned(): void {
    if (this.knows) return;
    this.knows = true;
    saveChoice(SHOWN_KEY, '1');
    this.show(null);
  }

  private show(court: ParkCourt | null): void {
    this.card?.el.remove();
    this.card = court && { ...hintCard(court.sport, `Step on the light to play. Beat the bot and win ${dollars(MONEY.bot[court.sport])}.`), of: court };
    if (this.card) this.ctx.hud.add('cards', 39, this.card.el);
    else this.marks.point(null);
  }
}
