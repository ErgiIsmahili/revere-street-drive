"""
Plays the built game on two phones against the real server at Cloudflare, the one in src/net/server.ts: a new player with a
PIN, the same player on a second device, a wrong PIN, a room for two, and erasing the player again.

    npm run build && python3 scripts/try-server.py [--safari]
    python3 scripts/try-server.py --live        (the game that is online, not the one in dist)
    python3 scripts/try-server.py --city        (the open city, with a server of its own on this computer: nobody who is playing meets a test)

GitHub does it when the commit message asks for it with [server], or with [live] for the game that is online. It needs a
connection that lets it through to workers.dev.
"""

from __future__ import annotations

import argparse
import random
import subprocess
import sys
import time
from typing import Any

from playwright.sync_api import Browser, Page, sync_playwright

from play_common import DEVICES, ROOT, launch, serve, wait_ready, watch_errors

GAME = "__revereBench.game()"
LIVE = "https://revere-street-drive.ergi-ismahili.workers.dev/"
failures: list[str] = []


def check(ok: bool, what: str, detail: str = "") -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {what}{f'  {detail}' if detail else ''}", flush=True)
    if not ok:
        failures.append(what)


def device(browser: Browser, base: str, more: str = "") -> Page:
    spec, query = DEVICES["phone"]
    query += more
    page = browser.new_context(**spec).new_page()
    page.set_default_timeout(300_000)
    page.errors = watch_errors(page)  # type: ignore[attr-defined]
    page.goto(f"{base}?bench=1&save=1&intro=1&quality=low{query}")
    loaded(page)
    return page


def loaded(page: Page) -> None:
    wait_ready(page)
    page.wait_for_selector("#loading-overlay", state="hidden")


def ask(page: Page, code: str, arg: Any = None) -> Any:
    return page.evaluate(code.replace("GAME", GAME), arg)


