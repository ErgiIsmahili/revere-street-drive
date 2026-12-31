#!/usr/bin/env python3
"""
Goes to every basketball and tennis court in the built game: walks from where the GPS stops to the light, steps on it,
plays the bot for a few seconds and forfeits. Writes pictures of each into the log.

    python3 scripts/court-tour.py                     every court
    python3 scripts/court-tour.py harmon gibson       only those whose id has one of these in it

On GitHub: [courts] in the commit message, and "courts: harmon gibson" on a line of its own for only some of them.
Pictures come out of the log with scripts/read-pictures.py.
"""

from __future__ import annotations

import base64
import os
import sys
from io import BytesIO

from PIL import Image
from playwright.sync_api import Page, sync_playwright

from play_common import DESKTOP, ROOT, SAME_RANDOM, frames, launch, serve, wait_ready, watch_errors

# The way on foot from the stop of a court to its light, around everything that is solid (m), and how high the ground
# is at both, or null when there is none
WALK = """court => {
  const { world } = __revereBench.game();
  const { stop, x, z } = __revereBench.courts().find((c) => c.key === court);
  const [CELL, N] = [0.5, 280];
  const [x0, z0] = [(stop.x + x) / 2 - (CELL * N) / 2, (stop.z + z) / 2 - (CELL * N) / 2];
  const at = (i, j) => [x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL];
  const cell = (px, pz) => [Math.floor((px - x0) / CELL), Math.floor((pz - z0) / CELL)];
  const free = new Map();
  const isFree = (i, j) => {
    const k = i * N + j;
    if (!free.has(k)) {
      const [px, pz] = at(i, j);
      free.set(k, i >= 0 && j >= 0 && i < N && j < N && !world.collider.resolveCircle(px, pz, 0.42, world.getWalkSurfaceY(px, pz)).hit);
    }
    return free.get(k);
  };
  const far = new Map();
  let edge = [];
  const [a, b] = cell(stop.x, stop.z);
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (isFree(a + i, b + j)) { far.set((a + i) * N + b + j, 0); edge.push([a + i, b + j]); }
  while (edge.length) {
    const next = [];
    for (const [i, j] of edge) for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const k = (i + p) * N + j + q;
      const d = far.get(i * N + j) + CELL * Math.hypot(p, q);
      if (!isFree(i + p, j + q) || (far.get(k) ?? Infinity) <= d + 1e-6) continue;
      far.set(k, d);
      next.push([i + p, j + q]);
    }
    edge = next;
  }
  const [i, j] = cell(x, z);
  const way = far.get(i * N + j);
  return way === undefined ? null : Math.round(way);
}"""

bad: list[str] = []


def check(ok: bool, what: str, said: object = "") -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {what}  {said}", flush=True)
    if not ok:
        bad.append(what)


def card(page: Page) -> str:
    return " ".join((page.locator("#hud-cards").inner_text()).split())


def tap(page: Page, text: str) -> None:
    page.evaluate("t => [...document.querySelectorAll('#hud-cards button')].find(b => b.offsetParent && b.textContent.startsWith(t)).click()", text)
    page.evaluate("() => __revereBench.step(1)")


def picture(page: Page, name: str, wait: int = 700) -> None:
    page.wait_for_timeout(wait)
    frames(page, 3)
    img = Image.open(BytesIO(page.screenshot(timeout=120_000))).convert("RGB")
    out = BytesIO()
    img.save(out, "JPEG", quality=70)
    data = base64.b64encode(out.getvalue()).decode()
    for i in range(0, len(data), 3000):
        print(f"PICTURE {name} {i // 3000:03d} {data[i:i + 3000]}", flush=True)


