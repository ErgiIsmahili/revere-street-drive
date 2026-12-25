import sys, time; sys.path.insert(0,'/home/claude/deps')
from play import slots, serve, IPHONE, SAME_RANDOM
from playwright.sync_api import sync_playwright
O='/home/claude/deps/shots/'
with slots(1), sync_playwright() as p:
    base=serve('/home/claude/revere-street-drive/dist'); b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-sandbox','--disable-dev-shm-usage'])
    page=b.new_context(**IPHONE).new_page(); page.set_default_timeout(240000); err=[]; page.on('pageerror', lambda e: err.append(str(e)))
    page.goto(base+'?quality=low&time=day'); n=0; t=time.monotonic()
    while page.locator('#loading-overlay').is_visible():
        page.screenshot(path=O+f'film-{n%4}.png', timeout=120000); n+=1; page.wait_for_timeout(700)
    print('frames', n, 'took', round(time.monotonic()-t)); page.screenshot(path=O+'film-after.png', timeout=120000)
    page.wait_for_selector('#who.on'); page.wait_for_timeout(4000); page.screenshot(path=O+'film-who.png', timeout=120000)
    page.locator('.who-arrow').last.click(); page.locator('#who-name').fill('Dee'); page.wait_for_timeout(5000); page.screenshot(path=O+'film-who2.png', timeout=120000); page.locator('.who-start').click(); page.wait_for_selector('#hud-topbar', state='visible'); page.wait_for_timeout(9000); page.screenshot(path=O+'film-start.png', timeout=120000)
    print(n, (n-1)%4, err); b.close()
