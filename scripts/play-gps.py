#!/usr/bin/env python3
"""
Uses the GPS in the built game in headless Chrome, as a desktop and as a phone.

    npm run build && python3 scripts/play-gps.py

Checks that a place can be picked on the map or by typing, that the line is on the road, that driving brings it closer, that the
GPS says when it is reached, and that a race ends it.
"""

from __future__ import annotations

import argparse
import base64
import math
import os
import sys
from io import BytesIO
from typing import Any

from PIL import Image
from playwright.sync_api import Page, sync_playwright

from play_common import DEVICES, ROOT, SHOTS, frames, launch, serve, still_weather, wait_ready, watch_errors

failures: list[str] = []


def check(ok: bool, what: str, detail: str = "") -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {what}{'  ' + detail if detail else ''}", flush=True)
    if not ok:
        failures.append(f"{what} {detail}".strip())


def picture(page: Page, name: str) -> Image.Image:
    data = page.screenshot(type="png", timeout=120_000)
    SHOTS.mkdir(exist_ok=True)
    (SHOTS / f"{name}.png").write_bytes(data)
    img = Image.open(BytesIO(data)).convert("RGB")
    if os.environ.get("PICTURES") == "1":  # small copies in the log, for places that can only read logs
        small = img.copy()
        small.thumbnail((720, 720))
        out = BytesIO()
        small.save(out, "JPEG", quality=72)
        text = base64.b64encode(out.getvalue()).decode()
        for i in range(0, len(text), 3000):
            print(f"PICTURE {name} {i // 3000:03d} {text[i:i + 3000]}", flush=True)
    return img


def blue(img: Image.Image) -> float:
    """Share of the middle of the picture, below the banner, that is the blue of the line."""
    w, h = img.size
    px = list(img.crop((int(w * 0.2), int(h * 0.42), int(w * 0.8), int(h * 0.8))).getdata())
    return sum(1 for r, g, b in px if b > 130 and b - r > 70 and b - g > 25) / len(px)


def state(page: Page) -> dict[str, Any]:
    return page.evaluate("() => __revereBench.gps().state()")


def wait_undrawn(page: Page) -> str:
    """Lets 2.25 seconds pass in the game, and returns the message it shows then. Drawing them would be 45 pictures, over 20 seconds without a graphics chip."""
    said = page.evaluate("() => { __revereBench.fastForward(2.25); return document.getElementById('toast-banner')?.textContent ?? ''; }")
    frames(page, 3)
    return said


# The middle of the building, whose door is on the parking lot side
MARKET_BASKET = (-1275, -905)
TRIPS = [("city-hall", "kellys-roast-beef"), ("kellys-roast-beef", "bell-circle"), ("bell-circle", "west-revere"), ("west-revere", "suffolk-downs")]


