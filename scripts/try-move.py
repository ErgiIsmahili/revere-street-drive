"""
Opens the game's first address, on GitHub Pages, as somebody who has played there, and looks at who arrives at the new one: what
moved/index.html sends along, and what public/loading/film.js makes of it. Both addresses are played by this computer.

    npm run build && python3 scripts/try-move.py [--safari]

GitHub does it along with scripts/try-server.py when the commit message has [server] in it.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import sys

from playwright.sync_api import Browser, Page, Route, sync_playwright

from play_common import DEVICES, ROOT, launch

OLD = "https://ergiismahili.github.io/revere-street-drive/"
NEW = "https://revere-street-drive.ergi-ismahili.workers.dev/"
QUERY = "?bench=1&save=1&intro=1&quality=low&room=KWXRT"
SAVE = {"name": "Róast Beef 李", "cash": 4210, "intro": "done", "tutorial": "done", "owned": ["camry", "bicycle"], "spot": {"x": 60, "z": 420, "heading": 1}}
KEPT = {"revere_player": json.dumps(SAVE), "revere_handling": "easy", "revere_race_best": "81.5", "somebody_else": "stays"}
failures: list[str] = []


def check(ok: bool, what: str, detail: str = "") -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {what}{f'  {detail}' if detail else ''}", flush=True)
    if not ok:
        failures.append(what)


def visitor(browser: Browser, old: dict[str, str], new: dict[str, str] | None = None) -> Page:
    """Somebody with this in their browser."""
    context = browser.new_context(**DEVICES["phone"][0])

    def answer(route: Route) -> None:
        url = route.request.url.split("?")[0].split("#")[0]
        if url.endswith("/before"):
            return route.fulfill(content_type="text/html", body="<p>before")
        if url.startswith(OLD):
            return route.fulfill(content_type="text/html", body=(ROOT / "moved/index.html").read_text())
        # Only the loading screen: the city takes a while to build, and has no part in this
        if url.startswith(NEW + "assets/") and url.endswith(".js"):
            return route.fulfill(content_type="text/javascript", body="")
        file = ROOT / "dist" / (url.removeprefix(NEW) or "index.html")
        if not url.startswith(NEW) or not file.is_file():
            return route.fulfill(status=404, body="")
        return route.fulfill(content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream", body=file.read_bytes())

    context.route("**/*", answer)
    page = context.new_page()
    page.set_default_timeout(120_000)
    for address, kept in ((OLD, old), (NEW, new or {})):
        page.goto(address + "before")
        page.evaluate("(kept) => Object.entries(kept).forEach(([key, value]) => localStorage.setItem(key, value))", kept)
    return page


def started(page: Page) -> None:
    """public/loading/film.js is the first script of the game, and sets this when it is past what came along."""
    page.wait_for_function("() => document.getElementById('loading-overlay')?.dataset.look", polling=100)


def arrive(page: Page, address: str) -> dict:
    """Opens an address, and says what is there once the loading screen has started."""
    page.goto(address, wait_until="commit")
    page.wait_for_url(NEW + "**")
    started(page)
    return page.evaluate("() => ({ address: location.href, kept: { ...localStorage } })")


def play(browser: Browser) -> None:
    player = visitor(browser, KEPT)
    there = arrive(player, OLD + QUERY)
    check(there["address"] == NEW + QUERY, "the way to the new address, with the room they were invited to", there["address"])
    kept = there["kept"]
    save = json.loads(kept.get("revere_player", "{}"))
    check((save.get("name"), save.get("cash")) == (SAVE["name"], SAVE["cash"]), "the player comes along", f"{save.get('name')} with ${save.get('cash')}")
    check((kept.get("revere_handling"), kept.get("revere_race_best")) == ("easy", "81.5"), "with their settings and best scores")
    check("somebody_else" not in kept, "and nothing that is not the game's")

    # They have played on, and come by the old address once more
    player.evaluate("(save) => localStorage.setItem('revere_player', JSON.stringify({ ...save, cash: 9000 }))", SAVE)
    save = json.loads(arrive(player, OLD)["kept"]["revere_player"])
    check(save["cash"] == 9000, "coming by again changes nothing", f"${save['cash']}")
    link = player.evaluate("() => window.location.href")
    check("#" not in link, "and nothing of it stays in the address", link)

    known = visitor(browser, KEPT, {"revere_player": json.dumps({**SAVE, "name": "Dee", "cash": 5})})
    save = json.loads(arrive(known, OLD)["kept"]["revere_player"])
    check(save["name"] == "Dee", "somebody who has played at the new address already stays who they are", save["name"])

    watcher = visitor(browser, KEPT, {"revere_player": json.dumps({"name": "Player", "intro": "new", "cash": 0})})
    save = json.loads(arrive(watcher, OLD)["kept"]["revere_player"])
    check(save["name"] == SAVE["name"], "but not somebody who only saw the start", save["name"])

    stranger = visitor(browser, {})
    there = arrive(stranger, OLD + "?room=KWXRT")
    check("revere_player" not in there["kept"] or json.loads(there["kept"]["revere_player"]).get("intro") == "new", "somebody new just gets there", there["address"])

    # A link somebody made up, from another page
    victim = visitor(browser, {})
    victim.goto(NEW + "before")
    packed = player.evaluate("() => btoa(JSON.stringify({ revere_player: JSON.stringify({ name: 'Rude', intro: 'done' }) })).replace(/=+$/, '')")
    victim.evaluate("(to) => window.location.assign(to)", f"{NEW}{QUERY}#moved={packed}")
    started(victim)
    check("Rude" not in (victim.evaluate("() => localStorage.revere_player ?? ''")), "a made-up link does nothing")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--safari", action="store_true", help="use Safari's engine")
    with sync_playwright() as p:
        browser = launch(p, safari=ap.parse_args().safari)
        try:
            play(browser)
        finally:
            browser.close()
    print("\ntry-move FAILED: " + "; ".join(failures) if failures else "\ntry-move PASSED")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
