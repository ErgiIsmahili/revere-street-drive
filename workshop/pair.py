import sys; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'
UI="""name => { const c=__revereBench.game(); c.profile.change({intro:'done', tutorial:'skipped', name, rides:{count:5,earned:900}}); c.profile.earn(3000,'ride'); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); }"""
C="() => document.getElementById('hud-cards').innerText.replace(/\\n+/g,' | ')+' # $'+__revereBench.game().profile.me.cash"
BTN="re => [...document.querySelectorAll('#hud-cards button, .phone-page button')].find(b=>new RegExp(re).test(b.textContent) && b.offsetParent)?.click()"
def both(tag):
    for n,p in (('Ergi',a),('Dee',b)): print(f'  {tag} {n}:', p.js(C)[:230])
with game(R, device='phone', pages=2) as g:
    a,b=g.pages; a.js(UI,'Ergi'); b.js(UI,'Dee'); b.js("() => __revereBench.game().profile.change({look:{person:'ped_f5',shirt:'#c9a24a'}})")
    g.live(); g.wait(1500)
    # friends on the street, riding along
    b.js("() => { const c=__revereBench.game(); c.jumpTo({x:100,z:396,heading:1.95}); }"); g.wait(2500)
    b.js("() => { const c=__revereBench.game(); c.setOnFoot(true); const o=[...c.room.others.values()][0].pose; c.player.placeAt(o.x+2,c.player.y,o.z+2,0) }"); g.wait(2500); print('offer', b.js("() => document.querySelector('.ride-offer')?.innerText"))
    b.js("() => document.querySelector('.ride-offer')?.click()"); g.wait(2500); print('aboard', b.js("() => JSON.stringify(__revereBench.game().others.along.aboard)"), a.js("() => [...__revereBench.game().others.along.passengers.values()]"))
    a.js("() => { __revereBench.game().input.drive.forward = true }"); g.wait(3500); a.js("() => { __revereBench.game().input.drive.forward = false }"); g.wait(1000)
    g.live(False); b.run(2500); b.shot(O+'two-ride.png'); a.run(2500); a.shot(O+'two-ride-a.png'); g.live()
    b.js("() => __revereBench.game().others.along.getOut()"); g.wait(1500)
    # a game at Hill Park with a bet
    for p in (a,b): p.js("() => __revereBench.enterOnFootAt(-1682.7,830.2)"); g.wait(900)
    for i in range(12):
        g.wait(700)
        if 'VS' in a.js(C) and 'VS' in b.js(C): break
    both('card'); a.js(BTN,r'^\$250$'); g.wait(1500); both('bet'); g.live(False); a.run(1500); a.shot(O+'two-card.png'); g.live()
    a.js(BTN,'^Ready'); g.wait(900); b.js(BTN,'^Ready'); g.wait(1500); both('ready')
    for i in range(20):
        g.wait(500)
        if a.js("() => !!__revereBench.game().player.match") and b.js("() => !!__revereBench.game().player.match"): break
    print('playing', [p.js("() => JSON.stringify(__revereBench.game().player.match)") for p in (a,b)])
    g.wait(4000); g.live(False); a.run(2000); a.shot(O+'two-play-a.png'); b.run(2000); b.shot(O+'two-play-b.png'); g.live(); g.wait(1500)
    sa=a.js("() => __revereBench.game().player.match.side")
    # Ergi scores one by one until 11
    for n in range(1,12):
        a.js("n => __revereBench.game().player.tell.score(n,0)", n); b.js("n => __revereBench.game().player.tell.score(0,n)", n); g.wait(150)
    a.js("() => __revereBench.game().player.tell.over(true)"); b.js("() => __revereBench.game().player.tell.over(false)"); g.wait(5500); both('over')
    g.live(False); b.run(1500); b.shot(O+'two-over-b.png'); a.run(1500); a.shot(O+'two-over-a.png')
    print(a.errors,b.errors)
