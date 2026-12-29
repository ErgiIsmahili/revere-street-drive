/**
 * Names in the open city, where people meet who do not know each other. Only the server needs this, so that no changed game can get
 * around it. Friends in a room of their own are called whatever they like.
 */

/** What somebody is called whose name is not for everybody. */
const NOBODY = 'Driver';
/** More digits than this are a phone number, not a name. */
const MOST_DIGITS = 6;

/** Letters moved by thirteen, so that nobody has to read these here either. */
const plain = (words: string): string[] => words.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97)).split(' ');
/** Not in any part of a name. */
const ANYWHERE = plain(
  'shpx shx fuvg avttre avttn snttbg sntbg phag ovgpu juber fyhg ergneq uvgyre cbea cravf intvan chffl nffubyr nefrubyr pbpxfhpx oybjwbo unaqwbo genaal ' +
  'encvfg crqbcuvy zbyrfg wrexbss qvyqb phzfubg qvpxurnq fhpxzl xvyylbh xvyyhe juvgrcbjre fvrturvy jrgonpx ornare gbjryurnq fnaqavt obbof gvggvrf ahqrf ' +
  'baylsnaf fancpung'
);
/** Not as a word of its own. Inside a longer one they are harmless. */
const ALONE = new Set(
  plain(
    'snt sntf xvxr fcvp fcvpx puvax tbbx pbba anmv anmvf encr encrq crqb phz pbpx pbpxf qvpxf gjng jnax jnaxre gvgf ubzb qlxr xlf urvy kkk frk frkl nany ' +
  'nahf nff nefr avt avtf avtn xxx wvmm ubr ubrf gubg ahqr ubeal zvys fanc vafgn'
  )
);
/** What people write instead of letters. */
const LOOKS_LIKE: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };

/** The name as everybody may read it. */
export function nameForAll(name: string): string {
  if (name.replace(/\P{N}/gu, '').length > MOST_DIGITS) return NOBODY;
  const letters = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  const read = letters.replace(/\d/g, (digit) => LOOKS_LIKE[digit] ?? '');
  // Also with letters held down, and with something between them
  const ways = [read, read.replace(/(.)\1+/g, '$1$1'), read.replace(/(.)\1+/g, '$1')];
  const bad = ways.some((way) => {
    const joined = way.replace(/[^a-z]/g, '');
    return ALONE.has(joined) || ANYWHERE.some((word) => joined.includes(word)) || way.split(/[^a-z]+/).some((word) => ALONE.has(word));
  });
  return bad ? NOBODY : name;
}
