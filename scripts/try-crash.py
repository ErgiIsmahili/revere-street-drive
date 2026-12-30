import sys
sys.path.insert(0, 'scripts')
from smoke import *
name, safari = sys.argv[1], len(sys.argv) > 2
base = serve(DIST)
with sync_playwright() as p:
    browser = launch(p, safari=safari)
    for n in range(5):
        device, query = DEVICES[name]
        ctx = browser.new_context(**device); still_weather(ctx); page = ctx.new_page(); page.set_default_timeout(240_000)
        page.goto(f"{base}?bench=1&quality=low{query}"); wait_ready(page)
        page.evaluate("() => { __revereBench.teleportToLandmark('revere-beach-blvd'); }"); frames(page, 3)
        t = time.monotonic()
        run_into_it(page, name)
        print(f"  round {n}: {time.monotonic() - t:.0f} s", flush=True)
        ctx.close()
    browser.close()
sys.exit(result())