def play_autopilot(page: Page, name: str) -> None:
    """Lets it drive across the real city, running ahead without drawing."""
    page.evaluate("() => { __revereBench.setTimeOfDay('day'); __revereBench.teleportToLandmark('city-hall'); }")
    frames(page, 2)
    page.evaluate("() => { __revereBench.gps().goTo('kellys-roast-beef'); }")
    frames(page, 2)
    page.click("#btn-autopilot")
    frames(page, 20)
    check(state(page)["autopilot"] is not None, "the autopilot comes on", page.inner_text("#btn-autopilot"))
    picture(page, f"auto-{name}-on")
    page.evaluate("() => __revereBench.fastForward(9)")
    frames(page, 3)
    picture(page, f"auto-{name}-driving")
    page.keyboard.down("ArrowLeft")
    frames(page, 3)
    page.keyboard.up("ArrowLeft")
    frames(page, 2)
    check(state(page)["autopilot"] is None and state(page)["place"] is not None, "steering takes over, and the GPS stays on")

    miles = 0.0
    hits = {"bumps": 0, "walls": 0, "parkedCars": 0}
    for start, end in TRIPS if name == "desktop" else TRIPS[:2]:
        page.evaluate("id => __revereBench.teleportToLandmark(id)", start)
        frames(page, 2)
        page.evaluate("id => { const g = __revereBench.gps(); g.stop(); g.goTo(id); g.toggleAutopilot(); }", end)
        whole = state(page)["left"]
        seen = page.evaluate("s => __revereBench.fastForward(s)", 60 + whole / 4)
        left = state(page)
        miles += seen["driven"] / 1609
        for k in hits:
            hits[k] += seen[k]
        where = position(page)
        check(left["place"] is None, f"it drives from {start} to {end}", f"{whole} m, top {seen['topMph']} mph, {seen['bumps']} bumps, {seen['walls']} walls, {seen['parkedCars']} parked cars brushed" + ("" if left["place"] is None else f"; {left['left']} m to go at {where['x']}, {where['z']}, {left['autopilot']}"))
    frames(page, 3)
    picture(page, f"auto-{name}-arrived")
    check(hits["walls"] <= 1 and hits["bumps"] <= 2 and hits["parkedCars"] <= 2, "it keeps clear of everything", f"{miles:.1f} miles: {hits}")
    play_in_a_hurry(page, name)
    play_parking_lot(page, name)


def play_in_a_hurry(page: Page, name: str) -> None:
    """Holds the gas while the autopilot drives: faster, and past the slower cars."""
    start, end = TRIPS[1]
    page.evaluate("id => __revereBench.teleportToLandmark(id)", start)
    frames(page, 2)
    page.evaluate("id => { const g = __revereBench.gps(); g.stop(); g.goTo(id); g.toggleAutopilot(); }", end)
    frames(page, 2)
    whole = state(page)["left"]
    page.keyboard.down("ArrowUp")
    frames(page, 2)
    first = page.evaluate("() => __revereBench.fastForward(12)")
    frames(page, 3)
    said = page.inner_text("#btn-autopilot")
    check(state(page)["autopilot"] is not None, "holding the gas leaves the autopilot on", said)
    picture(page, f"auto-{name}-hurry")
    rest = page.evaluate("s => __revereBench.fastForward(s)", 60 + whole / 4)
    page.keyboard.up("ArrowUp")
    left = state(page)
    top = max(first["topMph"], rest["topMph"])
    bumps = first["bumps"] + rest["bumps"]
    where = position(page)
    check(left["place"] is None, f"in a hurry it drives from {start} to {end}", f"{whole} m, top {top} mph, {bumps} bumps" + ("" if left["place"] is None else f"; {left['left']} m to go at {where['x']}, {where['z']}, {left['autopilot']}"))
    check(top >= 48, "and faster than usual", f"{top} mph")
    check(bumps <= 2, "and hardly touches anybody", f"{bumps} bumps")


def play_parking_lot(page: Page, name: str) -> None:
    """Types the name of a shop at the back of a big parking lot, lets the autopilot drive up to its door, and leaves again."""
    page.evaluate("() => __revereBench.teleportToLandmark('fire-hq-broadway')")
    frames(page, 2)
    page.click("#btn-gps")
    frames(page, 2)
    page.fill("#gps-search", "market basket")
    frames(page, 2)
    page.locator(".gps-result").first.click()
    frames(page, 2)
    picture(page, f"lot-{name}-map")
    page.click("#gps-start-auto")
    frames(page, 2)
    turns = state(page)["turns"]
    check(any("into the parking lot" in t for t in turns), "the way goes into the parking lot", " > ".join(turns[-3:]))
    # Stop a little short of the door for a picture of the line across the lot
    seen = {"bumps": 0, "walls": 0, "parkedCars": 0}
    brushed: list[str] = []
    pictured = False
    for _ in range(120):
        ran = page.evaluate("() => __revereBench.fastForward(3)")
        for k in seen:
            seen[k] += ran[k]
        brushed += ran["brushedAt"]
        now = state(page)
        if now["place"] is None:
            break
        if not pictured and now["left"] < 105:
            frames(page, 4)
            picture(page, f"lot-{name}-aisle")
            pictured = True
    where = position(page)
    off = math.hypot(where["x"] - MARKET_BASKET[0], where["z"] - MARKET_BASKET[1])
    check(state(page)["place"] is None and off < 75, "it drives up to Market Basket", f"{off:.0f} m from the middle of the building, {seen}")
    frames(page, 4)
    picture(page, f"lot-{name}-door")
    page.evaluate("() => { const g = __revereBench.gps(); g.goTo('fire-hq-broadway'); g.toggleAutopilot(); }")
    whole = state(page)["left"]
    ran = page.evaluate("s => __revereBench.fastForward(s)", 60 + whole / 4)
    for k in seen:
        seen[k] += ran[k]
    brushed += ran["brushedAt"]
    check(state(page)["place"] is None, "and finds its way out again", f"{whole} m")
    check(seen["walls"] <= 1 and seen["parkedCars"] <= 1, "without driving into anything on the way", f"{seen} {' '.join(brushed)}")


