import sys, os, json, functools; sys.path.insert(0,'/home/claude/deps')
from play import slots, serve, IPHONE, SAME_RANDOM
from playwright.sync_api import sync_playwright
def look(folder, wait=70):
    with slots(1), sync_playwright() as p:
        base=serve(os.path.join(folder,'dist')); b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-sandbox','--disable-dev-shm-usage','--js-flags=--expose-gc','--enable-precise-memory-info'])
        ctx=b.new_context(**IPHONE); page=ctx.new_page(); page.set_default_timeout(240000); page.add_init_script(SAME_RANDOM)
        page.goto(base+'?bench=1&quality=low&phone=1'); page.wait_for_function('() => window.__revereBench && __revereBench.ready'); page.wait_for_timeout(wait*1000)
        cdp=ctx.new_cdp_session(page); cdp.send('HeapProfiler.collectGarbage'); s=page.evaluate('() => __revereBench.getSnapshot()'); m={x['name']:x['value'] for x in cdp.send('Performance.getMetrics')['metrics']} if not cdp.send('Performance.enable') else {}
        h=page.evaluate('() => performance.memory.usedJSHeapSize/1048576')
        print(folder.split('/')[-1], {k:s[k] for k in ('startupMs','drawCalls','triangles','geometries','textures','programs')}, 'heap MB', round(h)); b.close()
for f in sys.argv[1:]: look(f)
