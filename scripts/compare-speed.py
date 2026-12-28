#!/usr/bin/env python3
"""
Measures two builds against each other, in turns on the same machine, since no two machines are alike.

    python3 scripts/compare-speed.py <old dist> <new dist> [--device desktop|phone] [--quality low|medium|high] [--rounds 3]
    python3 scripts/compare-speed.py <old dist> <new dist> --profile      where the difference comes from, by function name
    python3 scripts/compare-speed.py <old dist> <new dist> --weigh        how long each kind of thing takes to draw

For each build: how long until one can play, what is downloaded, how busy the page is meanwhile, memory, what the pictures at
known spots cost, and the time our own code takes per frame while standing and on a drive of a minute. For the last one drawing
is turned off once the game runs, because without a graphics card that would be all there is to see. How long pictures take
in software is measured by itself: it says how heavy each dot has become, not how fast a real computer draws.

The profile needs builds with readable names: npx vite build --minify false --outDir ...
On GitHub: [speed] in the commit message, see .github/workflows/look.yml.
"""

from __future__ import annotations

import argparse
import gzip
import importlib.util
import re
import statistics
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, sync_playwright

from play_common import DEVICES, LOADING_STEPS, SAME_RANDOM, frames, launch, serve, wait_ready, watch_errors

try:
    import brotli  # what Cloudflare sends
except ImportError:
    brotli = None

# name: x, z, yaw. The ones the team takes its pictures from
SPOTS = {
    "broadway-hall": (-1500, 1335, 0.49),
    "broadway-mid": (-1128, 468, 0.47),
    "shirley": (-139, 1283, 1.8),
    "boulevard": (652, 142, 0.39),
    "beach": (345, 1150, 0.7),
    "shawmut": (168, 420, 1.96),
    "revere-st": (-71, 108, 1.55),
}
STAND = ("broadway-hall", "shirley", "boulevard")
# Along the middle of the street: Broadway from City Hall to the north, then Shirley Avenue and the boulevard
DRIVES = {
    "Broadway": [[-1514, 1288], [-1500, 1255], [-1435, 1117], [-1395, 1031], [-1313, 860], [-1245, 713], [-1219, 659], [-1199, 616], [-1180, 578], [-1136, 485], [-1125, 463], [-1041, 308]],
    "Shirley and the boulevard": [[-139, 1283], [-44, 1301], [39, 1315], [183, 1341], [195, 1347], [209, 1369], [224, 1367], [266, 1361], [284, 1358], [320, 1362], [334, 1226], [337, 1204], [345, 1152], [361, 1076], [382, 980], [412, 863], [443, 744]],
}
SPEED = 32  # m/s, about 70 mph, so that a lot of city comes in

