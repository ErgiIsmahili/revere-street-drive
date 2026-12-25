import sys; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'
UI="""() => { const c=__revereBench.game(); c.profile.change({intro:'done', tutorial:'skipped'}); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); }"""
with game(R, device='phone', build=True) as g:
    J=g.js; J(UI)
    # driver at the wheel
    J("() => __revereBench.setDrawing(true)"); g.page.wait_for_timeout(45000); J("() => __revereBench.setDrawing(false)")
    g.shot(O+'b-1.png')
    print('rider', J("() => { let n=0; __revereBench.game().car.cabin.traverse(o => { if (o.isSkinnedMesh) n++ }); return n }"))
    # a ride with the autopilot
    J("() => __revereBench.game().phone.open('rides')"); g.shot(O+'b-2.png')
    print(J("() => [...document.querySelectorAll('.phone-page:not(.hidden) button')].map(b=>b.textContent)"))
    J("() => [...document.querySelectorAll('.phone-page:not(.hidden) button')].find(b=>/online/i.test(b.textContent))?.click()"); J("() => __revereBench.game().phone.close()")
    for i in range(20):
        g.step(1)
        t=J("() => document.getElementById('hud-cards').innerText")
        if 'Accept' in t: break
    print('offer after', i, t.replace('\n',' | ')); g.shot(O+'b-3.png')
    J("() => [...document.querySelectorAll('#hud-cards button')].find(b=>/Accept/.test(b.textContent))?.click()"); g.step(1)
    J("() => document.getElementById('btn-autopilot')?.click()")
    seen=''
    for i in range(80):
        g.step(4); t=J("() => document.getElementById('hud-cards').innerText").replace('\n',' | ')
        if t!=seen: print(i*4, 's:', t[:200], J("() => __revereBench.game().profile.me.cash")); seen=t
        if J("() => __revereBench.game().profile.me.rides.count")>0: break
    g.shot(O+'b-4.png'); print('cash', J("() => __revereBench.game().profile.me.cash"), 'errors', g.errors)
