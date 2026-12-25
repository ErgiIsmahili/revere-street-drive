"""Takes the small pictures of the people a player can be: public/models/people/portraits/*.webp.

    python3 scripts/people/portraits.py                # everyone, in each of their shirts
    python3 scripts/people/portraits.py ped_m1         # just one

The game's own people, drawn by the game's own code in headless Chrome (portraits.ts). Run it again after
adding a person or a shirt color to src/game/people.ts. Needs the Python packages playwright and pillow.
"""
import base64, io, os, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from play_common import ROOT, launch, serve, watch_errors

BUNDLE = """
import { createRequire } from 'node:module';
createRequire(process.argv[1])('esbuild').buildSync({ entryPoints: [process.argv[1]], outfile: process.argv[2], bundle: true,
  format: 'iife', target: 'es2022', define: { 'import.meta.env': '{}' }, loader: { '.css': 'empty', '.webp': 'empty', '.jpg': 'empty', '.png': 'empty' } });
"""


def main(only):
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        for folder in (ROOT / 'public').iterdir():
            os.symlink(folder, Path(tmp) / folder.name)
        subprocess.run(['node', '--input-type=module', '-e', BUNDLE, str(ROOT / 'scripts/people/portraits.ts'), f'{tmp}/portraits.js'], check=True, cwd=ROOT)
        (Path(tmp) / 'portraits.html').write_text('<!doctype html><link rel="icon" href="data:,"><script src="portraits.js"></script>')
        browser = launch(p)
        page = browser.new_page()
        errors = watch_errors(page)
        page.goto(serve(Path(tmp)) + 'portraits.html')
        for item in page.evaluate('() => looks'):
            if only and item['look']['person'] not in only:
                continue
            png = base64.b64decode(page.evaluate('look => shoot(look)', item['look']).split(',')[1])
            out = ROOT / 'public' / item['file']
            out.parent.mkdir(exist_ok=True)
            Image.open(io.BytesIO(png)).convert('RGBA').resize((240, 300), Image.LANCZOS).save(out, quality=82, method=6)
            print(out.name, out.stat().st_size)
        browser.close()
        if errors:
            sys.exit('\n'.join(errors[:3]))


main(sys.argv[1:])
