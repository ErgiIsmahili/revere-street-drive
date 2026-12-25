import sys; sys.path.insert(0,'/home/claude/deps')
from play import game
R='/home/claude/revere-street-drive'; O='/home/claude/deps/shots/'
UI="""name => { const c=__revereBench.game(); c.profile.change({intro:'done', tutorial:'skipped', name}); for (const id of ['hud-topbar','hud-bottom']) document.getElementById(id).classList.remove('hidden'); c.phone.setButtonVisible(true); c.hud.setVisible(true); }"""
with game(R, device='phone', pages=2, build=False) as g:
    a,b=g.pages
    a.js(UI,'Ergi'); b.js(UI,'Dee')
    b.js("() => { const c=__revereBench.game(); c.profile.change({look:{person:'ped_f5',shirt:'#c9a24a'}}); }")
    a.js("() => __revereBench.teleportTo(-1560, 700, 0)") if False else None
    # Dee stands behind Ergi's car on Shawmut Street
    b.js("() => { const c=__revereBench.game(); c.jumpTo({x:108,z:393,heading:1.95}); }")
    g.live(); g.wait(1500)
    for p in (a,b): p.js("() => __revereBench.setDrawing(true)")
    g.wait(45000)
    a.page.screenshot(path=O+'p-a1.png'); b.page.screenshot(path=O+'p-b1.png')
    print('b sees', b.js("() => [...__revereBench.game().room.others.values()].map(o=>[o.card.name,o.card.vehicle.car,o.pose?.kind,o.pose?.x,o.pose?.z,o.silence])"))
    a.js("() => { __revereBench.game().input.drive.forward = true }"); g.wait(6000); a.js("() => { __revereBench.game().input.drive.forward = false }")
    b.page.screenshot(path=O+'p-b2.png')
    a.js("() => { const c=__revereBench.game(); c.car.vx=0;c.car.vz=0; c.setOnFoot(true); }"); g.wait(2500)
    b.js("() => { const c=__revereBench.game(); const o=[...c.room.others.values()][0].pose; c.jumpTo({x:o.x-Math.sin(1.95)*9,z:o.z+Math.cos(1.95)*9,heading:1.95}); }"); g.wait(14000)
    b.js("() => __revereBench.game().phone.open('friends')"); g.wait(2500); b.page.screenshot(path=O+'p-b3.png'); b.js("() => __revereBench.game().phone.close()")
    a.js("() => __revereBench.game().room.send({part:'emote',type:'say',id:'hop-in'})"); g.wait(2500); b.page.screenshot(path=O+'p-b4.png')
    print(a.errors,b.errors)
