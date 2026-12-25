import sys; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'
with game(R, device='phone', query='save=1', build=False) as g:
    J=g.js
    J("""() => { const c=__revereBench.game(); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); c.profile.change({intro:'done', name:'Dee'}); }""")
    g.step(2); print(J("() => document.getElementById('hud-cards').innerText"))
    J("() => { __revereBench.game().input.drive.forward = true }"); g.step(3); J("() => { __revereBench.game().input.drive.forward = false }"); g.step(4)
    J("() => [...document.querySelectorAll('#hud-cards button')].find(b=>/Accept/.test(b.textContent))?.click()"); g.step(1)
    seen=''; shots=0
    for i in range(170):
        if J("() => { const c=__revereBench.game(); return c.gps.place() && !c.gps.onAutopilot() }"): J("() => document.getElementById('btn-autopilot').click()")
        g.step(3); t=J("() => document.getElementById('hud-cards').innerText").replace('\n',' | ')
        if t!=seen:
            print(i*3,'s:',t[:240], J("() => __revereBench.game().profile.me.cash")); seen=t
            if shots<9 and i>2: g.shot(O+f't-{shots}.png'); shots+=1
        if J("() => __revereBench.game().profile.me.tutorial")!='todo': break
    g.step(2); g.shot(O+'t-end.png'); print(J("() => { const m=__revereBench.game().profile.me; return [m.tutorial,m.cash] }")); print('errors', g.errors, shots)
