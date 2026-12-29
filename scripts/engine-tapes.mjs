/** The recordings of the engines for a test, as src/game/engineSound.ts fetches them for the game. */
import { readFileSync } from 'node:fs';

export function readTapes({ BANK_RATE, ENGINE_BANKS }) {
  return Object.fromEntries(Object.entries(ENGINE_BANKS).map(([name, bank]) => {
    const file = readFileSync(new URL(`../src/assets/engines/${name}.wav`, import.meta.url));
    const from = file.indexOf('data') + 8;
    return [name, { bank, rate: BANK_RATE, wave: Float32Array.from({ length: (file.length - from) / 2 }, (_, i) => file.readInt16LE(from + i * 2) / 32768) }];
  }));
}
