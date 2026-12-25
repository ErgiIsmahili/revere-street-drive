#!/usr/bin/env python3
"""
Plays the built game for a few minutes in headless Chrome, as a desktop and as a phone.

    npm run build && npm run verify:play

Fails on any script or WebGL error, a black or blank picture, a car that will not drive, a court where
the game does not start, or phone mode looking different from the full version (which would mean its smaller pictures did not arrive).
"""

from __future__ import annotations

import argparse
import base64
import math
import os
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


def show(name: str, img: Image.Image) -> None:
    """With PICTURES=1, also writes a small copy into the log, for places that can read logs but not download files."""
    if os.environ.get("PICTURES") != "1":
        return
    img = img.copy()
    img.thumbnail((720, 720))
    out = BytesIO()
    img.save(out, "JPEG", quality=72)
    data = base64.b64encode(out.getvalue()).decode()
    for i in range(0, len(data), 3000):
        print(f"PICTURE {name} {i // 3000:03d} {data[i:i + 3000]}", flush=True)


def play_courts(page: Page, name: str) -> None:
    """Dribbles, crosses over and shoots at Hill Park, serves on the tennis court next to it, then walks off."""

    def shoot(what: str, x: float, z: float) -> None:
        here = position(page)
        pose = {"x": here["x"] + x, "y": 1.6, "z": here["z"] + z, "yaw": math.atan2(-x, z), "pitch": -0.13, "fov": 40}
        page.evaluate("p => __revereBench.setCameraPose(p)", pose)
        frames(page, 1)
        show(f"{name}-{what}", picture(page, f"{name}-{what}"))
        page.evaluate("() => __revereBench.setCameraPose(null)")

    def wears(what: str, where: str) -> None:
        clothes = page.evaluate("() => __revereBench.clothes()")
        check(clothes == what, f"he wears his {'kit' if what == 'kit' else 'street clothes'} {where}", f"{clothes}")

    page.evaluate("() => { __revereBench.setTimeOfDay('day'); __revereBench.enterOnFootAt(-1693.5, 826); }")
    frames(page, 3)
    page.wait_for_timeout(6_000)
    frames(page, 3)
    check(page.locator("#hoops-hud").is_visible(), "the basketball court starts a game")
    wears("kit", "to play basketball")
    page.evaluate("() => __revereBench.setHudVisible(false)")
    shoot("dribble", 2.2, 2.4)
    a = position(page)
    page.keyboard.down("ArrowUp")
    frames(page, 8)
    shoot("dribble-run", 2.2, 2.4)
    page.keyboard.down("q")
    frames(page, 2)
    page.keyboard.up("q")
    shoot("crossover", 2.2, 2.4)
    page.keyboard.up("ArrowUp")
    b = position(page)
    check(abs(a["x"] - b["x"]) + abs(a["z"] - b["z"]) > 0.5, "he runs with the ball")
    page.keyboard.down("Space")
    frames(page, 3)
    page.keyboard.up("Space")
    frames(page, 12)
    page.evaluate("() => { __revereBench.setHudVisible(true); __revereBench.enterOnFootAt(-1674.3, 825); }")
    frames(page, 3)
    page.wait_for_timeout(4_000)
    frames(page, 3)
    check(page.locator("#tennis-hud").is_visible(), "the tennis court starts a match")
    wears("kit", "to play tennis")
    page.evaluate("() => __revereBench.setHudVisible(false)")
    shoot("tennis-ready", 2.6, 1.8)
    page.keyboard.down("Space")
    frames(page, 5)
    shoot("tennis-toss", 2.6, 1.8)
    page.keyboard.up("Space")
    frames(page, 3)
    shoot("tennis-serve", 2.6, 1.8)
    frames(page, 30)
    page.evaluate("() => __revereBench.enterOnFootAt(-1640, 866, Math.PI)")
    frames(page, 4)
    wears("street", "off the court")
    shoot("street-clothes", 0.7, 3.3)
    page.evaluate("() => { __revereBench.setHudVisible(true); __revereBench.exitOnFoot(); }")


