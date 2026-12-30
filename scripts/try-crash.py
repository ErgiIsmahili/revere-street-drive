import sys, json
sys.path.insert(0, 'scripts')
import smoke
from smoke import *
name = sys.argv[1]
base = serve(DIST)
with sync_playwright() as p:
    browser = launch(p, safari=False)
    device, query = DEVICES[name]
    ctx = browser.new_context(**device); still_weather(ctx); page = ctx.new_page(); page.set_default_timeout(240_000)
    page.on("console", lambda m: print("console", m.type, m.text[:200]) if m.type == 'error' else None)
    page.goto(f"{base}?bench=1&quality=low{query}"); wait_ready(page)
    page.evaluate("() => { __revereBench.teleportToLandmark('revere-beach-blvd'); }"); frames(page, 3)
    for n in range(4):
        page.evaluate("""() => {
          const { car, audio } = __revereBench.game();
          __revereBench.setCarModel('camry'); __revereBench.teleportToLandmark('revere-beach-blvd');
          if (!audio.isEnabled()) document.getElementById('btn-audio').click();
        }""")
        page.wait_for_function("() => __revereBench.game().audio.city?.recorded && __revereBench.game().car.damage.dents", timeout=60_000)
        page.evaluate("""() => {
          const { audio, car } = __revereBench.game();
          __revereBench.teleportTo(car.x, car.z, car.heading);
          if (!window.meter) {
            window.meter = []; window.said = [];
            const m = audio.ctx.createScriptProcessor(4096, 2, 1);
            m.onaudioprocess = (e) => { const w = e.inputBuffer.getChannelData(0); let s = 0; for (const v of w) s += v * v; meter.push([+e.playbackTime.toFixed(2), +Math.sqrt(s / w.length).toFixed(4)]); };
            audio.cityGain.connect(m).connect(audio.ctx.destination);
            const say = audio.city.say.bind(audio.city);
            audio.city.say = (w) => { if ('hit' in w || 'on' in w) said.push([+audio.ctx.currentTime.toFixed(2), JSON.stringify(w)]); say(w); };
          }
          meter.length = said.length = 0;
        }""")
        page.evaluate("() => __revereBench.step(1)"); page.wait_for_timeout(1500)
        out = page.evaluate("""(draw) => {
          const { car, world, audio } = __revereBench.game(); const from = [performance.now(), audio.ctx.currentTime];
          __revereBench.setDrawing(draw);
          for (let far = 3; far < 300; far += 0.7) for (let a = 0; a < 6.28; a += 0.1) {
            const { hit, x, z, nx, nz } = world.collider.resolveCircle(car.x + Math.sin(a) * far, car.z - Math.cos(a) * far, 1.45);
            if (!hit) continue;
            car.teleport(x + nx * 0.02, z + nz * 0.02, Math.atan2(-nx, nz)); [car.vx, car.vz] = [-nx * 15.6, -nz * 15.6];
            const found = performance.now();
            __revereBench.step(0.1, 1 / 60);
            __revereBench.setDrawing(true);
            return { state: audio.ctx.state, at: from[1], search: Math.round(found - from[0]), step: Math.round(performance.now() - found), now: audio.ctx.currentTime };
          }
        }""", n % 2 == 0)
        page.wait_for_timeout(3000)
        print(n, json.dumps(out)); print("  said", page.evaluate("() => said"))
        m = page.evaluate("() => meter"); print("  meter", [x for x in m if x[1] > 0.004][:14], "last", m[-1:], "blocks", len(m), "street", max([x[1] for x in m if x[0] < out['at']] or [0]))
    browser.close()