# How far it is on foot from the player to a spot, around everything solid, on squares of 0.6 m. None when there is no way.
WALK = """({ x, z }) => {
  const { player, world } = __revereBench.game();
  const size = 0.6, reach = 90, n = Math.round((2 * reach) / size), at = (i) => (i - n / 2) * size;
  const [mx, mz] = [(player.x + x) / 2, (player.z + z) / 2];
  const cell = (px, pz) => [Math.round((px - mx) / size + n / 2), Math.round((pz - mz) / size + n / 2)];
  const [start, end] = [cell(player.x, player.z), cell(x, z)];
  const far = new Map([[start[0] * n + start[1], 0]]);
  let edge = [start];
  while (edge.length) {
    const next = [];
    for (const [i, j] of edge) {
      const d = far.get(i * n + j);
      if (Math.hypot(i - end[0], j - end[1]) < 2) return d;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const [k, l] = [i + a, j + b];
        const step = d + Math.hypot(a, b) * size;
        if (k < 0 || l < 0 || k >= n || l >= n || (far.get(k * n + l) ?? Infinity) <= step + 1e-6) continue;
        if (world.collider.resolveCircle(mx + at(k), mz + at(l), 0.42).hit) continue;
        far.set(k * n + l, step);
        next.push([k, l]);
      }
    }
    edge = next;
  }
  return null;
}"""


