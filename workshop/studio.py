"""
Renders a few models on their own, without the city: starts in a second or two and needs little memory.

    python3 /home/claude/deps/studio.py <repoDir> <entry.ts> <outDir> [--size 1000x700] [--t 0,0.5,1]

<entry.ts> may live anywhere inside the repo folder (use .scratch/, which git ignores). It imports from the game's
source and exports one function:

    import * as THREE from 'three';
    import { makeActor } from '../src/game/looks';
    export default async function studio({ renderer, daylight, wait }) {
      const scene = new THREE.Scene();
      daylight(scene);                       // sun, sky light, reflections and a gray road at y = 0
      const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
      camera.position.set(3, 1.6, 4); camera.lookAt(0, 0.8, 0);
      const actor = makeActor({ person: 'hooper' }); scene.add(actor.container);
      await wait(() => actor.ready);
      return { scene, camera, frame(t, dt) { actor.update({ dt, anim: 'walk' }); } };
    }

Files in public/ load by their usual address (./models/...). `frame` runs 60 times a second from 0 up to each --t, then a
picture is saved as <outDir>/<t>.png. Return `views: [camera, camera2]` for several pictures per time (<t>-1.png, ...).
console.log and errors are printed. Whatever `frame` returns at a picture is printed too.
"""
import argparse, base64, json, os, subprocess, sys
sys.path.insert(0, '/home/claude/deps')
from playwright.sync_api import sync_playwright
from play import serve, IGNORE
ap = argparse.ArgumentParser(); ap.add_argument('repo'); ap.add_argument('entry'); ap.add_argument('out')
ap.add_argument('--size', default='1000x700'); ap.add_argument('--t', default='0')
a = ap.parse_args(); W, H = map(int, a.size.split('x')); repo = os.path.abspath(a.repo)
dist = os.path.join(repo, '.scratch', 'studio-dist'); os.makedirs(dist, exist_ok=True); os.makedirs(a.out, exist_ok=True)
js = r"""
import { createRequire } from 'node:module'; import { symlinkSync, readdirSync, writeFileSync, existsSync } from 'node:fs'; import { join } from 'node:path';
const { build } = createRequire('/home/claude/deps/node_modules/')('esbuild'); const [repo, entry, dist] = process.argv.slice(2);
for (const e of readdirSync(join(repo, 'public'))) if (!existsSync(join(dist, e))) symlinkSync(join(repo, 'public', e), join(dist, e));
await build({ stdin: { contents: `
import * as THREE from 'three'; import studio from ${JSON.stringify(entry)}; import { markGameStarted } from './src/game/startup'; markGameStarted();
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.02; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; document.body.append(renderer.domElement);
const wait = async (ok, ms = 30000) => { const end = performance.now() + ms; while (!ok()) { if (performance.now() > end) throw new Error('waited too long'); await new Promise(r => setTimeout(r, 30)); } };
const daylight = (scene, ground = true) => {
  scene.background = new THREE.Color(0x9fb6c9); scene.add(new THREE.HemisphereLight(0x94c2ed, 0x2a333c, 0.6));
  const sun = new THREE.DirectionalLight(0xfff2da, 4.15); sun.position.set(6, 9, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 }); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);
  const sky = new THREE.Scene(); const g = new THREE.SphereGeometry(50, 32, 16); const c = []; const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50; const k = new THREE.Color(y < 0 ? 0x4a4f55 : 0xdfeaf4).lerp(new THREE.Color(y < 0 ? 0x2c3035 : 0x3f7fc4), Math.min(1, Math.abs(y) * 1.4)); c.push(k.r, k.g, k.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); sky.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }))); const box = new THREE.Mesh(new THREE.BoxGeometry(18, 4, 1), new THREE.MeshBasicMaterial({ color: 0xffffff })); box.position.set(0, 22, -20); sky.add(box);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(sky, 0.02).texture; scene.environmentIntensity = 0.5;
  if (ground) { const road = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x5b5f63, roughness: 0.95 })); road.rotation.x = -Math.PI / 2; road.receiveShadow = true; scene.add(road); } };
window.start = async (W, H) => { renderer.setSize(W, H); const s = await studio({ THREE, renderer, daylight, wait }); let at = 0; let first = true;
  window.draw = (t) => { let said; const dt = 1 / 60; if (first) { said = s.frame?.(0, 0); first = false; } while (at < t - 1e-6) { at += dt; said = s.frame?.(at, dt); }
    return { said, pictures: (s.views ?? [s.camera]).map((c) => { if (c.isPerspectiveCamera) { c.aspect = W / H; c.updateProjectionMatrix(); } renderer.render(s.scene, c); renderer.render(s.scene, c); return renderer.domElement.toDataURL('image/png'); }), info: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles } }; }; };
`, resolveDir: repo, loader: 'ts' }, bundle: true, format: 'iife', target: 'es2022', outfile: join(dist, 'studio.js'), define: { 'import.meta.env': '{}', 'import.meta.env.DEV': 'false' }, loader: { '.jpg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl', '.woff': 'dataurl', '.css': 'empty' }, nodePaths: ['/home/claude/deps/node_modules'], logLevel: 'error' });
writeFileSync(join(dist, 'studio.html'), '<!doctype html><body style="margin:0"><script src="studio.js"></script>');
"""
mj = os.path.join(dist, 'build.mjs'); open(mj, 'w').write(js)
subprocess.run(['node', mj, repo, os.path.abspath(a.entry), dist], check=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--disable-sync'])
    page = b.new_page(viewport={'width': W, 'height': H}); page.set_default_timeout(120000)
    page.on('pageerror', lambda e: print('ERROR', e, (e.stack or '')[:600])); page.on('console', lambda m: None if any(t in m.text for t in IGNORE + ('favicon', '404 (File not found)')) else print(f'[{m.type}]', m.text[:600]))
    page.on('response', lambda r: print('MISSING', r.url) if r.status >= 400 and 'favicon' not in r.url else None)
    page.goto(serve(dist) + 'studio.html'); page.evaluate('([w, h]) => start(w, h)', [W, H])
    for t in a.t.split(','):
        r = page.evaluate('t => draw(t)', float(t))
        for i, pic in enumerate(r['pictures']):
            f = os.path.join(a.out, f'{t}.png' if len(r['pictures']) == 1 else f'{t}-{i + 1}.png'); open(f, 'wb').write(base64.b64decode(pic.split(',')[1])); print('saved', f, r['info'])
        if r.get('said') is not None: print('frame said', json.dumps(r['said'])[:2000])
    b.close()
