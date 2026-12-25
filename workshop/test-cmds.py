import sys; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'; D=sys.argv[1]
UI="""() => { const c=__revereBench.game(); c.profile.change({intro:'done', tutorial:'done', name:'Dee'}); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); }"""
with game(R, device=D, query='save=1') as g:
    J=g.js; p=g.page; J(UI); g.step(1); g.run(1500)
    me=lambda: J("() => { const m=__revereBench.game().profile.me, c=__revereBench.game(); return [m.cash, m.owned.length, m.vehicle.car, c.car.getModelId(), m.rides.count, m.tutorial, Math.round(c.car.x), Math.round(c.car.z)] }")
    ans=lambda: J("() => document.querySelector('.test-answer').textContent")
    tap=(lambda s: p.locator(s).first.click()) if D=='wide' else (lambda s: p.locator(s).first.tap())
    print('hidden at first:', J("() => !document.querySelector('.phone-app[data-app=test]')"))
    p.keyboard.press('/'); print('slash does nothing yet:', J("() => document.getElementById('phone').classList.contains('hidden')"))
    tap('#btn-phone'); tap('.phone-app[data-app=settings]')
    for _ in range(5): tap('#settings h3')
    print('turned on:', J("() => document.querySelector('.phone-title').textContent")); g.shot(O+f'tc-{D}-0.png')
    def run(cmd):
        p.fill('.phone-page[data-app=test] input', cmd); tap('.phone-page[data-app=test] .ph-btn'); g.step(0.5); print(cmd, '->', ans(), me())
    tap('.test-row'); print('filled in:', p.input_value('.phone-page[data-app=test] input')); tap('.phone-page[data-app=test] .ph-btn'); g.step(1.2); print(ans(), me()); g.shot(O+f'tc-{D}-1.png')
    run('/unlock all'); run('/rides 3'); run('/go hill park'); run('/go broadway and revere'); run('/fly')
    J("() => __revereBench.game().profile.change({vehicle:{car:'motorcycle',paint:null}})"); g.run(2500); print(me())
    run('/reset vehicles'); g.run(2500); print('back in', me())
    run('/reset tutorial'); g.shot(O+f'tc-{D}-2.png')
    tap('.phone-close'); g.step(3); print(J("() => document.getElementById('hud-cards').innerText.replace(/\\n+/g,' | ')")); g.shot(O+f'tc-{D}-3.png')
    if D=='wide':
        p.keyboard.press('/'); p.keyboard.type('money 250'); p.keyboard.press('Enter'); g.step(1); print('by keys', ans(), me(), J("() => document.activeElement.tagName"))
        p.keyboard.type('w'); print('does not drive:', J("() => __revereBench.game().input.drive.forward")); p.keyboard.press('Escape'); print('closed:', J("() => document.getElementById('phone').classList.contains('hidden')"))
    else: tap('#btn-phone'); tap('.phone-app[data-app=test]')
    if D=='wide': p.keyboard.press('/')
    p.fill('.phone-page[data-app=test] input','/restore'); 
    with p.expect_navigation(wait_until='commit'): tap('.phone-page[data-app=test] .ph-btn')
    p.wait_for_function("() => window.__revereBench && __revereBench.game", timeout=240000); p.wait_for_timeout(3000)
    print('restored', me(), J("() => [localStorage.getItem('revere_before_test'), !!document.querySelector('.phone-app[data-app=test]')]")); print('errors', g.errors)
