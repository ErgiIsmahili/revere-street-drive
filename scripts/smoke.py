#!/usr/bin/env python3
"""
Plays the built game for a few minutes in headless Chrome, as a desktop and as a phone.

    npm run build && npm run verify:play

Fails on any script or WebGL error, a black or blank picture, a car that will not drive, or phone mode
looking different from the full version (which would mean its smaller pictures did not arrive).
"""

from __future__ import annotations

import argparse
import functools
import http.server
import os
import sys
import threading
import time
from io import BytesIO
from pathlib import Path
from typing import Any

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
SHOTS = ROOT / "bench-shots"

IPHONE = {
    "viewport": {"width": 390, "height": 700},
    "device_scale_factor": 1,
    "is_mobile": True,
    "has_touch": True,
    "user_agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
}
DESKTOP = {"viewport": {"width": 390, "height": 700}, "device_scale_factor": 1}
SPOTS = ["revere-beach-blvd", "city-hall", "library"]
# Not ours: headless Chrome chatter about its software graphics chip
IGNORE = ("GPU stall due to ReadPixels", "Automatic fallback to software WebGL")

failures: list[str] = []


def check(ok: bool, what: str, detail: str = "") -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {what}{'  ' + detail if detail else ''}", flush=True)
    if not ok:
        failures.append(f"{what} {detail}".strip())


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


def serve() -> str:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(DIST)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{httpd.server_address[1]}/"


def frames(page: Page, n: int) -> None:
    page.evaluate(
        "n => new Promise(r => { const f = () => (n-- <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); })", n
    )


def picture(page: Page, name: str) -> Image.Image:
    data = page.screenshot(type="png", timeout=120_000)
    SHOTS.mkdir(exist_ok=True)
    (SHOTS / f"{name}.png").write_bytes(data)
    return Image.open(BytesIO(data)).convert("RGB")


def position(page: Page) -> dict[str, Any]:
    return page.evaluate("() => __revereBench.getSnapshot().position")


def play(browser: Any, base: str, name: str, query: str, device: dict[str, Any]) -> dict[str, Image.Image]:
    print(f"\n{name}")
    ctx = browser.new_context(**device)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(f"{e}\n{(e.stack or '')[:600]}"))
    page.on(
        "console",
        lambda m: errors.append(m.text[:500]) if m.type == "error" and not any(t in m.text for t in IGNORE) else None,
    )
    failed: list[str] = []
    page.on("requestfailed", lambda r: failed.append(r.url))
    page.on("response", lambda r: failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)

    t = time.monotonic()
    page.goto(f"{base}?bench=1&quality=low{query}")
    page.wait_for_function("() => window.__revereBench && __revereBench.ready")
    print(f"  loaded in {time.monotonic() - t:.0f} s")

    # Same camera, same spot, so desktop and phone pictures can be compared
    shots: dict[str, Image.Image] = {}
    page.evaluate("() => __revereBench.setHudVisible(false)")
    for spot in SPOTS:
        check(page.evaluate("id => __revereBench.teleportToLandmark(id)", spot), f"jump to {spot}")
        frames(page, 6)
        img = picture(page, f"{name}-{spot}")
        shots[spot] = img
        mean = ImageStat.Stat(img.convert("L"))
        check(mean.mean[0] > 25 and mean.stddev[0] > 12, f"{spot} is a real picture", f"brightness {mean.mean[0]:.0f}, contrast {mean.stddev[0]:.0f}")
    page.evaluate("() => __revereBench.setHudVisible(true)")

    # Hold the gas with no steering: the car should move and follow the street
    page.evaluate("() => __revereBench.teleportToLandmark('revere-beach-blvd')")
    frames(page, 3)
    a = position(page)
    page.keyboard.down("ArrowUp")
    frames(page, 45)
    page.keyboard.up("ArrowUp")
    b = position(page)
    moved = ((a["x"] - b["x"]) ** 2 + (a["z"] - b["z"]) ** 2) ** 0.5
    check(moved > 5, "the car drives", f"{moved:.0f} m")
    page.keyboard.press("g")
    frames(page, 2)
    check("Original" in page.inner_text("#handling-picker .active") or page.locator("#handling-picker .active").text_content() == "Original", "G switches driving feel")
    page.keyboard.press("g")

    page.evaluate("() => __revereBench.enterOnFootAt(__revereBench.getSnapshot().position.x + 4, __revereBench.getSnapshot().position.z)")
    frames(page, 8)
    check(position(page)["onFoot"], "walking works")
    page.evaluate("() => __revereBench.exitOnFoot()")
    for t_ in ("golden", "night", "day"):
        page.evaluate("t => __revereBench.setTimeOfDay(t)", t_)
        frames(page, 3)
    check(page.evaluate("() => __revereBench.boardBlueLine(0)"), "boarding the Blue Line works")
    frames(page, 5)
    page.evaluate("() => __revereBench.exitBlueLine()")
    for q in ("medium", "low"):
        page.evaluate("q => __revereBench.setQuality(q)", q)
        frames(page, 3)

    # Give late models time to arrive, then look at the totals
    page.wait_for_timeout(15_000)
    frames(page, 34)
    snap = page.evaluate("() => __revereBench.getSnapshot()")
    keep = ("startupMs", "avgFrameMs", "drawCalls", "triangles", "geometries", "textures", "programs", "jsHeapMb", "webglErrorCount")
    print("  numbers " + "  ".join(f"{k}={snap[k]}" for k in keep))
    check(snap["webglErrorCount"] == 0, "no graphics errors")
    check(not failed, "every file loaded", "; ".join(sorted(set(failed))[:5]))
    check(not errors, "no script errors", " | ".join(errors[:4]))
    ctx.close()
    return shots


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["desktop", "phone"])
    args = ap.parse_args()
    if not DIST.exists():
        print("dist/ not found. Run `npm run build` first.", file=sys.stderr)
        return 1
    base = serve()
    chrome = "/usr/bin/google-chrome"
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=chrome if os.path.exists(chrome) else None,
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "--disable-dev-shm-usage"],
        )
        full = phone = None
        if args.only != "phone":
            full = play(browser, base, "desktop", "&phone=0", DESKTOP)
        if args.only != "desktop":
            phone = play(browser, base, "phone", "&phone=1", IPHONE)
        browser.close()
    if full and phone:
        print("\nphone mode against the full version")
        for spot in SPOTS:
            small = [im.resize((98, 175)) for im in (full[spot], phone[spot])]
            diff = sum(ImageStat.Stat(ImageChops.difference(*small)).mean) / 3
            check(diff < 14, f"{spot} looks the same", f"average difference {diff:.1f} of 255")
    print(f"\nverify:play {'FAILED: ' + str(len(failures)) if failures else 'PASSED'}")
    for f in failures:
        print(f"  {f}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