def until(page: Page, code: str, seconds: float = 30) -> bool:
    """Waits without needing the page to draw."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if ask(page, code):
            return True
        page.wait_for_timeout(250)
    return False


def start(page: Page, name: str | None, pin: str) -> None:
    """The character screen."""
    page.wait_for_selector("#who.on")
    if name:
        page.locator("#who-name").fill(name)
    if pin:
        page.locator(".who .pin").fill(pin)
    page.locator(".who-start").click()
    page.wait_for_selector("#hud-topbar", state="visible")


def sign_in(page: Page, name: str, pin: str) -> None:
    page.locator(".account-form input").first.fill(name)
    page.locator(".account-form .pin").fill(pin)
    page.locator(".account-form [type=submit]").click()


def play(browser: Browser, base: str) -> None:
    name = f"Test {random.randint(10_000, 99_999)}"
    first = device(browser, base)
    check(ask(first, "() => GAME.account.available"), "this build knows a server", "" if ask(first, "() => GAME.room.available") else "but no rooms")
    t = time.monotonic()
    start(first, name, "4071")
    state = ask(first, "() => [GAME.account.name, GAME.account.state]")
    check(state == [name, "saved"], "a new player with a PIN", f"{state} in {time.monotonic() - t:.1f} s")
    try:
        ask(first, "() => GAME.profile.earn(1000, 'test')")
        first.wait_for_timeout(6_000)
        check(until(first, "() => GAME.account.state === 'saved' && GAME.account.savedAgo < 5"), "money is saved")
        ask(first, "() => __revereBench.setDrawing(false)")

        second = device(browser, base)
        second.wait_for_selector("#who.on")
        second.locator(".who-note .account-link").click()
        sign_in(second, name.upper(), "9031")
        check(until(second, "() => document.querySelector('.account-said')?.textContent"), "a wrong PIN gets an answer", second.inner_text(".account-said"))
        with second.expect_navigation():  # the page loads again with the player
            sign_in(second, name.upper(), "4071")
        loaded(second)
        second.wait_for_selector("#hud-topbar", state="visible")
        there = ask(second, "() => [GAME.profile.me.name, GAME.profile.me.cash, GAME.account.state]")
        check(there == [name, 1000, "saved"], "the same player on a second phone", str(there))

        ask(first, "() => GAME.profile.earn(1, 'test')")
        check(until(first, "() => document.querySelector('.save-card h2')?.textContent.includes('somewhere else')", 45), "the first phone says that they went on elsewhere")

        # The first phone leaves the player to the second one, and is somebody new
        first.evaluate("() => localStorage.clear()")
        first.context.close()
        # Two phones on one small computer: only the one that is looked at draws
        ask(second, "() => __revereBench.setDrawing(false, true)")
        friend = device(browser, base)
        start(friend, "Friend", "")
        ask(friend, "() => __revereBench.setDrawing(false, true)")
        t = time.monotonic()
        code = ask(second, "() => GAME.room.create()")
        said = ask(friend, "(code) => GAME.room.join(code)", code)
        check(said == "joined", "a friend comes into the room", f"{code}: {said}, {time.monotonic() - t:.1f} s")
        names = "() => [...GAME.room.others.values()].map((o) => o.card.name).join()"
        for page, other in ((second, "Friend"), (friend, name)):
            check(until(page, f"() => ({names.replace('() => ', '', 1)}) === '{other}'"), f"and sees {other}", ask(page, names))
        ask(second, "() => GAME.jumpTo({ x: 60, z: 420, heading: 1 })")
        near = "() => [...GAME.room.others.values()].some((o) => o.pose && Math.hypot(o.pose.x - 60, o.pose.z - 420) < 40)"
        check(until(friend, near), "where they drive", str(ask(friend, "() => [...GAME.room.others.values()].map((o) => o.pose && [o.pose.kind, Math.round(o.pose.x), Math.round(o.pose.z)])")))
        ask(friend, "() => { window.heard = null; GAME.room.on('emote', (msg) => (window.heard = msg)); }")
        ask(second, "() => GAME.room.send({ part: 'emote', type: 'say', id: 'hey' })")
        check(until(friend, "() => window.heard !== null"), "and hears them")
        ask(friend, "() => GAME.room.leave()")
        check(until(second, "() => GAME.room.others.size === 0"), "until they leave")
        ask(second, "() => GAME.room.leave()")

        check(ask(second, "async () => (await GAME.account.erase()).ok"), "the player is erased")
        gone = ask(second, "async (name) => (await GAME.account.enter(name, '4071')).why", name)
        check(gone == "unknown", "and gone", str(gone))
        # Models on their way when the page loads again are not found any more, which is said out loud
        errors = [e for page in (second, friend) for e in page.errors if "Couldn't load texture blob:" not in e]  # type: ignore[attr-defined]
        check(not errors, "no script errors", " | ".join(errors[:4]))
        first = second
    finally:
        # Nothing stays behind, whatever went wrong
        for context in browser.contexts:
            for page in context.pages:
                try:
                    ask(page, "async () => GAME.account.name && (await GAME.account.erase())")
                except Exception:  # noqa: BLE001
                    pass


def friends_app(page: Page) -> Any:
    """The Friends app, opened as a player would."""
    if not page.locator(".phone-page .friends-city").is_visible():
        page.evaluate("() => { document.getElementById('btn-phone')?.click(); }")
        page.locator(".phone-app[data-app=friends]").click()
    return page.locator(".phone-page:not(.hidden)")


def meet(browser: Browser, base: str) -> None:
    """Two who do not know each other start the game, and are in the same Revere without a link."""
    server = subprocess.Popen(["node", str(ROOT / "server/local.mjs")], stdout=subprocess.PIPE, text=True)
    try:
        rooms = server.stdout.readline().split()[-1]  # type: ignore[union-attr]
        names = "() => [...GAME.room.others.values()].map((o) => o.card.name).sort().join()"
        pages = []
        for name in ("Ann", "Bo"):
            page = device(browser, base, f"&rooms={rooms}&city")
            start(page, name, "")
            ask(page, "() => __revereBench.setDrawing(false, true)")
            check(until(page, "() => GAME.room.state === 'online'"), f"{name} is in the open city", str(ask(page, "() => [GAME.room.state, GAME.room.code]")))
            pages.append(page)
        ann, bo = pages
        for page, other in ((ann, "Bo"), (bo, "Ann")):
            check(until(page, names.replace("() => ", "() => (", 1) + f") === '{other}'"), f"and meets {other} without a link", ask(page, names))
        race(ann, bo)
        app = friends_app(ann)
        check("driving around right now" in app.inner_text(), "the Friends app says so", " | ".join(app.inner_text().split("\n")[:8]))
        check("room=" not in ann.url, "the address stays the same", ann.url.split("?")[-1])
        app.locator(".friends-city input").click()
        check(until(bo, "() => GAME.room.others.size === 0") and ask(ann, "() => GAME.room.state") == "solo", "switched off, nobody sees them")
        app.locator(".friends-city input").click()
        check(until(bo, "() => GAME.room.others.size === 1"), "switched on, they are back")
        app.get_by_role("button", name="Start a room").click()
        check(until(ann, "() => GAME.room.state === 'online' && !GAME.room.code.startsWith('RVR')") and until(bo, "() => GAME.room.others.size === 0"), "a room of friends is apart from it", str(ask(ann, "() => GAME.room.code")))
        app.get_by_role("button", name="Leave the room").click()
        check(until(bo, "() => GAME.room.others.size === 1"), "and after it they are among the others again")
        errors = [e for page in pages for e in page.errors]
        check(not errors, "no script errors", " | ".join(errors[:4]))
    finally:
        server.terminate()


def race(ann: Page, bo: Page) -> None:
    """Ann calls a race, Bo comes along, both are on the grid with the same start, and one gives up."""
    ann.evaluate("() => { document.getElementById('btn-mode-run').click(); }")
    ann.evaluate("() => document.querySelector('.race-course .ph-btn.main').click()")
    asked = until(bo, "() => document.querySelector('.race-card')?.textContent.includes('Ann wants to race')")
    check(asked, "somebody calls a race, and the others are asked", bo.evaluate("() => document.querySelector('.race-card')?.textContent ?? ''"))
    bo.evaluate("() => document.querySelector('.race-card .main').click()")
    check(until(ann, "() => GAME.racing()") and until(bo, "() => GAME.racing()"), "both are on the grid")
    spots = [ask(page, "() => [GAME.car.x, GAME.car.z]") for page in (ann, bo)]
    apart = ((spots[0][0] - spots[1][0]) ** 2 + (spots[0][1] - spots[1][1]) ** 2) ** 0.5
    check(2.5 < apart < 30, "next to each other", f"{apart:.1f} m")
    check(until(ann, "() => document.querySelector('.race-count').textContent === 'Go!'") and until(bo, "() => document.querySelector('.race-count').textContent === 'Go!'"), "three, two, one, go")
    check(until(ann, "() => document.querySelectorAll('.race-field .race-row').length === 2"), "with both of them on the board")
    ann.evaluate("() => document.querySelector('.race-leave').click()")
    check(until(bo, "() => document.querySelector('.race-field').textContent.includes('Out')"), "one gives up, and the other one sees it")
    bo.evaluate("() => document.querySelector('.race-leave').click()")
    check(until(bo, "() => !GAME.racing()"), "and then it is over")


KEPT_FOR = """async () => {
  const files = performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.startsWith(location.origin));
  const pick = (part) => files.find((name) => name.includes(part));
  const kept = {};
  for (const part of ['/assets/index', '/loading/', '/polyhaven/', '/models/']) kept[part] = pick(part) ? (await fetch(pick(part), { method: 'HEAD' })).headers.get('Cache-Control') : 'none';
  return { files: files.length, megabytes: +(performance.getEntriesByType('resource').reduce((sum, entry) => sum + entry.encodedBodySize, 0) / 1048576).toFixed(1), kept };
}"""


def look_at_files(browser: Browser) -> None:
    """What a new player downloads from the game that is online, and how long their browser may keep it (public/_headers)."""
    page = device(browser, LIVE)
    files = page.evaluate(KEPT_FOR)
    check("immutable" in (files["kept"]["/assets/index"] or ""), "built files are kept for good", str(files))
    check("max-age=600" in (files["kept"]["/loading/"] or ""), "and the loading screen only for a while")
    page.context.close()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--safari", action="store_true", help="use Safari's engine: `python3 -m playwright install webkit` first")
    ap.add_argument("--live", action="store_true", help="play the game that is online")
    ap.add_argument("--city", action="store_true", help="only the open city, on a server of its own")
    args = ap.parse_args()
    base = LIVE if args.live else serve(ROOT / "dist")
    with sync_playwright() as p:
        browser = launch(p, safari=args.safari)
        try:
            if args.live:
                look_at_files(browser)
            (meet if args.city else play)(browser, base)
        finally:
            browser.close()
    print("\ntry-server FAILED: " + "; ".join(failures) if failures else "\ntry-server PASSED")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
