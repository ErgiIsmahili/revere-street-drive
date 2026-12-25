import type { Sport } from './sportMatch';

/** Outline icons for the courts, on a 24 x 24 grid like all of them (see icon() in dom.ts). */
export const BALLS: Record<Sport, string> = {
  basketball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3v18M5.7 5.6c3.3 3.5 3.3 9.3 0 12.8M18.3 5.6c-3.3 3.5-3.3 9.3 0 12.8',
  tennis: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.7 5.6c3.3 3.5 3.3 9.3 0 12.8M18.3 5.6c-3.3 3.5-3.3 9.3 0 12.8',
};
/** Three wins in a row or more. Looks best filled in. */
export const FLAME =
  'M12.2 2.5c.5 3.1-.9 4.7-2.7 6.6C7.7 11 6.2 12.8 6.2 15.2a5.9 5.9 0 0 0 11.8 0c0-2.2-1-3.9-2.1-5.4-.4 1.1-1 1.8-1.9 2.3.3-3.4-.2-6.7-1.8-9.6z';
export const CHECK = 'M5 12.5l4.5 4.5L19 7.5';
export const ARROW = 'M12 20V5M5.5 11.5L12 5l6.5 6.5';
