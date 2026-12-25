import type { Profile } from './profile';
import { readProfile } from './profile';

/**
 * A whole save packed into a link, to go on playing on another device without an account or a server. It is in
 * the part of the address after the #, which browsers keep to themselves and never send anywhere.
 *
 * In front of the packed save are a number for how it was packed and a checksum, because chat apps and people
 * copying by hand like to cut long links short.
 */

const PREFIX = '#save=';
const DEFLATED = 1;
const PLAIN = 2;
const HEAD = 5;
/** Real saves are well under 1,000 letters. Nobody has to wait for a made-up one to unpack. */
const LONGEST = 20_000;
const LARGEST = 100_000;

export type SaveInLink = { save: Profile } | { wrong: 'cut' | 'newer' | 'broken' };

/** The checksum that zip files use. */
function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** Runs bytes through the browser's own zip, and gives up on anything that grows beyond `most`. */
async function through(bytes: Uint8Array, zip: CompressionStream | DecompressionStream, most: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(zip).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      void reader.cancel();
      throw new Error('Too large');
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const toText = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const toBytes = (text: string): Uint8Array => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The link that opens this save. `page` is the address of the game. */
export async function linkTo(save: Readonly<Profile>, page: string): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(save));
  const zipped = typeof CompressionStream !== 'undefined';
  const body = zipped ? await through(json, new CompressionStream('deflate-raw'), LARGEST) : json;
  const all = new Uint8Array(HEAD + body.length);
  all[0] = zipped ? DEFLATED : PLAIN;
  new DataView(all.buffer).setUint32(1, crc32(body));
  all.set(body, HEAD);
  return page.split('#')[0] + PREFIX + toText(all);
}

/** The save in an address, or what is wrong with it. Null when there is none. It may be made up by anyone, so what is odd in it is put right. */
export async function saveIn(address: string): Promise<SaveInLink | null> {
  const from = address.indexOf(PREFIX);
  if (from < 0) return null;
  // Mail programs break long lines
  const text = address.slice(from + PREFIX.length).replace(/\s|%20|%0A|%0D/gi, '');
  if (text.length > LONGEST || !/^[\w-]*$/.test(text)) return { wrong: 'broken' };
  try {
    // One letter left over is no whole byte
    const all = toBytes(text.length % 4 === 1 ? text.slice(0, -1) : text);
    if (all.length > 0 && all[0] !== DEFLATED && all[0] !== PLAIN) return { wrong: all[0] > PLAIN && all[0] < 16 ? 'newer' : 'broken' };
    if (all.length <= HEAD) return { wrong: 'cut' };
    const body = all.subarray(HEAD);
    if (new DataView(all.buffer).getUint32(1) !== crc32(body)) return { wrong: 'cut' };
    const json = all[0] === DEFLATED ? await through(body, new DecompressionStream('deflate-raw'), LARGEST) : body;
    const save: unknown = JSON.parse(new TextDecoder().decode(json));
    return save && typeof save === 'object' && !Array.isArray(save) ? { save: readProfile(save) } : { wrong: 'broken' };
  } catch {
    return { wrong: 'broken' };
  }
}