METER = r"""(() => {
  const m = (window.__meter = { long: [], frames: null, draws: true, waits: false, programs: 0, linking: 0, tex: 0, buf: 0, target: 0 });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) m.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  // Everything that runs for one frame, counted together
  const ask = window.requestAnimationFrame.bind(window);
  let last = -1;
  window.requestAnimationFrame = (run) => ask(function gameFrame(t) {
    const from = performance.now();
    try { run(t); } finally {
      const took = performance.now() - from;
      if (m.frames) { if (t === last) m.frames[m.frames.length - 1][0] += took; else m.frames.push([took, 0, performance.memory?.usedJSHeapSize ?? 0]); last = t; }
    }
  });
  m.start = () => { m.frames = []; last = -1; };
  m.stop = () => { const f = m.frames; m.frames = null; return f; };
  const gl = WebGL2RenderingContext.prototype;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const draw = gl[name];
    gl[name] = function (...a) { if (m.draws) draw.apply(this, a); };
  }
  const link = gl.linkProgram;
  gl.linkProgram = function (p) {
    m.programs++;
    const from = performance.now();
    link.call(this, p);
    if (m.waits) { this.getProgramParameter(p, 0x8b82); m.linking += performance.now() - from; }
  };
  // What is in the memory of the graphics chip
  const size = new WeakMap(), bound = new Map();
  const note = (kind, thing, bytes) => { if (!thing) return; m[kind] += bytes - (size.get(thing) ?? 0); size.set(thing, bytes); };
  const free = (kind) => (thing) => { if (thing && size.has(thing)) { m[kind] -= size.get(thing); size.delete(thing); } };
  const BYTES = { 0x8058: 4, 0x8c43: 4, 0x8051: 3, 0x8c41: 3, 0x881a: 8, 0x8814: 16, 0x8229: 1, 0x822b: 2, 0x822d: 2, 0x822f: 4, 0x8c3a: 4, 0x81a5: 2, 0x81a6: 4, 0x88f0: 4, 0x8cac: 4, 0x8cad: 8, 0x8230: 8, 0x822e: 4, 0x1908: 4, 0x1907: 3, 0x8d62: 2, 0x8236: 4 };
  const wrap = (name, after) => { const f = gl[name]; if (f) gl[name] = function (...a) { const r = f.apply(this, a); after.call(this, ...a); return r; }; };
  const TEX = { 0x0de1: 0x8069, 0x8513: 0x8514, 0x8c1a: 0x8c1d, 0x806f: 0x806a };
  const binding = (c, target) => c.getParameter(TEX[target] ?? 0x8514);
  wrap('texStorage2D', function (target, levels, f, w, h) { let b = 0; for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l); note('tex', binding(this, target), b * (BYTES[f] ?? 4) * (target === 0x8513 ? 6 : 1)); });
  wrap('texStorage3D', function (target, levels, f, w, h, d) { note('tex', binding(this, target), w * h * d * (BYTES[f] ?? 4) * (levels > 1 ? 1.33 : 1)); });
  wrap('texImage2D', function (target, level, f, w, h, _, ...rest) { if (rest.length === 0) [w, h] = [_?.width ?? 0, _?.height ?? 0]; if (level === 0) note('tex', binding(this, target), w * h * (BYTES[f] ?? 4)); });
  wrap('bindBuffer', function (target, b) { bound.set(target, b); });
  wrap('bufferData', function (target, data) { note('buf', bound.get(target), typeof data === 'number' ? data : (data?.byteLength ?? 0)); });
  wrap('bindRenderbuffer', function (_, b) { bound.set('rb', b); });
  wrap('renderbufferStorage', function (_, f, w, h) { note('target', bound.get('rb'), w * h * (BYTES[f] ?? 4)); });
  wrap('renderbufferStorageMultisample', function (_, n, f, w, h) { note('target', bound.get('rb'), Math.max(1, n) * w * h * (BYTES[f] ?? 4)); });
  wrap('deleteTexture', free('tex')); wrap('deleteBuffer', free('buf')); wrap('deleteRenderbuffer', free('target'));
  // Which part of a frame is three.js putting the picture together. The rest is the game itself
  m.watch = () => {
    const { renderer, traffic } = __revereBench.game();
    const render = renderer.render;
    let inside = false;
    renderer.render = function (...a) {
      if (inside) return render.apply(this, a);
      inside = true;
      const from = performance.now();
      try { return render.apply(this, a); } finally {
        inside = false;
        if (m.frames?.length) m.now = (m.now ?? 0) + performance.now() - from;
      }
    };
    // What is drawn in one frame, by what kind of thing it is
    const draw = renderer.renderBufferDirect;
    m.inFrame = () => new Promise((done) => {
      const found = {}, flips = {}, last = new Map();
      const count = function (camera, scene, geometry, material, object, group) {
        const own = Array.isArray(object.material) ? object.material[group?.materialIndex ?? 0] : object.material;
        const above = [];
        for (let o = object; o && o.parent; o = o.parent) if (o.name) above.push(o.name);
        const code = String(own.customProgramCacheKey()).replace(/\s+/g, ' ').replace(/^onBeforeCompile.*\{\s*\}$/, '').replace(/-(v\d+|worn|clean)$/, '').slice(0, 40);
        const key = [scene ? '' : 'shadow', object.isInstancedMesh ? 'many' : '', above.at(-1) ?? '', own.name || own.type.replace(/^Mesh|Material$/g, ''), own.color?.getHexString() ?? '', own.map ? 'picture' : '', own.transparent ? 'clear' : '', code].filter(Boolean).join(' ');
        const points = Math.min(group?.count ?? Infinity, geometry.index ? geometry.index.count : geometry.attributes.position.count);
        const one = (found[key] ??= [0, 0]);
        one[0]++;
        one[1] += (points / 3) * (object.isInstancedMesh ? object.count : geometry.isInstancedBufferGeometry ? geometry.instanceCount : 1);
        // three.js looks for the shader again whenever the same material is used for another kind of thing
        const { color } = geometry.attributes;
        const as = [object.isInstancedMesh ? 'many' : 'one', object.instanceColor ? 'colored' : '', object.isSkinnedMesh ? 'skinned' : '', material.vertexColors && color?.itemSize === 4 ? 'alpha' : ''].filter(Boolean).join(' ');
        if (last.has(material) && last.get(material) !== as) { const k = `${scene ? '' : 'shadow '}${material.type} ${key.replace(/^shadow /, '')}`; (flips[k] ??= [0])[0]++; }
        last.set(material, as);
        return draw.call(this, camera, scene, geometry, material, object, group);
      };
      requestAnimationFrame(() => { renderer.renderBufferDirect = count; requestAnimationFrame(() => { renderer.renderBufferDirect = draw; done([found, flips]); }); });
    });
    // Which materials three.js works out the shader of again, over ten frames: it asks each for its key then
    m.asked = () => new Promise((done) => {
      const found = {}, back = [];
      const { scene } = __revereBench.game(), all = new Set();
      scene.traverse((o) => { for (const x of [o.material, o.customDepthMaterial].flat()) if (x) all.add(x); });
      const listen = (on, name) => {
        const own = Object.hasOwn(on, 'customProgramCacheKey'), was = on.customProgramCacheKey;
        on.customProgramCacheKey = function () { const k = name ?? `${this.type} ${this.name}`; (found[k] ??= [0])[0] += 0.1; return was.call(this); };
        back.push(() => (own ? (on.customProgramCacheKey = was) : delete on.customProgramCacheKey));
      };
      let base = [...all][0];
      while (!Object.hasOwn(base, 'customProgramCacheKey') || all.has(base)) base = Object.getPrototypeOf(base);
      listen(base);
      for (const x of all) listen(x, `${x.type} ${x.name} ${x.color?.getHexString() ?? ''} ${x.map ? 'picture' : ''} ${x.transparent ? 'clear' : ''} ${String(x.customProgramCacheKey()).replace(/\s+/g, ' ').replace(/^onBeforeCompile.*\{\s*\}$/, '').slice(0, 30)}`);
      for (const k in found) delete found[k];
      let left = 11;
      const go = () => { if (--left === 10) for (const k in found) delete found[k]; if (left > 0) requestAnimationFrame(go); else { for (const undo of back.reverse()) undo(); done(found); } };
      requestAnimationFrame(go);
    });
    // The measured drive goes down the middle of the street without running into anybody
    const move = traffic.update;
    traffic.update = function (...a) { const r = move.apply(this, a); r.hit = false; return r; };
  };
})()"""

