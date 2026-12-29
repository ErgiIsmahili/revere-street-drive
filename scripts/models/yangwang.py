"""The BYD Yangwang U9, built from scratch: there is no model of it that may be used here.

    python3 scripts/models/yangwang.py             # writes public/models/garage/yangwang.glb

Its shape was measured on photos of a real one. yangwang/marks.py says which points were seen where, cameras.py works out
from that where each photo was taken, lines.py finds the car's lines in space, and skin.py spans a smooth skin over them.
parts.py adds the rest. Run cameras.py and then lines.py only after changing what was marked: their results are kept in
cameras.json and lines.json. It needs matplotlib next to what kit.py asks for. Length, height, width and wheelbase are the maker's: 4,966 x 1,295 x 2,029 and 2,900 mm.
"""
import os, sys
sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.join(os.path.dirname(os.path.abspath(__file__)), 'yangwang')]
from parts import *; import wheels as WH, plates, grille
from kit import Car,finish,GARAGE
TRACK=.842; AX=.364
# the plate on the tail, and one on the nose
def build(path):
    car=Car('yangwang'); parts=[]; tex={}
    for look,m in everything():
        if look.startswith('tx_'): tex.setdefault(look,[]).append(m)
        else: parts.append((look,m,1. if look in('paint','glass') else 1.4))
    lines=[(-2.42,.50),(-2.20,.74),(-1.87,.86),(-1.87,.60),(-1.03,.60),(-1.03,.90),(1.03,.90),(1.03,.60),(1.84,.60),(1.84,.58)]
    parts.append(('matte',grid([[(-h,.137,z),(h,.137,z)] for z,h in lines],color=linear('#0c0d0e')),2))
    for look,m in finish(parts,125000): car.add(look,m)
    car.look('tx_grille',**grille.look(70))
    for m in tex['tx_grille']: m.N=np.where(m.N[:,2:]>0,-m.N,m.N); car.add('tx_grille',grille.lay(m.right_side_out(),1.2,.05))
    car.look('tx_plate',base=plates.picture('8U9 203'),rough=.4)
    car.add('tx_plate',plates.plate(1).moved(place(0,.682,2.318)@turn('x',-6)))
    base,bumps=WH.tread_pictures(); car.look('tx_tire',base=base,normal=bumps,rough=.85,size=256,repeat=(26,1))
    w=wheel()
    w['gloss']=w.pop('alloy')
    for name,x,z in (('fl',-TRACK,-1.45),('fr',TRACK,-1.45),('rl',-TRACK,1.45),('rr',TRACK,1.45)):
        car.wheel(f'wheel_{name}',(x,AX,z),**w); car.node(f'caliper_{name}',(x,AX,z)); c=caliper(z<0); c=c if x>0 else c.moved(MIRROR); car.add('gloss',c.colored('#b3121a').at(x,AX,z),node=f'caliper_{name}')
    for n in car.nodes.values():
        for ms in n['parts'].values():
            for m in ms: bad=np.linalg.norm(m.N,axis=1)<.5; m.N[bad]=[0,1,0]
    car.write(path,dict(author='revere-street-drive',license='made for this game'))
if __name__=='__main__': build(sys.argv[1] if len(sys.argv)>1 else GARAGE+'yangwang.glb')
