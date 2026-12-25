import sys; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'; D=sys.argv[1]
UI="""look => { const c=__revereBench.game(); c.profile.change({intro:'done', name:'Dee', ...(look && {look})}); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); }"""
CARDS="() => document.getElementById('hud-cards').innerText.replace(/\\n+/g,' | ')"
with game(R, device=D, query='save=1') as g:
    J=g.js; J(UI, {'person':'ped_m5'} if 'twin' in sys.argv else None); g.run(2500); g.step(4.5); print(J(CARDS)); g.run(1500); g.shot(O+f'ja-{D}-0.png'); g.step(5); print(J(CARDS))
    J("() => { const c=__revereBench.game(); c.jumpTo({x:-1685,z:803,heading:2}); }"); g.step(1); J("() => __revereBench.game().setOnFoot(true)"); g.step(0.5); g.run(2500)
    J("() => { const p=__revereBench.game().player; p.x=-1690; p.z=822; }"); g.step(0.5); print(J(CARDS)); g.step(1.2)
    for _ in range(40):
        g.run(1000)
        if J("() => __revereBench.game().scene.children.some(o => o.type==='Group' && Math.hypot(o.position.x+1689.9,o.position.z-829)<0.3 && o.visible && o.children.length===2)"): break
    for i in range(1,7): g.step(0.45); g.shot(O+f'ja-{D}-{i}.png')
    print(J(CARDS)); g.step(2); print(J(CARDS), J("() => __revereBench.game().profile.me.look")); g.shot(O+f'ja-{D}-7.png')
    J("() => [...document.querySelectorAll('#hud-cards button')].find(b=>/1v1/.test(b.textContent)).click()"); g.step(1); g.run(1500); g.step(3); g.shot(O+f'ja-{D}-8.png'); print(J("() => document.getElementById('hoops-hud').innerText.replace(/\\n+/g,' | ')"))
    J("() => { const p=__revereBench.game().player; p.tell.score(2,5); p.tell.over(false); }"); g.step(1); g.run(1200); print(J(CARDS)); g.shot(O+f'ja-{D}-9.png')
    J("() => { const p=__revereBench.game().player; [...document.querySelectorAll('#hud-cards button')].find(b=>/Run it back/.test(b.textContent)).click() }"); g.step(2)
    J("() => { const p=__revereBench.game().player; p.tell.score(5,2); p.tell.over(true); }"); g.step(1); print(J(CARDS)); print('errors', g.errors)