# Counts what one frame does, for so many frames
STANDING = """async (seconds) => {
  const m = __meter;
  m.now = 0;
  const drawn = [];
  m.start();
  const until = performance.now() + seconds * 1000;
  let before = 0;
  await new Promise((done) => { const go = () => { drawn.push(m.now - before); before = m.now; performance.now() > until ? done() : requestAnimationFrame(go); }; requestAnimationFrame(go); });
  const all = m.stop();
  return { all, drawn };
}"""

DRIVE = """async ([path, speed]) => {
  const m = __meter, bench = __revereBench, { car, renderer } = bench.game(), info = renderer.info.render;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const parts = path.slice(1).map((b, i) => ({ a: path[i], b, long: Math.hypot(b[0] - path[i][0], b[1] - path[i][1]) }));
  bench.setCameraPose(null);
  bench.teleportTo(path[0][0], path[0][1], Math.atan2(path[1][0] - path[0][0], path[0][1] - path[1][1]));
  await wait(3000);
  m.now = 0;
  const calls = [];
  const drawn = [];
  let heading = car.heading, before = 0, from = null;
  const began = performance.now();
  m.start();
  await new Promise((done) => {
    const go = (t) => {
      from ??= t;
      drawn.push(m.now - before);
      before = m.now;
      let left = ((t - from) / 1000) * speed;
      const at = parts.find((p) => left < p.long || void (left -= p.long));
      if (!at) return done();
      const k = left / at.long, dx = (at.b[0] - at.a[0]) / at.long, dz = (at.b[1] - at.a[1]) / at.long;
      const turn = Math.atan2(Math.sin(Math.atan2(dx, -dz) - heading), Math.cos(Math.atan2(dx, -dz) - heading));
      heading += turn * 0.12;
      [car.x, car.z, car.heading, car.vx, car.vz] = [at.a[0] + (at.b[0] - at.a[0]) * k, at.a[1] + (at.b[1] - at.a[1]) * k, heading, dx * speed, dz * speed];
      calls.push([info.calls, info.triangles]); // of the frame before
      requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });
  const all = m.stop(), ended = performance.now();
  await wait(300);
  // Whatever kept the page busy, in a frame or between two of them
  return { all, drawn, calls, long: m.long.filter(([at]) => at >= began && at < ended).map(([, took]) => took) };
}"""

# Changes something and says how long the page stood still for it, all together and in one go
CHANGE = """async ([what, how]) => {
  const m = __meter;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  m.start();
  await wait(400);
  const usual = m.frames.map((f) => f[0]).sort((a, b) => a - b)[m.frames.length >> 1] ?? 0;
  const [programs, from] = [m.programs, performance.now()];
  if (what === 'weather') { const b = document.querySelector(`#weather-picker [data-weather="${how}"]`); if (!b) { m.stop(); return null; } b.click(); }
  else if (what === 'season') { if (!__revereBench.setSeason) { m.stop(); return null; } __revereBench.setSeason(how); }
  else if (what === 'quality') __revereBench.setQuality(how);
  else __revereBench.setTimeOfDay(how);
  const call = performance.now() - from;
  m.start();
  await wait(1500);
  const all = m.stop().map((f) => f[0]);
  return { call, worst: Math.max(call, ...all), extra: call + all.reduce((s, f) => s + Math.max(0, f - usual * 1.5), 0), programs: m.programs - programs };
}"""

TEXT = {".js", ".css", ".html", ".json", ".svg", ".webmanifest", ".txt"}


def kind(path: str) -> str:
    ext = Path(path).suffix
    if path.startswith("loading/"):
        return "loading film"
    if "map-" in path and ext == ".js":
        return "map data"
    if ext in (".js", ".css", ".html", ".wasm"):
        return "code"
    if ext in (".glb", ".bin", ".gltf"):
        return "models"
    if ext in (".webp", ".png", ".jpg", ".hdr", ".svg"):
        return "pictures"
    return "other data"


def sent(file: Path) -> int:
    """How big a file is on its way to the player."""
    data = file.read_bytes()
    if file.suffix not in TEXT:
        return len(data)
    return len(brotli.compress(data, quality=5) if brotli else gzip.compress(data, 6))


