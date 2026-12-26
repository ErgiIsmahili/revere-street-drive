/**
 * The address of the server, as Cloudflare shows it.
 * server/README.md says how to get one. While it is empty, the game has no rooms to join, says only that playing
 * together is coming, and keeps players on their own device.
 */
const ROOM_SERVER = 'https://revere-street-drive.ergi-ismahili.workers.dev';

export function roomServer(): string | null {
  // A server on the same computer, for tests. Any other would let a link send players to a stranger's server.
  const asked = new URLSearchParams(window.location.search).get('rooms');
  if (asked && /^ws:\/\/(127\.0\.0\.1|localhost):\d+$/.test(asked)) return asked;
  return ROOM_SERVER.trim().replace(/^(https?:\/\/)?(?=.)/, 'wss://').replace(/\/+$/, '') || null;
}
