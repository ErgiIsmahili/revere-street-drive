"""Makes the guns of the Armory: public/models/guns/*.glb, and src/data/gunFits.json with where hands go on each.

    python3 scripts/models/guns.py <folder with the clones named in CLONES> [pistol smg ...]

The models are by the people in public/models/CREDITS.md. Most come from the copies in rust-harbor-iron-rain, which already have the
magazine and the slide apart. Here each is turned the way the game holds it, loses what nobody sees, is simplified and packed.

A file has the nodes `body`, `slide` (goes back with every shot, or is a bolt that is pulled by hand), `mag` and `pump`, as far as the gun
has them, in the hand's own directions: +Y along the barrel, +X up, +Z to the left, meters, from the middle of the fist around the handle.
Its pictures are taken by scripts/models/gun_pictures.py afterwards.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

from kit import REPO, Car, File, finish

OUT = os.path.join(REPO, 'public/models/guns/')
FITS = os.path.join(REPO, 'src/data/gunFits.json')
# github.com/TY606/rust-harbor-iron-rain and github.com/Maks417/shooter
CLONES = dict(harbor='rust-harbor/public/assets/models/fp/', shooter='Maks417_shooter/UnityProject/Assets/Shooter/Art/Weapons/')
BY = 'CC BY 4.0'
SKETCHFAB = 'https://sketchfab.com/3d-models/'

# All places are read off a side view with the muzzle to the right: [centimeters from its left end, from its top], as the gun is in its file.
GUNS = {
    'pistol': dict(file='harbor:p226', scale=.5, grip=(4.0, -8.0), muzzle=(19.6, -2.0), port=(10.5, -1.3), well=(2.6, -13.6), bolt=(3, -.6), slide=3.4, size=768,
                   credit=dict(source=SKETCHFAB + 'sig-sauer-p226-e3d4f1ab22f342f4a0891743353c114c', author='Alexcanot', license=BY)),
    'heavy': dict(file='harbor:m1911', scale=.5, grip=(4.8, -7.6), muzzle=(21.6, -2.0), port=(11, -1.3), well=(3.6, -13.2), bolt=(4, -.6), slide=3.8, pieces=dict(body={'set1': (0,)}), size=768,
                  credit=dict(source=SKETCHFAB + 'm1911-pistol-80a0b8a6c4314da4a7b3a7cfe6cec1d4', author='e.belous', license=BY)),
    'magnum': dict(file='shooter:elizion-deagle/Resources/WeaponArt/deagle/desert_eagle', scale=.01, back=True, grip=(6.9, -9.0), muzzle=(27.7, -2.4), port=(12.2, -2), well=(6.2, -15.2), bolt=(6, -1), slide=4.2,
                   nodes=dict(slide=('Group001',), mag=('Magazine_low', 'MagazineBase_low', 'BaseInside_low')), drop=('Bullet_low', 'BulletCase_low'), size=1024,
                   credit=dict(source=SKETCHFAB + 'desert-eagle-cabde59f5cf24effaf80536e35d04e95', author='ELIZION', license=BY)),
    'smg': dict(file='harbor:mp5a5', scale=.5, grip=(29.1, -15.9), muzzle=(68, -6.3), port=(38, -5), fore=(54, -10.1), well=(43.6, -17), bolt=(55.4, -3.6), stock=29.1, slide=4,
                credit=dict(source=SKETCHFAB + 'mp5-submachine-gun-a73b61932a0e4eecb5db5c63c158aa24', author='Rotuma', license=BY)),
    'shotgun': dict(file='harbor:shotgun', scale=.5 * .93, grip=(29.6, -7.4), muzzle=(101.4, -1.6), port=(48, -2.5), fore=(62.6, -7.2), well=(47, -6.8), stock=29.6, pump=8,
                    credit=dict(source=SKETCHFAB + 'fps-arms-remington-shotgun-e68ef617fe8a48cca8610d016ffd5881', author='Cransh, the shotgun by tris09', license=BY)),
    'assault': dict(file='harbor:ak47', scale=.5, grip=(27, -13.3), muzzle=(88, -5), port=(42, -3.6), fore=(54, -7.9), well=(45.5, -17), bolt=(47.2, -3.4), stock=27, slide=5, drop=('SpareMagazine', 'OpticRailAdapter'),
                    credit=dict(source='https://opengameart.org/content/ak-47-1', author='taradavies, adapted by AetherRadar', license='CC0, the adaptation MIT')),
    'rifle': dict(file='harbor:m4a1', scale=.5, grip=(28.3, -15.4), muzzle=(84, -7.4), port=(40, -7), fore=(53.4, -10.4), well=(40.6, -18), bolt=(26.6, -5.2), stock=28.3, slide=4,
                  credit=dict(source=SKETCHFAB + 'm4a1-40d8ef818c7549a896371cbb1f64fec6', author='Firewarden', license=BY)),
    'battle': dict(file='harbor:scarl', scale=.5, grip=(31.5, -18.3), muzzle=(88.9, -9.4), port=(44, -8.6), fore=(56.4, -12), well=(45, -21), bolt=(54.7, -6.4), stock=31.5, slide=5, pieces=dict(body={'Set_1': (1,)}), size=768,
                   credit=dict(source=SKETCHFAB + 'fn-scar-l-assault-rifle-ea1823de59684fd596d9f6726382f948', author='Hitansh 3D', license=BY)),
    'silent': dict(file='harbor:vss', scale=.5, grip=(30.3, -18), muzzle=(89.4, -10.5), port=(40, -10), fore=(54.6, -12.9), well=(44, -18.6), bolt=(37, -9), stock=30.3, slide=0,
                   credit=dict(source=SKETCHFAB + 'special-sniper-rifle-vss-vintorez-4d5d8c1b7b79429abfa4816f18330089', author='Arms Museum', license='CC0')),
    'hunter': dict(file='harbor:m24', scale=.5, grip=(25.3, -14.6), muzzle=(109.2, -8.4), port=(40, -9.4), fore=(51, -13.1), well=(41.8, -17), bolt=(32.7, -11.7), stock=25.3, slide=7, pieces=dict(slide={'Gun_Metal': (2, 8)}, mag={'Metal_Stratched': (0,)}),
                   credit=dict(source=SKETCHFAB + 'm24-bounty-hunter-sniper-rifle-d40e74e2259549f5b025807163f1028c', author='Naudaff3D', license=BY)),
    'sniper': dict(file='harbor:awm', scale=.5, grip=(32.4, -18.2), muzzle=(120, -10.4), port=(46, -10), fore=(58, -15.8), well=(48, -20), bolt=(37.6, -13), stock=32.4, slide=7.5,
                   credit=dict(source=SKETCHFAB + 'awm-bacc05ad5c074c9daa3aa7ca02766a6c', author='ErhanMatur', license=BY)),
}
TARGET = 26000


def where(name, nodes):
    """Which node of the game's file a piece goes to."""
    if nodes:
        return next((node for node, names in nodes.items() if any(f'/{n}' in name for n in names)), 'body')
    last = name.split('/')[-1]
    return next((node for word, node in (('Magazine', 'mag'), ('ChargingHandle', 'slide'), ('Pump', 'pump')) if word in last), 'body')