def peak_memory(what: str) -> float:
    """The most memory (MB) that a process of the browser ever had."""
    most = 0.0
    for proc in Path("/proc").glob("[0-9]*"):
        try:
            if f"--type={what}" in (proc / "cmdline").read_text():
                most = max(most, int(re.search(r"VmHWM:\s+(\d+)", (proc / "status").read_text())[1]) / 1024)
        except (OSError, TypeError):
            continue
    return most


def heap(cdp: Any) -> dict[str, float]:
    for _ in range(3):
        cdp.send("HeapProfiler.collectGarbage")
    use = cdp.send("Runtime.getHeapUsage")
    return {"objects": use["usedSize"] / 1e6, "arrays": use.get("backingStorageSize", 0) / 1e6}


def screen(args: argparse.Namespace) -> tuple[dict[str, Any], str]:
    opts, query = DEVICES[args.device]
    if args.device == "desktop":
        opts = {**opts, "viewport": {"width": 960, "height": 600}}
    return opts, query


def middle(values: list[float]) -> float:
    return statistics.median(values) if values else 0.0


def about(run: dict[str, Any], skip: int = 0) -> dict[str, float]:
    """What a list of frames comes to (ms)."""
    whole = [f[0] for f in run["all"]][skip:]
    drawn = run["drawn"][skip:]
    order = sorted(whole)
    grown = [max(0, b[2] - a[2]) for a, b in zip(run["all"][skip:], run["all"][skip + 1 :])]
    return {
        "script ms": middle(whole),
        "mean ms": statistics.fmean(whole),
        "of it three.js": middle(drawn),
        "99 of 100 below": order[int(len(order) * 0.99)] if order else 0,
        "worst": order[-1] if order else 0,
        "over 25 ms": sum(f > 25 for f in whole),
        "made per frame kB": statistics.fmean(grown) / 1024 if grown else 0,
        "frames": len(whole),
    }


def look(page: Page, spot: str) -> None:
    x, z, yaw = SPOTS[spot]
    page.evaluate("p => { __revereBench.setCameraPose(p); __revereBench.game().npcs.initAround(p.x, p.z); }", {"x": x, "z": z, "yaw": yaw, "y": 2.4, "pitch": -0.05, "fov": 60})


