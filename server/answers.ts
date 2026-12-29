import { nameKey, type AccountAnswer, type AccountAsk } from '../src/net/accounts';
import { askPlayer, type Players } from './player';
import { WINDOW, welcome, welcomeTarget, type Visit } from './visits';

/** A save and what goes with it. */
const LARGEST_ASK = 24_000;
/** What is counted by itself, and everything that may be asked. */
const VISITS: Record<AccountAsk['do'], Visit> = { make: 'newPlayer', enter: 'try', open: 'ask', save: 'ask', rename: 'newPlayer', pin: 'ask', leave: 'ask', erase: 'ask' };

/**
 * A question of the game about a player (src/net/accounts.ts), sent as plain text: a browser asks for permission first
 * before it sends anything else to another address, and that would count as a second request.
 */
export async function answerGame(request: Request, page: string, address: string, env: Players): Promise<Response> {
  const say = (answer: AccountAnswer | null, status = 200): Response =>
    new Response(JSON.stringify(answer), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': page,
        Vary: 'Origin',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  if (request.method !== 'POST') return say(null, 405);
  const ask = read(await request.text());
  if (!ask) return say(null, 400);
  const at = Date.now() / 1000;
  if (!welcome(address, VISITS[ask.do], at)) return say({ ok: false, why: 'wait', wait: WINDOW }, 429);
  if (ask.do === 'enter') {
    const key = nameKey(ask.name);
    if (key && !welcomeTarget(address, key, at)) return say({ ok: false, why: 'wait', wait: WINDOW }, 429);
  }
  try {
    return say(await askPlayer(ask, env));
  } catch {
    // The day's free use is over, or the object broke down. The game tries again later
    return say(null, 503);
  }
}

function read(body: string): AccountAsk | null {
  if (body.length > LARGEST_ASK) return null;
  try {
    const ask: unknown = JSON.parse(body);
    return ask && typeof ask === 'object' && Object.hasOwn(VISITS, String((ask as AccountAsk).do)) ? (ask as AccountAsk) : null;
  } catch {
    return null;
  }
}