def apart(node, mat, mesh, pieces):
    """A part of a file, without the pieces that move on their own."""
    mine = [(to, ids[mat['name']]) for to, ids in pieces.items() if mat['name'] in ids]
    if not mine: return [(node, mat, mesh)]
    which = mesh.pieces()
    return [(node, mat, mesh.only(~np.isin(which, sum((ids for _, ids in mine), ()))))] * (len(set(which)) > sum(len(ids) for _, ids in mine)) + [(to, mat, mesh.only(np.isin(which, ids))) for to, ids in mine]


def timber(dark, light, seed=1):
    """A picture of oiled wood that can repeat, with its grain along the first direction."""
    rng, w, h = np.random.default_rng(seed), 1024, 512
    x, y = np.meshgrid(np.arange(w) / w, np.arange(h) / h)

    def noise(across, down, many):
        """Soft noise that repeats, about so many spots across and down."""
        out = np.zeros((h, w))
        for _ in range(many):
            i, j = rng.integers(-across, across + 1), rng.integers(1, down + 1)
            out += np.cos(2 * np.pi * (i * x + j * y + rng.random())) / np.sqrt(many)
        return out

    bend = noise(2, 3, 14) * .05
    rings = .5 + .5 * np.sin(2 * np.pi * (y * 9 + bend * 9))
    fine = np.zeros((h, w))
    rows = rng.standard_normal((h, 1)) + .6 * np.roll(rng.standard_normal((h, 1)), 1, 0)
    for k in (1, 2, 5): fine += np.interp((y + bend / k) % 1 * h, np.arange(h), rows[:, 0], period=h) / 3
    pores = np.clip(np.repeat(rng.standard_normal((h, w // 32)), 32, 1) - 1.9, 0, 1)
    t = np.clip(.5 + .3 * (rings - .5) + .13 * fine + .13 * noise(3, 4, 20) - .5 * pores, 0, 1)[..., None]
    a, b = (np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], float) for c in (dark, light))
    return Image.fromarray(np.round(a * (1 - t) + b * t).astype(np.uint8))


def browner(picture):
    """The yellow wood in a picture that also holds other things, as dark as oiled wood is."""
    a = np.asarray(picture).astype(float)
    wood = np.clip((a[..., 0] - a[..., 2] - 26) / 40, 0, 1)[..., None]
    return Image.fromarray(np.round(a * (1 - wood) + a * [.6, .44, .34] * wood).astype(np.uint8))


# What is not taken as it is in the file: metal and wood whose pictures are all but black, wood that shines yellow, sand that does too
STEEL, OLD = dict(color='#42474d', metal=.9), dict(color='#6d737a', metal=.95)
CHANGES = {
    'assault': {'AK47PhosphateSteel': STEEL, 'AK47BluedReceiverSteel': dict(color='#41464d', metal=.9), 'AK47WornBoltSteel': OLD, 'AK47BakeliteMagazine': dict(color='#44190e', metal=0, rough=.5),
                'AK47LaminatedWoodPBR': dict(timber=('#371a0b', '#6d3c1d'), rough=.5)},
    'hunter': {'Body': dict(timber=('#2c1a10', '#573622'), rough=.46), 'Gun_Metal': STEEL, 'Scope': dict(color='#3a3d41', metal=.7), 'Metal_Stratched': OLD, 'Body_2': dict(color='#34373b', metal=.8, rough=.5)},
    'silent': {'gun_atlas': dict(change=browner)},
    'battle': {n: dict(color='#dccdd6') for n in ('Set_1', 'Set_2', 'Set_3')},
    'smg': {'material': dict(light=1.2), 'Maglow': dict(light=1.4)},
    'pistol': {'gun_atlas': dict(light=1.3)},
}


def look(file, mat, size, again, change):
    """What a material of the file is like in the game's."""
    if mat['name'].startswith('glass'): return dict(color='#1c3a52', metal=.6, rough=.05)
    r = mat.get('pbrMetallicRoughness', {})
    # Black that swallows everything looks like a hole, so nothing is darker than a black that has been handled
    color = np.maximum(np.array(r.get('baseColorFactor', [1, 1, 1])[:3], float), .022)
    h = dict(metal=r.get('metallicFactor', 1), rough=r.get('roughnessFactor', 1), color=color, size=size, quality=82, orm_size=size // 2)
    picture = lambda t: file.picture(t['index']).convert('RGB')
    if 'baseColorTexture' in r: h['base'] = picture(r['baseColorTexture'])
    if 'metallicRoughnessTexture' in r: h['orm'] = picture(r['metallicRoughnessTexture'])
    if 'normalTexture' in mat: h['normal'] = picture(mat['normalTexture'])
    if 'timber' in change:
        h = dict(base=timber(*change['timber']), metal=0, size=size, quality=82)
    elif 'color' in change and 'light' not in change and 'metal' in change: h.pop('base', None)
    if 'light' in change: h['base'] = h['base'].point([min(255, round(255 * (i / 255 * change['light'] ** .45 + .012 * change['light']))) for i in range(256)] * 3)
    if 'change' in change: h['base'] = change['change'](h['base'])
    h.update({k: v for k, v in change.items() if k in ('color', 'metal', 'rough')})
    if again: h['repeat'] = again
    return h


def make(name, how, folder):
    kind, _, path = how['file'].partition(':')
    file = File(os.path.join(folder, CLONES[kind], path + '.glb'))
    scale, drop = how['scale'], how.get('drop', ())
    parts = [part for n, mat, m in file.parts() if mat['name'] != 'arms' and not any(d in n for d in drop) for part in apart(where(n, how.get('nodes')), mat, m, how.get('pieces', {}))]
    every = np.vstack([m.V for *_, m in parts]) * scale
    way = 1 if how.get('back') else -1      # the muzzle is toward -Z, as in most files, or toward +Z
    left, top = (every[:, 2] * way).min(), every[:, 1].max()
    gx, gy = how['grip']
    M = np.eye(4)
    M[:3, :3] = np.array([[0, 1, 0], [0, 0, way], [way, 0, 0]], float) * scale
    M[:3, 3] = [-(top + gy / 100), -(left + gx / 100), 0]
    middle = np.median(np.vstack([(m.V @ M[:3, :3].T)[:, 2:] for *_, m in parts]))
    M[2, 3] = -middle

    car = Car(name)
    todo, looks, changes = [], {}, CHANGES.get(name, {})
    for node, mat, m in parts:
        m, what = m.moved(M), mat['name']
        m.C = None
        if 'timber' in changes.get(what, {}): m.T = np.c_[m.V[:, 1] / .5, (m.V[:, 0] + m.V[:, 2]) / .22]
        looks[what] = mat
        todo.append((f'{node} {what}', m, .1 if what.startswith('glass') else 1))
    # Each node on its own: a magazine inside a handle cannot be seen, until it falls out
    whole, done = sum(len(m) for _, m, _ in todo), []
    for node in dict.fromkeys(key.split(' ')[0] for key, *_ in todo):
        mine = [t for t in todo if t[0].startswith(node + ' ')]
        done += finish(mine, round(TARGET * sum(len(m) for _, m, _ in mine) / whole), smooth=[key for key, *_ in mine], depth=.45)

    # A picture that repeats across a part is written with places from 0 to 1 and how often it repeats
    again = {}
    for what in looks:
        T = [m.T for key, m in done if key.split(' ', 1)[1] == what and m.T is not None]
        if not T: continue
        low = np.floor(np.vstack(T).min(0) + 1e-3)
        times = np.maximum(np.ceil(np.vstack(T).max(0) - low - 1e-3), 1)
        for t in T: t[:] = np.clip((t - low) / times, 0, 1)
        if times.max() > 1: again[what] = [float(x) for x in times]
    size = how.get('size', 1024)
    for key, mesh in done:
        node, what = key.split(' ', 1)
        car.node(node)
        if what not in car.textures: car.look(what, **look(file, looks[what], size, again.get(what), changes.get(what, {})))
        car.add(what, mesh, node=node)
    os.makedirs(OUT, exist_ok=True)
    out = f'{OUT}{name}.glb'
    car.write(out, how['credit'])

    k = scale / (.01 if how.get('back') else .5)      # the shotgun is a little smaller than it is in its file
    place = lambda key: None if key not in how else [round((how[key][0] - gx) * k, 1), round((how[key][1] - gy) * k, 1)]
    V = np.vstack([m.V for _, m in done]) * 100
    fit = dict(bytes=os.path.getsize(out), box=[round(float(x), 1) for x in (V[:, 1].min(), V[:, 1].max(), V[:, 0].min(), V[:, 0].max())], muzzle=place('muzzle'), port=place('port'), well=place('well'), bolt=place('bolt') or place('fore'))
    if 'fore' in how: fit.update(fore=place('fore'), stock=round(how['stock'] * k, 1))
    return {**fit, 'slide': how.get('slide', 0), 'pump': how.get('pump', 0)}


def main(folder, *only):
    fits = json.load(open(FITS)) if os.path.exists(FITS) else {}
    for name, how in GUNS.items():
        if not only or name in only: fits[name] = make(name, how, folder)
    text = ',\n'.join(f'  {json.dumps(n)}: {json.dumps(fits[n])}' for n in GUNS if n in fits)
    open(FITS, 'w').write('{\n' + text + '\n}\n')


if __name__ == '__main__':
    main(*sys.argv[1:])
