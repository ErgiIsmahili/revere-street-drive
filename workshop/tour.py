import sys, os; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'
dev=sys.argv[1]
UI="""name => { const c=__revereBench.game(); c.profile.change({intro:'done', tutorial:'skipped', name}); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); }"""
with game(R, device=dev, build=False) as g:
    J=g.js; J(UI,'Dee'); J("() => __revereBench.game().profile.earn(6200,'ride')")
    g.run(3000)
    shots=[]
    def shot(n, wait=0):
        if wait: g.run(wait)
        g.shot(O+f'v-{dev}-{n}.png'); shots.append(n)
    J("() => document.getElementById('btn-settings').click()"); shot('garage', 9000)
    J("() => { const r=[...document.querySelectorAll('button')].filter(b=>b.offsetParent && /next|›|right/i.test((b.getAttribute('aria-label')||'')+b.textContent)); console.log(r.length); (document.querySelector('.garage [aria-label*=Next], .garage-next') || r[0])?.click() }"); shot('garage2', 7000)
    J("() => { window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape'})); window.dispatchEvent(new KeyboardEvent('keyup',{code:'Escape',key:'Escape'})) }")
    for app in ['friends','me','settings','rides']:
        J("a => __revereBench.game().phone.open(a)", app); shot('app-'+app)
    J("() => __revereBench.game().phone.close()")
    J("() => { const c=__revereBench.game(); __revereBench.enterOnFootAt(-1693.5, 826); }"); g.step(1); shot('court', 8000)
    J("() => { const c=__revereBench.game(); c.sports.basketball.startMatch({id:'t1',sport:'basketball',court:c.world.basketballCourts.indexOf(c.player.activeCourt),side:0,target:3,opponent:{id:null,name:'Bot',look:{person:'hooper'}}}, null, {score(){},over(w){window.WON=w}}) }")
    g.step(2); shot('hoops-start'); g.step(6); shot('hoops-play', 4000)
    J("() => __revereBench.game().sports.basketball.endMatch()")
    J("() => __revereBench.enterOnFootAt(-1674.3, 825)"); g.step(1.5); shot('tennis', 3000)
    J("() => { const c=__revereBench.game(); c.sports.tennis.startMatch({id:'t2',sport:'tennis',court:c.world.tennisCourts.indexOf(c.tennis.activeCourt),side:0,target:3,opponent:{id:null,name:'Bot',look:{person:'hooper'}}}, null, {score(){},over(w){window.WON2=w}}) }")
    g.step(3); shot('tennis-start'); g.step(8); shot('tennis-play', 3000)
    print('errors', g.errors); open(O+f'v-{dev}.txt','w').write(' '.join(shots))
