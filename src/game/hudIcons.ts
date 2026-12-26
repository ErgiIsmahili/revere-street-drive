import type { TimeOfDay } from './cityBuilder';

/** Drawn with icon() from dom.ts, in the color of the words next to them. */
export const SKY_ICONS: Record<TimeOfDay, string> = {
  day: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  golden: 'M2.5 18.5h19M7 18.5a5 5 0 0 1 10 0M12 6v3.5M4.6 11l1.7 1.7M19.4 11l-1.7 1.7',
  night: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
};
const SPEAKER = 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4z';
export const SOUND_ON = `${SPEAKER}M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a8 8 0 0 1 0 11`;
export const SOUND_OFF = `${SPEAKER}M16 9.5l5 5M21 9.5l-5 5`;