def play_story(page: Page, name: str) -> None:
    """Has the Autopilot drive to everybody in the story, one after the other, gets out there and looks for the way to the court on foot."""
    page.evaluate("() => { const g = __revereBench.gps(); g.stop(); __revereBench.teleportToLandmark('hill-park-courts'); }")
    for beaten, who in enumerate(["Michael", "Cris", "William", "Sock"], start=1):
        page.evaluate("n => { const { profile, phone } = __revereBench.game(); profile.change({ intro: 'done', tutorial: 'done', kings: n }); phone.open('park'); }", beaten)
        page.wait_for_timeout(300)
        page.locator(".park-king.now .ph-btn").dispatch_event("click")
        frames(page, 2)
        s = state(page)
        check(s["place"] is not None, f"the Park app sets the GPS to {who}", str(s["place"]))
        page.evaluate("() => { const g = __revereBench.gps(); if (!g.state().autopilot) g.toggleAutopilot(); }")
        ran = page.evaluate("s => __revereBench.fastForward(s)", 90 + s["left"] / 3.5)
        arrived = state(page)
        here = position(page)
        check(arrived["place"] is None, f"the Autopilot gets to {who}", f"{s['left']} m, now at {here['x']:.0f}, {here['z']:.0f}, {ran}")
        page.evaluate("() => __revereBench.setHudVisible(false)")
        frames(page, 4)
        picture(page, f"story-{name}-{who}-car")
        page.keyboard.press("e")
        frames(page, 2)
        spot = page.evaluate("""n => {
          const { scene, world, player } = __revereBench.game();
          const court = ['', 'whelan-sba-park', 'central-broadway', 'garfield-school', 'gibson-park'][n];
          const { x, z } = scene.getObjectByName(`ParkSpot basketball-${world.basketballCourts.findIndex((c) => c.id === court)}`).position;
          return { x, z, px: player.x, pz: player.z, on: player.active, stuck: world.collider.resolveCircle(player.x, player.z, 0.42).hit };
        }""", beaten)
        walk = page.evaluate(WALK, spot)
        straight = math.hypot(spot["x"] - spot["px"], spot["z"] - spot["pz"])
        check(spot["on"] and not spot["stuck"] and walk is not None and walk < max(30, straight * 1.5) and walk < 70, f"and from there it is a short walk to {who}", f"{straight:.0f} m, on foot {'no way' if walk is None else f'{walk:.0f} m'}, out at {spot['px']:.0f}, {spot['pz']:.0f}{', stuck' if spot['stuck'] else ''}")
        frames(page, 2)
        picture(page, f"story-{name}-{who}-foot")
        mid = {"x": (spot["x"] + spot["px"]) / 2, "z": (spot["z"] + spot["pz"]) / 2}
        page.evaluate("p => __revereBench.setCameraPose(p)", {"x": mid["x"], "y": max(38, straight * 1.5), "z": mid["z"] + 6, "yaw": 0, "pitch": -1.45, "fov": 60})
        frames(page, 6)
        picture(page, f"story-{name}-{who}-above")
        # The camera takes the car along: it goes on from where the Autopilot left it
        page.evaluate("p => { __revereBench.setCameraPose(null); __revereBench.setHudVisible(true); __revereBench.exitOnFoot(); __revereBench.teleportTo(p.x, p.z, p.heading); }", here)
        frames(page, 2)


def position(page: Page) -> dict[str, Any]:
    return page.evaluate("() => __revereBench.getSnapshot().position")


