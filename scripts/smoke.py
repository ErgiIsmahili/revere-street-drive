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
    """Dribbles, shoots and loses to the bot at Hill Park, serves on the tennis court next to it, then walks off."""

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
    check(page.locator("#hoops-hud").is_visible(), "walking onto a basketball court starts shooting around")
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
    page.evaluate("""() => {
      __revereBench.setHudVisible(true);
      window.ended = null;
      __revereBench.game().sports.basketball.startMatch(
        { id: "smoke", sport: "basketball", court: 0, side: 1, target: 1, opponent: { id: null, name: "Sully", look: { person: "ped_m4" } } },
        null, { score() {}, over: (won) => (window.ended = won) });
    }""")
    # Three seconds to count down, and then the bot has the ball
    page.evaluate("() => __revereBench.step(4)")
    said = page.locator("#hoops-hud").text_content() or ""
    check("Sully" in said, "a game against the bot has a scoreboard", said)
    check(page.evaluate("() => __revereBench.game().sports.basketball.match !== null"), "and is under way")
    page.evaluate("() => { for (let s = 0; s < 120 && window.ended === null; s++) __revereBench.step(1); }")
    check(page.evaluate("() => window.ended") is False, "whoever just stands there loses it")
    check(page.evaluate("() => __revereBench.game().sports.basketball.match === null"), "and is free again afterwards")
    page.evaluate("() => __revereBench.enterOnFootAt(-1674.3, 825)")
    frames(page, 3)
    page.wait_for_timeout(4_000)
    frames(page, 3)
    check(page.locator("#tennis-hud").is_visible(), "walking onto a tennis court starts knocking about")
    check("Rally" in (page.locator("#tennis-hud").text_content() or ""), "without a score")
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
    page.evaluate("""() => __revereBench.game().tennis.startMatch(
        { id: "smoke", sport: "tennis", court: 4, side: 1, target: 7, opponent: { id: null, name: "Sal", look: { person: "ped_m8" } } },
        null, { score() {}, over() {} })""")
    # Three seconds to count down, and then the bot serves
    page.evaluate("() => __revereBench.step(5)")
    said = page.locator("#tennis-hud").text_content() or ""
    check("Sal" in said, "a match against the bot has a scoreboard", said)
    check(page.evaluate("() => __revereBench.game().tennis.play.stage") in ("serve", "rally", "between"), "and is under way")
    page.evaluate("() => __revereBench.game().tennis.endMatch()")
    frames(page, 2)
    check(not page.locator("#tennis-hud").is_visible(), "after a match he can walk off")
    page.evaluate("() => __revereBench.enterOnFootAt(-1640, 866, Math.PI)")
    frames(page, 4)
    wears("street", "off the court")
    shoot("street-clothes", 0.7, 3.3)
    page.evaluate("() => { __revereBench.setHudVisible(true); __revereBench.exitOnFoot(); }")


def play_first_game(page: Page, name: str) -> None:
    """What a new player goes through: Jason's message, the drive to Hill Park, a lost game, one that is won, and the money."""

    def card() -> str:
        return " ".join((page.locator("#hud-cards").inner_text()).split())

    def tap(text: str) -> None:
        page.evaluate("t => [...document.querySelectorAll('#hud-cards button')].find(b => b.offsetParent && b.textContent.startsWith(t)).click()", text)
        page.evaluate("() => __revereBench.step(1)")

    def game_over(mine: int, theirs: int) -> None:
        page.evaluate("([a, b]) => { const { player } = __revereBench.game(); const { tell } = player; tell.score(a, b); tell.over(a > b); }", [mine, theirs])
        page.evaluate("() => __revereBench.step(1)")

    page.evaluate("() => { __revereBench.teleportTo(108, 393, 1.95); const { profile, hud } = __revereBench.game(); profile.change({ intro: 'done' }); hud.setVisible(true); __revereBench.step(5); }")
    check("Jason: “Nice ride." in card(), "Jason taunts new players", card())
    page.evaluate("() => __revereBench.step(6)")
    check("to drive" in card(), "who learn to drive first", card())
    page.keyboard.down("ArrowUp")
    page.evaluate("() => __revereBench.step(5)")
    page.keyboard.up("ArrowUp")
    said = page.locator("#gps-banner").text_content() or ""
    check("Hill Park" in said and "to drive" not in card(), "then the GPS leads to Hill Park", f"{said} / {card()}")
    page.evaluate("() => { __revereBench.enterOnFootAt(-1688, 829); __revereBench.step(2); }")
    check("Jason is calling you out" in card() and "Bold" in card(), "where Jason goes on", card())
    page.evaluate("() => __revereBench.step(3)")
    check("One on one" in card(), "until it comes to a game", card())
    page.wait_for_timeout(4_000)
    frames(page, 4)
    show(f"{name}-jason", picture(page, f"{name}-jason"))
    before = page.evaluate("() => __revereBench.game().profile.me.cash")
    tap("1v1 to 5")
    check(page.evaluate("() => __revereBench.game().player.match?.opponent.name") == "Jason", "the game is on")
    game_over(3, 5)
    check("Jason wins" in card() and "Run it back" in card(), "whoever loses can run it back", card())
    tap("Run it back")
    game_over(5, 4)
    check("You win" in card(), "and win", card())
    me = page.evaluate("() => { const { me } = __revereBench.game().profile; return [me.tutorial, me.cash]; }")
    check(me == ["done", before + 1000], "for $1,000", str(me))
    tap("Shake hands")
    check("Midnight Ride" in card(), "and hear what to do next", card())
    picture(page, f"{name}-what-now")
    page.evaluate("() => { document.querySelector('.next-close').click(); __revereBench.exitOnFoot(); }")


