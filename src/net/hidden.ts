import type { PlayerId } from './protocol';

const KEY = 'revere_hidden';
/** More than this and the oldest is forgotten. */
const MOST = 200;

/** Whoever the player does not want to see any more. Only this device knows. */
export class Hidden {
  private readonly ids = new Set<PlayerId>(read());

  public get size(): number {
    return this.ids.size;
  }

  public has(id: PlayerId): boolean {
    return this.ids.has(id);
  }

  public add(id: PlayerId): void {
    this.ids.add(id);
    write([...this.ids].slice(-MOST));
  }

  public clear(): void {
    this.ids.clear();
    write([]);
  }
}

function read(): PlayerId[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function write(ids: PlayerId[]): void {
  try {
    if (ids.length) localStorage.setItem(KEY, JSON.stringify(ids));
    else localStorage.removeItem(KEY);
  } catch {
    // Works until the page is loaded again
  }
}
