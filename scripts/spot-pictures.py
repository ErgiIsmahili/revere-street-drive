#!/usr/bin/env python3
"""
Takes pictures of any spot in the built game and writes them into the log, for places that can only read logs.

    python3 scripts/spot-pictures.py "lincoln-yard -1300 300 1.2" "from-above -1300 300 0 60 -1.2"

Each spot is: name x z yaw [height above ground, 2.4] [pitch, -0.05] [fov, 60] [day|golden|night|16:30] [low|high] [cloudy|mist|rain|snow|snowy]
[spring|summer|fall|winter] [car] [person]. A season stays until another one is asked for, "snowy" is snow on the ground under a clear sky. Yaw 0
looks north, 1.57 east. A time is what the clock in Revere shows, today. Graphics are on medium unless it says otherwise. With "car"
the player's car stands there, seen as while driving. With `person` the camera goes up to whoever is closest to that place, 3.4 m from them;
`person=bus:7` takes somebody who waits for a bus, from 7 m, and `person=bus:7:front` or `:side` from the front or the side (or walk, cross,
stay, bench, train, kellys, play, dog, stroller). What each picture costs goes into the log too. On GitHub the spots come from the commit message: one "spot: name x z yaw ..." line each, with
[spots] or [look] in the message, and "query: season=winter" on a line of its own adds to the address, "query: phone=1" for all of them as on a phone. Pictures come out of the log with scripts/read-pictures.py.

"crash: name car soft|corner|rear|scrape|sparks|traffic [drive] [day|golden|night] [low|high]" runs a car of the Garage into a wall, or along it,
stands it on the boulevard with the damage toward the light, and takes a picture from close by, or with "drive" the way the driver
sees it. "brakes" is the car hard on its brakes on the boulevard, from the side, and "gas" the same one taking off. "traffic" is the car in front that was hit: "crash: porsche-corner porsche911 corner". Not from a commit message, it goes without the colon.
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
# The closest bench, bus stop, platform... when it is somebody there who is looked for
WHERE = """(p) => {
  const from = (o) => Math.hypot(o.x - p.x, o.z - p.z);
  const place = __revereBench.game().npcs.street.stays.filter((s) => s.what === p.who.split(':')[0]).sort((a, b) => from(a) - from(b))[0];
  return place ? { x: place.x, z: place.z } : {};
}"""
# Moves the camera up to somebody, where the spot looks from
UP_CLOSE = """(p) => {
  const [what, far, front] = p.who.split(':');
  const away = Number(far ?? 3.4);
  const from = (o) => Math.hypot(o.renderX - p.x, o.renderZ - p.z);
  const all = [...__revereBench.game().npcs.people].filter((o) => from(o) < 60 && (!what || o.doing === what));
  const who = all.sort((a, b) => from(a) - from(b))[0];
  const yaw = who && front ? who.heading + (front === 'side' ? -Math.PI / 2 : Math.PI - 0.45) : p.yaw;
  if (who) __revereBench.setCameraPose({ ...p, yaw, x: who.renderX - Math.sin(yaw) * away, z: who.renderZ + Math.cos(yaw) * away });
  return Boolean(who);
}"""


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
CRASH = """async ([id, kind, drive]) => {
  const bench = __revereBench, { car, world, audio, scene, traffic } = bench.game();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  bench.setDrawing(false);
  clearInterval(window.holding);
  delete car.update;
  if (!audio.isEnabled()) document.getElementById('btn-audio').click();
  for (let i = 0; i < 50 && !audio.city?.tell; i++) await wait(100);
  if (!window.ear) audio.cityGain.connect((window.ear = audio.ctx.createAnalyser()));
  bench.setCameraPose(null);
  bench.setCarModel(id);
  await car.getModelReadyPromise();
  const [sx, sz] = [168, 420];
  bench.teleportTo(sx, sz, 0);
  bench.step(2, 1 / 30); // the last crash is long over, and the traffic of this place is here
  if (kind === 'brakes' || kind === 'gas') {
    const [way, speed, seconds] = kind === 'brakes' ? [0.39, 34, 0.7] : [0.39, 1, 0.6];
    const [hx, hz] = [Math.sin(way), -Math.cos(way)];
    car.teleport(652 - hx * 20, 142 - hz * 20, way);
    [car.vx, car.vz] = [hx * speed, hz * speed];
    const keys = bench.game().input.drive;
    keys[kind === 'brakes' ? 'backward' : 'forward'] = true;
    bench.step(seconds, 1 / 60);
    const said = `${(car.speed * 2.237).toFixed(0)} mph, nose ${(car.bodyPivot.rotation.x * 57.3).toFixed(1)} degrees, tires ${car.scrubs.toFixed(2)}`;
    car.update = () => {}; // it stays like that for the picture
    keys.backward = keys.forward = false;
    bench.setDrawing(true);
    // From the side that the light comes from
    let sun = 0;
    scene.traverse((o) => { if (o.isDirectionalLight && o.intensity > 0) sun = Math.atan2(o.position.x - o.target.position.x, -(o.position.z - o.target.position.z)); });
    const side = Math.sin(sun - way) > 0 ? 1 : -1;
    const eye = [car.x - hz * 5.4 * side - hx * 1.6, car.z + hx * 5.4 * side - hz * 1.6];
    const yaw = Math.atan2(car.x - hx * 0.4 - eye[0], eye[1] - (car.z - hz * 0.4));
    return { said, pose: drive ? null : { x: eye[0], y: 1.05, z: eye[1], yaw, pitch: -0.06, fov: 52, keepCar: true } };
  }
  let wall = null;
  const metal = (x, z) => {
    const r = world.collider.resolveCircle(x, z, 1.45);
    return r.hit && (r.what === 'rail' || r.what === 'fence') ? { ...r } : null;
  };
  // Sparks take a fence that goes on for a while
  if (kind === 'sparks') {
    for (let far = 3; far < 900 && !wall; far += 1.5) {
      for (let a = 0; a < 6.28 && !wall; a += 1.5 / far) {
        const r = metal(sx + Math.sin(a) * far, sz - Math.cos(a) * far);
        if (r && [4, 8, 12, 16, 20].every((t) => { const q = metal(r.x + r.nz * t - r.nx * 0.05, r.z - r.nx * t - r.nz * 0.05); return q && q.nx * r.nx + q.nz * r.nz > 0.99; })) wall = r;
      }
    }
  }
  if (kind === 'traffic') {
    const c = [...traffic.cars].filter((c) => !c.bus && c.shown > 0.9).sort((a, b) => Math.hypot(a.x - sx, a.z - sz) - Math.hypot(b.x - sx, b.z - sz))[0];
    car.teleport(c.x - c.fx * 4.4 - c.fz * 0.5, c.z - c.fz * 4.4 + c.fx * 0.5, c.heading);
    [car.vx, car.vz] = [c.fx * (c.currentSpeed + 14), c.fz * (c.currentSpeed + 14)];
    bench.step(0.12, 1 / 60);
    [car.x, car.z, car.vx, car.vz] = [c.x - c.fx * 25, c.z - c.fz * 25, 0, 0];
    bench.step(0.1, 1 / 60);
    bench.setDrawing(true);
    const eye = [c.x - c.fx * 6 - c.fz * 2.2, c.z - c.fz * 6 + c.fx * 2.2];
    return { said: `the other car: ${c.dent.map((v) => v.toFixed(2))}`, pose: { x: eye[0], y: 1.5, z: eye[1], yaw: Math.atan2(c.x - eye[0], eye[1] - c.z), pitch: -0.14, fov: 45, keepCar: true } };
  }
  for (let far = 3; far < 120 && !wall; far += 0.7) {
    for (let a = 0; a < 6.28 && !wall; a += 0.1) {
      const r = world.collider.resolveCircle(sx + Math.sin(a) * far, sz - Math.cos(a) * far, 1.45);
      if (r.hit) wall = { ...r };
    }
  }
  const side = { soft: 0, corner: 0.45, rear: 0.45, scrape: 1.44, sparks: 1.5 }[kind];
  const [c, s] = [Math.cos(side), Math.sin(side)];
  const [dx, dz] = [-wall.nx * c + wall.nz * s, -wall.nz * c - wall.nx * s];
  const heading = Math.atan2(dx, -dz) + (kind === 'rear' ? Math.PI : 0);
  const speed = { soft: 3.2, corner: 15, rear: 13, scrape: 17, sparks: 17 }[kind];
  car.teleport(wall.x + wall.nx * 0.02, wall.z + wall.nz * 0.02, heading);
  const from = [car.x, car.z];
  const run = () => ([car.x, car.z, car.heading, car.vx, car.vz] = [...from, heading, dx * speed, dz * speed]);
  for (const seconds of kind === 'scrape' ? [0.3, 0.3, 0.3, 0.3, 0.3, 0.3] : [0.1]) {
    run();
    bench.step(seconds, 1 / 60);
  }
  let loud = 0;
  for (let i = 0; i < 15; i++) {
    const wave = new Float32Array(ear.fftSize);
    ear.getFloatTimeDomainData(wave);
    loud = Math.max(loud, ...wave.map(Math.abs));
    await wait(30);
  }
  const { dents } = car.damage;
  const said = `into ${wall.what}, heard at ${loud.toFixed(3)}, lamps ${dents?.lamps.map((l) => l.toFixed(2))}, bent ${dents?.bent}`;
  // Which side of the car it was, seen from the driver
  const [hx, hz] = [Math.sin(heading), -Math.cos(heading)];
  const left = wall.nx * -hz + wall.nz * hx > 0 ? -1 : 1;
  if (kind === 'sparks') {
    // It goes on sliding while the picture is taken
    const press = () => ([car.heading, car.vx, car.vz] = [heading, dx * speed, dz * speed]);
    run();
    for (let i = 0; i < 24; i++) {
      press();
      bench.step(0.016, 0.016);
    }
    window.holding = setInterval(press, 4);
    bench.setDrawing(true);
    // From where the driver sees it, only closer and lower, and along the wall
    const eye = [car.x - hx * 5.2 - hz * 0.9 * left, car.z - hz * 5.2 + hx * 0.9 * left];
    return { said, pose: drive ? null : { x: eye[0], y: 1.3, z: eye[1], yaw: Math.atan2(hx, -hz), pitch: -0.1, fov: 45, keepCar: true } };
  }
  // On the boulevard nothing is in the way. The light comes from over there
  let sun = 0;
  scene.traverse((o) => { if (o.isDirectionalLight && o.intensity > 0) sun = Math.atan2(o.position.x - o.target.position.x, -(o.position.z - o.target.position.z)); });
  const [px, pz] = [652, 142];
  const seen = { soft: 0.35, corner: 0.65, rear: 2.5, scrape: 1.45 }[kind] * left;
  const toCamera = sun + 0.45;
  const stands = drive ? 0.39 : toCamera - seen;
  [car.x, car.z, car.heading, car.vx, car.vz] = [px, pz, stands, 0, 0];
  bench.step(drive ? 2 : 0.5, 1 / 60);
  bench.setDrawing(true);
  if (drive) return { said, pose: null };
  const far = kind === 'scrape' ? 5 : 4.4;
  const eye = [px + Math.sin(toCamera) * far, pz - Math.cos(toCamera) * far];
  const mid = kind === 'scrape' ? 0 : kind === 'rear' ? -1.1 : 1.1;
  const [tx, tz] = [px + Math.sin(stands) * mid - eye[0], pz - Math.cos(stands) * mid - eye[1]];
  return { said, pose: { x: eye[0], y: 1.5, z: eye[1], yaw: Math.atan2(tx, -tz), pitch: -0.2, fov: 50, keepCar: true } };
}"""


def main() -> None:
    todo = spots()
    if not todo:
        if "PART" in os.environ:
            return  # fewer spots than parts
        sys.exit("No spots given")
    SHOTS.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = launch(p, "--autoplay-policy=no-user-gesture-required")
        page = browser.new_context(viewport={"width": 960, "height": 600}, device_scale_factor=1).new_page()
        page.set_default_timeout(240_000)
        page.add_init_script(SAME_RANDOM)
        errors = watch_errors(page)
        page.goto(f"{serve(ROOT / 'dist')}?bench=1{query()}&quality=medium&phone=0")
        wait_ready(page)
        page.evaluate("() => { __revereBench.setHudVisible(false); __revereBench.setTimeOfDay('day'); }")
        page.wait_for_timeout(5_000)
        shown = "medium"
        for job in todo:
            run_into = job[0] == "crash" and len(job) > 3 and job[3] in ("soft", "corner", "rear", "scrape", "sparks", "traffic", "brakes", "gas")
            if run_into:
                _, name, car, kind, *rest = job
            else:
                name, x, z, yaw, *rest = job
            when = next((r for r in rest if r in ("day", "golden", "night") or (":" in r and not r.startswith("person"))), "day")
            graphics = next((r for r in rest if r in ("low", "high")), "medium")
            weather = next((r for r in rest if r in WEATHERS), "clear")
            season = next((r for r in rest if r in SEASONS), None)
            numbers = [float(r) for r in rest if r not in (when, graphics, weather, season, "car", "drive") and not r.startswith("person")]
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
            if run_into:
                done = page.evaluate(CRASH, [car, kind, "drive" in rest])
                print(f"CRASH {name}: {done['said']}", flush=True)
                page.evaluate("p => __revereBench.setCameraPose(p)", done["pose"])
                frames(page, 2 if kind == "sparks" else 6)
            else:
                y, pitch, fov = (numbers + [2.4, -0.05, 60][len(numbers):])[:3]
                pose = {"x": float(x), "y": y, "z": float(z), "yaw": float(yaw), "pitch": pitch, "fov": fov}
                page.evaluate("p => __revereBench.setCameraPose(p)", pose)
                if "car" in rest:
                    page.evaluate("p => { __revereBench.setCameraPose(null); __revereBench.teleportTo(p.x, p.z, p.yaw); }", pose)
                # Whoever is on foot gathers around the camera
                person = next((r for r in rest if r.startswith("person")), None)
                if person:
                    pose["who"] = person.partition("=")[2]
                    pose.update(page.evaluate(WHERE, pose))
                    page.evaluate("p => __revereBench.setCameraPose(p)", pose)
                page.evaluate("p => __revereBench.game().npcs.initAround(p.x, p.z)", pose)
                frames(page, 6)
                if person:
                    # Others come along until the one who is looked for is among them
                    for _ in range(12):
                        if page.evaluate(UP_CLOSE, pose):
                            break
                        page.evaluate("p => __revereBench.game().npcs.initAround(p.x, p.z)", pose)
                        frames(page, 4)
                    page.wait_for_timeout(6_000)
                    page.evaluate(UP_CLOSE, pose)
                    page.wait_for_timeout(5_000)
                    page.evaluate(UP_CLOSE, pose)
                    frames(page, 2)
            img = Image.open(BytesIO(page.screenshot(timeout=120_000))).convert("RGB")
            img.save(SHOTS / f"{name}.png")
            # What the picture costs, and what of it the people on the street are, with their shadows
            count = lambda: page.evaluate("() => { const { drawCalls, triangles } = __revereBench.getSnapshot(); return [drawCalls, triangles]; }")
            walkers = page.evaluate("() => __revereBench.game().npcs.cost.shown")
            whole = count()
            page.evaluate("() => { __revereBench.game().npcs.group.visible = false; }")
            frames(page, 3)
            without = count()
            page.evaluate("() => { __revereBench.game().npcs.group.visible = true; }")
            print(f"COST {name} {graphics}: {whole[0]} draw calls, {whole[1]} triangles; {walkers} people are {whole[0] - without[0]} and {whole[1] - without[1]} of them", flush=True)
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
