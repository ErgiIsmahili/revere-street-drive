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
import re
import sys
import time
from collections import Counter
from io import BytesIO
from typing import Any
from urllib.parse import urlparse

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import Page, Route, sync_playwright

from play_common import DEVICES, LOADING_STEPS, ROOT, SHOTS, frames, launch, serve, show_loading_steps, still_weather, wait_ready, watch_errors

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


def card(page: Page) -> str:
    """What the cards above the controls say."""
    return " ".join((page.locator("#hud-cards").inner_text()).split())


def tap(page: Page, text: str) -> None:
    """Presses the button on a card that starts with this."""
    page.evaluate("t => [...document.querySelectorAll('#hud-cards button')].find(b => b.offsetParent && b.textContent.startsWith(t)).click()", text)
    page.evaluate("() => __revereBench.step(1)")


def step_on_light(page: Page, court: str) -> None:
    """Puts the player on the light next to a court, such as "tennis-4"."""
    page.evaluate("""court => {
      const { x, z } = __revereBench.game().scene.getObjectByName(`ParkSpot ${court}`).position;
      __revereBench.enterOnFootAt(x, z);
      __revereBench.step(1);
    }""", court)


def play_courts(page: Page, name: str) -> None:
    """
    Walks around on the courts at Hill Park, where nothing may start by itself. Plays the bot at basketball and at
    tennis from the light next to the court, forfeits, loses a game, then walks off.
    """

    def shoot(what: str, x: float, z: float) -> None:
        here = position(page)
        pose = {"x": here["x"] + x, "y": 1.6, "z": here["z"] + z, "yaw": math.atan2(-x, z), "pitch": -0.13, "fov": 40}
        page.evaluate("p => __revereBench.setCameraPose(p)", pose)
        frames(page, 1)
        show(f"{name}-{what}", picture(page, f"{name}-{what}"))
        page.evaluate("() => __revereBench.setCameraPose(null)")

    def show_card(what: str) -> None:
        """A picture with the card on it, once that has slid in."""
        if os.environ.get("PICTURES") == "1":
            page.wait_for_timeout(700)
            frames(page, 2)
            show(f"{name}-{what}", picture(page, f"{name}-{what}"))

    def wears(what: str, where: str) -> None:
        clothes = page.evaluate("() => __revereBench.clothes()")
        check(clothes == what, f"he wears his {'kit' if what == 'kit' else 'street clothes'} {where}", f"{clothes}")

    def just_walks(sport: str) -> None:
        hud = page.locator("#hoops-hud" if sport == "basketball" else "#tennis-hud")
        on = page.evaluate("() => { const { player, tennis } = __revereBench.game(); return [player, tennis].some((e) => e.activeCourt || e.match || e.getCameraOverride()); }")
        check(not on and not hud.is_visible() and "Play" not in card(page), f"walking onto a {sport} court starts nothing", card(page))
        wears("street", "there")
        a = position(page)
        page.keyboard.down("ArrowUp")
        page.keyboard.down("Space")
        page.evaluate("() => __revereBench.step(1)")
        page.keyboard.up("Space")
        page.keyboard.up("ArrowUp")
        b = position(page)
        check(abs(a["x"] - b["x"]) + abs(a["z"] - b["z"]) > 2 and not hud.is_visible(), "he walks across it like anywhere else")

    def play_bot(sport: str, court: str) -> None:
        step_on_light(page, court)
        check("Play the bot" in card(page), f"stepping on the light next to it offers a game of {sport}", card(page))
        show_card(f"{sport}-light")
        tap(page, "Play the bot")
        check(page.evaluate("s => __revereBench.game().sports[s].match?.opponent.name", sport) == "Bot", "and that starts it")
        wears("kit", f"to play {sport}")

    def forfeit(sport: str) -> None:
        """Changes their mind once, and then leaves."""
        way_out = page.locator(".park-exit")
        page.evaluate("() => __revereBench.step(1)")
        check(way_out.is_visible() and "Forfeit" in way_out.inner_text(), "the way out of a game is on screen", way_out.inner_text())
        show_card(f"{sport}-forfeit")
        way_out.click()
        page.evaluate("() => __revereBench.step(0.3)")
        check("Forfeit the game?" in card(page) and not way_out.is_visible(), "it asks first", card(page))
        show_card(f"{sport}-sure")
        tap(page, "Keep playing")
        check(page.evaluate("s => __revereBench.game().sports[s].match !== null", sport), "the game goes on for whoever stays")
        # No key does it, since one is hit by accident
        page.keyboard.press("x")
        page.evaluate("() => __revereBench.step(0.3)")
        check("Forfeit the game?" not in card(page) and way_out.is_visible(), "and no key takes him out of it", card(page))
        way_out.click()
        page.evaluate("() => __revereBench.step(0.3)")
        lost = "s => __revereBench.game().profile.me[s === 'tennis' ? 'tennis' : 'hoops'].lost"
        before = page.evaluate(lost, sport)
        tap(page, "Forfeit")
        said = card(page)
        check("The bot wins" in said and "You left the game" in said and page.evaluate(lost, sport) == before + 1, "forfeiting ends it and counts as a loss", said)
        tap(page, "Leave")
        check(page.evaluate("s => __revereBench.game().sports[s].match === null", sport) and card(page) == "" and not way_out.is_visible(), "and then he walks around again", card(page))

    page.evaluate("() => { __revereBench.setTimeOfDay('day'); __revereBench.game().hud.setVisible(true); __revereBench.enterOnFootAt(-1693.5, 826); }")
    frames(page, 3)
    page.wait_for_timeout(6_000)
    frames(page, 3)
    show(f"{name}-court", picture(page, f"{name}-court"))
    just_walks("basketball")
    play_bot("basketball", "basketball-0")
    # Three seconds to count down, and then he has the ball
    page.evaluate("() => __revereBench.step(3)")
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
    page.evaluate("() => __revereBench.setHudVisible(true)")
    forfeit("basketball")
    page.evaluate("""() => {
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
    play_rebound(page, name)
    page.evaluate("() => __revereBench.enterOnFootAt(-1674.3, 825)")
    frames(page, 3)
    page.wait_for_timeout(4_000)
    frames(page, 3)
    just_walks("tennis")
    play_bot("tennis", "tennis-4")
    # Three seconds to count down, and then he serves
    page.evaluate("() => __revereBench.step(4)")
    page.evaluate("() => __revereBench.setHudVisible(false)")
    shoot("tennis-ready", 2.6, 1.8)
    page.keyboard.down("Space")
    frames(page, 5)
    shoot("tennis-toss", 2.6, 1.8)
    page.keyboard.up("Space")
    frames(page, 3)
    shoot("tennis-serve", 2.6, 1.8)
    page.evaluate("() => __revereBench.setHudVisible(true)")
    forfeit("tennis")
    page.evaluate("""() => __revereBench.game().tennis.startMatch(
        { id: "smoke", sport: "tennis", court: 4, side: 1, target: 7, opponent: { id: null, name: "Sal", look: { person: "ped_m8" } } },
        null, { score() {}, over() {} })""")
    # Three seconds to count down, and then the bot serves
    page.evaluate("() => __revereBench.step(5)")
    said = page.locator("#tennis-hud").text_content() or ""
    check("Sal" in said, "a match against the bot has a scoreboard", said)
    check(page.evaluate("() => __revereBench.game().tennis.play.stage") in ("serve", "rally", "between"), "and is under way")
    page.evaluate("() => __revereBench.game().tennis.endMatch()")
    play_point(page, name)
    frames(page, 2)
    check(not page.locator("#tennis-hud").is_visible(), "after a match he can walk off")
    page.evaluate("() => __revereBench.enterOnFootAt(-1640, 866, Math.PI)")
    frames(page, 4)
    wears("street", "off the court")
    shoot("street-clothes", 0.7, 3.3)
    page.evaluate("() => { __revereBench.setHudVisible(true); __revereBench.exitOnFoot(); }")


def still(page: Page, name: str) -> None:
    """One picture of the game as it is right now, while it stands still."""
    page.evaluate("() => __revereBench.setDrawing(true)")
    frames(page, 1)
    page.evaluate("() => __revereBench.setDrawing(false)")
    show(name, picture(page, name))


def strip(page: Page, name: str, count: int, gap: float) -> None:
    """The game in small steps of `gap` seconds, side by side, to see how somebody moves."""
    shots = []
    for i in range(count):
        page.evaluate("() => __revereBench.setDrawing(true)")
        frames(page, 1)
        page.evaluate("() => __revereBench.setDrawing(false)")
        img = picture(page, f"{name}-{i}")
        shots.append(img.resize((240, round(img.height * 240 / img.width))))
        page.evaluate("gap => __revereBench.step(gap, 1 / 60)", gap)
    sheet = Image.new("RGB", (240 * 4, shots[0].height * -(-count // 4)))
    for i, img in enumerate(shots):
        sheet.paste(img, (240 * (i % 4), shots[0].height * (i // 4)))
    show(name, sheet)


def play_rebound(page: Page, name: str) -> None:
    """Misses on purpose, goes to the ring, jumps when it closes, and puts the ball back in."""
    page.evaluate("""() => {
      const { sports, player } = __revereBench.game();
      __revereBench.setDrawing(false);
      window.key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.until = (done, most) => { let t = 0; do __revereBench.step(1 / 60, 1 / 60); while ((t += 1 / 60) < most && !done()); return done(); };
      sports.basketball.startMatch(
        { id: "board", sport: "basketball", court: 0, side: 0, target: 11, opponent: { id: null, name: "Sully", look: { person: "ped_m4" }, level: -0.5 } },
        null, { score() {}, over() {} });
      until(() => player.game.phase === 'live', 5);
      Object.assign(player, { luckOf: () => 0, getGreenHalfWidth: () => 0.08 });
      const { half } = player;
      Object.assign(player, { x: half.x(5, 1.5), z: half.z(5, 1.5) });
      key('Space', true); __revereBench.step(0.58, 1 / 60); key('Space', false);
      until(() => player.game.loose && player.rebound, 4);
    }""")
    off_rim = page.evaluate("() => { const { player } = __revereBench.game(); return player.game.loose && player.rebound !== null; }")
    check(off_rim, "a shot that was let go too early comes off the rim")
    # Next to where it comes down, with the other one a step behind
    page.evaluate("""() => {
      const { player } = __revereBench.game();
      const { half, bot, rebound } = player;
      Object.assign(player, { x: half.x(rebound.out + 0.9, rebound.side), z: half.z(rebound.out + 0.9, rebound.side) });
      // Behind the player, and out of it for long enough on the slowest machine
      Object.assign(bot, { x: half.x(rebound.out + 2.7, rebound.side + 0.5), z: half.z(rebound.out + 2.7, rebound.side + 0.5), stunned: 6 });
      until(() => player.game.flightT > rebound.high - 0.55, 2);
    }""")
    still(page, f"{name}-rebound-ring")
    ring = page.evaluate("() => __revereBench.game().player.mark.spot.visible")
    check(ring, "a ring shows where it comes down")
    timing = page.evaluate("""() => {
      const { player } = __revereBench.game();
      until(() => player.game.flightT > player.rebound.high - 0.34, 2);
      key('KeyE', true); __revereBench.step(1 / 60, 1 / 60); key('KeyE', false);
      return player.boardTiming;
    }""")
    check(timing in ("perfect", "good"), "going up when it closes is the right moment", str(timing))
    page.evaluate("() => { const { player } = __revereBench.game(); until(() => player.ballState === 'mine', 1.5); __revereBench.step(0.05, 1 / 60); }")
    still(page, f"{name}-rebound-snatch")
    here = page.evaluate("() => { const { player } = __revereBench.game(); return [player.ballState, player.jumpY, player.hud.buttons.shoot]; }")
    check(here[0] == "mine" and here[1] > 0.3, "and he has it in the air", f"{here}")
    page.evaluate("() => { key('Space', true); __revereBench.step(0.3, 1 / 60); }")
    still(page, f"{name}-putback")
    page.evaluate("() => { const { player } = __revereBench.game(); key('Space', false); until(() => player.game.score[0] > 0 || player.game.phase === 'check', 6); }")
    check(page.evaluate("() => { const { player } = __revereBench.game(); return player.puttingBack || player.game.score[0] > 0; }"), "it goes right back up")
    page.evaluate("() => { const { player } = __revereBench.game(); delete player.luckOf; delete player.getGreenHalfWidth; player.endMatch(); __revereBench.setDrawing(true); }")


def play_point(page: Page, name: str) -> None:
    """Hits one ball of a rally with the ring on the side where the bot is not."""
    page.evaluate("() => __revereBench.setDrawing(false)")
    # The bot serves where it likes, and now and then out or out of reach
    for point in range(3):
        page.evaluate("""(point) => {
          const { tennis } = __revereBench.game();
          tennis.startMatch(
            { id: `point${point}`, sport: "tennis", court: 4, side: 1, target: 7, opponent: { id: null, name: "Sal", look: { person: "ped_m8" }, tennis: "steady" } },
            null, { score() {}, over() {} });
        }""", point)
        said = page.evaluate("() => { __revereBench.step(0.5, 1 / 60); return document.querySelector('#tennis-hud').textContent; }")
        if point == 0:
            still(page, f"{name}-tennis-start")
            check("Hold" in said or "aim" in said, "a new player hears how to play", said)
        charged = page.evaluate("""() => {
          const { tennis } = __revereBench.game();
          // A serve that is in, and time to press
          const now = until(() => tennis.play.stage === 'rally' && tennis.shouldPress(tennis.play), 40);
          key('Space', true);
          key('KeyD', true);
          until(() => tennis.power > 0.62 || !tennis.charging, 1);
          // The bot as it stands after a wide ball, so that the other side is open
          Object.assign(tennis.bot, { x: -12.4, z: 3.9 });
          until(() => true, 1);
          return now && tennis.charging;
        }""")
        still(page, f"{name}-tennis-aim")
        page.evaluate("""() => {
          const { tennis } = __revereBench.game();
          until(() => tennis.power > 0.7 || !tennis.charging, 1);
          for (const code of ['Space', 'KeyA', 'KeyD']) key(code, false);
          window.hit = until(() => tennis.play.shown?.by === 'me' || tennis.play.stage !== 'rally', 2) && tennis.play.shown?.by === 'me';
          until(() => tennis.play.t > 0.7, 1);
        }""")
        still(page, f"{name}-tennis-open")
        hit = page.evaluate("() => { __revereBench.game().tennis.endMatch(); return window.hit; }")
        if charged and hit:
            break
    check(charged, "he gets ready to hit the ball that comes")
    check(hit, "and hits it back", f"at point {point + 1}")
    page.evaluate("() => __revereBench.setDrawing(true)")


def texts_from(court: str) -> list[str]:
    """What whoever waits at this court writes on the way there, from the story in src/data/kings.ts."""
    king = (ROOT / "src/data/kings.ts").read_text().split("export const KINGS")[1].split(f"at('{court}'")[1].split("back:")[0]
    return [a or b for a, b in re.findall(r"says: (?:'([^']*)'|\"([^\"]*)\")", king)]


def play_first_game(page: Page, name: str) -> None:
    """What a new player goes through: Jason's message, the drive to Hill Park, a lost game, one that is won, and the money."""

    def game_over(mine: int, theirs: int) -> None:
        page.evaluate("([a, b]) => { const { player } = __revereBench.game(); const { tell } = player; tell.score(a, b); tell.over(a > b); }", [mine, theirs])
        page.evaluate("() => __revereBench.step(1)")

    page.evaluate("() => { __revereBench.teleportTo(108, 393, 1.95); const { profile, hud } = __revereBench.game(); profile.change({ intro: 'done' }); hud.setVisible(true); __revereBench.step(5); }")
    check(f"Jason: “{texts_from('hill-park-east')[0]}”" in card(page), "Jason writes to new players", card(page))
    page.evaluate("() => __revereBench.step(6)")
    check("to drive" in card(page), "who learn to drive first", card(page))
    a = position(page)
    seconds = 0
    page.keyboard.down("ArrowUp")
    # Longer when somebody drives in front of them
    while "to drive" in card(page) and seconds < 25:
        page.evaluate("() => __revereBench.step(5)")
        seconds += 5
    page.keyboard.up("ArrowUp")
    b = position(page)
    ahead = page.evaluate("() => { const { car, traffic } = __revereBench.game(); return Math.min(...traffic.cars.map((c) => Math.hypot(c.x - car.x, c.z - car.z))); }")
    print(f"       drove {math.hypot(a['x'] - b['x'], a['z'] - b['z']):.0f} m in {seconds} s, the next car is {ahead:.0f} m away")
    said = " ".join((page.locator("#gps-banner").text_content() or "").split())
    check("Hill Park" in said and "to drive" not in card(page), "then the GPS leads to Hill Park", f"{said} / {card(page)}")
    page.evaluate("() => { __revereBench.enterOnFootAt(-1688, 829); __revereBench.step(2); }")
    check("Step on the light" in card(page) and "calling you out" not in card(page), "where Jason waits until they step on the light", card(page))
    show(f"{name}-jason-waits", picture(page, f"{name}-jason-waits"))
    step_on_light(page, "basketball-0")
    check("Jason is calling you out" in card(page) and "Bold" in card(page), "and then goes on", card(page))
    page.evaluate("() => __revereBench.step(3)")
    check("One on one" in card(page), "until it comes to a game", card(page))
    page.wait_for_timeout(4_000)
    frames(page, 4)
    show(f"{name}-jason", picture(page, f"{name}-jason"))
    before = page.evaluate("() => __revereBench.game().profile.me.cash")
    tap(page, "1v1 to 5")
    check(page.evaluate("() => __revereBench.game().player.match?.opponent.name") == "Jason", "the game is on")
    game_over(3, 5)
    check("Jason wins" in card(page) and "Run it back" in card(page), "whoever loses can run it back", card(page))
    tap(page, "Run it back")
    game_over(5, 4)
    check("You win" in card(page), "and win", card(page))
    me = page.evaluate("() => { const { me } = __revereBench.game().profile; return [me.tutorial, me.cash]; }")
    check(me == ["done", before + 1000], "for $1,000", str(me))
    tap(page, "Shake hands")
    check("Michael: $2,000" in card(page) and "Midnight Ride" in card(page), "and hear what to do next", card(page))
    picture(page, f"{name}-what-now")
    page.evaluate("() => __revereBench.exitOnFoot()")
    tap(page, "Michael")
    said = " ".join((page.locator("#gps-banner").text_content() or "").split())
    check("Susan B. Anthony" in said, "with the way to whoever comes next", said)
    follow_story(page, name)


def follow_story(page: Page, name: str) -> None:
    """What shows the way to the next one of the story: the pill, the card with everybody, the light over the court, and a line at a time."""
    pill = page.locator(".story-pill")
    check(pill.is_visible() and "Next: Michael" in pill.inner_text() and "to go" in pill.inner_text(), "whoever is next stays on the screen", pill.inner_text())
    check("Follow the blue line to Michael" in card(page), "with what to do", card(page))
    show(f"{name}-story-follow", picture(page, f"{name}-story-follow"))
    pill.click()
    page.wait_for_timeout(600)
    check("1 of 5 beaten" in card(page) and "Drive me there" in card(page), "and everybody in the story a tap away", card(page))
    show(f"{name}-story-card", picture(page, f"{name}-story-card"))
    tap(page, "Drive me there")
    check(page.evaluate("() => __revereBench.game().gps.onAutopilot()") and "The Autopilot is taking you to Michael" in card(page), "the car can drive there itself", card(page))
    page.evaluate("""() => {
      const { gps } = __revereBench.game();
      gps.toggleAutopilot();
      const { points } = gps.onMinimap();
      const [ex, ez] = points.at(-1);
      const [x, z] = points.findLast(([x, z]) => Math.hypot(x - ex, z - ez) > 210) ?? points[0];
      __revereBench.teleportTo(x, z, Math.atan2(ex - x, z - ez));
      __revereBench.step(1);
    }""")
    page.wait_for_timeout(5_000)
    page.evaluate("() => __revereBench.setHudVisible(false)")
    for light in ("night", "day"):
        page.evaluate("t => __revereBench.setTimeOfDay(t)", light)
        frames(page, 4)
        show(f"{name}-story-light-{light}", picture(page, f"{name}-story-light-{light}"))
    page.evaluate("() => __revereBench.setHudVisible(true)")
    check(page.evaluate("() => __revereBench.game().scene.getObjectByName('StoryBeacon')?.visible"), "a light stands over the court")
    page.evaluate("() => { const { x, z } = __revereBench.game().gps.place(); __revereBench.teleportTo(x, z); __revereBench.step(1); }")
    check("Michael is right here." in card(page), "it says when to get out", card(page))
    tap(page, "Get out")
    check(position(page)["onFoot"] and ("Step on the light to play Michael." in card(page) or "Walk over." in card(page)), "and where to go then", card(page))


def play_celebrations(page: Page, name: str) -> None:
    """A basket, which is celebrated without a hand on anything, then a look at each of the ten celebrations."""
    said = page.evaluate("""() => {
      const { sports, player, world } = __revereBench.game();
      const c = world.basketballCourts[0];
      __revereBench.enterOnFootAt(c.x, c.z + 3, 0.6);
      __revereBench.setDrawing(false);
      sports.basketball.startMatch(
        { id: "party", sport: "basketball", court: 0, side: 0, target: 99, opponent: { id: null, name: "Sully", look: { person: "ped_m4" }, level: -0.5 } },
        null, { score() {}, over() {} });
      until(() => player.game.phase === 'live', 5);
      Object.assign(player, { luckOf: () => 1, getGreenHalfWidth: () => 0.4 });
      const { half } = player;
      Object.assign(player, { x: half.x(5, 1.5), z: half.z(5, 1.5) });
      Object.assign(player.bot, { x: half.x(9, -3), z: half.z(9, -3), stunned: 6 });
      key('Space', true); until(() => player.shotMeter >= 0.735, 2); key('Space', false);
      until(() => player.game.phase === 'basket' || player.game.phase === 'check', 4);
      delete player.luckOf; delete player.getGreenHalfWidth;
      __revereBench.step(1.4, 1 / 60);
      return [player.game.phase, player.game.score[0], player.celebrating];
    }""")
    still(page, f"{name}-celebrates")
    check(said[0] == "basket" and said[1] > 0 and said[2] is not None, "a basket is celebrated by itself, and the game waits", str(said))
    shots = []
    size = page.viewport_size or {"width": 1280, "height": 720}
    x, y = size["width"] / 2, size["height"] / 2
    looks = {"flex": 1.5, "ice": 1.4, "shimmy": 1.3, "sleep": 1.6, "small": 1.3, "crown": 1.6, "shush": 1.3, "brush": 1.3, "baby": 1.4, "flip": 0.75}
    for i, (which, at) in enumerate(looks.items()):
        on = page.evaluate("""([which, at]) => {
          const { player } = __revereBench.game();
          const { game } = player;
          until(() => game.phase === 'live', 6);
          Object.assign(player.parties, { next: () => which });
          Object.assign(game, { phase: 'air', ball: null, shooter: 0, flightT: 0.01, fate: { inAt: 0, looseAt: 99, outAt: null }, shot: { from: [7, 0, 0], v: [0, 0, 5], kind: 'jumper', points: 1, timing: 'green', hold: 0 } });
          until(() => player.celebrating, 1);
          __revereBench.step(at, 1 / 60);
          return player.celebrating;
        }""", [which, at])
        page.evaluate("() => __revereBench.setDrawing(true)")
        frames(page, 1)
        page.evaluate("() => __revereBench.setDrawing(false)")
        check(on == which, f"celebration {i + 1}: {which}", str(on))
        img = picture(page, f"{name}-celebration-{which}")
        k = img.width / size["width"]
        shots.append(img.crop(tuple(round(v * k) for v in (x - 130, y - 210, x + 130, y + 190))).resize((260, 400)))
    sheet = Image.new("RGB", (260 * 5, 400 * 2))
    for i, img in enumerate(shots):
        sheet.paste(img, (260 * (i % 5), 400 * (i // 5)))
    show(f"{name}-celebrations", sheet)
    # Back to the top of the key without a cut, with the ball thrown over
    far = page.evaluate("""() => {
      const { player } = __revereBench.game();
      delete player.parties.next;
      Object.assign(player, { x: player.half.x(1.4, 2), z: player.half.z(1.4, 2) });
      until(() => player.game.phase === 'check', 6);
      return player.half.out(player.x, player.z);
    }""")
    strip(page, f"{name}-runs-back", 8, 0.18)
    there = page.evaluate("() => { const { player } = __revereBench.game(); until(() => player.game.phase === 'live', 3); return player.half.out(player.x, player.z); }")
    check(far < 4 and there > 7, "after a basket they run back to the top of the key", f"{far:.1f} m, then {there:.1f} m")
    # Along the baseline and out on the other side, which used to whip the camera around
    page.evaluate("""() => {
      const { player } = __revereBench.game();
      const { half } = player;
      const [velX, velZ] = [half.x(0, -7) - half.x(0, 0), half.z(0, -7) - half.z(0, 0)];
      Object.assign(player, { x: half.x(0.4, 3.4), z: half.z(0.4, 3.4) });
      Object.assign(player.bot, { x: half.x(6, 0), z: half.z(6, 0), stunned: 9 });
      player.moveOnCourt = function (dt) {
        Object.assign(this, { velX, velZ, speed: 7, x: this.x + velX * dt, z: this.z + velZ * dt });
        this.turnTo(Math.atan2(velX, -velZ), 11, dt);
      };
      __revereBench.step(0.02, 1 / 60);
    }""")
    strip(page, f"{name}-under-the-rim", 8, 0.12)
    page.evaluate("() => { const { player } = __revereBench.game(); delete player.moveOnCourt; player.endMatch(); }")
    # Jason, and one of his shots
    wild = page.evaluate("""() => {
      const { player } = __revereBench.game();
      __revereBench.game().sports.basketball.startMatch(
        { id: "wild", sport: "basketball", court: 0, side: 1, target: 11, opponent: { id: null, name: "Jason", look: { person: "ped_m5" }, style: { wild: 1 } } },
        null, { score() {}, over() {} });
      return until(() => player.bot.flings && player.bot.jump > 0.25, 60) && player.bot.flings;
    }""")
    check(bool(wild), "Jason shoots when nobody else would", str(wild))
    still(page, f"{name}-wild")
    page.evaluate("() => { __revereBench.game().player.endMatch(); __revereBench.setDrawing(true); __revereBench.exitOnFoot(); }")


def play_story(page: Page, name: str) -> None:
    """The others of the story at their courts: one of them, the last one with his car, and the game of three on three."""
    me = "() => { const { me } = __revereBench.game().profile; return { kings: me.kings, cash: me.cash, owned: me.owned }; }"

    def to_court(court: str) -> None:
        page.evaluate("""court => { const c = __revereBench.game().world.basketballCourts.find((c) => c.id === court); __revereBench.enterOnFootAt(c.x, c.z + 12); __revereBench.step(1); }""", court)
        step_on_light(page, f"basketball-{page.evaluate('court => __revereBench.game().world.basketballCourts.findIndex((c) => c.id === court)', court)}")

    def win(mine: int, theirs: int) -> None:
        page.evaluate("([a, b]) => { const { player } = __revereBench.game(); const { tell } = player; tell.score(a, b); tell.over(a > b); __revereBench.step(1); }", [mine, theirs])

    to_court("whelan-sba-park")
    check("Michael is calling you out" in card(page) and "win $2,000" in card(page), "Michael waits at his court", card(page))
    page.wait_for_timeout(5_000)
    frames(page, 4)
    show(f"{name}-michael", picture(page, f"{name}-michael"))
    tap(page, "Someone else")
    check("Play the bot" in card(page), "the court can be used without him", card(page))
    page.evaluate("() => __revereBench.exitOnFoot()")
    to_court("whelan-sba-park")
    before = page.evaluate(me)
    tap(page, "1v1 to 5")
    match = page.evaluate("() => { const { opponent } = __revereBench.game().player.match; return [opponent.name, opponent.height]; }")
    check(match[0] == "Michael" and match[1] > 2, "and he is tall", str(match))
    win(5, 3)
    after = page.evaluate(me)
    check(after["cash"] == before["cash"] + 2000 and after["kings"] == 2, "beating him pays $2,000", str(after))
    check("yangwangu9" not in before["owned"] and "yangwangu9" in after["owned"] and "Take my BYD" in card(page), "and he hands over his car", card(page))
    tap(page, "Shake hands")
    check("Michael left you something" in card(page) and "BYD Yangwang U9: yours" in card(page) and "Cris: $3,000" in card(page), "and Cris is next", card(page))
    show(f"{name}-yangwang-won", picture(page, f"{name}-yangwang-won"))
    # He writes while they are on the way to him. What he says is in src/data/kings.ts
    cris = texts_from("central-broadway")
    tap(page, "Cris: $3,000")
    page.evaluate("() => { __revereBench.exitOnFoot(); window.goal = __revereBench.game().gps.place(); }")

    def nearer(meters: float) -> str:
        page.evaluate("m => { const { car } = __revereBench.game(); const d = Math.hypot(goal.x - car.x, goal.z - car.z); car.teleport(goal.x + (car.x - goal.x) * m / d, goal.z + (car.z - goal.z) * m / d, 0); __revereBench.step(12); }", meters)
        return card(page)

    page.evaluate("() => __revereBench.step(11)")
    said = card(page)
    check(f"Cris now {cris[0]}" in said, "Cris writes when they set off", said)
    page.wait_for_timeout(600)
    show(f"{name}-text", picture(page, f"{name}-text"))
    far = page.evaluate("() => { const { car } = __revereBench.game(); return Math.hypot(goal.x - car.x, goal.z - car.z); }")
    said = nearer(far * 0.6)
    check(cris[1] in said, "again on the way", said)
    said = nearer(180)
    check(cris[2] in said, "and when they are nearly there", said)
    page.evaluate("() => __revereBench.step(12)")
    check("Cris now" not in card(page), "the message goes away by itself", card(page))
    check(page.locator(".phone-app[data-app=messages] .phone-badge").text_content() == "3", "the phone counts them")
    page.evaluate("() => __revereBench.game().phone.open('messages')")
    page.wait_for_timeout(300)
    texts = page.locator(".phone-page[data-app=messages]").inner_text().split("\n")
    texts = [t for t in texts if t.strip()]
    check(texts[:4] == ["Cris", *cris] and {"Michael", "Jason"} < set(texts), "and keeps them, with those of the others", " / ".join(texts))
    show(f"{name}-messages", picture(page, f"{name}-messages"))
    page.evaluate("() => { __revereBench.game().phone.close(); __revereBench.game().gps.stop(); }")

    page.evaluate("() => __revereBench.game().profile.change({ kings: 4 })")
    to_court("gibson-park")
    check("win $5,000 Sock is calling you out" in card(page), "Sock plays for $5,000", card(page))
    # What he hands over on top of it is a surprise
    page.evaluate("() => __revereBench.game().phone.open('park')")
    seen = page.locator("body").inner_text()
    page.evaluate("() => __revereBench.game().phone.close()")
    check("Gibson Park · $5,000" in seen and "supra" not in seen.lower(), "and nothing says that there is more", seen if "supra" in seen.lower() else "")
    before = page.evaluate(me)
    tap(page, "1v1 to 11")
    win(11, 9)
    after = page.evaluate(me)
    check(after["cash"] == before["cash"] + 5000 and "supra" in after["owned"] and "Take the keys" in card(page), "but then he hands over his keys", card(page))
    tap(page, "Shake hands")
    check("Sock left you something" in card(page) and "Toyota Supra: yours" in card(page) and "Cris, Mike and Will want another one" in card(page), "but there is one more game", card(page))
    show(f"{name}-supra-won", picture(page, f"{name}-supra-won"))
    tap(page, "Toyota Supra")
    page.wait_for_function("() => document.querySelector('#garage.real #car-picker .on')?.dataset.car === 'supra'")
    page.wait_for_timeout(600)
    check(page.locator("#garage-go").text_content() == "Drive", "the Supra stands in the Garage")
    show(f"{name}-supra", picture(page, f"{name}-supra"))
    page.locator("#car-picker [data-car=yangwangu9]").click()
    page.wait_for_function("() => document.querySelector('#car-picker .on')?.dataset.car === 'yangwangu9'")
    page.wait_for_timeout(2_500)
    check(page.locator("#garage-go").text_content() == "Drive", "and so does Michael's Yangwang")
    show(f"{name}-yangwang", picture(page, f"{name}-yangwang"))
    page.evaluate("() => document.querySelector('.garage-round.close').click()")
    to_court("gibson-park")
    page.wait_for_timeout(6_000)
    frames(page, 4)
    check("Cris, Mike and Will are calling you out" in card(page), "Cris, Mike and Will wait for a game of three on three", card(page))
    show(f"{name}-three-on-three", picture(page, f"{name}-three-on-three"))
    before = page.evaluate(me)
    tap(page, "3v3 to 11")
    page.evaluate("() => __revereBench.step(3)")
    ball = "() => { const { ballState, team } = __revereBench.game().player; return [ballState, team.holder && team.nameOf(team.holder)]; }"
    check(page.evaluate(ball) == ["mine", "You"], "the player has the ball first", str(page.evaluate(ball)))
    check(page.locator(".next-up").count() == 0, "and nothing is in front of the game")
    frames(page, 2)
    names = page.locator(".tag-name").all_inner_texts()
    check(sorted(names) == ["Cris", "Jason", "Mike", "Sock", "Will"], "everybody has their name over their head", str(names))
    way = page.locator(".hoops-pass")
    touch = page.locator("#touch-controls").is_visible()
    if touch:
        check(way.is_visible() and way.inner_text() == "Pass", "there is a button to pass")

    def pass_it() -> None:
        way.dispatch_event("pointerdown", {"pointerId": 1}) if touch else page.keyboard.down("KeyZ")
        page.evaluate("() => __revereBench.step(0.1)")
        way.dispatch_event("pointerup", {"pointerId": 1}) if touch else page.keyboard.up("KeyZ")

    show(f"{name}-three-on-three-start", picture(page, f"{name}-three-on-three-start"))
    pass_it()
    holder = page.evaluate(ball)
    check(holder[0] in ("passed", "mates", "theirs"), "a pass leaves their hands", str(holder))
    seen = set()
    for _ in range(120):
        page.evaluate("() => __revereBench.step(0.3)")
        if page.evaluate("() => __revereBench.game().player.match === null"):
            break
        state, holder = page.evaluate(ball)
        seen.add(holder)
        if len(seen - {None}) >= 4:
            break
        if state == "mine":
            pass_it()
    frames(page, 2)
    show(f"{name}-three-on-three-game", picture(page, f"{name}-three-on-three-game"))
    check(len(seen - {None}) >= 3, "and the others play on", str(seen))
    win(11, 8)
    after = page.evaluate(me)
    check(after["cash"] == before["cash"] + 10000 and after["kings"] == 6, "winning that pays $10,000", str(after))
    tap(page, "Shake hands")
    page.evaluate("() => { __revereBench.step(1); __revereBench.game().phone.open('park'); }")
    page.wait_for_timeout(500)
    rows = page.locator(".park-king").all_inner_texts()
    check(len(rows) == 6 and all("beaten" in row for row in rows), "all of them can be played again", str(rows))
    picture(page, f"{name}-kings")
    page.evaluate("() => { __revereBench.game().phone.close(); __revereBench.exitOnFoot(); }")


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

    # Tuned in three steps, each asked about once
    # They sit in a borrowed car, so what counts is what the Garage says about theirs
    speed = "() => [Number(/up to (\\d+) mph/.exec(document.querySelector('.garage-facts').textContent)[1]), __revereBench.game().profile.me.cash]"
    was = page.evaluate(speed)
    for step in range(3):
        page.wait_for_timeout(600)
        check(page.locator("#garage-tune").is_visible() and "Tune for $" in (page.locator("#garage-tune").text_content() or ""), "their own can be tuned", page.locator("#garage-tune").text_content() or "")
        tap("#garage-tune")
        check(button() == "Tune it" and page.evaluate(speed)[1] == was[1], "it asks first", " ".join((page.locator(".garage-question").text_content() or "").split()))
        if step == 0:
            show(f"{name}-tune", picture(page, f"{name}-tune"))
        tap("#garage-go")
        now = page.evaluate(speed)
        check(now[0] > was[0] and now[1] < was[1], "and it is faster for it", f"{was[0]} to {now[0]} mph for ${was[1] - now[1]:,}")
        was = now
    check(was[0] == 250 and page.locator("#garage-tune").is_hidden() and "250 mph" in (page.locator(".garage-facts").text_content() or ""), "until nothing is faster", f"{was[0]} mph")
    picture(page, f"{name}-tuned")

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


def play_race(page: Page, name: str) -> None:
    """Against the clock: onto the grid, the countdown, through a gate, and out of it again."""
    game = "__revereBench.game()"
    page.evaluate("() => document.getElementById('btn-mode-run').click()")
    frames(page, 2)
    page.evaluate("() => document.querySelector('.race-course .race-ways .ph-btn:last-child').click()")
    frames(page, 2)
    check(page.evaluate(f"() => {game}.racing()") and page.locator(".race-board").is_visible() and page.locator("#phone").is_hidden(), "a race against the clock begins on the grid")
    before = position(page)
    page.keyboard.down("ArrowUp")
    frames(page, 4)
    page.keyboard.up("ArrowUp")
    here = position(page)
    check(abs(here["x"] - before["x"]) + abs(here["z"] - before["z"]) < 1, "nobody starts before the countdown is over")
    page.wait_for_function("() => document.querySelector('.race-count').textContent === 'Go!'", timeout=60_000)
    frames(page, 2)
    picture(page, f"{name}-race")
    aim = page.locator(".race-goal").inner_text()
    check(aim.startswith("Gold until "), "and says until when there is gold", aim)
    # Through the first gate, as its marks say where it is
    page.evaluate("""() => {
      const { car, scene } = __revereBench.game();
      const gate = scene.children.find((o) => o.visible && o.name === 'RaceGate');
      const h = -gate.rotation.y, at = (m) => { car.x = gate.position.x + Math.sin(h) * m; car.z = gate.position.z - Math.cos(h) * m; };
      let m = -6;
      at(m);
      return new Promise((done) => { const step = () => ((m += 1.5), at(m), m < 6 ? requestAnimationFrame(step) : done()); requestAnimationFrame(() => requestAnimationFrame(step)); });
    }""")
    frames(page, 3)
    page.wait_for_timeout(300)
    said = page.locator(".race-board .race-stat").nth(1).inner_text().split("\n")
    check(said[0] == "LAP" or said[1].startswith("2 "), "through the first gate", " ".join(said))
    page.locator(".race-leave").click()
    frames(page, 2)
    check(not page.evaluate(f"() => {game}.racing()") and page.locator(".race-board").is_hidden(), "and out of the race again")


def play_weather(page: Page, name: str) -> None:
    """Picks a sky of their own in the Weather app, which the clock at the top goes along with, and goes back to the real Revere."""

    def sky() -> list[Any]:
        return page.evaluate("() => { const { time, hour, weather } = __revereBench.game().sky; return [time, hour, weather]; }")

    page.evaluate("() => { __revereBench.teleportToLandmark('shirley-ave'); document.getElementById('btn-phone').click(); }")
    page.click(".phone-app[data-app=weather]")
    app = page.locator(".phone-page[data-app=weather]")
    facts = app.locator(".wx-facts").inner_text().split("\n")
    check(app.is_visible() and any(f.endswith("mph") for f in facts) and any(f.endswith("AM") for f in facts), "the phone has a Weather app", " / ".join(f for f in facts if f))
    page.click("#weather-picker [data-weather=rain]")
    check(sky()[2] == "rain" and app.locator(".wx-words").inner_text() == "Rain", "one tap and it rains", str(sky()))
    page.click("#season-picker [data-season=winter]")
    page.evaluate("m => { const s = document.querySelector('.wx-day input'); for (const e of ['input', 'change']) { s.value = m; s.dispatchEvent(new Event(e, { bubbles: true })); } }", 1290)
    check(sky()[:2] == ["night", 21.5] and page.inner_text("#clock-now") == "9:30 PM", "its slider sets the time, and the clock at the top goes along", f"{sky()} {page.inner_text('#clock-now')}")
    on = app.locator("[aria-pressed=true]").all_inner_texts()
    check(on == ["Rain", "Winter"], "it shows what is picked", " / ".join(on))
    app.evaluate("page => (page.scrollTop = 0)")
    frames(page, 6)
    show(f"{name}-weather", picture(page, f"{name}-weather"))
    spills = app.evaluate("page => [...page.querySelectorAll('button, p, dd')].filter((e) => e.offsetWidth && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)")
    check(not spills, "every word has room", " / ".join(spills))
    page.click(".wx-back button")
    now = page.evaluate("() => new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })")
    on = app.locator("[aria-pressed=true]").all_inner_texts()
    back = sky()[2] == "clear" and page.inner_text("#clock-now").split(":")[0] == now.split(":")[0]
    check(back and len(on) == 3 and on[0].startswith("Real weather") and on[1:] == ["Auto", "Auto"], "one button goes back to the real Revere", f"{sky()} {page.inner_text('#clock-now')} {' / '.join(on)}")
    check(app.locator(".wx-back").is_hidden(), "and then there is nothing to go back from")
    page.evaluate("() => { __revereBench.game().phone.close(); __revereBench.setSeason('summer'); __revereBench.setTimeOfDay('day'); }")
    frames(page, 3)


def position(page: Page) -> dict[str, Any]:
    return page.evaluate("() => __revereBench.getSnapshot().position")


def play_stick(page: Page, name: str) -> None:
    """Drives with the buttons on the screen, then walks with the joystick that takes their place on foot."""

    def go(seconds: float) -> dict[str, Any]:
        page.wait_for_timeout(100)
        page.evaluate("s => __revereBench.step(s)", seconds)
        return {**position(page), **page.evaluate("() => { const { car, player } = __revereBench.game(); return { speed: car.speed, walker: player.heading, x_car: car.x, z_car: car.z }; }")}

    def press(selector: str) -> None:
        box = page.locator(selector).bounding_box()
        assert box, selector
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()

    def held() -> bool:
        return page.evaluate("() => { const { input } = __revereBench.game(); const { forward, backward, left, right } = input.drive; return input.stick !== null || forward || backward || left || right; }")

    page.evaluate("() => { __revereBench.setHudVisible(true); __revereBench.teleportToLandmark('revere-beach-blvd'); __revereBench.step(0.5); }")
    check(page.locator("#touch-gas").is_visible() and page.locator("#touch-left").is_visible() and not page.locator("#stick").is_visible(), "a car has its pedals and arrows, and no joystick")
    a = go(0.1)
    press("#touch-gas")
    # Somebody may be waiting at a light ahead, and stops the car again
    on_the_way = [go(0.3) for _ in range(5)]
    b, fastest = on_the_way[-1], max(p["speed"] for p in on_the_way)
    page.mouse.up()
    check(fastest > 5 and math.hypot(b["x"] - a["x"], b["z"] - a["z"]) > 4 and not held(), "GAS drives", f"{fastest:.0f} m/s")

    page.evaluate("() => { const p = __revereBench.getSnapshot().position; __revereBench.enterOnFootAt(p.x + 4, p.z); __revereBench.step(0.3); }")
    check(page.locator("#stick").is_visible() and not page.locator("#touch-gas").is_visible() and not page.locator("#touch-left").is_visible(), "on foot there is a joystick instead")
    box = page.locator(".stick-base").bounding_box()
    assert box
    middle = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    a = go(0.1)
    press(".stick-base")
    page.mouse.move(middle[0], middle[1] - 40, steps=4)
    b = go(1)
    page.mouse.move(middle[0] + 38, middle[1] - 8, steps=4)
    c = go(0.6)
    show(f"{name}-stick", picture(page, f"{name}-stick"))
    check(math.hypot(b["x"] - a["x"], b["z"] - a["z"]) > 1.5 and abs(b["walker"] - a["walker"]) < 0.01, "up walks ahead")
    check(abs(c["walker"] - b["walker"]) > 0.6, "to a side goes around a corner", f"{abs(c['walker'] - b['walker']):.2f} rad")
    # Back in the car with the thumb still on it
    page.evaluate("() => __revereBench.exitOnFoot()")
    d = go(1)
    check(not held() and abs(d["speed"]) < 1, "a thumb that is still down does not send the car off", f"{d['speed']:.1f} m/s")
    page.mouse.up()


def rev_it(page: Page, name: str) -> None:
    """The sound of the engine, the gears and the boost."""
    check(page.locator("#map-layer-picker").count() == 0 and "Imagery" not in (page.locator("#desktop-hints").text_content() or ""), "there is no imagery button")
    # Nobody else on the road, or it gets stuck behind them in first gear
    page.evaluate("""() => {
      const { flow } = __revereBench.game().traffic;
      window.usualReach = flow.reach;
      flow.setReach(0);
      flow.setReach = () => {};
      __revereBench.teleportToLandmark('city-hall');
      __revereBench.step(1);
      __revereBench.teleportToLandmark('revere-beach-blvd');
      document.getElementById('btn-audio').click();
    }""")
    page.wait_for_function("() => __revereBench.game().audio.engine?.say", timeout=60_000)
    where = page.evaluate("""() => {
      const { audio } = __revereBench.game();
      const ear = audio.ctx.createAnalyser();
      audio.engineGain.connect(ear);
      window.engineLevel = () => {
        const wave = new Float32Array(ear.fftSize);
        ear.getFloatTimeDomainData(wave);
        return Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);
      };
      return { ready: audio.engine.say !== null, plays: audio.ctx.state === 'running', thread: Boolean(audio.ctx.audioWorklet) };
    }""")
    check(where["ready"], "the engine has a voice", str(where))
    real = page.evaluate("""async () => {
      const { audio } = __revereBench.game();
      __revereBench.step(0.1);
      return (await Promise.all([...audio.engine.tapes.values()])).map((tape) => tape && Math.round(tape.wave.length / tape.rate));
    }""")
    check(len(real) > 0 and all(real), "and it is a recording of a real one", f"{real} s")

    def heard() -> float:
        """The loudest of a few moments."""
        most = 0.0
        for _ in range(6):
            page.evaluate("() => __revereBench.step(0.05)")
            page.wait_for_timeout(90)
            most = max(most, page.evaluate("() => engineLevel()"))
        return float(most)

    idle = heard()
    page.keyboard.down("ArrowUp")
    page.evaluate("() => __revereBench.step(1.5)")
    pull = heard()
    if where["plays"]:
        check(0.002 < idle < pull and pull > 0.03, "it is heard, and louder with the gas down", f"{idle:.4f} and {pull:.4f}")
    first = page.locator("#gear-value").text_content()
    page.evaluate("() => __revereBench.step(2.5)")
    later = page.locator("#gear-value").text_content()
    # An everyday car such as the Camry shifts early: it is already in second or third by now, and a gear or two further after that
    check(first in ("1", "2", "3") and later in ("2", "3", "4", "5") and first < later, "and it shifts up", f"{first} then {later}")
    page.keyboard.down("Shift")
    page.evaluate("() => __revereBench.step(0.4)")
    flames = page.evaluate("() => { const { car } = __revereBench.game(); return [car.isBoosting, car.flames.mesh.visible, car.flames.power]; }")
    check(flames[0] and flames[1] and flames[2] > 0.8, "the boost comes with flames", str(flames))
    frames(page, 2)
    show(f"{name}-boost", picture(page, f"{name}-boost"))
    page.evaluate("() => __revereBench.step(4)")
    frames(page, 2)
    boost = page.evaluate("() => { const { car } = __revereBench.game(); return { on: car.isBoosting, empty: car.boost.empty, shown: document.getElementById('boost-bar').parentElement.classList.contains('empty') }; }")
    check(boost == {"on": False, "empty": True, "shown": True}, "the boost runs out, however long they hold it", str(boost))
    picture(page, f"{name}-boost-empty")
    page.keyboard.up("Shift")
    page.keyboard.up("ArrowUp")
    page.evaluate("() => __revereBench.step(1)")
    check(not page.evaluate("() => __revereBench.game().car.flames.mesh.visible"), "and the flames go out with it")
    page.evaluate("() => { __revereBench.step(20); }")
    check(page.evaluate("() => { const { boost } = __revereBench.game().car; return boost.level === 1 && !boost.empty; }"), "and after a while it is back")
    page.evaluate("() => { const p = __revereBench.getSnapshot().position; __revereBench.enterOnFootAt(p.x + 4, p.z); }")
    page.evaluate("() => __revereBench.step(0.2)")
    page.wait_for_timeout(900)
    check(page.evaluate("() => engineLevel()") < 0.001, "on foot it is quiet")
    page.evaluate("""() => {
      __revereBench.exitOnFoot();
      document.getElementById('btn-audio').click();
      const { flow } = __revereBench.game().traffic;
      delete flow.setReach;
      flow.setReach(window.usualReach);
    }""")


def run_into_it(page: Page, name: str) -> None:
    """A crash is heard, leaves its marks on the car, and is gone after a reset. verify-sounds.mjs and verify-dents.mjs have the rest."""
    page.evaluate("""() => {
      const { car, audio } = __revereBench.game();
      __revereBench.setCarModel('camry');
      __revereBench.teleportToLandmark('revere-beach-blvd');
      if (!audio.isEnabled()) document.getElementById('btn-audio').click();
      window.marks = () => ({ worn: car.damage.dents.worn, bent: car.damage.dents.bent, copies: car.damage.panels.filter((p) => p.bent).length });
    }""")
    page.wait_for_function("() => __revereBench.game().audio.city?.recorded && __revereBench.game().car.damage.dents", timeout=60_000)
    page.evaluate("() => { const { car } = __revereBench.game(); __revereBench.teleportTo(car.x, car.z, car.heading); }")
    lamps = page.evaluate("() => __revereBench.game().car.damage.told?.dentLamps.value.toArray() ?? [0, 0, 0, 0]")
    check(lamps == [0, 0, 0, 0], "a car nobody ran into has four whole lamps", str(lamps))
    plays = page.evaluate("""async () => {
      const { audio } = __revereBench.game();
      if (audio.ctx.state !== 'running') return false;
      // On the sound thread, which goes on while a picture takes its time: on a slow machine a crash is over before the next one
      const source = `registerProcessor('meter', class extends AudioWorkletProcessor {
        process([input]) {
          this.sum = (this.sum ?? 0) + (input[0] ?? []).reduce((sum, v) => sum + v * v, 0);
          this.n = (this.n ?? 0) + 128;
          if (this.n === 1024) {
            this.port.postMessage([currentTime, Math.sqrt(this.sum / 1024)]);
            this.sum = this.n = 0;
          }
          return true;
        }
      });`;
      await audio.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
      const meter = new AudioWorkletNode(audio.ctx, 'meter');
      const levels = [];
      meter.port.onmessage = ({ data }) => levels.push(data);
      audio.cityGain.connect(meter).connect(audio.ctx.destination);
      let from = 0;
      window.story = () => { const heard = levels.filter(([at]) => at >= from); const first = heard.find(([, v]) => v > 0.02); return { first: first ? +(first[0] - from).toFixed(2) : null, most: +Math.max(...heard.map(([, v]) => v)).toFixed(4), heard: heard.length, until: +((heard.at(-1)?.[0] ?? from) - from).toFixed(2), holes: heard.filter(([at], i) => i && at - heard[i - 1][0] > 0.05).length, said: window.said, gaps: window.gaps }; };
      window.said = []; const say = audio.city.say.bind(audio.city); audio.city.say = (w) => { if ('hit' in w || 'on' in w || 'reel' in w) said.push([+(audio.ctx.currentTime - from).toFixed(2), Object.keys(w)[0], w.hit?.what, w.hit?.hard]); say(w); };
      window.gaps = []; let was = performance.now(); setInterval(() => { const now = performance.now(); if (now - was > 400) gaps.push([+(audio.ctx.currentTime - from).toFixed(2), Math.round(now - was)]); was = now; }, 20);
      window.listen = (after = 0) => (from = audio.ctx.currentTime + after);
      /** The loudest since then, once it has listened for that long. */
      window.cityLevel = (seconds) => new Promise((done) => {
        const look = () => {
          if ((levels.at(-1)?.[0] ?? 0) < from + seconds) return setTimeout(look, 50);
          done(levels.reduce((most, [at, level]) => (at >= from ? Math.max(most, level) : most), 0));
        };
        look();
      });
      return true;
    }""")
    page.evaluate("() => __revereBench.step(1)")
    street = page.evaluate("() => (listen(), cityLevel(1.5))") if plays else 0
    # Into the nearest wall, at 35 mph
    page.evaluate("""() => {
      const { car, world } = __revereBench.game();
      for (let far = 3; far < 300; far += 0.7) for (let a = 0; a < 6.28; a += 0.1) {
        const { hit, x, z, nx, nz } = world.collider.resolveCircle(car.x + Math.sin(a) * far, car.z - Math.cos(a) * far, 1.45);
        if (!hit) continue;
        car.teleport(x + nx * 0.02, z + nz * 0.02, Math.atan2(-nx, nz));
        [car.vx, car.vz] = [-nx * 15.6, -nz * 15.6];
        window.listen?.(); said.length = gaps.length = 0;
        __revereBench.step(0.1, 1 / 60);
        return;
      }
    }""")
    loudest = page.evaluate("() => cityLevel(1)") if plays else 0
    page.wait_for_timeout(5000)
    print("    STORY", page.evaluate("() => JSON.stringify(story())"))
    marks = page.evaluate("() => marks()")
    if plays:
        check(street > 0.0001 and loudest > 4 * street, "the city is heard, and a crash over it", f"{street:.4f} and {loudest:.4f}")
    check(marks["worn"] and marks["bent"], "it leaves its marks on the car", str(marks))
    check((marks["copies"] > 0) == (name != "phone"), "and a phone keeps no second copy of the car for them" if name == "phone" else "and bends its metal", str(marks))
    page.evaluate("() => { const { car } = __revereBench.game(); __revereBench.teleportTo(car.x, car.z, car.heading); document.getElementById('btn-audio').click(); }")
    marks = page.evaluate("() => marks()")
    check(marks == {"worn": False, "bent": False, "copies": 0}, "it is as good as new after a reset", str(marks))
    if plays:
        check(page.evaluate("() => (listen(1), cityLevel(2))") < 0.0001, "and all is quiet once the sound is off")


def meet_the_end(page: Page, name: str) -> None:
    """Drives and walks into the barriers where the map ends. verify-map-end.mjs has the rest of it."""

    def ahead(seconds: float) -> dict[str, Any]:
        page.keyboard.down("ArrowUp")
        page.wait_for_timeout(100)
        page.evaluate("s => __revereBench.step(s)", seconds)
        page.keyboard.up("ArrowUp")
        return position(page)

    # About one drive in eight meets a car on its way to the barrier, so nobody else is on the road for this
    page.evaluate("() => { const { flow } = __revereBench.game().traffic; window.usualReach = flow.reach; flow.setReach(0); flow.setReach = () => {}; }")
    page.evaluate("() => { __revereBench.setTimeOfDay('day'); __revereBench.teleportTo(-2990, -347, -Math.PI / 2); __revereBench.step(1); }")
    here = ahead(5)
    check(-3047 < here["x"] < -3038, "Fuller Street ends at the barrier", f"at {here['x']:.1f}")
    img = picture(page, f"{name}-map-end")
    show(f"{name}-map-end", img)
    orange = sum(1 for r, g, b in img.convert("RGB").resize((300, 300 * img.height // img.width)).getdata() if r > 150 and r > 1.6 * g and g > 1.05 * b)
    check(orange > 25, "which is easy to see", f"{orange} orange points")
    page.evaluate("() => { __revereBench.teleportTo(112, -1795, 0.48); __revereBench.step(1); }")
    here = ahead(6)
    past = (here["x"] - 142.8) * 0.485 + (here["z"] + 1849) * -0.875
    others = page.evaluate("() => __revereBench.game().traffic.cars.length")
    check(-12 < past < 0, "and so does the turnpike to Lynn", f"{past:.1f} m past it" + (f", with {others} other cars" if others else ""))
    page.evaluate("() => { const { flow } = __revereBench.game().traffic; delete flow.setReach; flow.setReach(window.usualReach); }")
    page.evaluate("() => { __revereBench.enterOnFootAt(-3035, -620, -Math.PI / 2); __revereBench.step(1); }")
    here = ahead(6)
    check(here["onFoot"] and abs(here["x"] + 3047.7) < 0.3, "nobody walks off the map", f"at {here['x']:.1f}")
    page.evaluate("() => { const { npcs } = __revereBench.game(); npcs.initAround(-3000, 800); __revereBench.teleportTo(-3000, 800, 0); __revereBench.step(40); }")
    out = page.evaluate("() => __revereBench.game().npcs.people.filter((p) => p.renderX < -3048 && p.renderZ > 500 && p.renderZ < 1100).length")
    check(out == 0, "and people out for a walk turn around", f"{out} did not")


def play(browser: Any, base: str, name: str) -> dict[str, Image.Image]:
    print(f"\n{name}")
    device, query = DEVICES[name]
    ctx = browser.new_context(**device)
    still_weather(ctx)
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
    check("Manual" in (page.locator("#handling-picker .active").text_content() or ""), "the steering is the player's own")
    # The rest of the way with Easy Cruise, which keeps to the street without anybody steering
    page.keyboard.press("g")
    frames(page, 2)
    check("Easy Cruise" in (page.locator("#handling-picker .active").text_content() or ""), "G switches driving feel")

    rev_it(page, name)
    run_into_it(page, name)

    page.evaluate("() => __revereBench.enterOnFootAt(__revereBench.getSnapshot().position.x + 4, __revereBench.getSnapshot().position.z)")
    frames(page, 8)
    check(position(page)["onFoot"], "walking works")
    page.evaluate("() => __revereBench.exitOnFoot()")
    if name == "phone":
        play_stick(page, name)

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
    check(page.locator(".phone-page[data-app=races] .race-medals li").count() >= 9, "with three medals each")
    check(page.locator(".phone-page[data-app=races] .race-course").count() > 3, "Race shows the courses", page.locator(".phone-page[data-app=races] .race-lead").text_content() or "")
    page.evaluate("() => document.querySelector('.race-tour').click()")
    frames(page, 2)
    here = position(page)
    beach = (abs(here["x"] - a["x"]) + abs(here["z"] - a["z"])) < 30
    check(not here["onFoot"] and beach, "a race started on foot begins in the car")
    page.evaluate("() => document.getElementById('btn-mode-roam').click()")
    play_race(page, name)

    play_courts(page, name)
    play_celebrations(page, name)
    play_first_game(page, name)
    play_story(page, name)

    for t_ in ("golden", "night", "day"):
        page.evaluate("t => __revereBench.setTimeOfDay(t)", t_)
        frames(page, 3)
    play_clock(page, name)
    play_weather(page, name)
    meet_the_end(page, name)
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
    still_weather(ctx)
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


def bad_signal(browser: Any, base: str, name: str) -> None:
    """Loses the first download of every model and picture, as a phone does that has no signal for a moment, and sees whether they come after all."""
    print(f"\na bad signal, {name}")
    device, query = DEVICES[name]
    ctx = browser.new_context(**device)
    still_weather(ctx)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    crashes: list[str] = []
    page.on("pageerror", lambda e: crashes.append(str(e)))
    asked: Counter[str] = Counter()
    here: set[str] = set()

    def signal(route: Route) -> None:
        file = urlparse(route.request.url).path
        asked[file] += 1
        # The player's own car is asked for three times in a row, and after that every now and then
        if asked[file] <= (4 if "/garage/" in file else 1):
            route.abort("internetdisconnected")
        else:
            route.continue_()

    page.route(re.compile(r"\.(glb|jpg|png|hdr|bin)(\?|$)"), signal)
    page.on("response", lambda r: here.add(urlparse(r.url).path) if r.ok else None)
    page.goto(f"{base}?bench=1&quality=low{query}")
    wait_ready(page)
    began = time.time()
    # A phone loads them one by one, so there is more to come as long as somebody still has a simple car
    while time.time() - began < 240:
        page.wait_for_timeout(1_000)
        missing = set(asked) - here
        real = page.evaluate("() => { const { car, traffic } = __revereBench.game(); return [car.glbBrakeMat !== null, traffic.fleet.near.filter(Boolean).length, traffic.fleet.specs.length]; }")
        if not missing and real[0] and real[1] == real[2]:
            break
    check(len(asked) > 30 and not missing, "everything that got lost is asked for again, and comes", f"{len(asked)} files in {time.time() - began:.0f} s" + (f", all but {', '.join(sorted(missing)[:6])}" if missing else ""))
    frames(page, 5)
    check(real[0], "the player drives the real car, not the simple one")
    check(real[1] == real[2], "so does everybody else", f"{real[1]} of {real[2]} kinds")
    picture(page, f"{name}-bad-signal")
    check(not crashes, "no script errors", " | ".join(crashes[:4]))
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
        if args.only != "desktop":
            bad_signal(browser, base, "phone")
        browser.close()
    if full and phone:
        same_look(full, phone)
    return result()


if __name__ == "__main__":
    sys.exit(main())
