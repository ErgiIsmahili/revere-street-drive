"""
Plays a built copy of the game in headless Chrome, for tests and pictures while developing.

    import sys; sys.path.insert(0, '/home/claude/deps')
    from play import game

    with game('/home/claude/wt/rides', device='phone') as g:      # builds, waits for a free slot, loads (20 to 30 s)
        g.step(5)                                                # runs the whole game 5 s ahead without drawing (fast)
        print(g.js("() => __revereBench.game().profile.me.cash"))
        g.shot('/home/claude/wt/rides/.scratch/one.png')         # draws two frames and takes a picture
        print(g.errors)                                          # script and WebGL errors so far

Options: device 'phone' (390x700, lighter, preferred) or 'desktop' (390x700) or 'wide' (1280x720); query 'intro&save=1'
adds to the address; quality 'low' (default), 'medium', 'high'; build=False skips the build; random=False keeps
Math.random; pages=2 loads two players side by side (g.pages[0], g.pages[1], each with .js .step .shot), starts a room
server for them (server/local.mjs of your folder) and puts both in one room. With two players, call g.live() to let both
games go on in real time without drawing: rooms run on the real clock, so step() would leave the other one behind.
g.live(False) stops them again. g.wait(ms) just waits meanwhile. Two pages take both places on this machine and 4 GB, so
use them only for what needs two players, and briefly.
Pictures stop between calls, so the page costs nothing while your script thinks. Call g.run(ms) to let the game run
in real time for a while (about 2 frames a second here), for instance to let downloads finish.
Only two copies fit on this machine, so scripts wait their turn. Close yours as soon as you can.
"""
import fcntl, functools, http.server, os, subprocess, sys, threading, time
from contextlib import contextmanager
from playwright.sync_api import sync_playwright

SLOTS = 2
IPHONE = dict(viewport={'width': 390, 'height': 700}, device_scale_factor=1, is_mobile=True, has_touch=True,
  user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
DEVICES = {'phone': (IPHONE, 'phone=1'), 'desktop': (dict(viewport={'width': 390, 'height': 700}), 'phone=0'),
           'wide': (dict(viewport={'width': 1280, 'height': 720}), 'phone=0'),
           'landscape': ({**IPHONE, 'viewport': {'width': 760, 'height': 360}}, 'phone=1')}
IGNORE = ('GPU stall due to ReadPixels', 'Automatic fallback to software WebGL', 'accounts.google.com')
SAME_RANDOM = """(() => { let s = 20261224; Math.random = () => {
  s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })()"""

class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def serve(folder):
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(_Quiet, directory=str(folder)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f'http://127.0.0.1:{httpd.server_address[1]}/'

@contextmanager
def slots(n):
    """Holds n of the machine's places for a running game."""
    held = []
    said = False
    try:
        while len(held) < n:
            for i in range(SLOTS):
                if any(j == i for j, _ in held): continue
                f = open(f'/tmp/play-slot-{i}', 'w')
                try:
                    fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB); held.append((i, f))
                    if len(held) == n: break
                except OSError: f.close()
            if len(held) < n:
                if n > 1 and held:  # never sit on one place while waiting for two
                    for _, f in held: f.close()
                    held = []
                if not said: print('waiting for a free place to play...', flush=True); said = True
                time.sleep(1.5 + os.getpid() % 7 * 0.2)
        yield
    finally:
        for _, f in held: f.close()

class Player:
    def __init__(self, page): self.page = page; self.errors = []
    def js(self, code, arg=None): return self.page.evaluate(code, arg)
    def step(self, seconds, dt=1/30): self.page.evaluate('([s, d]) => __revereBench.step(s, d)', [seconds, dt])
    def frames(self, n=2):
        self.page.evaluate("n => new Promise(r => { __revereBench.setDrawing(true); const f = () => (n-- <= 0 ? (__revereBench.setDrawing(false), r()) : requestAnimationFrame(f)); requestAnimationFrame(f); })", n)
    def live(self, on=True):
        for p in getattr(self, 'pages', [self]): p.js('on => __revereBench.setDrawing(false, on)', on)
    def wait(self, ms): self.page.wait_for_timeout(ms)
    def run(self, ms): self.js('() => __revereBench.setDrawing(true)'); self.page.wait_for_timeout(ms); self.js('() => __revereBench.setDrawing(false)')
    def shot(self, path, frames=2, clip=None):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True); self.frames(frames); self.page.screenshot(path=path, timeout=120000, **({'clip': clip} if clip else {}))

@contextmanager
def game(folder, device='phone', query='', quality='low', build=True, random=True, pages=1, quiet=False):
    if build: subprocess.run(['node', '/home/claude/deps/build.mjs', folder], check=True, stdout=subprocess.DEVNULL)
    with slots(pages), sync_playwright() as p:
        base = serve(os.path.join(folder, 'dist')); rooms = None
        if pages > 1:
            rooms = subprocess.Popen(['node', os.path.join(folder, 'server/local.mjs')], stdout=subprocess.PIPE, text=True)
            query = f'rooms={rooms.stdout.readline().split()[-1]}' + (f'&{query}' if query else '')
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--disable-sync', '--disable-component-update'])
        try:
            spec, q = DEVICES[device]; players = []
            for i in range(pages):
                ctx = browser.new_context(**spec); page = ctx.new_page(); page.set_default_timeout(240000)
                if random: page.add_init_script(SAME_RANDOM.replace('20261224', str(20261224 + i)))
                me = Player(page)
                page.on('pageerror', lambda e, me=me: me.errors.append(f'{e}\n{(e.stack or "")[:700]}'))
                page.on('console', lambda m, me=me: me.errors.append(m.text[:900]) if m.type == 'error' and not any(t in m.text for t in IGNORE) else None)
                t = time.monotonic(); page.goto(f'{base}?bench=1&quality={quality}&{q}' + (f'&{query}' if query else ''))
                page.wait_for_function('() => window.__revereBench && __revereBench.ready'); me.js('() => __revereBench.setDrawing(false)')
                if not quiet: print(f'loaded in {time.monotonic() - t:.0f} s', flush=True)
                me.base = base; players.append(me)
            g = players[0]; g.pages = players
            if pages > 1:
                g.code = g.js('() => __revereBench.game().room.create()')
                for p in players[1:]: print('player joining', g.code, p.js('code => __revereBench.game().room.join(code)', g.code), flush=True)
            yield g
        finally:
            browser.close()
            if rooms: rooms.kill()
