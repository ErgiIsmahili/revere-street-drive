// Local stand-in for `vite build` in this workspace (vite itself is not installed here).
// usage: node /home/claude/deps/build.mjs [repoDir]   -> writes <repoDir>/dist
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, symlinkSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
const { build } = createRequire('/home/claude/deps/node_modules/')('esbuild');
const root = resolve(process.argv[2] ?? '.');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'assets'), { recursive: true });
for (const e of readdirSync(join(root, 'public'))) {
  if (e === 'assets') { for (const f of readdirSync(join(root, 'public/assets'))) symlinkSync(join(root, 'public/assets', f), join(dist, 'assets', f)); }
  else symlinkSync(join(root, 'public', e), join(dist, e));
}
const res = await build({
  entryPoints: { index: join(root, 'src/main.ts') },
  outdir: join(dist, 'assets'),
  bundle: true, splitting: true, format: 'esm', target: 'es2022', platform: 'browser', sourcemap: false,
  minify: process.env.MINIFY === '1',
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true', 'import.meta.env.BASE_URL': '"./"', 'import.meta.env.MODE': '"production"', 'import.meta.env': '{}' },
  loader: { '.jpg': 'file', '.png': 'file', '.webp': 'file', '.woff': 'file', '.glb': 'file', '.json': 'json' },
  assetNames: '[name]-[hash]', chunkNames: 'chunk-[hash]', publicPath: './assets',
  nodePaths: ['/home/claude/deps/node_modules'], logLevel: 'warning', metafile: true,
});
let html = readFileSync(join(root, 'index.html'), 'utf8');
html = html.replace(/<script type="module" src="\/src\/main\.ts"><\/script>/, '<script type="module" src="./assets/index.js"></script>');
if (existsSync(join(dist, 'assets/index.css'))) {
  let css = readFileSync(join(dist, 'assets/index.css'), 'utf8').replaceAll('url("./assets/', 'url("./').replaceAll('url(./assets/', 'url(./');
  writeFileSync(join(dist, 'assets/index.css'), css);
  html = html.replace('</head>', '  <link rel="stylesheet" href="./assets/index.css">\n</head>');
}
writeFileSync(join(dist, 'index.html'), html);
const out = Object.entries(res.metafile.outputs).reduce((s, [, o]) => s + o.bytes, 0);
console.log(`built ${dist} (${(out / 1e6).toFixed(1)} MB of code and data)`);
