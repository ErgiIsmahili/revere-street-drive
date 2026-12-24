#!/usr/bin/env python3
"""
Shows where the game spends its time and what it throws away, by function name.

    npm run profile                     loads the game, then drives, as a desktop
    npm run profile -- --device phone

Graphics run in software here, so read the script numbers, not the frame rate.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from collections import defaultdict
from typing import Any

from playwright.sync_api import sync_playwright

from play_common import DEVICES, ROOT, SAME_RANDOM, frames, launch, serve, wait_ready, watch_errors

OUT = ROOT / "dist-profile"


def by_function(profile: dict[str, Any]) -> tuple[float, dict[str, float], dict[str, float]]:
    """Milliseconds spent in each function itself, and in it plus everything it calls."""
    nodes = {n["id"]: n for n in profile["nodes"]}
    own: dict[int, float] = defaultdict(float)
    for node, dt in zip(profile["samples"], profile["timeDeltas"]):
        own[node] += dt / 1000
    self_ms: dict[str, float] = defaultdict(float)
    total_ms: dict[str, float] = defaultdict(float)

    def label(n: dict[str, Any]) -> str:
        f = n["callFrame"]
        where = f["url"].rsplit("/", 1)[-1].split("-")[0]
        return f"{f['functionName'] or '(anonymous)'}" + (f" {where}:{f['lineNumber'] + 1}" if where else "")

    sys.setrecursionlimit(20_000)

    def walk(i: int, above: frozenset[str]) -> float:
        n = nodes[i]
        name = label(n)
        ms = own[i]
        self_ms[name] += ms
        for c in n.get("children", []):
            ms += walk(c, above | {name})
        if name not in above:
            total_ms[name] += ms
        return ms

    total = walk(profile["nodes"][0]["id"], frozenset())
    return total, self_ms, total_ms


def show(title: str, profile: dict[str, Any], per: int = 1, top: int = 32) -> None:
    total, self_ms, total_ms = by_function(profile)
    skip = ("(root)", "(idle)")
    busy = total - self_ms.get("(idle)", 0)
    print(f"\n== {title}: {busy / per:.1f} ms busy of {total / per:.1f}{' per frame' if per > 1 else ''}")
    print("   in the function itself" + " " * 34 + "| with everything it calls")
    a = [(k, v) for k, v in sorted(self_ms.items(), key=lambda t: -t[1]) if k not in skip][:top]
    b = [(k, v) for k, v in sorted(total_ms.items(), key=lambda t: -t[1]) if k not in skip][:top]
    for (ka, va), (kb, vb) in zip(a, b):
        print(f"   {va / per:8.2f}  {ka[:44]:44} | {vb / per:8.2f}  {kb[:60]}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--device", choices=list(DEVICES), default="desktop")
    ap.add_argument("--quality", default="low")
    ap.add_argument("--no-build", action="store_true")
    args = ap.parse_args()
    if not args.no_build:
        subprocess.run(
            ["npx", "vite", "build", "--minify", "false", "--outDir", str(OUT), "--logLevel", "error"], cwd=ROOT, check=True
        )
    opts, query = DEVICES[args.device]
    with sync_playwright() as p:
        browser = launch(p, "--enable-precise-memory-info", "--js-flags=--expose-gc")
        page = browser.new_context(**opts).new_page()
        page.set_default_timeout(300_000)
        page.add_init_script(SAME_RANDOM)
        errors = watch_errors(page)
        cdp = page.context.new_cdp_session(page)
        cdp.send("Performance.enable")
        cdp.send("Profiler.enable")
        cdp.send("Profiler.setSamplingInterval", {"interval": 1000})
        cdp.send("Profiler.start")
        page.goto(f"{serve(OUT)}?bench=1&errors=0&quality={args.quality}{query}")
        wait_ready(page)
        show(f"{args.device}: loading", cdp.send("Profiler.stop")["profile"])
        page.wait_for_timeout(15_000)

        for spot, what in (("city-hall", "driving on Broadway"), ("revere-beach-blvd", "driving by the beach")):
            page.evaluate("id => __revereBench.teleportToLandmark(id)", spot)
            frames(page, 12)
            page.keyboard.down("ArrowUp")
            frames(page, 5)
            n = 40
            before = {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}
            cdp.send("Profiler.setSamplingInterval", {"interval": 200})
            cdp.send("Profiler.start")
            frames(page, n)
            prof = cdp.send("Profiler.stop")["profile"]
            after = {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}
            show(f"{args.device}: {what}", prof, n)
            d = {k: (after[k] - before[k]) / n for k in ("LayoutCount", "RecalcStyleCount", "LayoutDuration", "RecalcStyleDuration", "ScriptDuration")}
            print("   per frame: " + "  ".join(f"{k} {v * 1000:.2f} ms" if "Duration" in k else f"{k} {v:.2f}" for k, v in d.items()))

            cdp.send("HeapProfiler.collectGarbage")
            cdp.send("HeapProfiler.startSampling", {"samplingInterval": 1024, "includeObjectsCollectedByMajorGC": True, "includeObjectsCollectedByMinorGC": True})
            frames(page, n)
            root = cdp.send("HeapProfiler.stopSampling")["profile"]["head"]
            page.keyboard.up("ArrowUp")
            made: dict[str, float] = defaultdict(float)
            stack = [root]
            while stack:
                node = stack.pop()
                f = node["callFrame"]
                made[f"{f['functionName'] or '(anonymous)'}:{f['lineNumber'] + 1}"] += node["selfSize"]
                stack.extend(node["children"])
            print(f"   memory thrown away per frame: {sum(made.values()) / n / 1024:.1f} kB")
            for k, v in sorted(made.items(), key=lambda t: -t[1])[:14]:
                print(f"   {v / n / 1024:8.2f} kB  {k}")
        cdp.send("HeapProfiler.collectGarbage")
        snap = page.evaluate("() => __revereBench.getSnapshot()")
        print("\n" + "  ".join(f"{k}={snap[k]}" for k in ("startupMs", "drawCalls", "triangles", "geometries", "textures", "programs")))
        print("heap in use after cleanup:", page.evaluate("() => Math.round(performance.memory.usedJSHeapSize / 1e6)"), "MB")
        for e in errors[:3]:
            print("error:", e[:400])
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
