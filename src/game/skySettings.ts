import { onSeason, pickSeason, pickedSeason, seasonOn, SEASONS, type Season } from './season';

/** Buttons of which one is lit. `now` is read again whenever the function it returns is called. */
function choice(id: string, name: string, now: () => string, pick: (value: string) => void): () => void {
  const buttons = [...document.querySelectorAll<HTMLElement>(`#${id} .chip-btn`)];
  const show = (): void => buttons.forEach((b) => b.classList.toggle('active', b.dataset[name] === now()));
  for (const b of buttons) b.addEventListener('click', () => {
    pick(b.dataset[name]!);
    show();
  });
  show();
  return show;
}

const SEASON_TOAST: Record<Season, string> = {
  spring: '🌱 Spring in Revere',
  summer: '☀️ Summer in Revere',
  fall: '🍂 Fall in Revere',
  winter: '❄️ Winter in Revere',
};

/** The season under Sky in the settings. It changes at once, and only for this player. */
export function mountSeasonChoice(toast: (text: string, seconds?: number) => void): void {
  const show = choice('season-picker', 'season', () => pickedSeason() ?? 'auto', (value) => {
    const to = SEASONS.find((s) => s === value) ?? null;
    pickSeason(to);
    toast(SEASON_TOAST[to ?? seasonOn()], 2);
  });
  onSeason(show);
}
