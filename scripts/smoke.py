#!/usr/bin/env python3
"""
Plays the built game for a few minutes in headless Chrome, as a desktop and as a phone.

    npm run build && npm run verify:play

Fails on any script or WebGL error, a black or blank picture, a car that will not drive, or phone mode
looking different from the full version (which would mean its smaller pictures did not arrive).
"""

from __future__ import annotations

import argparse
import sys
import time
from io import BytesIO
from typing import Any

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import Page, sync_playwright

from play_common import DEVICES, LOADING_STEPS, ROOT, SHOTS, frames, launch, serve, show_loading_steps, wait_ready, watch_errors

DIST = ROOT / "dist"
SPOTS = ["revere-beach-blvd", "city-hall", "library", "shirley-ave", "beachmont"]
failures: list[str] = []


def check(ok: bool, what: str, detail: str = "") -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {what}{'  ' + detail if detail else ''}", flush=True)
    if not ok:
        failures.append(f"{what} {detail}".strip())


def picture(page: Page, name: str) -> Image.Image:
    data = page.screenshot(type="png", timeout=120_000)
    SHOTS.mkdir(exist_ok=True)
    (SHOTS / f"{name}.png").write_bytes(data)
    return Image.open(BytesIO(data)).convert("RGB")


def position(page: Page) -> dict[str, Any]:
    return page.evaluate("() => __revereBench.getSnapshot().position")


def play(browser: Any, base: str, name: str) -> dict[str, Image.Image]:
    print(f"\n{name}")
    device, query = DEVICES[name]
    ctx = browser.new_context(**device)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    page.add_init_script(LOADING_STEPS)
    errors = watch_errors(page)
    failed: list[str] = []
    page.on("requestfailed", lambda r: failed.append(r.url))
    page.on("response", lambda r: failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)

    t = time.monotonic()
    page.goto(f"{base}?bench=1&quality=low{query}")
    wait_ready(page)
    print(f"  loaded in {time.monotonic() - t:.0f} s")
    show_loading_steps(page)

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
    check("Original" in (page.locator("#handling-picker .active").text_content() or ""), "G switches driving feel")
    page.keyboard.press("g")

    page.evaluate("() => __revereBench.enterOnFootAt(__revereBench.getSnapshot().position.x + 4, __revereBench.getSnapshot().position.z)")
    frames(page, 8)
    check(position(page)["onFoot"], "walking works")
    page.evaluate("() => __revereBench.exitOnFoot()")

    # Get into a parked car: it should be that car, and its parking spot should then be empty
    page.evaluate("() => __revereBench.teleportToLandmark('city-hall')")
    frames(page, 2)
    spot = page.evaluate("() => __revereBench.nearestParkedCar()")
    page.evaluate("s => __revereBench.enterOnFootAt(s.x + 1.2, s.z)", spot)
    frames(page, 2)
    page.keyboard.press("e")
    frames(page, 2)
    said = page.locator("#toast-banner").text_content() or ""
    here = position(page)
    check(not here["onFoot"] and spot["name"] in said, "getting into a parked car", f"{said!r} for a {spot['name']}")
    check(abs(here["x"] - spot["x"]) < 1 and abs(here["z"] - spot["z"]) < 1, "it is where it was parked")
    left = page.evaluate("() => __revereBench.nearestParkedCar()")
    check((left["x"], left["z"]) != (spot["x"], spot["z"]), "its parking spot is empty")
    page.keyboard.down("ArrowUp")
    frames(page, 12)
    page.keyboard.up("ArrowUp")
    picture(page, f"{name}-street-car")
    page.evaluate("() => document.querySelector('#car-picker [data-car=ferrari458]').click()")
    frames(page, 2)
    # Starting a race on foot should put you in the car at the start line
    page.evaluate("() => { const p = __revereBench.getSnapshot().position; __revereBench.enterOnFootAt(p.x + 4, p.z); }")
    frames(page, 2)
    page.evaluate("() => document.getElementById('btn-mode-run').click()")
    frames(page, 2)
    here = position(page)
    beach = (abs(here["x"] - a["x"]) + abs(here["z"] - a["z"])) < 30
    check(not here["onFoot"] and beach, "a race started on foot begins in the car")
    page.evaluate("() => document.getElementById('btn-mode-roam').click()")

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
    ap.add_argument("--safari", action="store_true", help="use Safari's engine: `python3 -m playwright install webkit` first")
    args = ap.parse_args()
    if not DIST.exists():
        print("dist/ not found. Run `npm run build` first.", file=sys.stderr)
        return 1
    base = serve(DIST)
    with sync_playwright() as p:
        browser = launch(p, safari=args.safari)
        full = play(browser, base, "desktop") if args.only != "phone" else None
        phone = play(browser, base, "phone") if args.only != "desktop" else None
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