def play_clock(page: Page, name: str) -> None:
    """Sets the time with the slider behind the clock, picks a look, and goes back to the real time."""
    page.evaluate("() => __revereBench.teleportToLandmark('shirley-ave')")
    light = {}
    page.click("#btn-clock")
    check(page.locator("#time-panel").is_visible(), "the clock opens the time of day")
    # Drag from noon to late evening, and let go
    for what, minutes in (("noon", 720), ("evening", 1320)):
        page.evaluate(
            "m => { const s = document.getElementById('time-slider'); for (const e of ['input', 'change']) { s.value = m; s.dispatchEvent(new Event(e, { bubbles: true })); } }",
            minutes,
        )
        frames(page, 6)
        img = picture(page, f"{name}-clock-{what}")
        show(f"{name}-clock-{what}", img)
        w, h = img.size
        light[what] = ImageStat.Stat(img.crop((0, int(h * 0.55), w, h)).convert("L")).mean[0]
    check(page.inner_text("#clock-now") == "10:00 PM", "the slider sets the time", page.inner_text("#clock-now"))
    check(light["noon"] > light["evening"] + 25, "it gets dark", f"brightness {light['noon']:.0f} at noon, {light['evening']:.0f} at 10 PM")
    page.click('[data-time="golden"]')
    check(page.locator('[data-time="golden"].active').count() == 1 and page.inner_text("#time-note") == "Set by you", "Sunset is one tap", page.inner_text("#clock-now"))
    page.click('[data-time="auto"]')
    now = page.evaluate("() => new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })")
    check(page.inner_text("#clock-now").split(":")[0] == now.split(":")[0], "Auto goes back to the real time in Revere", page.inner_text("#clock-now"))
    page.click('[data-close="time-panel"]')
    check(page.locator("#time-panel").is_hidden(), "the time of day closes")
    page.evaluate("() => __revereBench.setTimeOfDay('day')")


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
    # Garage cars download when picked. Until one arrives you keep the car you have.
    active = "() => document.querySelector('#car-picker .active')?.dataset.car"
    fetched = "() => performance.getEntriesByType('resource').map(e => e.name).filter(n => /garage\\/\\w+\\.glb|ferrari\\.glb/.test(n)).map(n => n.split('/').pop())"
    check(page.evaluate(fetched) == ["ferrari.glb"], "only the starting car was downloaded", str(page.evaluate(fetched)))
    for car in ("amggt", "mclarenp1", "aventador", "camry", "porsche911", "ferrari458"):
        page.evaluate("id => document.querySelector(`#car-picker [data-car=${id}]`).click()", car)
        page.wait_for_function("id => document.querySelector('#car-picker .active')?.dataset.car === id", arg=car)
        frames(page, 2)
        picture(page, f"{name}-car-{car}")
    # Two quick picks: the last one counts, even if the first arrives later
    page.evaluate("() => { for (const id of ['aventador', 'porsche911']) document.querySelector(`#car-picker [data-car=${id}]`).click(); }")
    page.wait_for_function("() => document.querySelector('#car-picker .active')?.dataset.car === 'porsche911'")
    page.wait_for_timeout(4_000)
    frames(page, 2)
    now = page.evaluate(active)
    check(now == "porsche911", "the last car picked is the one you get", str(now))
    check(page.locator("#car-picker .loading").count() == 0, "nothing is left loading")
    # Starting a race on foot should put you in the car at the start line
    page.evaluate("() => { const p = __revereBench.getSnapshot().position; __revereBench.enterOnFootAt(p.x + 4, p.z); }")
    frames(page, 2)
    page.evaluate("() => document.getElementById('btn-mode-run').click()")
    frames(page, 2)
    here = position(page)
    beach = (abs(here["x"] - a["x"]) + abs(here["z"] - a["z"])) < 30
    check(not here["onFoot"] and beach, "a race started on foot begins in the car")
    page.evaluate("() => document.getElementById('btn-mode-roam').click()")

    play_courts(page, name)

    for t_ in ("golden", "night", "day"):
        page.evaluate("t => __revereBench.setTimeOfDay(t)", t_)
        frames(page, 3)
    play_clock(page, name)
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


def loading_film(browser: Any, base: str, name: str) -> None:
    """Opens the game the way a player does, and checks the loading screen hands over to it."""
    print(f"\nloading screen, {name}")
    device, query = DEVICES[name]
    ctx = browser.new_context(**device)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    errors = watch_errors(page)
    # The player set the clock to 10:30 PM on their last visit
    page.add_init_script("localStorage.setItem('revere_time', JSON.stringify({ time: 'night', at: Date.now(), hour: 22.5 }))")
    page.goto(f"{base}?quality=low{query}")
    check(page.evaluate("() => window.revereLoading?.timeOfDay") == "night", "the loading screen started, at the time set last")
    page.wait_for_selector("#loading-overlay", state="hidden")
    check(page.locator("#hud-topbar").is_visible(), "it gives way to the game")
    check("Shawmut" in (page.locator("#street-name").text_content() or ""), "the car is on Shawmut Street")
    check(page.inner_text("#clock-now") == "10:30 PM", "the clock is where it was left", page.inner_text("#clock-now"))
    show(f"{name}-start", picture(page, f"{name}-start"))
    check(not errors, "no script errors", " | ".join(errors[:4]))
    ctx.close()


def same_look(full: dict[str, Image.Image], phone: dict[str, Image.Image]) -> None:
    print("\nphone mode against the full version")
    for spot in SPOTS:
        small = [im.resize((98, 175)) for im in (full[spot], phone[spot])]
        diff = sum(ImageStat.Stat(ImageChops.difference(*small)).mean) / 3
        check(diff < 14, f"{spot} looks the same", f"average difference {diff:.1f} of 255")


def result() -> int:
    print(f"\nverify:play {'FAILED: ' + str(len(failures)) if failures else 'PASSED'}")
    for f in failures:
        print(f"  {f}")
    return 1 if failures else 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["desktop", "phone"])
    ap.add_argument("--compare", action="store_true", help="only compare the pictures that `--only desktop` and `--only phone` left in bench-shots")
    ap.add_argument("--safari", action="store_true", help="use Safari's engine: `python3 -m playwright install webkit` first")
    args = ap.parse_args()
    if args.compare:
        same_look(*({spot: Image.open(SHOTS / f"{name}-{spot}.png").convert("RGB") for spot in SPOTS} for name in ("desktop", "phone")))
        return result()
    if not DIST.exists():
        print("dist/ not found. Run `npm run build` first.", file=sys.stderr)
        return 1
    base = serve(DIST)
    with sync_playwright() as p:
        browser = launch(p, safari=args.safari)
        full = play(browser, base, "desktop") if args.only != "phone" else None
        phone = play(browser, base, "phone") if args.only != "desktop" else None
        loading_film(browser, base, args.only or "desktop")
        browser.close()
    if full and phone:
        same_look(full, phone)
    return result()


if __name__ == "__main__":
    sys.exit(main())
