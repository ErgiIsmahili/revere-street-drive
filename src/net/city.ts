import { isCity, readCode } from './protocol';
import { roomServer } from './server';

/** How long the server may take to answer (ms). */
const PATIENCE = 10_000;

/**
 * Whether this game belongs in the open city. Only the one that is online does: somebody working on it, or a test, must not turn up among
 * the people who are playing. With a server of their own they can have one too, with &city in the address. `test`: nobody is playing here.
 */
export function hasCity(test: boolean): boolean {
  const server = roomServer();
  if (!server) return false;
  const asked = new URLSearchParams(window.location.search);
  return asked.has('rooms') ? asked.has('city') : !test && new URL(server).host === window.location.host;
}

/** A room of the open city to drive into: one where somebody is playing, if there is any. Null when there is no answer. */
export async function findCity(): Promise<string | null> {
  const server = roomServer()?.replace(/^ws/, 'http');
  if (!server) return null;
  const quit = new AbortController();
  const late = window.setTimeout(() => quit.abort(), PATIENCE);
  try {
    const answer = await fetch(`${server}/city`, { signal: quit.signal });
    const { code } = (await answer.json()) as { code?: unknown };
    const read = readCode(String(code));
    return isCity(read) ? read : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(late);
  }
}
