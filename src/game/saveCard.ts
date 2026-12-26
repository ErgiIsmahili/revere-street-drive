import '../styles/intro.css';
import { dollars, h } from './dom';
import { portraitOf } from './looks';
import type { Profile } from './profile';

/** "$4,210, 3 vehicles" */
export function belongings({ cash, owned }: Pick<Profile, 'cash' | 'owned'>): string {
  return `${dollars(cash)}, ${owned.length} vehicle${owned.length === 1 ? '' : 's'}`;
}

/** Who a save belongs to, and what is in it. */
export const who = (title: string, save: Readonly<Profile>): HTMLElement =>
  h(
    'div',
    { class: 'save-who' },
    h('img', { src: portraitOf(save.look), alt: '', width: 56, height: 70 }),
    h('div', {}, h('small', {}, title), h('strong', {}, save.name), h('span', {}, belongings(save)))
  );

/** A card over everything, for a question that has to be answered before the game goes on. */
export function showCard(label: string, ...inside: (Node | null)[]): HTMLElement {
  const card = h('div', { class: 'save-card', role: 'dialog', aria: { label, modal: 'true' } }, h('div', {}, ...inside));
  // Nothing pressed here may reach the game behind
  card.addEventListener('keydown', (e) => e.stopPropagation());
  document.getElementById('app')!.append(card);
  return card;
}

/** Asks something with a button for each answer. The first is the one in color. */
export function askCard<T>(title: string, inside: (Node | null)[], answers: readonly (readonly [text: string, answer: T])[]): Promise<T> {
  return new Promise((resolve) => {
    const buttons = answers.map(([text, answer], i) =>
      h('button', { class: `ph-btn wide${i === 0 ? ' main' : ''}`, on: { click: () => (card.remove(), resolve(answer)) } }, text)
    );
    const card = showCard(title, h('h2', {}, title), ...inside, ...buttons);
    buttons[0].focus();
  });
}
