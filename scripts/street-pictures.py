"""Takes the last pictures of the loading film from the game: public/loading/{day,sunset,night}-street.webp for wide
windows, and *-street-tall.webp for phones held upright, where the game looks further up and down.

    npm run build && python3 scripts/street-pictures.py          # all of them
    python3 scripts/street-pictures.py night                     # just one time of day

They show what the game shows a moment later: the first car on Shawmut Street, from the camera behind it. Run it again
when that car or the street around it changes. Needs the Python packages playwright and pillow, and 3 GB of memory.
"""
import base64, io, sys
from PIL import Image
from playwright.sync_api import sync_playwright

from play_common import ROOT, launch, serve, wait_ready, watch_errors

TIMES = {'day': 'day', 'sunset': 'golden', 'night': 'night'}
# Size, and degrees from bottom to top. The tall one shows more than any phone does; film.js cuts out what fits (PHOTO)
SHAPES = {'street': (1920, 900, None), 'street-tall': (1100, 1480, 76)}

# The game sets its own angle for each window size with every picture, so this one goes in front of it
ANGLE = """fov => { const { camera } = __revereBench.game(); const own = Object.getPrototypeOf(camera).updateProjectionMatrix;
  camera.updateProjectionMatrix = function () { const was = this.fov; this.fov = fov; own.call(this); this.fov = was; };
  camera.updateProjectionMatrix(); }"""

# Nobody at the wheel, since a new player still stands next to the car, and nobody walking or driving through the picture
PREPARE = """() => { const { car, npcs, traffic } = __revereBench.game(); car.cabin.visible = false;
  npcs.keepClear = { x: car.x, z: car.z, radius: 14 }; __revereBench.setHudVisible(false);
  const { fleet } = traffic, { draw } = fleet; fleet.draw = (cars, ...rest) => draw.call(fleet, [], ...rest); }"""
# The best graphics for a computer, which take less memory when they are picked after loading. Phones start with the lowest
BEST = "() => document.querySelector('#quality-picker [data-quality=high]').click()"

# The picture has to come from the frame it was drawn in
GRAB = """frames => new Promise(done => { const next = () => frames-- > 0 ? requestAnimationFrame(next)
  : done(document.querySelector('canvas').toDataURL('image/png')); requestAnimationFrame(next); })"""


def main(only):
    with sync_playwright() as p:
        browser = launch(p)
        base = serve(ROOT / 'dist')
        for shape, (width, height, angle) in SHAPES.items():
            page = browser.new_page(viewport={'width': width, 'height': height})
            page.set_default_timeout(600_000)
            errors = watch_errors(page)
            page.goto(f'{base}?bench=1&quality=low&phone={int(angle is not None)}')
            wait_ready(page)
            page.evaluate(ANGLE, angle) if angle else page.evaluate(BEST)
            page.evaluate(PREPARE)
            for name in only or TIMES:
                page.evaluate('time => __revereBench.setTimeOfDay(time)', TIMES[name])
                page.wait_for_timeout(8_000)  # for the models that are still on their way
                png = base64.b64decode(page.evaluate(GRAB, 6).split(',')[1])
                out = ROOT / f'public/loading/{name}-{shape}.webp'
                Image.open(io.BytesIO(png)).convert('RGB').save(out, quality=82, method=6)
                print(out.name, out.stat().st_size, flush=True)
            page.close()
            if errors:
                sys.exit('\n'.join(errors[:3]))
        browser.close()


main(sys.argv[1:])
