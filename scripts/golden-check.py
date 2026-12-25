#!/usr/bin/env python3
"""
Golden Camera Visual Regression Harness for Revere Street Drive.

Captures fixed corridor/Street View camera anchors from tests/streetview-anchors.json
against dist/ using headless Chromium + window.__revereBench, then compares each frame
against tests/golden/<id>.png using fast local PIL pixel diffs.

Moving traffic is left out, since it is never in the same place twice.

Only anchors exceeding their diff threshold fail or generate diff PNGs, keeping
both wall time (via --corridor / --anchor filtering) and agent vision token usage minimal.

Examples:
  npm run verify:visual -- --corridor broadway
  npm run verify:visual -- --anchor broadway-city-hall,kellys-oak-island
  npm run verify:visual -- --update --corridor broadway
  npm run verify:visual -- --list
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
ANCHORS_PATH = ROOT / "tests" / "streetview-anchors.json"
GOLDEN_DIR = ROOT / "tests" / "golden"
ACTUAL_DIR = ROOT / "tests" / "golden-actual"
DIFF_DIR = ROOT / "tests" / "golden-diff"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


def start_static_server(directory: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(directory))
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def compare_images(
    golden_path: Path, actual_path: Path, channel_threshold: int
) -> tuple[float, float, Image.Image]:
    """Return (mean_abs_diff_0_to_255, changed_pixel_pct, highlighted_diff_image)."""
    g = Image.open(golden_path).convert("RGB")
    a = Image.open(actual_path).convert("RGB")
    if g.size != a.size:
        a = a.resize(g.size, Image.Resampling.BILINEAR)

    diff = ImageChops.difference(g, a)
    # Fast mean absolute channel diff via histogram (pure C inside Pillow, ~5ms)
    hist = diff.histogram()
    total_channels = g.width * g.height * 3
    weighted_sum = sum((i % 256) * count for i, count in enumerate(hist))
    mean_diff = weighted_sum / max(1, total_channels)

    # Compute % of pixels where max channel delta exceeds channel_threshold
    r, gr, b = diff.split()
    max_ch = ImageChops.lighter(ImageChops.lighter(r, gr), b)
    mask = max_ch.point(lambda v: 255 if v > channel_threshold else 0)
    mask_hist = mask.histogram()
    changed_pixels = mask_hist[255]
    changed_pct = (changed_pixels / max(1, g.width * g.height)) * 100.0

    # Highlighted diff image: darkened actual with bright magenta pixels where changed
    dimmed = actual_dim(a)
    highlight = Image.new("RGB", g.size, (255, 0, 180))
    diff_vis = Image.composite(highlight, dimmed, mask)
    return mean_diff, changed_pct, diff_vis


def actual_dim(img: Image.Image) -> Image.Image:
    return img.point(lambda v: int(v * 0.45))


def wait_frames(page: Any, n: int) -> None:
    page.evaluate(
        """(count) => new Promise((resolve) => {
            let i = 0;
            const step = () => {
                if (++i >= count) resolve();
                else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        })""",
        n,
    )


def capture_anchor(page: Any, anchor: dict[str, Any], defaults: dict[str, Any], out_path: Path) -> None:
    mode = anchor.get("mode", "landmark")
    tod = anchor.get("timeOfDay", defaults.get("timeOfDay", "day"))
    hide_hud = anchor.get("hideHud", defaults.get("hideHud", True))
    warmup = int(anchor.get("warmupFrames", defaults.get("warmupFrames", 3)))

    page.evaluate("(v) => window.__revereBench.setHudVisible(v)", not hide_hud)
    page.evaluate("(t) => window.__revereBench.setTimeOfDay(t)", tod)

    if mode == "pose":
        pose = anchor.get("pose")
        if not pose:
            raise RuntimeError(f"Anchor '{anchor['id']}' has mode='pose' but no 'pose' object.")
        page.evaluate("(p) => window.__revereBench.setCameraPose(p)", pose)
    elif mode == "teleport":
        page.evaluate("() => window.__revereBench.setCameraPose(null)")
        tp = anchor.get("teleport") or {}
        page.evaluate(
            "({x, z, heading}) => window.__revereBench.teleportTo(x, z, heading ?? 0)",
            tp,
        )
    else:
        lm_id = anchor.get("landmark")
        if not lm_id:
            raise RuntimeError(f"Anchor '{anchor['id']}' missing 'landmark' id.")
        ok = page.evaluate("(id) => window.__revereBench.teleportToLandmark(id)", lm_id)
        if not ok:
            raise RuntimeError(f"Unknown landmark '{lm_id}' for anchor '{anchor['id']}'.")

    wait_frames(page, max(1, warmup))
    page.screenshot(path=str(out_path), timeout=240_000)


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Golden camera visual regression check for Revere Street Drive.")
    ap.add_argument("--corridor", action="append", default=[], help="Filter anchors by corridor slug (repeatable or comma-separated).")
    ap.add_argument("--anchor", action="append", default=[], help="Filter anchors by anchor ID (repeatable or comma-separated).")
    ap.add_argument("--update", action="store_true", help="Write/refresh golden baseline PNGs in tests/golden/.")
    ap.add_argument("--build", action="store_true", help="Run `npm run build` before capturing.")
    ap.add_argument("--list", action="store_true", help="List configured anchors and exit.")
    return ap.parse_args()


def split_csv_flags(values: list[str]) -> set[str]:
    out: set[str] = set()
    for v in values:
        for item in v.split(","):
            s = item.strip()
            if s:
                out.add(s)
    return out


def main() -> int:
    args = parse_args()
    cfg = json.loads(ANCHORS_PATH.read_text(encoding="utf-8"))
    defaults = cfg.get("defaults", {})
    viewport = cfg.get("viewport", {"width": 1024, "height": 576})
    all_anchors: list[dict[str, Any]] = cfg.get("anchors", [])

    if args.list:
        for a in all_anchors:
            golden_exists = (GOLDEN_DIR / f"{a['id']}.png").exists()
            status = "golden" if golden_exists else "NO-GOLDEN"
            print(f"  {a['id']:24s} [{a['corridor']:13s}] ({status}) - {a['label']}")
        return 0

    corridor_filter = split_csv_flags(args.corridor)
    anchor_filter = split_csv_flags(args.anchor)

    anchors = []
    for a in all_anchors:
        if corridor_filter and a["corridor"] not in corridor_filter:
            continue
        if anchor_filter and a["id"] not in anchor_filter:
            continue
        anchors.append(a)

    if not anchors:
        print("ERROR: No anchors matched the given --corridor / --anchor filters.", file=sys.stderr)
        return 1

    if args.build:
        print("Building dist/ via `npm run build`...", flush=True)
        subprocess.run(["npm", "run", "build"], cwd=ROOT, check=True)

    if not DIST_DIR.exists():
        print("ERROR: dist/ not found. Run `npm run build` first (or pass --build).", file=sys.stderr)
        return 1

    from playwright.sync_api import sync_playwright

    GOLDEN_DIR.mkdir(parents=True, exist_ok=True)
    ACTUAL_DIR.mkdir(parents=True, exist_ok=True)
    DIFF_DIR.mkdir(parents=True, exist_ok=True)

    httpd, port = start_static_server(DIST_DIR)
    base_url = f"http://127.0.0.1:{port}"

    chrome_exe = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
    launch_args = [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--no-sandbox",
        "--disable-dev-shm-usage",
    ]

    t_start = time.monotonic()
    failures: list[str] = []
    missing_goldens: list[str] = []
    console_errors: list[str] = []

    try:
        with sync_playwright() as p:
            launch_kwargs: dict[str, Any] = {"headless": True, "args": launch_args}
            if chrome_exe:
                launch_kwargs["executable_path"] = chrome_exe
            browser = p.chromium.launch(**launch_kwargs)
            context = browser.new_context(viewport=viewport, device_scale_factor=1)
            page = context.new_page()
            page.set_default_timeout(240_000)
            page.on("pageerror", lambda e: console_errors.append(str(e)))
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)

            page.goto(f"{base_url}/?bench=1", wait_until="domcontentloaded", timeout=120000)
            page.wait_for_function("() => Boolean(window.__revereBench && window.__revereBench.ready)", timeout=120000)
            page.wait_for_timeout(300)
            # Whoever drives by is somewhere else every time, and would hide what the pictures are about
            page.evaluate("() => { window.__revereBench.game().scene.getObjectByName('traffic').visible = false; }")

            for a in anchors:
                aid = a["id"]
                golden_path = GOLDEN_DIR / f"{aid}.png"
                actual_path = ACTUAL_DIR / f"{aid}.png"
                diff_path = DIFF_DIR / f"{aid}.png"

                if args.update:
                    capture_anchor(page, a, defaults, golden_path)
                    print(f"  UPDATED  {aid:24s} -> {golden_path.relative_to(ROOT)}", flush=True)
                    continue

                capture_anchor(page, a, defaults, actual_path)
                if not golden_path.exists():
                    missing_goldens.append(aid)
                    print(f"  MISSING  {aid:24s} (no baseline; run with --update --anchor {aid})", flush=True)
                    continue

                max_mean = float(a.get("maxMeanDiff", defaults.get("maxMeanDiff", 4.0)))
                max_pct = float(a.get("maxChangedPct", defaults.get("maxChangedPct", 5.0)))
                px_thr = int(a.get("pixelChannelThreshold", defaults.get("pixelChannelThreshold", 14)))

                mean_diff, changed_pct, diff_img = compare_images(golden_path, actual_path, px_thr)
                passed = mean_diff <= max_mean and changed_pct <= max_pct
                tag = "PASS" if passed else "FAIL"
                print(
                    f"  {tag:7s}  {aid:24s} meanDiff={mean_diff:5.2f} (<= {max_mean})  changed={changed_pct:5.2f}% (<= {max_pct}%)",
                    flush=True,
                )
                if not passed:
                    diff_img.save(diff_path)
                    failures.append(
                        f"{aid}: meanDiff={mean_diff:.2f}, changed={changed_pct:.2f}% "
                        f"| inspect {actual_path.relative_to(ROOT)} & {diff_path.relative_to(ROOT)} "
                        f"| assertion: {a.get('assertion', '')}"
                    )

            browser.close()
    finally:
        httpd.shutdown()

    elapsed = time.monotonic() - t_start
    print(f"\nverify:visual finished {len(anchors)} anchor(s) in {elapsed:.1f}s (consoleErrors={len(console_errors)})")

    if console_errors:
        print("Console/page errors:", file=sys.stderr)
        for err in console_errors[:5]:
            print(f"  ✗ {err}", file=sys.stderr)
        return 1

    if missing_goldens:
        print(f"Missing golden baselines: {', '.join(missing_goldens)}", file=sys.stderr)
        return 1

    if failures:
        print("\nVisual regressions detected (inspect ONLY these failed anchors):", file=sys.stderr)
        for f in failures:
            print(f"  ✗ {f}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
