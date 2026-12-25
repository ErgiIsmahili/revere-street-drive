"""Takes the last pictures of the loading film from the game: public/loading/{day,sunset,night}-street.webp.

    npm run build && python3 scripts/street-pictures.py          # all three
    python3 scripts/street-pictures.py night                     # just one

They show what the game shows a moment later: the first car on Shawmut Street, from the camera behind it. Run it again
when that car or the street around it changes. Needs the Python packages playwright and pillow, and 3 GB of memory.
"""
import base64, io, sys
from PIL import Image
from playwright.sync_api import sync_playwright

from play_common import ROOT, launch, serve, wait_ready, watch_errors

TIMES = {'day': 'day', 'sunset': 'golden', 'night': 'night'}

# The best graphics, which take less memory when they are picked after loading. Nobody at the wheel, since a new
# player still stands next to the car, and nobody walking through the picture
PREPARE = """() => { const { car, npcs } = __revereBench.game(); car.cabin.visible = false;
  npcs.keepClear = { x: car.x, z: car.z, radius: 14 }; __revereBench.setHudVisible(false);
  document.querySelector('#quality-picker [data-quality=high]').click(); }"""

# The picture has to come from the frame it was drawn in
GRAB = """frames => new Promise(done => { const next = () => frames-- > 0 ? requestAnimationFrame(next)
  : done(document.querySelector('canvas').toDataURL('image/png')); requestAnimationFrame(next); })"""


def main(only):
    with sync_playwright() as p:
        browser = launch(p)
        page = browser.new_page(viewport={'width': 1920, 'height': 900})
        page.set_default_timeout(600_000)
        errors = watch_errors(page)
        page.goto(serve(ROOT / 'dist') + '?bench=1&quality=low&phone=0')
        wait_ready(page)
        page.evaluate(PREPARE)
        for name in only or TIMES:
            page.evaluate('time => __revereBench.setTimeOfDay(time)', TIMES[name])
            page.wait_for_timeout(8_000)  # for the models that are still on their way
            png = base64.b64decode(page.evaluate(GRAB, 6).split(',')[1])
            out = ROOT / f'public/loading/{name}-street.webp'
            Image.open(io.BytesIO(png)).convert('RGB').save(out, quality=82, method=6)
            print(out.name, out.stat().st_size, flush=True)
        browser.close()
        if errors:
            sys.exit('\n'.join(errors[:3]))


main(sys.argv[1:])
