import type { Feature, GameContext } from './context';
import { mountGarage } from './garageMenu';
import { Purse } from './purse';
import { mountSettings } from './settingsPage';

export interface Shop extends Feature {
  /** Draws the Garage in place of the city while it is open, and says whether it did. */
  draw(): boolean;
}

/** The Garage as a shop, and the player's money on screen. */
export function mountShop(ctx: GameContext): Shop {
  const garage = mountGarage(ctx, mountSettings(ctx), (news) => pill.el.classList.toggle('news', news));
  const pill = new Purse(ctx.profile, garage.open);
  pill.el.id = 'cash';
  ctx.hud.add('side', 10, pill.el);
  return {
    update: (dt) => {
      // Off the screen during a game at a court. What was won there counts up afterwards
      if (!document.body.classList.contains('on-court')) pill.update(dt);
      garage.update(dt);
    },
    draw: garage.draw,
  };
}
