"""Shared by smoke.py, compare-builds.py and profile-game.py: serve a build and open it in headless Chrome."""

from __future__ import annotations

import functools
import http.server
import os
import re
import threading
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "bench-shots"

IPHONE = {
    "viewport": {"width": 390, "height": 700},
    "device_scale_factor": 1,
    "is_mobile": True,
    "has_touch": True,
    "user_agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
}
# The same window size as the phone, so their pictures can be laid over each other
DESKTOP = {"viewport": {"width": 390, "height": 700}, "device_scale_factor": 1}
DEVICES = {"desktop": (DESKTOP, "&phone=0"), "phone": (IPHONE, "&phone=1")}

# Not ours: headless Chrome chatter about its software graphics chip
IGNORE = ("GPU stall due to ReadPixels", "Automatic fallback to software WebGL")

# Every run draws the same "random" people and cars
SAME_RANDOM = """(() => { let s = 20261224; Math.random = () => {
  s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })()"""


# Notes when each step of the loading screen begins
LOADING_STEPS = """(() => { window.__steps = []; const look = () => {
  const el = document.getElementById('loading-status'); if (!el) return;
  const note = () => { const t = el.textContent; const last = window.__steps.at(-1);
    if (!last || last[0] !== t) window.__steps.push([t, Math.round(performance.now())]); };
  note(); new MutationObserver(note).observe(el, { childList: true, characterData: true, subtree: true }); };
  document.addEventListener('DOMContentLoaded', look); })()"""


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


def serve(folder: Path) -> str:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_Quiet, directory=str(folder)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{httpd.server_address[1]}/"


def launch(playwright: Any, *extra: str, safari: bool = False) -> Any:
    if safari:
        return playwright.webkit.launch()  # Safari's engine, which every browser on an iPhone uses
    chrome = "/usr/bin/google-chrome"
    return playwright.chromium.launch(
        executable_path=chrome if os.path.exists(chrome) else None,
        args=[
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            *extra,
        ],
    )


def still_weather(ctx: Any) -> None:
    """The same dry day for every run, in place of what the online server says about the real weather right now."""
    dry = '{"kind":"clear","amount":0,"clouds":0.3,"lying":0,"wind":4,"temperature":20}'
    ctx.route(re.compile(r"/weather$"), lambda route: route.fulfill(
        status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=dry))


def frames(page: Any, n: int) -> None:
    page.evaluate(
        "n => new Promise(r => { const f = () => (n-- <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); })",
        n,
    )


def wait_ready(page: Any) -> None:
    page.wait_for_function("() => window.__revereBench && __revereBench.ready")


def show_loading_steps(page: Any) -> None:
    """Prints how long each step of the loading screen took. Needs LOADING_STEPS."""
    steps, ready = page.evaluate("() => [window.__steps, window.__revereBench.startupMs]")
    ends = [t for _, t in steps[1:]] + [ready]
    for (what, start), end in zip(steps, ends):
        print(f"    {(end - start) / 1000:5.1f} s  {what}")


def watch_errors(page: Any) -> list[str]:
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(f"{e}\n{(e.stack or '')[:600]}"))
    page.on(
        "console",
        lambda m: errors.append(m.text[:900]) if m.type == "error" and not any(t in m.text for t in IGNORE) else None,
    )
    return errors
