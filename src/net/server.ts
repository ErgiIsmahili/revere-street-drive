/**
 * The address of the room server (server/README.md says how to get one). While it is empty, the game has no
 * rooms to join and says nothing about playing together.
 */
const ROOM_SERVER = '';

export function roomServer(): string | null {
  // A server on the same computer, for tests. Any other would let a link send players to a stranger's server.
  const asked = new URLSearchParams(window.location.search).get('rooms');
  if (asked && /^ws:\/\/(127\.0\.0\.1|localhost):\d+$/.test(asked)) return asked;
  return ROOM_SERVER || null;
}
