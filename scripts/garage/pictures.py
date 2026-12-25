"""Takes the small pictures of the vehicles in the Garage: public/models/garage/thumbs/*.webp.

    python3 scripts/garage/pictures.py             # all of them
    python3 scripts/garage/pictures.py camry       # just one

The game's own vehicles, seen as in the Garage and in its light, drawn in headless Chrome (pictures.ts). Run it
for every new vehicle in src/data/vehicles.ts, and again when a model or its own color changes. Needs the Python
packages playwright and pillow.
"""
import base64, io, os, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from play_common import ROOT, launch, serve, watch_errors

SIZE = (384, 216)
BUNDLE = """
import { createRequire } from 'node:module';
createRequire(process.argv[1])('esbuild').buildSync({ entryPoints: [process.argv[1]], outfile: process.argv[2], bundle: true,
  format: 'iife', target: 'es2022', define: { 'import.meta.env': '{}' }, loader: { '.css': 'empty', '.webp': 'empty', '.jpg': 'empty', '.png': 'empty' } });
"""


def main(only):
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        for folder in (ROOT / 'public').iterdir():
            os.symlink(folder, Path(tmp) / folder.name)
        subprocess.run(['node', '--input-type=module', '-e', BUNDLE, str(ROOT / 'scripts/garage/pictures.ts'), f'{tmp}/pictures.js'], check=True, cwd=ROOT)
        (Path(tmp) / 'pictures.html').write_text('<!doctype html><link rel="icon" href="data:,"><script src="pictures.js"></script>')
        browser = launch(p)
        page = browser.new_page()
        page.set_default_timeout(120_000)
        errors = watch_errors(page)
        page.goto(serve(Path(tmp)) + 'pictures.html')
        for car in page.evaluate('() => vehicles'):
            if only and car not in only:
                continue
            png = base64.b64decode(page.evaluate('id => shoot(id)', car).split(',')[1])
            out = ROOT / f'public/models/garage/thumbs/{car}.webp'
            Image.open(io.BytesIO(png)).convert('RGBA').resize(SIZE, Image.LANCZOS).save(out, quality=82, method=6)
            print(out.name, out.stat().st_size)
        browser.close()
        if errors:
            sys.exit('\n'.join(errors[:3]))


main(sys.argv[1:])
