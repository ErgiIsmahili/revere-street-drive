import type { Boost, Tank } from './boost';

/** The row of marks under the speed, and the Boost button on a phone: both show what is left in the tank, and whether it can be used. */
export class BoostMeter {
  private readonly bar = document.getElementById('boost-bar')!;
  private readonly track = this.bar.parentElement!;
  private readonly button = document.getElementById('touch-boost')!;
  private told = '';

  /** `tell` says something once to whoever tries to boost without a tank. */
  constructor(private readonly tell: (words: string) => void) {}

  /** For what the player drives. */
  public show({ level, empty }: Boost, tank: Tank | null, wanted: boolean): void {
    if (!tank && wanted && this.told !== 'none') {
      this.told = 'none';
      this.tell('Electric cars have no boost. They pull hard enough without it.');
    }
    this.draw(tank ? level : 0, empty, Boolean(tank));
  }

  /** For everything else that uses the marks, from 0 to 1: trains, and games at a court. */
  public fill(part: number): void {
    this.draw(part, false, true);
  }

  private draw(part: number, empty: boolean, has: boolean): void {
    const wide = `${Math.round(part * 100)}%`;
    this.bar.style.width = wide;
    this.button.style.setProperty('--left', wide);
    for (const el of [this.track, this.button]) {
      el.classList.toggle('empty', empty);
      el.classList.toggle('none', !has);
    }
  }
}
