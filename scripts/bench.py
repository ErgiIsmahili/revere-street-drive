#!/usr/bin/env python3
"""
Automated headless Chromium WebGL benchmark & visual capture harness for Revere Street Drive.
Serves dist/ over localhost, visits the 4 canonical Revere spots (+ mobile HUD layout check),
measures startupMs, FPS, 1% low FPS, draw calls, triangles, geometries, textures, JS heap,
console/WebGL errors, saves screenshots to bench-shots/, and writes benchmark.json.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
SHOTS_DIR = ROOT / "bench-shots"
OUT_JSON = ROOT / "benchmark.json"

CANONICAL_SPOTS = [
    {"id": "city-hall", "label": "Broadway · City Hall", "shot": "01-broadway-city-hall.png"},
    {"id": "library", "label": "Beach St Houses", "shot": "02-beach-st-houses.png"},
    {"id": "hill-park-courts", "label": "Hill Park Courts", "shot": "03-hill-park-courts.png"},
    {"id": "revere-beach-blvd", "label": "Revere Beach Blvd", "shot": "04-revere-beach-blvd.png"},
]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


def start_static_server(directory: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(directory))
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def get_bundle_sizes() -> dict[str, float]:
    sizes: dict[str, float] = {}
    total_bytes = 0
    js_bytes = 0
    css_bytes = 0
    for p in DIST_DIR.rglob("*"):
        if p.is_file():
            sz = p.stat().st_size
            total_bytes += sz
            if p.suffix == ".js":
                js_bytes += sz
            elif p.suffix == ".css":
                css_bytes += sz
    sizes["totalKb"] = round(total_bytes / 1024, 1)
    sizes["jsKb"] = round(js_bytes / 1024, 1)
    sizes["cssKb"] = round(css_bytes / 1024, 1)
    return sizes


def sample_spot(page: Any, spot: dict[str, str], warmup_frames: int = 1, min_frames: int = 3, max_frames: int = 24, budget_ms: int = 2500) -> dict[str, Any]:
    print(f"  Sampling {spot['label']}...", flush=True)
    ok = page.evaluate("(id) => window.__revereBench.teleportToLandmark(id)", spot["id"])
    if not ok:
        raise RuntimeError(f"Failed to teleport to landmark '{spot['id']}'")

    # Warm up frames so camera & world chunks settle
    page.evaluate(
        """(n) => new Promise((resolve) => {
            let count = 0;
            const step = () => {
                if (++count >= n) resolve();
                else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        })""",
        warmup_frames,
    )

    page.evaluate("() => window.__revereBench.resetSamples()")

    # Adaptive sampling: collect at least min_frames, up to max_frames or budget_ms
    page.evaluate(
        """({ minFrames, maxFrames, budgetMs }) => new Promise((resolve) => {
            const start = performance.now();
            let count = 0;
            const step = () => {
                count++;
                const elapsed = performance.now() - start;
                if (count >= maxFrames || (count >= minFrames && elapsed >= budgetMs)) {
                    resolve();
                } else {
                    requestAnimationFrame(step);
                }
            };
            requestAnimationFrame(step);
        })""",
        {"minFrames": min_frames, "maxFrames": max_frames, "budgetMs": budget_ms},
    )

    snap = page.evaluate("() => window.__revereBench.getSnapshot()")
    shot_path = SHOTS_DIR / spot["shot"]
    page.screenshot(path=str(shot_path))
    snap["spotId"] = spot["id"]
    snap["label"] = spot["label"]
    snap["screenshot"] = str(shot_path.relative_to(ROOT))
    print(
        f"    -> FPS={snap['avgFps']} ({snap['avgFrameMs']}ms) calls={snap['drawCalls']} tris={snap['triangles']:,}",
        flush=True,
    )
    return snap


def check_mobile_hud(browser: Any, base_url: str) -> dict[str, Any]:
    print("  Checking mobile HUD (390x844)...", flush=True)
    ctx = browser.new_context(
        viewport={"width": 390, "height": 844},
        has_touch=True,
        is_mobile=True,
        device_scale_factor=1,
    )
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    page.goto(f"{base_url}/?bench=1", wait_until="domcontentloaded", timeout=120000)
    page.wait_for_function("() => Boolean(window.__revereBench && window.__revereBench.ready)", timeout=120000)
    page.wait_for_timeout(450)

    layout = page.evaluate(
        """() => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const ids = ['hud-topbar', 'hud-bottom'];
            const rects = {};
            let overflow = false;
            for (const id of ids) {
                const el = document.getElementById(id);
                if (!el) continue;
                const r = el.getBoundingClientRect();
                rects[id] = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
                if (r.right > vw + 2 || r.bottom > vh + 2 || r.left < -2) overflow = true;
            }
            const top = rects['hud-topbar'];
            const bot = rects['hud-bottom'];
            const overlap = Boolean(top && bot && top.y + top.h > bot.y + 2);
            return { vw, vh, rects, overflow, overlap };
        }"""
    )
    page.screenshot(path=str(SHOTS_DIR / "05-mobile-hud.png"))
    ctx.close()
    return {"layout": layout, "errors": errors}


def main() -> int:
    if not DIST_DIR.exists():
        print("ERROR: dist/ not found. Run `npm run build` first.", file=sys.stderr)
        return 1

    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    httpd, port = start_static_server(DIST_DIR)
    base_url = f"http://127.0.0.1:{port}"

    console_errors: list[str] = []
    page_errors: list[str] = []

    chrome_exe = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
    launch_args = [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--no-sandbox",
        "--disable-dev-shm-usage",
    ]

    try:
        with sync_playwright() as p:
            launch_kwargs: dict[str, Any] = {"headless": True, "args": launch_args}
            if chrome_exe:
                launch_kwargs["executable_path"] = chrome_exe
            browser = p.chromium.launch(**launch_kwargs)

            context = browser.new_context(viewport={"width": 1024, "height": 576}, device_scale_factor=1)
            page = context.new_page()
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
            )

            print("Launching Revere Street Drive benchmark...", flush=True)
            t0 = time.monotonic()
            page.goto(f"{base_url}/?bench=1", wait_until="domcontentloaded", timeout=120000)
            try:
                page.wait_for_function(
                    "() => Boolean(window.__revereBench && window.__revereBench.ready)",
                    timeout=120000,
                )
            except Exception:
                print("Console errors before timeout:", console_errors, file=sys.stderr)
                print("Page errors before timeout:", page_errors, file=sys.stderr)
                raise
            # Let initial loading overlay hide
            page.wait_for_timeout(400)
            wall_load_ms = round((time.monotonic() - t0) * 1000)
            print(f"Loaded in {wall_load_ms} ms", flush=True)

            spots_results: list[dict[str, Any]] = []
            for spot in CANONICAL_SPOTS:
                res = sample_spot(page, spot)
                spots_results.append(res)

            # Also capture Golden Hour at Revere Beach Blvd for visual atmosphere check
            page.evaluate("() => window.__revereBench.setTimeOfDay('golden')")
            page.evaluate(
                """() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))"""
            )
            page.screenshot(path=str(SHOTS_DIR / "06-revere-beach-golden.png"))
            page.evaluate("() => window.__revereBench.setTimeOfDay('day')")

            # Mobile viewport HUD layout check (reuses loaded WebGL world for fast CI feedback!)
            print("  Checking mobile HUD (390x844)...", flush=True)
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(350)
            mobile_layout = page.evaluate(
                """() => {
                    const vw = window.innerWidth;
                    const vh = window.innerHeight;
                    const ids = ['hud-topbar', 'hud-bottom'];
                    const rects = {};
                    let overflow = false;
                    for (const id of ids) {
                        const el = document.getElementById(id);
                        if (!el) continue;
                        const r = el.getBoundingClientRect();
                        rects[id] = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
                        if (r.right > vw + 2 || r.bottom > vh + 2 || r.left < -2) overflow = true;
                    }
                    const top = rects['hud-topbar'];
                    const bot = rects['hud-bottom'];
                    const overlap = Boolean(top && bot && top.y + top.h > bot.y + 2);
                    return { vw, vh, rects, overflow, overlap };
                }"""
            )
            page.screenshot(path=str(SHOTS_DIR / "05-mobile-hud.png"))
            mobile_res = {"layout": mobile_layout, "errors": []}

            context.close()
            browser.close()
    finally:
        httpd.shutdown()

    avg_fps = round(sum(s["avgFps"] for s in spots_results) / max(1, len(spots_results)), 1)
    avg_calls = round(sum(s["drawCalls"] for s in spots_results) / max(1, len(spots_results)), 1)
    avg_tris = round(sum(s["triangles"] for s in spots_results) / max(1, len(spots_results)))
    startup_ms = spots_results[0]["startupMs"] if spots_results else 0
    geometries = spots_results[-1]["geometries"] if spots_results else 0
    textures = spots_results[-1]["textures"] if spots_results else 0
    webgl_errors = sum(s["webglErrorCount"] for s in spots_results)

    report = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "bundle": get_bundle_sizes(),
        "wallLoadMs": wall_load_ms,
        "summary": {
            "startupMs": startup_ms,
            "avgFps": avg_fps,
            "avgDrawCalls": avg_calls,
            "avgTriangles": avg_tris,
            "geometries": geometries,
            "textures": textures,
            "consoleErrors": len(console_errors) + len(mobile_res["errors"]),
            "pageErrors": len(page_errors),
            "webglErrors": webgl_errors,
            "mobileHudOk": (not mobile_res["layout"]["overflow"]) and (not mobile_res["layout"]["overlap"]),
        },
        "spots": spots_results,
        "mobile": mobile_res,
        "errors": {
            "console": console_errors,
            "page": page_errors,
            "mobile": mobile_res["errors"],
        },
    }

    OUT_JSON.write_text(json.dumps(report, indent=2) + "\n")

    print("\n=== Revere Street Drive Benchmark ===")
    print(
        f"Startup: {startup_ms} ms (wall {wall_load_ms} ms) | "
        f"Bundle: {report['bundle']['jsKb']} kB JS ({report['bundle']['totalKb']} kB total)"
    )
    print(
        f"Avg FPS: {avg_fps} | Draw Calls: {avg_calls} | Triangles: {avg_tris:,} | "
        f"Geom: {geometries} | Tex: {textures}"
    )
    print(
        f"Errors: console={report['summary']['consoleErrors']} "
        f"page={report['summary']['pageErrors']} webgl={webgl_errors} | "
        f"Mobile HUD OK: {report['summary']['mobileHudOk']}"
    )
    print("\nPer-spot breakdown:")
    for s in spots_results:
        print(
            f"  - {s['label']:<22} FPS={s['avgFps']:>5.1f} (1%={s['onePercentLowFps']:>4.1f}) "
            f"calls={s['drawCalls']:>4} tris={s['triangles']:>9,} heap={s['jsHeapMb']}MB"
        )

    if console_errors or page_errors or webgl_errors > 0 or mobile_res["errors"]:
        print("\nERRORS DETECTED:", json.dumps(report["errors"], indent=2), file=sys.stderr)
        return 2
    if not report["summary"]["mobileHudOk"]:
        print("\nMOBILE HUD LAYOUT ISSUE:", json.dumps(mobile_res["layout"], indent=2), file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
