#!/usr/bin/env python3
"""
Lays pictures from two builds over each other, to show that a cleanup or speed-up did not change the game's look.

    python3 scripts/compare-builds.py <before dist> <after dist> [--device desktop|phone|both] [--limit 3.0]

Both builds draw the same spots with the same random numbers. A spot that differs is looked at again several
times, keeping only what stands still, since cars and people are rarely in the same place twice. Prints the
difference at each spot, and for those that still differ also where in the picture it is.
"""

from __future__ import annotations

import argparse
import sys
import time
from io import BytesIO
from pathlib import Path
from typing import Any

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

from play_common import DEVICES, SAME_RANDOM, SHOTS, frames, launch, serve, wait_ready, watch_errors

# Landmarks, then a few streets with no landmark nearby: x, z, heading
LANDMARKS = (
    "revere-beach-blvd point-of-pines wonderland shirley-ave beachmont city-hall library west-revere "
    "north-revere bell-circle hill-park-courts kellys-roast-beef suffolk-downs"
).split()
# As most people play it
QUALITY = {"desktop": "high", "phone": "low"}
STREETS = {"tinted-1": (-766, -137, 0.5), "tinted-2": (700, 2923, 0.5), "hill": (-1829, 223, 2.0)}


def open_game(browser: Any, folder: Path, device: str) -> tuple[Any, list[str]]:
    opts, query = DEVICES[device]
    page = browser.new_context(**opts).new_page()
    page.set_default_timeout(240_000)
    page.add_init_script(SAME_RANDOM)
    errors = watch_errors(page)
    page.goto(f"{serve(folder)}?bench=1&quality={QUALITY[device]}{query}")
    wait_ready(page)
    page.evaluate("() => __revereBench.setHudVisible(false)")
    # Let the models that load after the start arrive first
    page.wait_for_timeout(12_000)
    return page, errors


def shoot(page: Any, name: str, looks: int = 1) -> Image.Image:
    """A picture of one spot. With several looks, each pixel is the middle one, which leaves out what moves."""
    if name in STREETS:
        page.evaluate("([x, z, h]) => __revereBench.teleportTo(x, z, h)", list(STREETS[name]))
    else:
        page.evaluate("id => __revereBench.teleportToLandmark(id)", name)
    shots = []
    for _ in range(looks):
        frames(page, 10)
        shots.append(Image.open(BytesIO(page.screenshot(timeout=120_000))).convert("RGB"))
    if looks == 1:
        return shots[0]
    middle = [
        Image.frombytes("L", shots[0].size, bytes(sorted(px)[looks // 2] for px in zip(*(im.getchannel(c).tobytes() for im in shots))))
        for c in "RGB"
    ]
    return Image.merge("RGB", middle)


def difference(a: Image.Image, b: Image.Image) -> tuple[float, float, Image.Image]:
    diff = ImageChops.difference(a, b)
    mean = sum(ImageStat.Stat(diff).mean) / 3
    return mean, sum(diff.convert("L").histogram()[16:]) / (diff.width * diff.height) * 100, diff


def show_where(a: Image.Image, b: Image.Image, diff: Image.Image) -> None:
    """Prints the picture as a grid of how much each part differs, 0 to 9, then the colors of the worst part."""
    grid = diff.convert("L").resize((26, 24), Image.Resampling.BOX)
    for y in range(grid.height):
        print("      " + "".join("." if v < 4 else str(min(9, v // 8)) for v in (grid.getpixel((x, y)) for x in range(grid.width))))
    worst = max(range(grid.width * grid.height), key=lambda i: grid.getpixel((i % grid.width, i // grid.width)))
    x, y = worst % grid.width, worst // grid.width
    small = [im.resize(grid.size, Image.Resampling.BOX).getpixel((x, y)) for im in (a, b)]
    print(f"      most at column {x + 1}, row {y + 1}: color {small[0]} before, {small[1]} after")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("before", type=Path)
    ap.add_argument("after", type=Path)
    ap.add_argument("--device", choices=["desktop", "phone", "both"], default="both")
    ap.add_argument("--limit", type=float, default=3.0, help="largest allowed average difference, out of 255")
    args = ap.parse_args()
    SHOTS.mkdir(exist_ok=True)
    bad = 0
    with sync_playwright() as p:
        browser = launch(p)
        for device in ("desktop", "phone") if args.device == "both" else (args.device,):
            t = time.monotonic()
            before, ea = open_game(browser, args.before, device)
            a = {name: shoot(before, name) for name in [*LANDMARKS, *STREETS]}
            sa = before.evaluate("() => __revereBench.getSnapshot()")
            before.context.close()
            after, eb = open_game(browser, args.after, device)
            b = {name: shoot(after, name) for name in a}
            sb = after.evaluate("() => __revereBench.getSnapshot()")
            again = [name for name in a if difference(a[name], b[name])[0] > args.limit]
            if again:
                b.update({name: shoot(after, name, 5) for name in again})
            after.context.close()
            if again:
                before, _ = open_game(browser, args.before, device)
                a.update({name: shoot(before, name, 5) for name in again})
                before.context.close()
            print(f"\n{device}, {QUALITY[device]} quality  ({time.monotonic() - t:.0f} s)")
            for k in ("startupMs", "avgFrameMs", "drawCalls", "triangles", "geometries", "textures", "programs", "jsHeapMb"):
                print(f"  {k:12} before {sa[k]:>10}   after {sb[k]:>10}")
            print(f"  errors       before {len(ea):>10}   after {len(eb):>10}")
            for e in eb[:2]:
                print("   ", e.replace("\n", " ")[:400])
            for name in a:
                mean, changed, diff = difference(a[name], b[name])
                ok = mean <= args.limit
                bad += not ok
                note = "   (looked at again)" if name in again else ""
                print(f"  {'same   ' if ok else 'DIFFERS'} {name:20} average {mean:5.2f}   pixels changed {changed:5.1f}%{note}")
                if not ok:
                    show_where(a[name], b[name], diff)
                    pair = Image.new("RGB", (diff.width * 2, diff.height))
                    pair.paste(a[name], (0, 0))
                    pair.paste(b[name], (diff.width, 0))
                    pair.save(SHOTS / f"compare-{device}-{name}.png")
        browser.close()
    print(f"\n{bad} spot(s) differ" if bad else "\nEvery spot looks the same")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