def play(browser: Any, base: str, name: str) -> None:
    print(f"\n{name}")
    device, query = DEVICES[name]
    ctx = browser.new_context(**device)
    still_weather(ctx)
    # The hands-off parts need a car that keeps to the street by itself
    ctx.add_init_script("try { localStorage.setItem('revere_handling', 'easy') } catch {}")
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    errors = watch_errors(page)
    page.goto(f"{base}?bench=1&quality=low{query}")
    wait_ready(page)
    page.evaluate("() => __revereBench.teleportToLandmark('city-hall')")
    frames(page, 4)
    before = blue(picture(page, f"gps-{name}-before"))

    check(page.evaluate("() => __revereBench.gps().goTo('kellys-roast-beef')"), "there is a way from City Hall to Kelly's")
    frames(page, 4)
    s = state(page)
    check(page.locator("#gps-banner").is_visible(), "the next turn shows", f"{page.inner_text('#gps-text')!r} in {page.inner_text('#gps-distance')}")
    print("       " + " > ".join(s["turns"]))
    after = blue(picture(page, f"gps-{name}-line"))
    check(after > before + 0.004, "the line is on the road", f"{before:.2%} blue before, {after:.2%} after")

    page.keyboard.down("ArrowUp")
    frames(page, 45)
    page.keyboard.up("ArrowUp")
    check(state(page)["left"] < s["left"] - 5, "driving brings it closer", f"{s['left']} m, then {state(page)['left']} m")
    for t in ("golden", "night"):
        page.evaluate("t => __revereBench.setTimeOfDay(t)", t)
        frames(page, 3)
        picture(page, f"gps-{name}-{t}")
    page.evaluate("() => __revereBench.setTimeOfDay('day')")

    # Somewhere else altogether: it should find a new way by itself, and notice when it is there
    page.evaluate("() => __revereBench.teleportToLandmark('shirley-ave')")
    wait_undrawn(page)
    moved = state(page)
    check(moved["place"] is not None and moved["turns"] != s["turns"], "it finds another way", f"{moved['left']} m to go")
    page.evaluate("() => __revereBench.teleportToLandmark('kellys-roast-beef')")
    said = wait_undrawn(page)
    check(state(page)["place"] is None and page.locator("#gps-banner").is_hidden() and "arrived" in said, "it stops on arriving", said)

    # Pick a place by hand
    page.evaluate("() => __revereBench.teleportToLandmark('revere-beach-blvd')")
    frames(page, 2)
    page.click("#btn-gps")
    frames(page, 2)
    box = page.locator("#gps-map").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.35)
    frames(page, 2)
    picture(page, f"gps-{name}-map")
    check(page.locator("#gps-start").is_visible(), "a tap on the map picks a place", f"{page.inner_text('#gps-pick-name')!r}, {page.inner_text('#gps-pick-sub')}")
    page.click("#gps-start")
    frames(page, 2)
    check(state(page)["place"] is not None and not state(page)["open"], "Start sets off")
    page.click("#gps-banner-end")
    frames(page, 2)
    check(state(page)["place"] is None, "the cross ends it")

    # Or by typing its name
    page.click("#btn-gps")
    frames(page, 2)
    page.click("#gps-search")
    feel = "() => document.querySelector('#handling-picker .active')?.dataset.handling"
    before_typing = page.evaluate(feel)
    page.keyboard.type("dunkin g")
    page.keyboard.press("Backspace")
    page.keyboard.press("Backspace")
    frames(page, 2)
    picture(page, f"gps-{name}-search")
    rows = page.locator(".gps-result-name").all_inner_texts()
    check(len(rows) > 2 and all("Dunkin" in r for r in rows), "typing lists the matches", f"{len(rows)}: {page.locator('.gps-result-sub').first.inner_text()}")
    page.fill("#gps-search", "kellys")
    frames(page, 2)
    page.locator(".gps-result").first.click()
    frames(page, 2)
    picture(page, f"gps-{name}-found")
    check(page.inner_text("#gps-pick-name") == "Kelly's Roast Beef" and page.locator("#gps-start-auto").is_visible(), "one is picked from the list", page.inner_text("#gps-pick-sub"))
    check(page.evaluate(feel) == before_typing, "typing does not press the game's keys")
    page.click("#gps-start-auto")
    frames(page, 12)
    check(state(page)["place"] == "Kelly's Roast Beef" and state(page)["autopilot"] is not None, "Autopilot sets off for it")
    page.click("#gps-banner-end")
    frames(page, 2)

    page.click("#btn-fast-travel")
    page.locator(".travel-drive").nth(1).click()
    frames(page, 2)
    check(state(page)["place"] == "Point of Pines", "Drive in the Jump list sets off", str(state(page)["place"]))
    page.evaluate("() => { document.getElementById('btn-mode-run').click(); document.querySelector('.race-tour').click(); }")
    frames(page, 2)
    check(state(page)["place"] is None, "a race ends it")

    page.evaluate("() => document.getElementById('btn-mode-roam').click()")

    play_autopilot(page, name)
    if name == "desktop":
        play_story(page, name)

    snap = page.evaluate("() => __revereBench.getSnapshot()")
    check(snap["webglErrorCount"] == 0, "no graphics errors")
    check(not errors, "no script errors", " | ".join(errors[:4]))
    ctx.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["desktop", "phone"])
    ap.add_argument("--safari", action="store_true")
    args = ap.parse_args()
    if not (ROOT / "dist").exists():
        print("dist/ not found. Run `npm run build` first.", file=sys.stderr)
        return 1
    base = serve(ROOT / "dist")
    with sync_playwright() as p:
        browser = launch(p, safari=args.safari)
        for name in ("desktop", "phone"):
            if args.only in (None, name):
                play(browser, base, name)
        browser.close()
    print(f"\nplay-gps {'FAILED: ' + str(len(failures)) if failures else 'PASSED'}")
    for f in failures:
        print(f"  {f}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