def measure(p: Any, folder: Path, args: argparse.Namespace, waits: bool) -> dict[str, float]:
    opts, query = screen(args)
    out: dict[str, float] = {}
    browser = launch(p, "--enable-precise-memory-info", "--js-flags=--expose-gc")
    page = browser.new_context(**opts).new_page()
    page.set_default_timeout(300_000)
    page.add_init_script(SAME_RANDOM)
    page.add_init_script(LOADING_STEPS)
    page.add_init_script(METER)
    if waits:
        page.add_init_script("__meter.waits = true")
    errors = watch_errors(page)
    asked: list[tuple[float, str]] = []
    start = time.monotonic()
    page.on("request", lambda r: asked.append((time.monotonic(), re.sub(r"^https?://[^/]+/|\?.*", "", r.url))))
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")
    if args.mbit:
        cdp.send("Network.enable")
        cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 40, "downloadThroughput": args.mbit * 125_000, "uploadThroughput": 1_000_000})
    page.goto(f"{serve(folder)}?bench=1&errors=0&quality={args.quality}{query}{args.query and '&' + args.query}")
    wait_ready(page)
    ready = time.monotonic()
    at = page.evaluate("() => performance.now()")
    metrics = {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}
    out["load: ready s"] = page.evaluate("() => __revereBench.startupMs") / 1000
    out["load: script s"] = metrics["ScriptDuration"]
    out["load: all work s"] = metrics["TaskDuration"]
    long = [d for t, d in page.evaluate("() => __meter.long") if t < at]
    out["load: longest task ms"] = max(long, default=0)
    out["load: second longest ms"] = sorted(long)[-2] if len(long) > 1 else 0
    out["load: blocked s"] = sum(d - 50 for d in long) / 1000
    out["load: shaders"] = page.evaluate("() => __meter.programs")
    if waits:
        out["load: compiling s"] = page.evaluate("() => __meter.linking") / 1000
    steps, end = page.evaluate("() => [window.__steps ?? [], __revereBench.startupMs]")
    for (what, t0), t1 in zip(steps, [t for _, t in steps[1:]] + [end]):
        out[f"step: {what[:44]}"] = out.get(f"step: {what[:44]}", 0) + (t1 - t0) / 1000

    page.evaluate("() => { __meter.draws = false; __meter.watch(); }")
    page.wait_for_timeout(args.settle * 1000)
    for until, name in ((ready, "first"), (time.monotonic(), "all")):
        got = {path for t, path in asked if start <= t <= until}
        sizes: dict[str, int] = defaultdict(int)
        for path in got:
            file = folder / (path or "index.html")
            if file.is_file():
                sizes[kind(path or "index.html")] += sent(file)
        for what, size in sizes.items():
            out[f"download {name}: {what} MB"] = size / 1e6
        out[f"download {name}: total MB"] = sum(sizes.values()) / 1e6
    out["memory: page at most MB"] = peak_memory("renderer")
    out["memory: graphics process at most MB"] = peak_memory("gpu-process")
    if waits:
        out["shaders: after a while"] = page.evaluate("() => __meter.programs")
    for what, mb in heap(cdp).items():
        out[f"memory: {what} MB"] = mb

    for spot in SPOTS:
        look(page, spot)
        frames(page, 40)
        page.wait_for_timeout(1200)
        snap = page.evaluate("() => __revereBench.getSnapshot()")
        out[f"{spot}: draw calls"] = snap["drawCalls"]
        out[f"{spot}: thousand triangles"] = snap["triangles"] / 1000
        if spot in STAND:
            for what, value in about(page.evaluate(STANDING, 3), 2).items():
                if what in ("script ms", "of it three.js", "99 of 100 below", "made per frame kB"):
                    out[f"{spot}: {what}"] = value
    out["chip: pictures MB"], out["chip: shapes MB"], out["chip: screens MB"] = [v / 1e6 for v in page.evaluate("() => [__meter.tex, __meter.buf, __meter.target]")]
    out["chip: how many pictures"], out["chip: how many shapes"], out["shaders: at all spots"] = page.evaluate("() => { const s = __revereBench.getSnapshot(); return [s.textures, s.geometries, s.programs]; }")

    for name, path in DRIVES.items():
        run = page.evaluate(DRIVE, [path, SPEED])
        for what, value in about(run, 3).items():
            out[f"drive {name}: {what}"] = value
        out[f"drive {name}: pauses over 50 ms"] = len(run["long"])
        out[f"drive {name}: longest pause ms"] = max(run["long"], default=0)
        out[f"drive {name}: draw calls"] = statistics.fmean(c for c, _ in run["calls"][3:])
        out[f"drive {name}: thousand triangles"] = statistics.fmean(t for _, t in run["calls"][3:]) / 1000
    for what, mb in heap(cdp).items():
        out[f"memory after the drives: {what} MB"] = mb
    out["chip after the drives: pictures MB"], out["chip after the drives: shapes MB"] = [v / 1e6 for v in page.evaluate("() => [__meter.tex, __meter.buf]")]

    look(page, "shirley")
    page.wait_for_timeout(1500)
    changes = [("time", "night"), ("time", "golden"), ("time", "day"), ("weather", "rain"), ("weather", "snow"), ("weather", "clear"), ("season", "winter"), ("season", "summer"), ("quality", "low"), ("quality", args.quality)]
    for what, how in changes:
        done = page.evaluate(CHANGE, [what, how])
        if done:
            for k, v in done.items():
                out[f"change to {how}: {'new shaders' if k == 'programs' else k + ' ms'}"] = v

    if not waits:
        page.evaluate("() => (__meter.draws = true)")
        for spot in STAND:
            look(page, spot)
            page.wait_for_timeout(600)
            out[f"{spot}: picture in software ms"] = page.evaluate(
                """async () => {
                  const { renderer } = __revereBench.game(), gl = renderer.getContext(), dot = new Uint8Array(4);
                  const next = () => new Promise((r) => requestAnimationFrame(() => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot); r(performance.now()); }));
                  for (let i = 0; i < 2; i++) await next();
                  const t = [];
                  let from = await next();
                  for (let i = 0; i < 3; i++) { const now = await next(); t.push(now - from); from = now; }
                  return t.sort((a, b) => a - b)[1];
                }"""
            )
    for e in errors[:3]:
        print("    ERROR", e.replace("\n", " ")[:300], flush=True)
    out["errors"] = len(errors)
    browser.close()
    return out


def compare(args: argparse.Namespace) -> None:
    builds = {"old": args.old, "new": args.new}
    found: dict[str, dict[str, list[float]]] = {name: defaultdict(list) for name in builds}
    with sync_playwright() as p:
        for turn in range(args.rounds + 1):
            # The last round waits for each shader by itself, which says how long they take but slows down everything else
            waits = turn == args.rounds
            for name in list(builds) if turn % 2 == 0 else list(builds)[::-1]:
                t = time.monotonic()
                got = measure(p, builds[name], args, waits)
                print(f"round {turn + 1} {name}: ready after {got['load: ready s']:.1f} s, measured in {time.monotonic() - t:.0f} s", flush=True)
                for k, v in got.items():
                    if not waits or "shaders" in k or "compiling" in k:
                        found[name][k].append(v)
    print(f"\n== {args.device}, {args.quality} {args.query}, {args.rounds} rounds, the middle one of each   (spread: the farthest from it)")
    print(f"   {'':58} {'old':>10} {'new':>10} {'':>8}")
    keys = list(dict.fromkeys([*found["new"], *found["old"]]))
    for k in keys:
        a, b = found["old"].get(k, []), found["new"].get(k, [])
        spread = max((max(abs(v - middle(x)) for v in x) for x in (a, b) if x), default=0)
        x, y = middle(a), middle(b)
        more = f"{(y / x - 1) * 100:+6.1f}%" if x and a and b else ""
        print(f"   {k:58} {x if a else float('nan'):10.2f} {y if b else float('nan'):10.2f} {more:>8}   ({spread:.2f})", flush=True)


