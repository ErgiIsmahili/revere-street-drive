#!/usr/bin/env python3
"""
Takes pictures of any spot in the built game and writes them into the log, for places that can only read logs.

    python3 scripts/spot-pictures.py "lincoln-yard -1300 300 1.2" "from-above -1300 300 0 60 -1.2"

Each spot is: name x z yaw [height above ground, 2.4] [pitch, -0.05] [fov, 60] [day|golden|night|16:30] [low|high]. Yaw 0 looks
north, 1.57 east. A time is what the clock in Revere shows, today. Graphics are on medium unless it says otherwise. On GitHub the spots come from the commit message: one "spot: name x z yaw ..." line each, with
[spots] or [look] in the message, and "query: season=winter" on a line of its own adds to the address. Pictures come out of the log with scripts/read-pictures.py.

"crash: name car soft|corner|scrape|sparks [x z] [day|golden|night] [low|high]" runs a car of the Garage into the wall that is nearest
to a spot, or along it, and takes a picture of what is left: "crash: porsche-corner porsche911 corner". Not from a commit message, it
goes without the colon.
"""

from __future__ import annotations

import base64
import os
import sys
from io import BytesIO

from PIL import Image
from playwright.sync_api import sync_playwright

from play_common import ROOT, SAME_RANDOM, SHOTS, frames, launch, serve, wait_ready, watch_errors


def spots() -> list[list[str]]:
    asked = [s.strip() for s in os.environ.get("MESSAGE", "").splitlines()]
    lines = sys.argv[1:] or [s[5:] for s in asked if s.startswith("spot:")] + ["crash " + s[6:] for s in asked if s.startswith("crash:")]
    # "2/3" takes every third one, starting with the second, when several of these run side by side
    part, of = map(int, os.environ.get("PART", "1/1").split("/"))
    return [line.split() for line in lines[part - 1 :: of]]


def query() -> str:
    """More for the address, from a line "query: season=winter" in the message or from QUERY."""
    asked = os.environ.get("QUERY") or next((s[6:].strip() for s in os.environ.get("MESSAGE", "").splitlines() if s.startswith("query:")), "")
    return f"&{asked}" if asked else ""


# Runs the car into the nearest wall the way a player would, then stands it where it can be seen. Says where to look from.
CRASH = """async ([id, kind, sx, sz]) => {
  const bench = __revereBench, { car, world } = bench.game();
  bench.setDrawing(false);
  bench.setCameraPose(null);
  bench.setCarModel(id);
  await car.getModelReadyPromise();
  bench.teleportTo(sx, sz, 0);
  let wall = null;
  for (let far = 3; far < 80 && !wall; far += 0.7) {
    for (let a = 0; a < 6.28 && !wall; a += 0.1) {
      const r = world.collider.resolveCircle(sx + Math.sin(a) * far, sz - Math.cos(a) * far, 1.45);
      if (r.hit) wall = { ...r };
    }
  }
  const side = kind === 'soft' ? 0 : kind === 'corner' ? 0.45 : 1.47;
  const [c, s] = [Math.cos(side), Math.sin(side)];
  const [dx, dz] = [-wall.nx * c + wall.nz * s, -wall.nz * c - wall.nx * s];
  const heading = Math.atan2(dx, -dz);
  const speed = { soft: 3.2, corner: 15, scrape: 17, sparks: 17 }[kind];
  const long = kind === 'soft' || kind === 'corner' ? [0.3] : kind === 'scrape' ? [0.45, 0.45, 0.45, 0.45] : [0.25];
  car.teleport(wall.x + wall.nx * 0.4 - dx * 0.5, wall.z + wall.nz * 0.4 - dz * 0.5, heading);
  const from = [car.x, car.z];
  for (const seconds of long) {
    [car.x, car.z, car.heading, car.vx, car.vz] = [...from, heading, dx * speed, dz * speed];
    bench.step(seconds, 1 / 60);
  }
  // Which side of the car it was, seen from the driver
  const left = wall.nx * -dz + wall.nz * dx > 0 ? -1 : 1;
  if (kind !== 'sparks') {
    [car.x, car.z, car.heading, car.vx, car.vz] = [sx, sz, heading, 0, 0];
    bench.step(0.5, 1 / 60);
  }
  const [fx, fz] = [Math.sin(car.heading), -Math.cos(car.heading)];
  const [ahead, aside] = { soft: [5.2, 2.4 * left], corner: [5, 3.4 * left], scrape: [2.6, 5.4 * left], sparks: [6.5, -5 * left] }[kind];
  const eye = [car.x + fx * ahead - fz * aside, car.z + fz * ahead + fx * aside];
  const look = kind === 'sparks' ? 1 : kind === 'scrape' ? 0.5 : 1.1;
  const [tx, tz] = [car.x + fx * look - eye[0], car.z + fz * look - eye[1]];
  const { dents } = car.damage;
  bench.setDrawing(true);
  return { pose: { x: eye[0], y: 1.45, z: eye[1], yaw: Math.atan2(tx, -tz), pitch: -0.17, fov: 42, keepCar: true },
    said: `into ${wall.what}, lamps ${dents?.lamps.map((l) => l.toFixed(2))}, bent ${dents?.bent}, ${car.body.userData.car}` };
}"""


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
        for job in todo:
            run_into = job[0] == "crash" and len(job) > 3 and job[3] in ("soft", "corner", "scrape", "sparks")
            if run_into:
                _, name, car, kind, *rest = job
            else:
                name, x, z, yaw, *rest = job
            when = next((r for r in rest if r in ("day", "golden", "night") or ":" in r), "day")
            graphics = next((r for r in rest if r in ("low", "high")), "medium")
            numbers = [float(r) for r in rest if r not in (when, graphics)]
            if graphics != shown:
                page.evaluate("q => __revereBench.setQuality(q)", graphics)
                shown = graphics
            if ":" in when:
                page.evaluate("h => __revereBench.setClock(h)", int(when.split(":")[0]) + int(when.split(":")[1]) / 60)
            else:
                page.evaluate("t => __revereBench.setTimeOfDay(t)", when)
            if run_into:
                done = page.evaluate(CRASH, [car, kind, *(numbers + [168, 420][len(numbers):])[:2]])
                print(f"CRASH {name}: {done['said']}", flush=True)
                pose = done["pose"]
            else:
                y, pitch, fov = (numbers + [2.4, -0.05, 60][len(numbers):])[:3]
                pose = {"x": float(x), "y": y, "z": float(z), "yaw": float(yaw), "pitch": pitch, "fov": fov}
            page.evaluate("p => __revereBench.setCameraPose(p)", pose)
            frames(page, 2 if run_into and kind == "sparks" else 6)
            img = Image.open(BytesIO(page.screenshot(timeout=120_000))).convert("RGB")
            img.save(SHOTS / f"{name}.png")
            out = BytesIO()
            img.save(out, "JPEG", quality=76)
            data = base64.b64encode(out.getvalue()).decode()
            for i in range(0, len(data), 3000):
                print(f"PICTURE {name} {i // 3000:03d} {data[i:i + 3000]}", flush=True)
        browser.close()
    for e in errors:
        print("ERROR", e, flush=True)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