def visit(page: Page, court: dict) -> None:
    key, name = court["key"], court["id"]
    print(f"\n{court['name']} ({name})", flush=True)
    # Seen from above, with the light on
    page.evaluate("""({ mid }) => {
      __revereBench.setHudVisible(true);
      __revereBench.enterOnFootAt(mid.x + 1, mid.z + 1);
      __revereBench.step(2);
    }""", court)
    playing = "([sport]) => { const { player, tennis } = __revereBench.game(); return Boolean((sport === 'tennis' ? tennis : player).match); }"
    check(not page.evaluate(playing, [court["sport"]]) and "Play" not in card(page), "nothing starts on the court", card(page))
    walk = page.evaluate(WALK, key)
    check(walk is not None and walk < 90, "there is a way on foot from where the GPS stops", f"{walk} m")
    page.evaluate("""({ mid, x, z }) => {
      __revereBench.setHudVisible(false);
      const [ox, oz] = [x - mid.x, z - mid.z];
      const far = Math.hypot(ox, oz);
      const [cx, cz] = [mid.x + (ox / far) * 27, mid.z + (oz / far) * 27];
      __revereBench.setCameraPose({ x: cx, z: cz, y: 24, yaw: Math.atan2(mid.x - cx, cz - mid.z), pitch: -0.78, fov: 62 });
    }""", court)
    picture(page, f"{name}-above", 2_500)
    # From eye height behind the light
    page.evaluate("""({ mid, x, z }) => {
      const [ox, oz] = [x - mid.x, z - mid.z];
      const far = Math.hypot(ox, oz);
      const [cx, cz] = [x + (ox / far) * 3 + mid.cos * 5, z + (oz / far) * 3 + mid.sin * 5];
      __revereBench.setCameraPose({ x: cx, z: cz, y: 1.9, yaw: Math.atan2(mid.x - cx, cz - mid.z), pitch: -0.12, fov: 70 });
    }""", court)
    picture(page, f"{name}-eye")
    # On the light
    page.evaluate("""({ x, z }) => {
      __revereBench.setCameraPose(null);
      __revereBench.setHudVisible(true);
      __revereBench.enterOnFootAt(x, z);
      __revereBench.step(2);
    }""", court)
    said = card(page)
    check(court["place"] in said and "Play the bot" in said, "the light offers a game", said)
    picture(page, f"{name}-light")
    if "Play the bot" not in said:
        return
    tap(page, "Play the bot")
    check(page.evaluate(playing, [court["sport"]]), "and starts it")
    away = page.evaluate("""({ mid }) => {
      const { car } = __revereBench.game();
      const [dx, dz] = [car.x - mid.x, car.z - mid.z];
      return Math.max(Math.abs(dx * mid.cos + dz * mid.sin) - mid.halfLength, Math.abs(dz * mid.cos - dx * mid.sin) - mid.halfWidth);
    }""", court)
    check(3 < away < 40, "the car is out of the way", f"{away:.1f} m from the lines")
    page.evaluate("() => __revereBench.step(3.2)")
    picture(page, f"{name}-play", 200)
    page.keyboard.down("ArrowUp")
    page.evaluate("() => __revereBench.step(1.5)")
    page.keyboard.up("ArrowUp")
    page.keyboard.down("Space")
    page.evaluate("() => __revereBench.step(0.45)")
    page.keyboard.up("Space")
    page.evaluate("() => __revereBench.step(0.5)")
    picture(page, f"{name}-shot", 100)
    page.evaluate("() => __revereBench.step(6)")
    check(page.evaluate(playing, [court["sport"]]), "the game is still on after ten seconds")
    page.locator(".park-exit").click()
    page.evaluate("() => __revereBench.step(0.4)")
    tap(page, "Forfeit")
    tap(page, "Leave")
    check(not page.evaluate(playing, [court["sport"]]) and card(page) == "", "forfeiting ends it", card(page))


def main() -> None:
    wanted = sys.argv[1:] or next((s.split(":", 1)[1].split() for s in os.environ.get("MESSAGE", "").splitlines() if s.startswith("courts:")), [])
    with sync_playwright() as p:
        browser = launch(p)
        page = browser.new_context(**DESKTOP).new_page()
        page.set_default_timeout(240_000)
        page.add_init_script(SAME_RANDOM)
        errors = watch_errors(page)
        page.goto(f"{serve(ROOT / 'dist')}?bench=1&quality=medium&phone=0")
        wait_ready(page)
        page.evaluate("() => { __revereBench.setTimeOfDay('day'); __revereBench.game().hud.setVisible(true); }")
        page.wait_for_timeout(5_000)
        courts = page.evaluate("""() => {
          const { world } = __revereBench.game();
          return __revereBench.courts().map((c) => ({ ...c, id: (c.sport === 'tennis' ? world.tennisCourts : world.basketballCourts)[c.index].id, name: [c.place, c.which].filter(Boolean).join(', ') }));
        }""")
        for court in courts:
            if not wanted or any(w in court["id"] for w in wanted):
                visit(page, court)
        check(not errors, "no script errors", " | ".join(errors[:4]))
        browser.close()
    print(f"\ncourt tour {'FAILED: ' + str(len(bad)) if bad else 'PASSED'}", flush=True)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