def profile(args: argparse.Namespace) -> None:
    spec = importlib.util.spec_from_file_location("profile_game", Path(__file__).with_name("profile-game.py"))
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    opts, query = screen(args)
    told: dict[str, dict[str, tuple[dict[str, float], dict[str, float], float]]] = defaultdict(dict)
    hitches: dict[str, tuple[int, int, dict[str, float], list[str]]] = {}
    drawn: dict[str, dict[str, list[dict[str, list[float]]]]] = defaultdict(dict)
    shaders: dict[str, dict[str, int]] = {}
    between: dict[str, dict[str, tuple[int, float, list[str]]]] = defaultdict(dict)
    with sync_playwright() as p:
        for name, folder in (("old", args.old), ("new", args.new)):
            browser = launch(p, "--enable-precise-memory-info", "--js-flags=--expose-gc")
            page = browser.new_context(**opts).new_page()
            page.set_default_timeout(300_000)
            page.add_init_script(SAME_RANDOM)
            page.add_init_script(METER)
            cdp = page.context.new_cdp_session(page)
            cdp.send("Profiler.enable")

            def record(title: str, run: Any, every: int, per: str = "") -> None:
                cdp.send("Profiler.setSamplingInterval", {"interval": every})
                cdp.send("Profiler.start")
                n = run() or 1
                taken = cdp.send("Profiler.stop")["profile"]
                if title == "driving":
                    hitches[name] = slow_frames(taken, args.slow)
                if title in ("driving", "the 15 s after"):
                    between[title][name] = between_frames(taken, 15)
                _, own, whole = tool.by_function(taken)
                short = lambda t: {k: v / n for k, v in merged(t).items()}
                told[f"{title}{per}"][name] = (short(own), short(whole), n)

            def load() -> None:
                page.goto(f"{serve(folder)}?bench=1&errors=0&quality={args.quality}{query}{args.query and '&' + args.query}")
                wait_ready(page)

            def drive() -> int:
                return sum(len(page.evaluate(DRIVE, [path, SPEED])["all"]) for path in DRIVES.values())

            def stand() -> int:
                return len(page.evaluate(STANDING, 6)["all"])

            record("loading", load, 1000)
            page.evaluate("() => { __meter.draws = false; __meter.watch(); }")
            record("the 15 s after", lambda: page.wait_for_timeout(15_000), 1000)
            look(page, "shirley")
            page.wait_for_timeout(2500)
            record("standing on Shirley Avenue", stand, 250, ", per frame")
            for spot in ("shirley", "broadway-mid", "broadway-hall"):
                look(page, spot)
                page.wait_for_timeout(2500)
                drawn[spot][name] = page.evaluate("async () => [...(await __meter.inFrame()), await __meter.asked()]")
            record("driving", drive, 250, ", per frame")
            shaders[name] = programs(page.evaluate("() => __revereBench.game().renderer.info.programs.map((p) => p.cacheKey)"))
            for what, how in (("time", "night"), ("weather", "rain"), ("weather", "clear")):
                record(f"change to {how}", lambda what=what, how=how: void(page.evaluate(CHANGE, [what, how])), 500)

            page.evaluate(DRIVE, [DRIVES["Broadway"][:3], SPEED])
            cdp.send("HeapProfiler.collectGarbage")
            cdp.send("HeapProfiler.startSampling", {"samplingInterval": 2048, "includeObjectsCollectedByMajorGC": True, "includeObjectsCollectedByMinorGC": True})
            n = len(page.evaluate(DRIVE, [DRIVES["Broadway"][3:], SPEED])["all"])
            made: dict[str, float] = defaultdict(float)
            stack = [cdp.send("HeapProfiler.stopSampling")["profile"]["head"]]
            while stack:
                node = stack.pop()
                made[node["callFrame"]["functionName"] or f"(anonymous {node['callFrame']['lineNumber'] + 1})"] += node["selfSize"] / 1024 / n
                stack.extend(node["children"])
            told["memory made while driving, kB per frame"][name] = (dict(made), {}, n)
            browser.close()
    for spot, both in drawn.items():
        for part, i, what in ((0, 0, "draw calls"), (0, 1, "triangles"), (1, 0, "shaders looked for again"), (2, 0, "materials asked for their shader again, per frame")):
            side_by_side(f"{args.device} {args.quality}, {what} at {spot}", *({k: v[i] for k, v in both[name][part].items()} for name in ("old", "new")), 40 if part == 0 else 24, 0 if i == 0 else 2000)
    side_by_side(f"{args.device} {args.quality}, shaders by kind", shaders["old"], shaders["new"], 70)
    for title, both in between.items():
        for name, (count, whole, worst) in both.items():
            print(f"\n== {args.device} {args.quality}, {name}, {title}: {count} times over 15 ms of work between two frames, {whole:.0f} ms in all")
            for line in worst:
                print(f"   {line[:260]}")
    for name, (slow, of, more, worst) in hitches.items():
        print(f"\n== {args.device} {args.quality}, {name}: {slow} of {of} frames on the drives took over {args.slow:.0f} ms. What they do more of than the others, ms each:")
        for k, v in sorted(more.items(), key=lambda t: -t[1])[:36]:
            print(f"   {v:8.2f}  {k[:90]}")
        for line in worst:
            print(f"   worst: {line[:400]}")
    for title, both in told.items():
        old, new = both["old"], both["new"]
        busy = [sum(v for k, v in t[0].items() if k not in ("(idle)", "(root)", "(program)")) for t in (old, new)]
        print(f"\n== {args.device} {args.quality} {args.query}, {title}: {busy[0]:.2f} old, {busy[1]:.2f} new")
        for part, what in ((0, "in the function itself"), (1, "with everything it calls")):
            if not new[part]:
                continue
            print(f"   {what:52} {'old':>9} {'new':>9} {'more':>9}")
            names = sorted({*old[part], *new[part]} - {"(idle)", "(root)"}, key=lambda k: -max(new[part].get(k, 0), abs(new[part].get(k, 0) - old[part].get(k, 0))))
            for k in names[: args.top]:
                a, b = old[part].get(k, 0), new[part].get(k, 0)
                print(f"   {k[:52]:52} {a:9.3f} {b:9.3f} {b - a:+9.3f}")


