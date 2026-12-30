#!/usr/bin/env python3
"""
Tries out the guns in the built game (src/game/gunplay.ts), as a computer and as a phone: turns them on with the test commands
(src/game/testPage.ts), goes to the range, takes the pistol out, looks
around with the mouse or a thumb, shoots at the targets, plays a whole round, buys the carbine in the Armory (src/game/armory.ts), changes
from one gun to another, looks through a scope, and checks that nothing goes wrong. Pictures go to bench-shots and, with PICTURES=1, into the log
(scripts/read-pictures.py turns them back).

    npm run build && python3 scripts/try-aim.py [--only desktop|phone] [--poses [pistol smg shotgun ...]]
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
from playwright.sync_api import sync_playwright

from play_common import DEVICES, ROOT, SAME_RANDOM, SHOTS, frames, launch, serve, still_weather, wait_ready, watch_errors

failed: list[str] = []
GUNS = "__revereBench.game().guns"
# As in src/data/guns.ts
PRICES = {"pistol": 250, "heavy": 1500, "smg": 3000, "magnum": 4500, "shotgun": 6000, "assault": 9000, "hunter": 12000, "rifle": 15000, "battle": 20000, "silent": 26000, "sniper": 40000}


def check(ok: bool, what: str, detail: Any = "") -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {what}{f'  {detail}' if detail != '' else ''}", flush=True)
    if not ok:
        failed.append(what)


def picture(page: Any, name: str) -> None:
    # Drawing takes most of the time. Where nobody looks at the pictures, a few are enough to see that nothing goes wrong
    if os.environ.get("CI") and not os.environ.get("PICTURES") and not name.endswith(("-2-out", "-armory-magnum", "-shotgun-out", "-sniper-sights")):
        return
    page.evaluate("() => __revereBench.setDrawing(true)")
    frames(page, 3)
    save(Image.open(BytesIO(page.screenshot())).convert("RGB"), name)
    page.evaluate("() => __revereBench.setDrawing(false)")


def save(img: Any, name: str) -> None:
    SHOTS.mkdir(exist_ok=True)
    img.save(SHOTS / f"aim-{name}.png")
    if os.environ.get("PICTURES"):
        out = BytesIO()
        img.save(out, "JPEG", quality=72)
        text = base64.b64encode(out.getvalue()).decode()
        for i in range(0, len(text), 3000):
            print(f"PICTURE aim-{name} {i // 3000} {text[i : i + 3000]}")


def step(page: Any, seconds: float) -> None:
    """Runs the game ahead without drawing it."""
    page.evaluate("s => __revereBench.step(s, 1 / 60)", seconds)


# Turns the view to the next target that stands, a little at a time as a hand would, and says how far off it still is
AIM_AT = """(i) => {
  const { guns, camera } = __revereBench.game();
  const t = i === null ? guns.round.targets.find((o) => o.up) : guns.round.all[i];
  if (!t) return null;
  const at = camera.position, m = t.mark;
  const [x, y, z] = [m.x - at.x, m.y - at.y, m.z - at.z];
  const yaw = Math.atan2(x, -z), pitch = Math.atan2(y, Math.hypot(x, z));
  const off = Math.atan2(Math.sin(yaw - guns.aim.yaw), Math.cos(yaw - guns.aim.yaw));
  guns.aim.yaw += off * 0.6;
  guns.aim.pitch += (pitch - guns.aim.pitch) * 0.6;
  return Math.hypot(off, pitch - guns.aim.pitch);
}"""


def arrived(page: Any) -> None:
    """The gun in hand has been downloaded."""
    page.wait_for_function(f"() => {GUNS}.model.ready", timeout=60_000)


def aim_at(page: Any, which: int | None = None) -> None:
    for _ in range(12):
        page.evaluate(AIM_AT, which)
        step(page, 1 / 60)


def armory(page: Any, name: str) -> None:
    """Through the Armory with enough money: looks at every gun, buys the carbine, and tries them at the range."""
    page.evaluate("() => { const { profile, guns } = __revereBench.game(); guns.take(false); profile.earn(16000, 'ride'); }")
    page.locator("#btn-phone").evaluate("(b) => b.click()")
    tile = page.locator(".phone-app[data-app='armory']")
    check(tile.is_visible(), "the Armory is an app on the phone", tile.text_content())
    picture(page, f"{name}-armory-app")
    # Side by side with the Garage, on the phone and at the top of the screen, however a phone is held
    sizes = [page.viewport_size] + ([{"width": 844, "height": 390}, {"width": 360, "height": 640}] if name == "phone" else [])
    for size in sizes:
        page.set_viewport_size(size)
        page.wait_for_timeout(300)
        beside = page.evaluate("""() => {
          const [app, gun, top, armory, sound] = [".phone-app[data-app='garage']", ".phone-app[data-app='armory']", '#btn-settings', '#btn-armory', '#btn-audio'].map((q) => document.querySelector(q).getBoundingClientRect());
          const next = (a, b, room) => Math.abs(a.top - b.top) < 3 && b.left >= a.right - 1 && b.left - a.right < room;
          return [next(app, gun, 60), next(top, armory, 24), armory.width > 20 && sound.right <= innerWidth + 1 && Math.abs(sound.top + sound.bottom - armory.top - armory.bottom) < 12];
        }""")
        check(beside == [True, True, True], f"right next to the Garage, there and at the top of the screen, {size['width']} x {size['height']}", beside)
        if size is not sizes[0]:
            picture(page, f"{name}-armory-app-{size['width']}")
    page.set_viewport_size(sizes[0])
    page.wait_for_timeout(300)
    # The computer opens it on the phone, the phone with the button at the top
    if name == "phone":
        page.locator(".phone-close").evaluate("(b) => b.click()")
        page.locator("#btn-armory").evaluate("(b) => b.click()")
    else:
        tile.evaluate("(b) => b.click()")
    page.wait_for_timeout(900)
    root, button, line = page.locator("#armory"), page.locator("#armory-go"), page.locator("#armory .garage-line")
    check(root.is_visible() and not page.locator("#garage").is_visible(), "which opens it")
    check(page.locator("#armory .garage-name").text_content() == "Carbine", "it starts with the best that the player can buy now")
    page.locator("#armory .garage-card[data-gun='pistol']").click()
    cash = page.evaluate("() => __revereBench.game().profile.me.cash")
    for i, (gun, price) in enumerate(PRICES.items()):
        if i:
            page.locator("#armory .garage-arrow.next").click()
        page.wait_for_function("(gun) => { const a = document.querySelector('#armory'); return a.classList.contains('real') && a.querySelector('.garage-card.on').dataset.gun === gun; }", arg=gun, timeout=60_000)
        page.wait_for_timeout(350)
        step(page, 0.8)
        # One on a computer takes most of a minute to draw
        if name == "phone" or gun in ("pistol", "magnum", "rifle", "sniper"):
            picture(page, f"{name}-armory-{gun}")
        said = page.evaluate("() => [document.querySelector('#armory .garage-name').textContent, document.querySelector('#armory-go').textContent]")
        fits = page.evaluate("() => { const b = document.querySelector('#armory-go').getBoundingClientRect(); return b.bottom <= innerHeight && b.right <= innerWidth && [...document.querySelectorAll('#armory .fact-words')].every((w) => w.scrollWidth <= w.clientWidth + 1 && w.getBoundingClientRect().right <= innerWidth) && [...document.querySelectorAll('#armory .garage-card, #armory .garage-name')].every((w) => w.scrollWidth <= w.clientWidth + 1) && document.querySelector('#armory .garage-card.on').getBoundingClientRect().right <= innerWidth; }")
        check(fits and said[1] == ("Take it out" if gun == "pistol" else f"Buy for ${price:,}" if price <= cash else f"${price - cash:,} to go"), f"the {gun}", said)
    page.locator("#armory .garage-card[data-gun='rifle']").click()
    had = page.evaluate("() => __revereBench.game().profile.me.cash")
    page.wait_for_timeout(500)
    button.evaluate("(b) => { b.click(); b.click(); }")
    check(button.text_content() == "Buy it" and page.evaluate("() => __revereBench.game().profile.me.cash") == had, "it asks before it takes any money, and a double tap does not buy", page.locator("#armory .garage-question").text_content())
    picture(page, f"{name}-armory-sure")
    page.wait_for_timeout(500)
    button.click()
    now = page.evaluate("() => { const { cash, guns, gun } = __revereBench.game().profile.me; return { cash, guns, gun }; }")
    check(now == {"cash": had - 15000, "guns": ["pistol", "rifle"], "gun": "rifle"}, "the carbine is bought once", now)
    step(page, 1.2)
    picture(page, f"{name}-armory-yours")
    check(button.text_content() == "Take it out", "and can be taken out", page.locator("#armory .garage-question").text_content())
    page.locator("#armory .garage-go.plain").click()
    step(page, 0.8)
    check(not root.is_visible() and page.evaluate(f"() => {GUNS}.out && {GUNS}.trigger.gun.id === 'rifle'"), "and goes to the range with it", line.text_content())
    arrived(page)
    aim_at(page, 4)
    page.evaluate(f"() => {GUNS}.sights(true)")
    step(page, 0.7)
    aim_at(page, 4)
    page.evaluate(f"() => {GUNS}.hold(true)")
    step(page, 0.05)
    picture(page, f"{name}-rifle-sights")
    page.evaluate(f"() => {{ {GUNS}.hold(false); {GUNS}.sights(false); }}")
    step(page, 1)

    # Changing guns with what there is
    if name == "phone":
        swap = page.locator(".gun-swap")
        swap.dispatch_event("pointerdown")
        check(page.evaluate(f"() => {GUNS}.trigger.gun.id") == "pistol" and not page.locator(".gun-tray").is_visible(), "with two guns, one button changes between them")
    page.evaluate("() => { const { profile } = __revereBench.game(); profile.arm('smg'); profile.arm('shotgun'); }")
    which = lambda: page.evaluate(f"() => [{GUNS}.out, {GUNS}.trigger.gun.id]")
    check(which() == [True, "shotgun"], "a new gun comes to hand", which())
    if name == "phone":
        swap = page.locator(".gun-swap")
        check(swap.is_visible(), "there is a button to change guns")
        page.evaluate("() => { const { profile } = __revereBench.game(); for (const gun of %s) profile.arm(gun); }" % list(PRICES))
        swap.dispatch_event("pointerdown")
        tray = page.locator(".gun-tray")
        check(tray.is_visible() and tray.locator("button").count() == len(PRICES), "which shows all of them")
        fits = page.evaluate("() => { const t = document.querySelector('.gun-tray').getBoundingClientRect(); return t.top >= 0 && t.left >= 0 && t.right <= innerWidth && [...document.querySelectorAll('.gun-tray button')].every((b) => b.scrollWidth <= b.clientWidth + 1); }")
        check(fits, "on the screen")
        picture(page, f"{name}-tray")
        tray.locator("button[data-gun='magnum']").click()
        check(which() == [True, "magnum"] and not tray.is_visible(), "a tap on one takes it", which())
        page.evaluate(f"() => {GUNS}.change('pistol')")
        apart = page.evaluate("""() => {
          const of = (q) => document.querySelector(q).getBoundingClientRect();
          const all = ['.gun-fire', '.gun-aim', '.gun-load', '.gun-swap', '#stick'].map(of), away = of('.gun-away'), ammo = of('.gun-ammo');
          let least = 999;
          for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) least = Math.min(least, Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) - (a.width + b.width) / 2);
          const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          return { least: Math.round(least), over: all.some((a) => over(a, away) || over(a, ammo)) || over(away, ammo) };
        }""")
        check(apart["least"] >= 0 and not apart["over"], "no button lies on another", apart)
    else:
        page.evaluate("() => __revereBench.game().profile.arm('assault')")
        for key, gun in (("2", "smg"), ("4", "assault"), ("4", "rifle"), ("4", "assault"), ("1", "pistol")):
            page.keyboard.press(key)
            check(which() == [True, gun], f"key {key} takes the {gun}", which())
        page.keyboard.press("1")
        check(which() == [False, "pistol"], "and again puts it away", which())

    # A round with some of the others
    for gun in ("smg", "shotgun", "rifle"):
        page.evaluate(f"(gun) => {{ {GUNS}.toRange(); if ({GUNS}.trigger.gun.id !== gun || !{GUNS}.out) {GUNS}.change(gun); }}", gun)
        arrived(page)
        check("did not load" not in page.locator("#toast-banner").inner_text(), f"the {gun} is there, however quickly guns were changed before")
        step(page, 0.8)
        picture(page, f"{name}-{gun}-out")
        for i in range(90):
            if page.evaluate(f"() => {GUNS}.round.state") == "over":
                break
            if gun == "shotgun" and i:
                # Nobody drops the far ones with it from the start, so the player goes up to each
                page.evaluate(f"""() => {{
                  const {{ player, guns, world }} = __revereBench.game(), t = guns.round.targets.find((o) => o.up), h = {GUNS}.aim.yaw;
                  if (t) player.placeAt(t.x - Math.sin(h) * 7, world.getWalkSurfaceY(t.x, t.z), t.z + Math.cos(h) * 7, h);
                }}""")
                step(page, 0.1)
            aim_at(page)
            page.evaluate(f"() => {GUNS}.hold(true)")
            step(page, 0.1)
            if i == 1:
                picture(page, f"{name}-{gun}-shot")
            page.evaluate(f"() => {GUNS}.hold(false)")
            step(page, 0.3)
        end = page.evaluate(f"() => ({{ state: {GUNS}.round.state, seconds: {GUNS}.round.seconds, shots: {GUNS}.round.shots, hits: {GUNS}.round.hits }})")
        check(end["state"] == "over", f"all ten go down with the {gun}", end)
        page.evaluate(f"() => {GUNS}.round.again()")

    # One shot with each of the rest, and far out through the scopes
    for gun, target in (("heavy", 1), ("magnum", 1), ("assault", 3), ("battle", 8), ("hunter", 10), ("silent", 11), ("sniper", 12)):
        page.evaluate(f"(gun) => {{ const {{ profile }} = __revereBench.game(); profile.arm(gun); profile.change({{ gun }}); {GUNS}.toRange(); {GUNS}.take(true); }}", gun)
        arrived(page)
        step(page, 0.6)
        aim_at(page, target)
        page.evaluate(f"() => {GUNS}.sights(true)")
        step(page, 0.9)
        aim_at(page, target)
        scoped = page.evaluate("() => document.querySelector('.guns').classList.contains('scoped')")
        if name == "phone" or gun in ("magnum", "sniper"):
            picture(page, f"{name}-{gun}-sights")
        for _ in range(5):
            aim_at(page, target)
            page.evaluate(f"() => {GUNS}.hold(true)")
            step(page, 0.04)
            page.evaluate(f"() => {GUNS}.hold(false)")
            down = page.evaluate(f"(i) => !{GUNS}.round.all[i].up", target)
            if down:
                break
            step(page, 1.5)
        inhand = page.evaluate(f"() => {GUNS}.model.id")
        check(down and inhand == gun and scoped == (target >= 10), f"the {gun} hits what it is aimed at{', through its scope' if scoped else ''}", page.evaluate(f"() => {GUNS}.round.state"))
        if gun == "hunter":
            page.evaluate(f"() => {GUNS}.sights(false)")
            step(page, 0.6)
            picture(page, f"{name}-{gun}-out")
        page.evaluate(f"() => {GUNS}.sights(false)")
        step(page, 0.3)


def command(page: Any, typed: str) -> str:
    """Types a test command in the app on the phone, and returns the answer."""
    page.locator(".phone-app[data-app='test']").evaluate("(b) => b.click()")
    page.locator(".phone-page .ph-input[aria-label='Command']").fill(typed)
    page.locator(".phone-page form:has([aria-label='Command']) button").evaluate("(b) => b.click()")
    return page.locator(".test-answer").text_content() or ""


def turn_on(page: Any, name: str) -> None:
    """Finds the test commands as somebody would, and tries what they do to the running game."""
    have = lambda: page.evaluate("() => [Boolean(__revereBench.game().guns), Boolean(document.querySelector('.guns, .gun-look, #armory, [data-app=armory]'))]")
    check(have() == [False, False], "at first there are no guns and no Armory in the game")
    page.evaluate("() => { for (let i = 0; i < 5; i++) document.querySelector('#settings h3').click(); }")
    check(page.locator(".phone-app[data-app='test']").count() == 1, "five taps in Settings bring the test commands")
    step(page, 0.3)
    if name == "phone":
        picture(page, "phone-test-app")
    now = lambda what: page.evaluate(what)
    check("off" in command(page, "/go range"), "the range is only there with guns")
    if name == "phone":
        # What the others do, in the real game
        said = command(page, "/car police cruiser")
        page.wait_for_function("() => __revereBench.game().car.getModelId() === 'cruiser'", timeout=90_000)
        siren = lambda: now("() => { __revereBench.step(0.1); const b = document.querySelector('#touch-siren'); return [!b.classList.contains('hidden'), __revereBench.game().car.sirenActive]; }")
        before = siren()
        page.locator("#touch-siren").evaluate("(b) => b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))")
        after = siren()
        check(before == [True, False] and after == [True, True], "a police cruiser has a button for its siren", said)
        said = command(page, "/car ferrari")
        page.wait_for_function("() => __revereBench.game().car.getModelId() === 'ferrari458'", timeout=90_000)
        check(not siren()[0] and page.locator("text=Horn").count() == 0, "any vehicle, and no other has a siren or a horn to press", said)
        said = command(page, "/tune max")
        check("250" in said and now("() => __revereBench.game().profile.tuneOf('ferrari458')") == 3, "tuned", said)
        command(page, "/boost on")
        check(now("() => __revereBench.game().car.boost.endless"), "a boost without an end")
        said = command(page, "/time 9 pm")
        check(now("() => __revereBench.game().sky.time") == "night" and "9:00 PM" in said, "another time", said)
        said = command(page, "/weather snow")
        check(now("() => __revereBench.game().sky.weather") == "snow", "other weather", said)
        step(page, 0.5)
        command(page, "/fps on")
        page.wait_for_timeout(1500)
        check("fps" in (page.locator(".test-fps").text_content() or ""), "how fast it runs", page.locator(".test-fps").text_content())
        command(page, "/fps off")
        for back in ("/time day", "/weather clear", "/boost off"):
            command(page, back)
        check("Shawmut" in command(page, "/go shawmut street"), "another place", said)
        check("x " in command(page, "/where"), "where that is", page.locator(".test-answer").text_content())
        command(page, "/clean")
        page.wait_for_function("() => document.body.classList.contains('clean-screen')", timeout=10_000)
        seen = "() => [...document.querySelectorAll('#app button, #app a, #app p, #app h2')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && getComputedStyle(e).visibility === 'visible'; }).length"
        hidden = now(seen)
        picture(page, "phone-clean")
        page.touchscreen.tap(200, 300)
        check(hidden == 0 and now(seen) > 5, "only the picture, until a tap", f"{hidden}, then {now(seen)}")
    said = command(page, "/guns on")
    check(have()[0] and "Armory" in said, "a command puts guns in the game", said)
    if name == "phone":
        page.locator(".phone-app[data-app='test']").evaluate("(b) => b.click()")
        picture(page, "phone-test-guns-on")
    said = command(page, "/go range")
    page.evaluate("() => __revereBench.game().phone.close()")
    step(page, 0.5)
    print(f"    {said}")


def try_it(browser: Any, base: str, name: str) -> None:
    device, query = DEVICES[name]
    if name == "desktop":
        device = {**device, "viewport": {"width": 1280, "height": 720}}
    print(f"\n{name}", flush=True)
    ctx = browser.new_context(**device)
    ctx.add_init_script(SAME_RANDOM)
    still_weather(ctx)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    errors = watch_errors(page)
    page.goto(f"{base}?bench=1&quality={'medium' if name == 'desktop' and os.environ.get('PICTURES') else 'low'}&time=day&season=summer{query}")
    wait_ready(page)
    page.evaluate("() => __revereBench.setDrawing(false)")
    # Somebody who has been through the beginning, but not beaten Jason, who has a pistol to give away
    page.evaluate("() => __revereBench.game().profile.change({ intro: 'done', tutorial: 'skipped' })")
    page.evaluate("() => { const g = __revereBench.game(); g.hud.setVisible(true); }")
    step(page, 0.5)
    turn_on(page, name)
    here = page.evaluate("() => ({ ...__revereBench.game().focus() })")
    check(here["on"] == "foot", "and another one goes to the range, on foot", {k: round(v, 1) if isinstance(v, (int, float)) else v for k, v in here.items()})
    page.evaluate("() => __revereBench.game().player.humanActor.hurry()")
    page.wait_for_function("() => __revereBench.game().player.humanActor.ready", timeout=120_000)
    step(page, 1)
    picture(page, f"{name}-1-before")

    # Whoever has no gun yet finds the way to one
    way = page.locator(".hud-pill", has_text="Armory")
    check(way.is_visible(), "without a gun there is a button for the Armory")
    way.click()
    page.wait_for_timeout(900)
    step(page, 0.8)
    check(page.locator("#armory").is_visible() and page.locator("#armory-go").is_disabled(), "where nothing is sold to those without the money", page.locator("#armory-go").text_content())
    picture(page, f"{name}-armory-poor")
    page.locator("#armory .garage-round.close").click()
    step(page, 0.3)
    page.evaluate("() => __revereBench.game().profile.arm('pistol')")

    pill = page.locator(".hud-pill", has_text="Pistol")
    check(pill.is_visible(), "there is a button for the pistol")
    pill.click()
    check(page.evaluate(f"() => {GUNS}.out"), "which takes it out")
    arrived(page)
    step(page, 0.8)
    picture(page, f"{name}-2-out")

    # Looking around with what there is
    yaw = page.evaluate(f"() => {GUNS}.aim.yaw")
    if name == "phone":
        area = page.locator(".gun-look")
        check(area.is_visible() and page.locator(".gun-fire").is_visible() and page.locator("#stick").is_visible(), "a thumb has a joystick, a place to look around and a trigger")
        check(not page.locator("#touch-sprint").is_visible(), "in place of the buttons for running")
        box = area.bounding_box()
        x, y = box["x"] + box["width"] * 0.4, box["y"] + box["height"] * 0.3
        touch = lambda kind, px, py, target=".gun-look": page.evaluate(
            """([kind, x, y, target]) => document.querySelector(target).dispatchEvent(new PointerEvent(kind, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }))""",
            [kind, px, py, target],
        )
        touch("pointerdown", x, y)
        for i in range(10):
            touch("pointermove", x + 6 * (i + 1), y)
            step(page, 1 / 60)
        touch("pointerup", x + 60, y)
    else:
        page.mouse.click(640, 360)
        page.wait_for_timeout(300)
        locked = page.evaluate("() => document.pointerLockElement !== null")
        print(f"    the browser {'lends its mouse to the game' if locked else 'keeps its mouse'}")
        page.mouse.move(640, 360)
        if not locked:
            page.mouse.down()
        for i in range(10):
            page.mouse.move(640 + 9 * (i + 1), 360)
            step(page, 1 / 60)
        if not locked:
            page.mouse.up()
    step(page, 0.1)
    turned = page.evaluate(f"() => {GUNS}.aim.yaw") - yaw
    check(0.08 < abs(turned) < 1.5, "moving it turns the view", f"{turned:.2f} rad")
    away = lambda: page.evaluate("() => { const { player, guns } = __revereBench.game(); return Math.abs(Math.atan2(Math.sin(player.heading - guns.aim.yaw), Math.cos(player.heading - guns.aim.yaw))); }")
    free = away()
    page.evaluate(f"() => {GUNS}.sights(true)")
    step(page, 0.5)
    aiming = away()
    page.evaluate(f"() => {GUNS}.sights(false)")
    step(page, 6)
    check(free > 0.08 and aiming < 0.05, "only the camera turns until the player aims, then the body faces along", f"{free:.2f}, then {aiming:.2f} rad")

    # Sideways, still facing the target
    before = page.evaluate("() => { const { player, guns } = __revereBench.game(); return [player.x, player.z, guns.aim.yaw]; }")
    page.evaluate(f"() => {{ {GUNS}.sights(true); __revereBench.game().input.drive.right = true; }}")
    step(page, 1)
    picture(page, f"{name}-3-sideways")
    page.evaluate(f"() => {GUNS}.sights(false)")
    page.evaluate("() => (__revereBench.game().input.drive.right = false)")
    step(page, 0.4)
    after = page.evaluate("() => { const { player, guns } = __revereBench.game(); return [player.x, player.z, guns.aim.yaw]; }")
    dx, dz = after[0] - before[0], after[1] - before[1]
    aside = dx * math.cos(before[2]) + dz * math.sin(before[2])
    ahead = dx * math.sin(before[2]) - dz * math.cos(before[2])
    # A thumb is helped to stay on what it walks past, a mouse is not
    check(aside > 1.8 and abs(ahead) < 1.5 and abs(after[2] - before[2]) < (0.6 if name == "phone" else 0.02), "the legs go sideways while the eyes stay ahead", f"{aside:.1f} m aside, {ahead:.1f} m ahead")

    # One shot
    page.evaluate(f"() => {GUNS}.toRange()")
    step(page, 0.4)
    page.evaluate(f"() => {GUNS}.take(true)")
    step(page, 0.6)
    aim_at(page, 1)
    page.evaluate(f"() => {GUNS}.hold(true)")
    step(page, 0.3)
    picture(page, f"{name}-4-shot")
    page.evaluate(f"() => {GUNS}.hold(false)")
    shot = page.evaluate(f"() => ({{ shots: {GUNS}.round.shots, hits: {GUNS}.round.hits, rounds: {GUNS}.trigger.rounds }})")
    check(shot["shots"] >= 1 and shot["hits"] >= 1 and shot["rounds"] < 12, "a shot at a board hits it", shot)
    # The crosshair stays, right after a shot and long after it
    seen = []
    for wait in (0.02, 0.5, 2, 4):
        step(page, wait)
        seen.append(page.evaluate("() => { const c = document.querySelector('.gun-cross'); return getComputedStyle(c).opacity === '1' && c.getClientRects().length > 0; }"))
    check(all(seen), "the crosshair never goes away while the gun is out", seen)
    page.evaluate(f"() => {GUNS}.sights(true)")
    step(page, 0.6)
    aim_at(page, 3)
    picture(page, f"{name}-5-sights")
    page.evaluate(f"() => {GUNS}.sights(false)")
    step(page, 0.4)

    # How the hands hold it, from the front and from the side
    for where, turn, away in (("front", math.pi - 0.5, 1.7), ("side", -math.pi / 2, 1.5)):
        aim_at(page, 4)
        page.evaluate(f"() => {GUNS}.hold(true)")
        step(page, 0.05)
        page.evaluate(f"() => {GUNS}.hold(false)")
        step(page, 0.6)
        page.evaluate("""([turn, away]) => {
          const { player } = __revereBench.game();
          const yaw = player.heading + turn;
          __revereBench.setCameraPose({ x: player.x - Math.sin(yaw) * away, y: 1.5, z: player.z + Math.cos(yaw) * away, yaw, pitch: -0.03, fov: 45, keepCar: true });
        }""", [turn, away])
        picture(page, f"{name}-hands-{where}")
        page.evaluate("() => __revereBench.setCameraPose(null)")
        step(page, 0.3)

    # A whole round
    page.evaluate(f"() => {GUNS}.round.again()")
    for _ in range(70):
        if page.evaluate(f"() => {GUNS}.round.state") == "over":
            break
        aim_at(page)
        page.evaluate(f"() => {GUNS}.hold(true)")
        step(page, 0.12)
        page.evaluate(f"() => {GUNS}.hold(false)")
        step(page, 0.15)
    end = page.evaluate(f"() => ({{ state: {GUNS}.round.state, seconds: {GUNS}.round.seconds, shots: {GUNS}.round.shots, hits: {GUNS}.round.hits }})")
    check(end["state"] == "over", "all ten go down", end)
    picture(page, f"{name}-6-over")

    # With the phone open the mouse is for the phone, and nothing goes off
    page.evaluate(f"() => {{ {GUNS}.round.again(); __revereBench.game().phone.open(); {GUNS}.hold(true); }}")
    step(page, 0.5)
    quiet = page.evaluate(f"() => [{GUNS}.round.shots, document.pointerLockElement === null]")
    check(quiet == [0, True], "with the phone open the mouse is free and nobody shoots", quiet)
    page.evaluate(f"() => {{ {GUNS}.hold(false); __revereBench.game().phone.close(); }}")
    step(page, 0.3)

    # Behind a container the camera comes closer instead of going through it
    page.evaluate("""() => {
      const { player, guns, world } = __revereBench.game();
      const c = { x: player.x, z: player.z };
      guns.aim.face(guns.aim.yaw + Math.PI * 0.5, 0.05);
    }""")
    step(page, 0.5)
    picture(page, f"{name}-7-aside")

    armory(page, name)
    page.evaluate(f"() => {{ {GUNS}.change('pistol'); {GUNS}.take(true); }}")

    # No guns at a court
    page.evaluate("() => { const g = __revereBench.game(); g.player.placeAt(-1693.9 + 24, g.world.getWalkSurfaceY(-1670, 827), 827, 0); }")
    step(page, 0.6)
    check(not page.evaluate(f"() => {GUNS}.out"), "at a court it goes away by itself")
    pill.click()
    check(not page.evaluate(f"() => {GUNS}.out"), "and stays away there", page.locator("#toast-banner").inner_text())
    # Never having to load
    page.evaluate("() => { const g = __revereBench.game(); g.jumpTo({ x: g.car.x, z: g.car.z, heading: 0 }); }")
    command(page, "/ammo on")
    page.evaluate("() => __revereBench.game().phone.close()")
    page.evaluate(f"() => {{ {GUNS}.toRange(false); {GUNS}.change('smg'); }}")
    page.evaluate(f"() => {{ if (!{GUNS}.out) {GUNS}.take(true); {GUNS}.hold(true); }}")
    step(page, 5)
    left = page.evaluate(f"() => {{ {GUNS}.hold(false); return [{GUNS}.trigger.rounds, {GUNS}.trigger.loading, {GUNS}.round.shots]; }}")
    check(left[0] >= 29 and left[1] == 0 and left[2] > 40, "with a command nobody has to load", left)
    check(not errors, "no errors", "\n".join(errors[:4]))

    # They stay on for the next visit, until they are turned off
    page.evaluate("() => { window.before = true; }")
    said = command(page, "/guns off")
    page.wait_for_function("() => !window.before && window.__revereBench", timeout=120_000)
    wait_ready(page)
    check(page.evaluate("() => !__revereBench.game().guns && !document.querySelector('.guns, .gun-look, #armory, [data-app=armory]') && Boolean(document.querySelector('[data-app=test]'))"), "and another one takes the guns out of the game again", said)
    if name == "phone":
        page.evaluate("() => localStorage.setItem('revere_guns', '1')")
        page.reload()
        wait_ready(page)
        check(page.evaluate("() => Boolean(__revereBench.game().guns)"), "whoever has turned them on has them the next time too")
    ctx.close()


def poses(browser: Any, base: str, guns: list[str]) -> None:
    """How it looks to hold a gun: every way of standing and walking, from the game's own camera, from the side and from the front."""
    ctx = browser.new_context(viewport={"width": 500, "height": 500}, device_scale_factor=1)
    ctx.add_init_script(SAME_RANDOM)
    ctx.add_init_script("localStorage.setItem('revere_guns', '1')")
    still_weather(ctx)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    page.goto(f"{base}?bench=1&quality=low&time=day&season=summer")
    wait_ready(page)
    page.evaluate("() => __revereBench.setDrawing(false)")
    page.evaluate("() => { const g = __revereBench.game(); g.profile.change({ intro: 'done', tutorial: 'done' }); g.hud.setVisible(true); }")
    step(page, 0.5)
    page.evaluate("() => __revereBench.game().player.humanActor.hurry()")
    page.wait_for_function("() => __revereBench.game().player.humanActor.ready", timeout=120_000)
    page.add_style_tag(content="#app > *:not(canvas):not(.guns) { visibility: hidden !important } .guns > *:not(.gun-cross) { visibility: hidden !important }")
    page.evaluate("() => { const { profile } = __revereBench.game(); for (const gun of %s) profile.arm(gun); }" % list(PRICES))

    def shot(where: tuple[float, float, float] | None) -> Any:
        if where:
            turn, away, high = where
            page.evaluate(
                """([turn, away, high]) => {
              const { player } = __revereBench.game();
              const yaw = player.heading + turn;
              __revereBench.setCameraPose({ x: player.x - Math.sin(yaw) * away, y: high, z: player.z + Math.cos(yaw) * away, yaw, pitch: -0.05, fov: 45, keepCar: true });
            }""",
                [turn, away, high],
            )
        page.evaluate("() => __revereBench.setDrawing(true)")
        frames(page, 1)
        img = Image.open(BytesIO(page.screenshot())).convert("RGB")
        page.evaluate("() => { __revereBench.setDrawing(false); __revereBench.setCameraPose(null); }")
        step(page, 1 / 60)
        return img

    behind, side, front = None, (-math.pi / 2, 2.3, 1.15), (math.pi - 0.55, 2.3, 1.15)
    keys = {"f": "forward", "b": "backward", "l": "left", "r": "right"}
    #        name            keys  aims  up     what else
    todo = [("standing", "", False, 0, ""), ("running", "f", False, 0, ""), ("aiming", "", True, 0, ""), ("up", "", True, 0.45, ""), ("down", "", True, -0.45, ""),
            ("kick", "", True, 0, "kick"), ("forward", "f", True, 0, ""), ("left", "l", True, 0, ""), ("right", "r", True, 0, ""), ("back", "b", True, 0, ""),
            ("load-1", "", True, 0, "0.13"), ("load-2", "", True, 0, "0.3"), ("load-3", "", True, 0, "0.54"), ("load-4", "", True, 0, "0.8")]  # fmt: skip
    # For many guns only what differs between them
    few = [p for p in todo if p[0] in ("standing", "aiming", "load-2", "load-4")]
    sheets = [few] if len(guns) > 3 else [todo[:5], todo[5:10], todo[10:]]
    for gun, sheet, part in [(gun, sheet, part) for gun in guns for sheet, part in enumerate(sheets)]:
        out = Image.new("RGB", (500 * len(part), 1500), "white")
        for column, (name, walk, aims, up, more) in enumerate(part):
            page.evaluate(f"(gun) => {{ __revereBench.game().profile.change({{ gun }}); {GUNS}.toRange(); {GUNS}.take(true); }}", gun)
            arrived(page)
            step(page, 0.3)
            page.evaluate(f"(a) => {GUNS}.sights(a)", aims)
            step(page, 0.3)
            page.evaluate(f"(up) => {{ {GUNS}.aim.pitch = up; }}", up)
            for row, where in enumerate((behind, side, front)):
                page.evaluate("(ks) => { const d = __revereBench.game().input.drive; for (const k of ks) d[k] = true; }", [keys[k] for k in walk])
                step(page, 0.62 if row == 0 else 0.33)
                if more == "kick":
                    page.evaluate(f"() => {GUNS}.hold(true)")
                    step(page, 0.034)
                    page.evaluate(f"() => {GUNS}.hold(false)")
                elif more:
                    page.evaluate(f"() => {{ const t = {GUNS}.trigger; t.rounds = 3; t.loading = t.gun.reload; }}")
                    step(page, page.evaluate(f"() => {GUNS}.trigger.gun.reload") * float(more))
                out.paste(shot(where), (500 * column, 500 * row))
                if more and more != "kick":
                    step(page, 2.6)
            page.evaluate("() => { const d = __revereBench.game().input.drive; d.forward = d.backward = d.left = d.right = false; }")
            page.evaluate(f"() => {GUNS}.sights(false)")
            print(f"  {name}", flush=True)
        save(out, f"poses-{gun}-{sheet + 1}")
    ctx.close()


def main() -> int:
    ask = argparse.ArgumentParser()
    ask.add_argument("--only", choices=list(DEVICES))
    ask.add_argument("--poses", nargs="*", help="only pictures of how guns are held: all of them, or those that are named")
    args = ask.parse_args()
    only = args.only
    base = serve(ROOT / "dist")
    with sync_playwright() as p:
        browser = launch(p)
        if args.poses is not None:
            poses(browser, base, args.poses or list(PRICES))
        for name in [] if args.poses is not None else [only] if only else DEVICES:
            try_it(browser, base, name)
        browser.close()
    print(f"\n{len(failed)} failed: {', '.join(failed)}" if failed else "\nAll good")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
