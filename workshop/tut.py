import sys, math; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'
UI="""name => { const c=__revereBench.game(); c.profile.change({intro:'done', name}); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); }"""
CARDS="() => document.getElementById('hud-cards').innerText.replace(/\\n+/g,' | ')"
with game(R, device=sys.argv[1] if len(sys.argv)>1 else 'phone', query='save=1') as g:
    J=g.js; J(UI,'Dee'); g.run(3000); n=0
    def shot():
        global n; g.shot(O+f'fg-{n}.png'); n+=1
    g.step(5); print(J(CARDS)); shot()
    J("() => { __revereBench.game().input.drive.forward = true }"); g.step(4); J("() => { __revereBench.game().input.drive.forward = false }"); g.step(1); print(J(CARDS)); shot()
    J("() => __revereBench.game().jumpTo({x:-1720,z:775,heading:2.0})")
    seen=''
    for i in range(140):
        g.step(2); t=J(CARDS)
        if t!=seen: print(i*2,t, J("() => document.body.className")); seen=t
        f=J("() => { const f=__revereBench.game().focus(); return Math.hypot(f.x+1685,f.z-803) }")
        if f<9 and abs(J("() => __revereBench.game().car.speed"))<0.3: break
        if i==60: shot()
    print('there after', i*2, 's'); g.run(3000); shot()
    J("() => document.getElementById('btn-exit-car').click()"); g.step(1); print(J(CARDS)); g.run(3000); shot()
    # walk to the court
    for k in range(200):
        at=J("() => { const c=__revereBench.game(); const p=c.player; const l={x:-1693.5+0,z:826}; const want=Math.atan2(l.x-p.x,-(l.z-p.z)); p.heading=want; c.input.drive.forward=true; return [p.x,p.z] }"); g.step(0.2)
        if 'wants to play' in J(CARDS): break
    J("() => { __revereBench.game().input.drive.forward=false }"); g.step(1.5); print(k, at, J(CARDS)); g.run(4000); shot()
    J("() => [...document.querySelectorAll('#hud-cards button')].find(b=>/Play to/.test(b.textContent)).click()"); g.step(1); g.run(2500); shot(); g.step(6); print(J(CARDS), J("() => document.getElementById('hoops-hud').innerText.replace(/\\n+/g,' | ')")); shot()
    # lose, then win, by telling the park
    J("() => { const p=__revereBench.game().player; p.tell.score(2,5); p.tell.over(false); }"); g.step(1); g.run(1500); print(J(CARDS)); shot()
    J("() => [...document.querySelectorAll('#hud-cards button')].find(b=>/Run it back/.test(b.textContent)).click()"); g.step(5); print('level', J("() => __revereBench.game().player.match?.opponent"))
    J("() => { const p=__revereBench.game().player; p.tell.score(5,3); p.tell.over(true); }"); g.step(1); g.run(1500); print(J(CARDS), J("() => { const m=__revereBench.game().profile.me; return [m.tutorial,m.cash,m.hoops] }")); shot()
    J("() => [...document.querySelectorAll('#hud-cards button')].find(b=>/Shake/.test(b.textContent)).click()"); g.step(1); g.run(1500); print(J(CARDS)); shot()
    J("() => document.querySelector('.next-close').click()"); g.step(1); g.run(1000); print(J(CARDS)); shot()
    print('errors', g.errors, n)