# How long one picture takes in software, and how much of that each kind of thing is: it is drawn without them, one after the other
WEIGH = """async (rounds) => {
  const { scene, renderer, world, npcs } = __revereBench.game(), gl = renderer.getContext(), dot = new Uint8Array(4);
  const kinds = {
    people: (o) => under(o, npcs.group),
    trees: (o, code) => code.includes('mapped-trees'),
    street: (o, code) => code.includes('pbr-road'),
    sidewalk: (o, code) => code.includes('sidewalk'),
    'lots and driveways': (o, code) => code.includes('revere-lots'),
    ground: (o, code) => code.includes('uGrassTex'),
    buildings: (o) => under(o, world.buildingsGroup),
    'far away': (o, code) => code.includes('hazy'),
    'instances (cars, poles, plants...)': (o, code) => o.isInstancedMesh && !code.includes('mapped-trees'),
    'the rest': () => true,
  };
  const under = (o, group) => { for (; o; o = o.parent) if (o === group) return true; return false; };
  const sorted = Object.fromEntries(Object.keys(kinds).map((k) => [k, []]));
  scene.traverseVisible((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return;
    const code = [o.material].flat().map((m) => String(m.customProgramCacheKey())).join(' ');
    sorted[Object.keys(kinds).find((k) => kinds[k](o, code))].push(o);
  });
  const next = () => new Promise((r) => requestAnimationFrame(() => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot); r(performance.now()); }));
  const time = async () => { await next(); const from = await next(); return (await next()) - from; };
  __meter.draws = true;
  await time();
  const [all, without] = [[], Object.fromEntries(Object.keys(kinds).map((k) => [k, []]))];
  for (let i = 0; i < rounds; i++) {
    all.push(await time());
    for (const [k, list] of Object.entries(sorted)) {
      const was = list.map((o) => o.layers.mask);
      for (const o of list) o.layers.mask = 0;
      without[k].push(await time());
      list.forEach((o, i) => (o.layers.mask = was[i]));
    }
  }
  __meter.draws = false;
  const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
  const whole = mid(all);
  return { 'the whole picture': whole, ...Object.fromEntries(Object.entries(without).map(([k, l]) => [k, whole - mid(l)])) };
}"""


def programs(keys: list[str]) -> dict[str, int]:
    """How many shaders there are of each kind: what they are for, what is switched on in them, and which code of ours is in them."""
    out: dict[str, int] = defaultdict(int)
    for key in keys:
        head, _, tail = re.sub(r"\s+", " ", key).partition(",highp,")
        own = re.split(r",srgb(?:-linear)?,|,,", tail)[-1]
        own = "" if re.match(r"onBeforeCompile\(.*\{ ?\}$", own) else own[:50]
        out[f"{head[:50]} | {own}"] += 1
    return out


def slow_frames(profile: dict[str, Any], over: float) -> tuple[int, int, dict[str, float], list[str]]:
    """What frames that take longer than so many milliseconds do more of than the others, and the worst of them."""
    nodes = {n["id"]: n for n in profile["nodes"]}
    above = {c: n["id"] for n in profile["nodes"] for c in n.get("children", [])}
    chain: dict[int, tuple[str, ...]] = {}

    def names(i: int) -> tuple[str, ...]:
        if i not in chain:
            f = nodes[i]["callFrame"]
            up = names(above[i]) if i in above else ()
            chain[i] = (*up, f["functionName"] or f"(anonymous {f['lineNumber'] + 1})")
        return chain[i]

    found: list[dict[str, float]] = []
    now: dict[str, float] | None = None
    gap = 0.0
    for i, dt in zip(profile["samples"], profile["timeDeltas"]):
        ms, path = dt / 1000, names(i)
        inside = "gameFrame" in path
        if inside and now is None:
            now = defaultdict(float)
            found.append(now)
        if now is None:
            continue
        if inside or path[-1] == "(garbage collector)":
            gap = 0
            now["all"] += ms
            for name in set(path[path.index("gameFrame") + 1 :] if inside else path[-1:]):
                now[name] += ms
        else:
            gap += ms
            if gap > 1:
                now = None
    slow = sorted((f for f in found if f["all"] > over), key=lambda f: -f["all"])
    rest = [f for f in found if f["all"] <= over]
    more: dict[str, float] = {}
    for name in {k for f in slow for k in f}:
        more[name] = sum(f.get(name, 0) for f in slow) / max(1, len(slow)) - sum(f.get(name, 0) for f in rest) / max(1, len(rest))
    worst = [" ".join(f"{k} {v:.0f}" for k, v in sorted(f.items(), key=lambda t: -t[1])[:14]) for f in slow[:6]]
    return len(slow), len(found), more, worst