def visit_garage(page: Page, name: str) -> None:
    """Looks at every vehicle in the Garage, paints one, buys one and drives it. Starts in a car off the street."""

    def tap(selector: str) -> None:
        page.evaluate("s => document.querySelector(s).click()", selector)

    def look_at(car: str) -> None:
        tap(f"#car-picker [data-car={car}]")
        page.wait_for_function("id => document.querySelector('#garage.real #car-picker .on')?.dataset.car === id", arg=car)

    def button() -> str:
        page.wait_for_timeout(600)  # it does nothing for a moment after it has changed, so that double taps are safe
        return page.locator("#garage-go").text_content() or ""

    def player() -> dict[str, Any]:
        return page.evaluate("() => { const { profile, car } = __revereBench.game(); return { ...profile.me, drives: car.getModelId(), borrowed: car.onLoan() }; }")

    # Models download when they are looked at, and only then
    fetched = "() => performance.getEntriesByType('resource').map(e => e.name).filter(n => /garage\\/\\w+\\.glb|ferrari\\.glb/.test(n)).map(n => n.split('/').pop())"
    check(page.evaluate(fetched) == ["camry.glb"], "only the starting car was downloaded", str(page.evaluate(fetched)))
    before = player()
    tap("#btn-settings")
    check(button() == "Drive" and before["borrowed"], "a car off the street is not in the Garage, their own is")
    cars = page.evaluate("() => [...document.querySelectorAll('#car-picker [data-car]')].map(el => el.dataset.car)")
    check(cars[: len(before["owned"])] == before["owned"], "their own come first", str(cars[:3]))
    box = page.locator(".garage-stage").bounding_box()
    for car in cars:
        look_at(car)
        frames(page, 5)
        img = picture(page, f"{name}-garage-{car}")
        mean = ImageStat.Stat(img.crop((box["x"], box["y"], box["x"] + box["width"], box["y"] + box["height"])).convert("L"))
        check(mean.stddev[0] > 12, f"{car} stands in the Garage", f"brightness {mean.mean[0]:.0f}, contrast {mean.stddev[0]:.0f}")
    dear = cars[-1]
    check("to go" in button() and page.locator("#garage-go").is_disabled(), "nothing is sold to those without the money", button())

    # Two quick picks: the last one counts, even if the first arrives later
    page.evaluate("ids => { for (const id of ids) document.querySelector(`#car-picker [data-car=${id}]`).click(); }", [cars[-2], cars[0]])
    page.wait_for_function("id => document.querySelector('#garage.real #car-picker .on')?.dataset.car === id", arg=cars[0])
    page.wait_for_timeout(3_000)
    check(page.evaluate("() => document.querySelector('#car-picker .on').dataset.car") == cars[0], "the last one picked is the one on show")
    check(page.locator("#car-picker .loading").count() == 0, "nothing is left loading")

    page.evaluate("() => __revereBench.game().profile.earn(5_000_000, 'ride')")
    tap("#paint-picker [data-color='#141820']")
    check(player()["cash"] == 5_000_000 and "Paint it" in button(), "trying a color is free", button())
    tap("#garage-go")
    painted = player()
    check(painted["paints"].get(cars[0]) == 0x141820 and painted["cash"] < 5_000_000, "keeping it is paid", str(painted["cash"]))

    look_at(dear)
    check(button().startswith("Buy for $"), "with the money it can be bought", button())
    tap("#garage-go")
    check(button() == "Buy it", "it asks once more", button())
    tap("#garage-go")
    page.wait_for_selector("#garage", state="hidden")
    frames(page, 3)
    after = player()
    check(after["drives"] == dear and dear in after["owned"] and not after["borrowed"], "and they drive it away", str(after["drives"]))
    check(not page.evaluate("() => __revereBench.game().input.held"), "with working pedals")
    picture(page, f"{name}-bought")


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
        # Street lamps and other cars light the street, so the sky says how dark it is
        page.evaluate("() => { __revereBench.setHudVisible(false); document.getElementById('time-panel').style.visibility = 'hidden'; }")
        w, h = (sky := picture(page, f"{name}-clock-{what}-sky")).size
        light[what] = ImageStat.Stat(sky.crop((0, 0, w, int(h * 0.35))).convert("L")).mean[0]
        page.evaluate("() => { __revereBench.setHudVisible(true); document.getElementById('time-panel').style.visibility = ''; }")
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
    visit_garage(page, name)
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
    play_first_game(page, name)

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
    """Opens the game the way a new player does: the loading screen, making a character, then driving. And once more, coming back."""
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
    page.wait_for_function("document.getElementById('loading-overlay').dataset.place !== undefined || !window.revereLoading.hidesGame")
    check(page.locator(".film-photo").count() == 1, "on a tall screen it ends with a photo that the game lines up with")
    page.wait_for_selector("#loading-overlay", state="hidden")
    page.wait_for_selector("#who.on")
    check(not page.locator("#hud-topbar").is_visible(), "a new player makes a character first")
    page.locator(".who-arrow").last.click()
    page.locator("#who-name").fill("Dee")
    picture(page, f"{name}-character")
    page.locator(".who-start").click()
    page.wait_for_selector("#hud-topbar", state="visible")
    check("Shawmut" in (page.locator("#street-name").text_content() or ""), "the car is on Shawmut Street")
    check(page.inner_text("#clock-now") == "10:30 PM", "the clock is where it was left", page.inner_text("#clock-now"))
    show(f"{name}-start", picture(page, f"{name}-start"))
    page.wait_for_timeout(1_500)  # the save is written a moment later
    # The next time they come back from across the city
    page.add_init_script("""{ const save = JSON.parse(localStorage.getItem('revere_player') || 'null');
      if (save) localStorage.setItem('revere_player', JSON.stringify({ ...save, spot: { x: -204, z: 1253, heading: 2.2 } })); }""")
    # Models that are still on their way when the page closes are not found any more, which Safari's engine says out loud
    before = len(errors)
    page.reload()
    errors[before:] = [e for e in errors[before:] if "Couldn't load texture blob:" not in e]
    page.wait_for_function("document.getElementById('loading-overlay').dataset.place !== undefined || !window.revereLoading.hidesGame")
    check(page.locator(".flight-plan").count() == 1, "the loading screen draws the street where they left off", page.locator("#film-arrived").text_content() or "")
    check(page.locator("#film-arrived").text_content() == "Shirley Avenue", "and knows its name", page.locator("#film-arrived").text_content() or "")
    if os.environ.get("PICTURES") == "1":
        page.wait_for_function("new DOMMatrix(getComputedStyle(document.querySelector('.film-flight .film-build')).transform).m41 > -innerWidth * 0.45")
        show(f"{name}-film", picture(page, f"{name}-film"))
    page.wait_for_selector("#loading-overlay", state="hidden")
    page.wait_for_selector("#hud-topbar", state="visible")
    said = page.locator("#toast-banner").text_content() or ""
    check("Welcome back, Dee. Shirley Avenue." in said, "somebody who comes back carries on where they were", repr(said))
    show(f"{name}-back", picture(page, f"{name}-back"))
    check(page.locator("#who").count() == 0, "without making a character again")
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
