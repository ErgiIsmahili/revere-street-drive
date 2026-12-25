/**
 * Makes server/cloudflare/worker.js, the room server in one file:
 *
 *   npm run build:rooms
 *
 * Run it after changing anything the room itself does (src/net/hub.ts, the parts in parts.ts, server/worker.ts), and
 * commit the result. `npm run verify:rooms` fails while the file is not up to date. Cloudflare copies only the folder
 * server/cloudflare, so the server has to be complete in there.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const WORKER = join(root, 'server/cloudflare/worker.js');

/** The server in one file. Its first line names the sources it was made from, whichever esbuild made it. */
export function buildWorker() {
  const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
  const { outputFiles, metafile } = buildSync({
    entryPoints: [join(root, 'server/worker.ts')],
    absWorkingDir: root,
    bundle: true,
    format: 'esm',
    target: 'es2022',
    external: ['cloudflare:workers'],
    write: false,
    metafile: true,
    logLevel: 'error',
  });
  const hash = createHash('sha256');
  for (const file of Object.keys(metafile.inputs).sort()) hash.update(file).update(readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n'));
  const version = hash.digest('hex').slice(0, 12);
  const text = outputFiles[0].text.replace('{version}', version);
  return { version, code: `// Room server ${version}\n// Made by server/build.mjs. Do not change it here.\n${text}// The end\n` };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { version, code } = buildWorker();
  writeFileSync(WORKER, code);
  console.log(`server/cloudflare/worker.js: ${version}, ${(code.length / 1000).toFixed(0)} kB`);
}