def between_frames(profile: dict[str, Any], over: float) -> tuple[int, float, list[str]]:
    """Work in one go that is not part of a frame, such as unpacking a model that has arrived: how often it takes longer than so many milliseconds."""
    nodes = {n["id"]: n for n in profile["nodes"]}
    above = {c: n["id"] for n in profile["nodes"] for c in n.get("children", [])}
    found: list[dict[str, float]] = []
    now: dict[str, float] | None = None
    for i, dt in zip(profile["samples"], profile["timeDeltas"]):
        path = set()
        while i in above:
            f = nodes[i]["callFrame"]
            path.add(f["functionName"] or f"(anonymous {f['lineNumber'] + 1})")
            i = above[i]
        if "gameFrame" in path or path & {"(idle)", "(program)"} or not path:
            now = None
            continue
        if now is None:
            now = defaultdict(float)
            found.append(now)
        now["all"] += dt / 1000
        for name in path:
            now[name] += dt / 1000
    long = sorted((f for f in found if f["all"] > over), key=lambda f: -f["all"])
    return len(long), sum(f["all"] for f in found), [" ".join(f"{k} {v:.0f}" for k, v in sorted(f.items(), key=lambda t: -t[1])[:12]) for f in long[:8]]


def side_by_side(title: str, old: dict[str, float], new: dict[str, float], top: int, less: float = 0) -> None:
    print(f"\n== {title}: {sum(old.values()):.0f} old, {sum(new.values()):.0f} new")
    again = "again" in title
    for k in sorted({*old, *new}, key=lambda k: -max(old.get(k, 0), new.get(k, 0)) if again else -abs(new.get(k, 0) - old.get(k, 0)))[:top]:
        if again or abs(new.get(k, 0) - old.get(k, 0)) > less:
            print(f"   {k[:110]:110} {old.get(k, 0):9.0f} {new.get(k, 0):9.0f} {new.get(k, 0) - old.get(k, 0):+9.0f}")


def weigh(args: argparse.Namespace) -> None:
    opts, query = DEVICES[args.device]
    if args.device == "desktop":
        opts = {**opts, "viewport": {"width": 560, "height": 350}}
    told: dict[str, dict[str, dict[str, float]]] = defaultdict(dict)
    with sync_playwright() as p:
        for name, folder in (("old", args.old), ("new", args.new)):
            browser = launch(p)
            page = browser.new_context(**opts).new_page()
            page.set_default_timeout(1_200_000)
            page.add_init_script(SAME_RANDOM)
            page.add_init_script(METER)
            page.goto(f"{serve(folder)}?bench=1&errors=0&quality={args.quality}{query}{args.query and '&' + args.query}")
            wait_ready(page)
            page.evaluate("() => { __meter.draws = false; __meter.watch(); }")
            page.wait_for_timeout(args.settle * 1000)
            for spot in ("shirley", "boulevard", "shawmut"):
                look(page, spot)
                page.wait_for_timeout(2500)
                told[spot][name] = page.evaluate(WEIGH, args.rounds)
            browser.close()
    for spot, both in told.items():
        print(f"\n== {args.device} {args.quality} {args.query}, one picture at {spot} in software, and what each kind of thing in it takes (ms)")
        for k in both["new"]:
            print(f"   {k:40} {both['old'][k]:9.0f} {both['new'][k]:9.0f} {both['new'][k] - both['old'][k]:+9.0f}", flush=True)


def void(_: Any) -> None:
    return None


def merged(times: dict[str, float]) -> dict[str, float]:
    """The same function in both builds, although it is on another line. Those without a name keep theirs."""
    out: dict[str, float] = defaultdict(float)
    for label, ms in times.items():
        name = label.rsplit(" ", 1)[0] if ":" in label and not label.startswith("(anonymous)") else label
        out[name] += ms
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("old", type=Path)
    ap.add_argument("new", type=Path)
    ap.add_argument("--device", choices=list(DEVICES), default="desktop")
    ap.add_argument("--quality", default="medium")
    ap.add_argument("--rounds", type=int, default=3)
    ap.add_argument("--settle", type=int, default=20, help="seconds after the start until models that come later are there")
    ap.add_argument("--mbit", type=int, default=0, help="as fast as this connection")
    ap.add_argument("--query", default="", help="more for the address, such as season=winter")
    ap.add_argument("--profile", action="store_true")
    ap.add_argument("--weigh", action="store_true", help="how much of a picture each kind of thing is, drawn in software")
    ap.add_argument("--top", type=int, default=45)
    ap.add_argument("--slow", type=float, default=24, help="with --profile, looks into frames that take longer than this (ms)")
    args = ap.parse_args()
    (profile if args.profile else weigh if args.weigh else compare)(args)


if __name__ == "__main__":
    main()
