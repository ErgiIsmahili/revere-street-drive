"""Shows whether the loading screen lines up with the game: its last picture next to the game's first one.

    npm run build && python3 scripts/film-pictures.py

Opens the game the way players do, new ones and some in the middle of the first game, on a phone and in a wide window.
The pictures go to bench-shots/, and with PICTURES=1 also into the log (see read-pictures.py). In the tests on GitHub,
ask for them with [film] in the commit message.
"""

from __future__ import annotations

import json
import os
from io import BytesIO
from typing import Any

from PIL import Image
from playwright.sync_api import sync_playwright

from play_common import DEVICES, ROOT, SHOTS, launch, serve, watch_errors
from smoke import show

WIDE = {"viewport": {"width": 1200, "height": 560}, "device_scale_factor": 1}
PLAYER = {"id": "abcdefghjk", "key": "abcdefghjkmnpqrstuvw", "name": "Dee", "intro": "done", "tutorial": "todo"}
# What a player's save says, or None for a new player, and which device they play on
VISITS: dict[str, tuple[dict[str, Any] | None, str]] = {
    "new-phone": (None, "phone"),
    "new-wide": (None, "wide"),
    # Just started driving, on the way, and parked at the courts
    "first-meters": ({"spot": {"x": 148, "z": 409, "heading": 1.95}}, "phone"),
    "at-the-courts": ({"spot": {"x": -1685, "z": 803, "heading": -1.27}}, "phone"),
    "at-the-courts-wide": ({"spot": {"x": -1685, "z": 803, "heading": -1.27}}, "wide"),
    "same-spot-other-car": ({"spot": {"x": 120, "z": 398, "heading": 1.95}, "owned": ["camry", "bicycle", "bmwx5"], "vehicle": {"car": "bmwx5", "paint": None}}, "phone"),
    "on-a-bicycle": ({"spot": {"x": -204, "z": 1253, "heading": 2.2}, "vehicle": {"car": "bicycle", "paint": None}}, "phone"),
}

# Holds the film at its last picture, and lets it go on
HOLD = """() => { window.__held = document.getAnimations().map(a => [a, a.currentTime]);
  for (const [a] of __held) { a.pause(); a.currentTime = a.effect.getTiming().duration - 1; } }"""
GO_ON = "() => { for (const [a, t] of window.__held) { a.currentTime = t; a.play(); } }"


def visit(browser: Any, base: str, name: str, extra: str = "") -> None:
    save, device = VISITS[name]
    options, query = (WIDE, "&phone=0") if device == "wide" else DEVICES[device]
    ctx = browser.new_context(**options)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    errors = watch_errors(page)
    page.add_init_script("localStorage.setItem('revere_time', JSON.stringify({ time: 'day', at: Date.now(), hour: 12 }))")
    if save:
        page.add_init_script(f"localStorage.setItem('revere_player', {json.dumps(json.dumps({**PLAYER, **save}))})")
    page.goto(f"{base}?quality=low{query}{extra}")
    page.wait_for_function("document.getAnimations().length > 5 && document.getElementById('loading-status').textContent !== 'Starting up…'")
    page.wait_for_function("+new DOMMatrix(getComputedStyle(document.getElementById('loading-bar')).transform).a > 0.7")
    page.evaluate(HOLD)
    film = Image.open(BytesIO(page.screenshot(type="png"))).convert("RGB")
    page.evaluate(GO_ON)
    page.wait_for_selector("#loading-overlay", state="hidden")
    game = Image.open(BytesIO(page.screenshot(type="png"))).convert("RGB")
    both = Image.new("RGB", (film.width * 2 + 8, film.height), (255, 255, 255)) if film.width < film.height else Image.new("RGB", (film.width, film.height * 2 + 8), (255, 255, 255))
    both.paste(film, (0, 0))
    both.paste(game, (film.width + 8, 0) if film.width < film.height else (0, film.height + 8))
    SHOTS.mkdir(exist_ok=True)
    both.save(SHOTS / f"film-{name}{'-old' if extra else ''}.png")
    show(f"film-{name}{'-old' if extra else ''}", both)
    print(name, page.locator("#film-arrived").text_content(), errors[:2], flush=True)
    ctx.close()


def main() -> None:
    base = serve(ROOT / "dist")
    only = [v for v in os.environ.get("VISITS", "").split() if v in VISITS]
    with sync_playwright() as p:
        browser = launch(p)
        for name in only or VISITS:
            visit(browser, base, name)
        browser.close()


if __name__ == "__main__":
    main()
