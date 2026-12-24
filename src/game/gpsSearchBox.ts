import type { GpsPlace } from './gpsGuide';
import { sayDistance } from './gpsGuide';
import { FoundPlace, GpsSearch } from './gpsSearch';

/** The search field on the GPS map, with its list of matches. */
export function mountSearchBox(deps: {
  /** Where the car is, for how far away things are. */
  from: () => { x: number; z: number };
  streetAt: (x: number, z: number) => string;
  onPick: (place: GpsPlace) => void;
  /** Escape with nothing left to clear. */
  onEscape: () => void;
}) {
  const input = document.getElementById('gps-search') as HTMLInputElement;
  const clear = document.getElementById('gps-search-clear')!;
  const list = document.getElementById('gps-results')!;
  const hasKeyboard = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  let search: GpsSearch | null = null; // put together when it is first needed
  let found: FoundPlace[] = [];
  let active = 0;

  const hide = () => {
    list.classList.add('hidden');
    input.blur();
  };

  const mark = () => {
    [...list.children].forEach((row, i) => {
      row.classList.toggle('active', i === active);
      row.setAttribute('aria-selected', String(i === active));
      if (i === active) row.scrollIntoView({ block: 'nearest' });
    });
  };

  const choose = (place: FoundPlace | undefined) => {
    if (!place) return;
    input.value = place.name;
    clear.classList.remove('hidden');
    hide();
    deps.onPick({ name: place.name, x: place.x, z: place.z });
  };

  const show = () => {
    const text = input.value.trim();
    clear.classList.toggle('hidden', input.value === '');
    list.replaceChildren();
    list.classList.toggle('hidden', text === '');
    active = 0;
    if (text === '') {
      found = [];
      return;
    }
    search ??= new GpsSearch();
    const { x, z } = deps.from();
    found = search.find(text, x, z);
    if (found.length === 0) {
      const none = document.createElement('div');
      none.className = 'gps-none';
      none.textContent = 'Nothing found. Try a shop, a street, or a corner like "Broadway and Revere".';
      list.append(none);
      return;
    }
    for (const place of found) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'gps-result';
      row.setAttribute('role', 'option');
      const name = document.createElement('span');
      name.className = 'gps-result-name';
      name.textContent = place.name;
      const sub = document.createElement('span');
      sub.className = 'gps-result-sub';
      const street = place.kind === 'place' ? deps.streetAt(place.x, place.z) : '';
      sub.textContent = [place.what, street, sayDistance(place.away)].filter(Boolean).join(' · ');
      row.append(name, sub);
      row.addEventListener('click', () => choose(place));
      list.append(row);
    }
    mark();
  };

  input.addEventListener('input', show);
  input.addEventListener('focus', () => {
    if (input.value) input.select();
    if (found.length > 0 && input.value) list.classList.remove('hidden');
  });
  // Typing is not driving: without this, "g" would switch the driving feel and "w" would hit the gas.
  // Letting go of a key still gets through, so that one held down while opening the map does not stick.
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (found.length === 0) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
      mark();
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      choose(found[active]);
    } else if (e.key === 'Escape') {
      if (input.value) {
        input.value = '';
        show();
      } else {
        input.blur();
        deps.onEscape();
      }
    }
  });
  clear.addEventListener('click', () => {
    input.value = '';
    show();
    input.focus();
  });

  return {
    /** Empties the field. With a real keyboard it is ready to type in; on a phone that would open the keyboard. */
    reset: (focus = true) => {
      input.value = '';
      show();
      if (focus && hasKeyboard) input.focus({ preventScroll: true });
      else input.blur();
    },
  };
}
