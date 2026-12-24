"""Plays the built game like a visitor would (no test mode) and reports load time, errors and pictures."""
import functools, http.server, json, sys, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright
dist, out, name = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
out.mkdir(parents=True, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(dist)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--no-sandbox", "--disable-dev-shm-usage", "--enable-precise-memory-info"]
WATCH = """() => { window.__bar = []; window.__gap = 0; let last = performance.now();
 const iv = setInterval(() => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - last); last = n;
  const e = document.getElementById('loading-bar'), o = document.getElementById('loading-overlay'); if (!e || !o) return;
  if (window.__bar.at(-1) !== e.style.width) window.__bar.push(e.style.width);
  if (o.classList.contains('hidden')) { window.__done = Math.round(n); clearInterval(iv); } }, 10); }"""
bad = 0
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=ARGS, executable_path="/usr/bin/google-chrome")
    for label, size, qs, touch in [("desktop", (1024, 576), "?quality=high", False), ("phone", (390, 844), "?quality=low", True)]:
        ctx = b.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=touch, is_mobile=touch)
        page = ctx.new_page(); errs = []; done = []
        page.on("pageerror", lambda e: errs.append(str(e)[:300]))
        page.on("console", lambda m: errs.append(m.text[:300]) if m.type == "error" else None)
        page.on("requestfinished", lambda r: done.append(r.url.rsplit("/", 1)[-1]) if ".glb" in r.url else None)
        page.add_init_script("(" + WATCH + ")()")
        page.goto(f"http://127.0.0.1:{srv.server_address[1]}/{qs}", wait_until="commit", timeout=120000)
        page.wait_for_function("() => window.__done", timeout=240000)
        r = page.evaluate("() => ({ loadMs: window.__done, barMoves: window.__bar.length, longestFreezeMs: Math.round(window.__gap), heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), failed: !document.getElementById('webgl-error').classList.contains('hidden') })")
        page.wait_for_timeout(25000)
        page.screenshot(path=str(out / f"{name}-{label}-start.png"), timeout=120000)
        r["modelsLoaded"] = len(done)
        r["jumped"] = page.evaluate("() => { const el = [...document.querySelectorAll('#travel-list *')].find((e) => /City Hall/.test(e.textContent) && !e.children.length); const btn = el?.closest('button') ?? el; btn?.click(); return Boolean(btn); }")
        page.wait_for_timeout(45000)
        page.screenshot(path=str(out / f"{name}-{label}-jump.png"), timeout=120000)
        r["district"] = page.evaluate("() => document.getElementById('street-name').textContent")
        r["errors"] = errs[:4]
        bad += bool(errs) or r["failed"]
        print(f"PLAY {name} {label} {json.dumps(r)}", flush=True); ctx.close()
    b.close()
sys.exit(1 if bad else 0)
