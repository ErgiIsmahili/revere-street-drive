#!/usr/bin/env python3
"""
Takes pictures of any spot in the built game and writes them into the log, for places that can only read logs.

    python3 scripts/spot-pictures.py "lincoln-yard -1300 300 1.2" "from-above -1300 300 0 60 -1.2"

Each spot is: name x z yaw [height above ground, 2.4] [pitch, -0.05] [fov, 60] [day|golden|night|16:30] [low|high] [cloudy|mist|rain|snow|snowy]
[spring|summer|fall|winter] [car]. A season stays until another one is asked for, "snowy" is snow on the ground under a clear sky. Yaw 0
looks north, 1.57 east. A time is what the clock in Revere shows, today. Graphics are on medium unless it says otherwise. With "car"
the player's car stands there, seen as while driving. How much was drawn goes into the log too. On GitHub the spots come from the commit message: one "spot: name x z yaw ..." line each, with
[spots] or [look] in the message, and "query: season=winter" on a line of its own adds to the address. Pictures come out of the log with scripts/read-pictures.py.
"""

from __future__ import annotations

import base64
import os
import sys
from io import BytesIO

from PIL import Image
from playwright.sync_api import sync_playwright

from play_common import ROOT, SAME_RANDOM, SHOTS, frames, launch, serve, wait_ready, watch_errors


SEASONS = ("spring", "summer", "fall", "winter")
# "snowy" is a clear sky with snow on the ground
WEATHERS = ("cloudy", "mist", "rain", "snow", "snowy")


def spots() -> list[list[str]]:
    lines = sys.argv[1:] or [s.strip()[5:] for s in os.environ.get("MESSAGE", "").splitlines() if s.strip().startswith("spot:")]
    # "2/3" takes every third one, starting with the second, when several of these run side by side
    part, of = map(int, os.environ.get("PART", "1/1").split("/"))
    return [line.split() for line in lines[part - 1 :: of]]


def query() -> str:
    """More for the address, from a line "query: season=winter" in the message or from QUERY."""
    asked = os.environ.get("QUERY") or next((s[6:].strip() for s in os.environ.get("MESSAGE", "").splitlines() if s.startswith("query:")), "")
    return f"&{asked}" if asked else ""


def main() -> None:
    todo = spots()
    if not todo:
        if "PART" in os.environ:
            return  # fewer spots than parts
        sys.exit("No spots given")
    SHOTS.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = launch(p)
        page = browser.new_context(viewport={"width": 960, "height": 600}, device_scale_factor=1).new_page()
        page.set_default_timeout(240_000)
        page.add_init_script(SAME_RANDOM)
        errors = watch_errors(page)
        page.goto(f"{serve(ROOT / 'dist')}?bench=1&quality=medium&phone=0{query()}")
        wait_ready(page)
        page.evaluate("() => { __revereBench.setHudVisible(false); __revereBench.setTimeOfDay('day'); }")
        page.wait_for_timeout(5_000)
        shown = "medium"
        for name, x, z, yaw, *rest in todo:
            when = next((r for r in rest if r in ("day", "golden", "night") or ":" in r), "day")
            graphics = next((r for r in rest if r in ("low", "high")), "medium")
            weather = next((r for r in rest if r in WEATHERS), "clear")
            season = next((r for r in rest if r in SEASONS), None)
            numbers = [float(r) for r in rest if r not in (when, graphics, weather, season, "car")]
            y, pitch, fov = (numbers + [2.4, -0.05, 60][len(numbers):])[:3]
            if graphics != shown:
                page.evaluate("q => __revereBench.setQuality(q)", graphics)
                shown = graphics
            if season:
                page.evaluate("s => __revereBench.setSeason(s)", season)
            if ":" in when:
                page.evaluate("h => __revereBench.setClock(h)", int(when.split(":")[0]) + int(when.split(":")[1]) / 60)
            else:
                page.evaluate("t => __revereBench.setTimeOfDay(t)", when)
            page.evaluate("w => __revereBench.setWeather(w)", weather)
            pose = {"x": float(x), "y": y, "z": float(z), "yaw": float(yaw), "pitch": pitch, "fov": fov}
            page.evaluate("p => __revereBench.setCameraPose(p)", pose)
            if "car" in rest:
                page.evaluate("p => { __revereBench.setCameraPose(null); __revereBench.teleportTo(p.x, p.z, p.yaw); }", pose)
            frames(page, 6)
            drawn = page.evaluate("() => __revereBench.getSnapshot()")
            print(f"DRAWN {name}: {drawn['drawCalls']} draw calls, {drawn['triangles'] / 1000:.0f}k triangles", flush=True)
            img = Image.open(BytesIO(page.screenshot(timeout=120_000))).convert("RGB")
            img.save(SHOTS / f"{name}.png")
            out = BytesIO()
            img.save(out, "JPEG", quality=76)
            data = base64.b64encode(out.getvalue()).decode()
            for i in range(0, len(data), 3000):
                print(f"PICTURE {name} {i // 3000:03d} {data[i:i + 3000]}", flush=True)
            drawn = page.evaluate("() => __revereBench.getSnapshot()")
            print(f"DRAWN {name}: {drawn['drawCalls']} draw calls, {drawn['triangles']} triangles", flush=True)
        browser.close()
    for e in errors:
        print("ERROR", e, flush=True)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
