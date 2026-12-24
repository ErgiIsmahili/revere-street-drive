#!/usr/bin/env python3
"""
Lays pictures from two builds over each other, to show that a cleanup or speed-up did not change the game's look.

    python3 scripts/compare-builds.py <before dist> <after dist> [--device desktop|phone|both] [--limit 3.0]

Both builds draw the same spots with the same random numbers. Prints the difference at each spot and saves
the pairs that differ to bench-shots/.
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
STREETS = {"tinted-1": (-766, -137, 0.5), "tinted-2": (700, 2923, 0.5), "hill": (-1829, 223, 2.0)}


def shoot(browser: Any, folder: Path, device: str) -> tuple[dict[str, Image.Image], dict[str, Any], list[str]]:
    opts, query = DEVICES[device]
    ctx = browser.new_context(**opts)
    page = ctx.new_page()
    page.set_default_timeout(240_000)
    page.add_init_script(SAME_RANDOM)
    errors = watch_errors(page)
    page.goto(f"{serve(folder)}?bench=1&quality=low{query}")
    wait_ready(page)
    page.evaluate("() => __revereBench.setHudVisible(false)")
    # Let the models that load after the start arrive first
    page.wait_for_timeout(12_000)
    out: dict[str, Image.Image] = {}
    for name in [*LANDMARKS, *STREETS]:
        if name in STREETS:
            page.evaluate("([x, z, h]) => __revereBench.teleportTo(x, z, h)", list(STREETS[name]))
        else:
            page.evaluate("id => __revereBench.teleportToLandmark(id)", name)
        frames(page, 10)
        out[name] = Image.open(BytesIO(page.screenshot(timeout=120_000))).convert("RGB")
    snap = page.evaluate("() => __revereBench.getSnapshot()")
    ctx.close()
    return out, snap, errors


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
            a, sa, ea = shoot(browser, args.before, device)
            b, sb, eb = shoot(browser, args.after, device)
            print(f"\n{device}  ({time.monotonic() - t:.0f} s)")
            for k in ("startupMs", "avgFrameMs", "drawCalls", "triangles", "geometries", "textures", "programs", "jsHeapMb"):
                print(f"  {k:12} before {sa[k]:>10}   after {sb[k]:>10}")
            print(f"  errors       before {len(ea):>10}   after {len(eb):>10}")
            for e in eb[:2]:
                print("   ", e.replace("\n", " ")[:400])
            for name in a:
                diff = ImageChops.difference(a[name], b[name])
                mean = sum(ImageStat.Stat(diff).mean) / 3
                changed = sum(diff.convert("L").histogram()[16:]) / (diff.width * diff.height) * 100
                ok = mean <= args.limit
                bad += not ok
                print(f"  {'same   ' if ok else 'DIFFERS'} {name:20} average {mean:5.2f}   pixels changed {changed:5.1f}%")
                if not ok:
                    pair = Image.new("RGB", (diff.width * 2, diff.height))
                    pair.paste(a[name], (0, 0))
                    pair.paste(b[name], (diff.width, 0))
                    pair.save(SHOTS / f"compare-{device}-{name}.png")
        browser.close()
    print(f"\n{bad} spot(s) differ" if bad else "\nEvery spot looks the same")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
