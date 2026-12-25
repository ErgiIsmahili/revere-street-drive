/** Small choices and best scores remembered on this device. Private browsing may refuse, and then nothing is remembered. */
export function readChoice(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveChoice(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Still works, just is not remembered
  }
}

export function forgetChoice(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // There was nothing to forget
  }
}

/** A best score, or 0 when there is none yet. */
export function readBest(key: string): number {
  const best = Number(readChoice(key));
  return Number.isFinite(best) && best > 0 ? best : 0;
}
