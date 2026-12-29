"""The cars of the traffic and of the parking spots: many kinds, each light enough to be drawn a hundred times.

python3 -I scripts/models/street_cars.py <folder with the downloaded models> [id ...]

Where each model comes from is noted next to it below, and in public/models/CREDITS.md. Their sizes, and where their wheels and lamps are, go into src/data/streetCars.json. Every file holds the same car
two or three times: `close` for the few next to the player, `mid` for the rest of the street, and, for one car of each
body shape, `far`. A whole car is one mesh. What a triangle is made of is noted at its corners: COLOR_0 is its color
(white where it is painted, for the game to tint), and _LOOK says how metallic and how rough it is, whether it is paint,
and whether it belongs to a front or a rear wheel.
"""
import gzip, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

OUT = os.environ.get('CARS_OUT') or os.path.join(REPO, 'public/models/cars/')
CLOSE, MID, FAR = 13500, 4600, 900       # triangles, wheels included
BLACK, PLASTIC, CHROME, ALLOY, RED, AMBER, LAMP = '#08090a', '#17181a', '#c9cdd2', '#a9adb3', '#7e0a0c', '#b4560c', '#c4cbd2'

#        metal, rough
FEEL = dict(paint=(.2, .34), glass=(0, .05), gloss=(.05, .14), satin=(.1, .45), matte=(0, .8), chrome=(1, .12), alloy=(.9, .3), tail=(.05, .12),
            amber=(.05, .12), head=(.75, .14), white=(.1, .3), plate=(0, .5), tire=(0, .9), dark=(0, 1))
TINT = dict(paint='#ffffff', glass='#0b0f13', gloss=BLACK, satin='#1b1c1e', matte=PLASTIC, chrome=CHROME, alloy=ALLOY, tail=RED, amber=AMBER, head=LAMP, white='#c9ccce',
            plate='#dfe2e2', tire='#121315', dark='#060708')
SMOOTH = 'paint', 'glass', 'gloss'       # their own normals matter, because they reflect


# ---------------------------------------------------------------- reading

def gltf(path):
    return [(f'{path_}|{m["name"]}', mesh, m, file) for file in [File(path)] for path_, m, mesh in file.parts()]


def blend(path, name):
    """One of the cars in a .blend file: what is called `name...`, and the four wheels nearest to it."""
    from blend import Blend
    B, out, wheels = Blend(path), [], []
    for _, at, _ in B.of('OB'):
        if B.get('Object', at, 'type') != 1: continue
        title = B.get('Object', at, 'id.name')[2:]
        if not title.startswith((name, 'wheel')): continue
        V, C_, O, M, _, mats = B.mesh(B.data(B.get('Object', at, 'data'))[2])
        n = np.diff(O)
        first = np.repeat(O[:-1], n - 2)
        k = np.concatenate([np.arange(1, c - 1) for c in n]) if len(n) else np.zeros(0, int)
        I = np.stack([C_[first], C_[first + k], C_[first + k + 1]], 1)
        m = Mesh(V, I, np.zeros_like(V) + [0, 0, 1.0]).moved(np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1.0]]) @ B.obmat(at))
        part = np.repeat(M, n - 2)
        for i, mat in enumerate(mats):
            piece = m.only(part == i)
            if len(piece): (wheels if title.startswith('wheel') else out).append((f'{title}|{re.sub(r"[.]\d+$", "", mat or "")}', piece.shade(38), None, None))
    lo, hi = np.min([p[1].box[0] for p in out], 0), np.max([p[1].box[1] for p in out], 0)
    inside = lambda m: ((sum(m.box) / 2 > lo - .1) & (sum(m.box) / 2 < hi + .1))[[0, 2]].all()
    return out + [w for w in wheels if inside(w[1])]


def packed(folder, name):
    """A car as juliannunezbarrero/bogotown keeps them: dist/autos/<name>.bin, sorted into five pieces."""
    how, raw = json.load(open(os.path.join(folder, 'indice.json')))[name], gzip.open(os.path.join(folder, name + '.bin')).read()
    row = np.dtype([('p', '<i2', 3), ('n', 'i1', 3), ('x', 'i1'), ('c', 'u1', 3), ('u', 'u1'), ('v', 'u1'), ('y', 'u1')])
    out = []
    for piece, (at, corners, count) in how['cerca'].items():
        r, I = np.frombuffer(raw, row, corners, at), np.frombuffer(raw, '<u2', count, at + corners * row.itemsize).reshape(-1, 3)
        whole = Mesh(r['p'] / how['escala'], I, unit(r['n'].astype(float)))
        shade = r['c'][I[:, 0]].astype(int)
        for color in np.unique(shade, axis=0):
            out.append((f'{piece}|{"".join(f"{c:02x}" for c in color)}', whole.only((shade == color).all(1)), None, None))
    return out


# ---------------------------------------------------------------- the cars

def odyssey_lamps(mesh, material, file):
    """Its picture is too small to go by, so by place: red behind, but for the number plate."""
    c = mesh.middles() / np.abs(mesh.V).max()
    behind, middle = c[:, 2] < 0, np.abs(c[:, 0]) < .16
    yield from by_light(mesh.only(~behind), material, file, (('gloss', .12), ('head', 1)))
    yield 'tail', mesh.only(behind & ~middle)
    yield 'white', mesh.only(behind & middle)


def by_light(mesh, material, file, steps):
    """A part whose colors are in a picture, taken apart by how bright they are. What is red is a tail light."""
    p = material['pbrMetallicRoughness']
    picture = np.asarray(file.picture(p['baseColorTexture']['index']).convert('RGB')) / 255
    color = mesh.colors_in(picture)
    light, before = color.max(1), 0
    red = (color[:, 0] > .15) & (color[:, 0] > 2.2 * color[:, 1:].max(1))
    if red.any(): yield 'tail', mesh.only(red)
    mesh, light = mesh.only(~red), light[~red]
    for look, most in steps:
        part = mesh.only((light >= before) & (light < most + (most == 1)))
        if len(part): yield look, part
        before = most


# How a part is known (by its name and its material, `name|material`) -> what it is made of. The first that fits counts,
# and None leaves it out: what is inside, what lies over a lamp, and tires, which are made anew. `rim:` is part of a wheel.
BLENDER = [('mirror_', 'chrome'), ('lights[|]glass', None), ('[|]glass', 'glass'), ('varnish', 'paint'), ('[|]brakelights', 'tail'), ('back_blinkers|blinker_lamps', 'amber'), ('front_lamps', 'head'), ('rearlights_white', 'white'), ('rubber', None),
           ('^wheel.*brakes|driving_wheel|steering', None), ('^wheel.*(dark|black)', 'rim:gloss'), ('^wheel', 'rim:alloy'), ('chrome', 'chrome'), ('[|]metal', 'alloy'), ('interior|panel|leather', None), ('', 'matte')]
BOGOTOWN = [('^rin[|]1', None), ('^rin[|][23]', 'rim:gloss'), ('^rin', 'rim:alloy'), ('^chapa', 'paint'), ('^luna[|]6', 'chrome'), ('^luna', 'glass'), ('^faro[|][8b]', 'tail'), ('^faro[|]f0a', 'amber'), ('^faro', 'head'),
            ('^moldura[|](12|3a10)', 'gloss'), ('^moldura[|][c-f]', 'chrome'), ('^moldura[|][5-9]', 'alloy'), ('', 'matte')]
OWN = [('tx_|[|]lens|_int$', None), ('/wheel_.*[|](metal|chrome|alloy)', 'rim:alloy'), ('/wheel_', None), ('[|]metal', None), ('[|]paint', 'paint'), ('[|]glass', 'glass'), ('[|]tail', 'tail'), ('[|]head', 'head'),
          ('[|]chrome', 'chrome'), ('[|]gloss', 'gloss'), ('[|]satin', 'satin'), ('[|]alloy', 'alloy'), ('', 'matte')]

CARS = dict(
    # "Toyota Corolla" by Armored Wave (Sketchfab), CC BY 4.0
    sedan_corolla=dict(read=lambda at: gltf(at('Schule/Physik/Edulo Mechanik/Stroboskop/assets/Toyota-Corolla.glb')), length=4.62, plates=(.46, .79), far=True, kinds=[
        ('interior|furniture|steering', None), ('Wheel..[|]main_paint', 'rim:alloy'), ('_Wheel', None), ('main_paint.001', 'paint'), ('frontlights_main_paint', 'head'), ('main_paint$', 'chrome'), ('Material.005', 'tail'), ('Material.014', 'amber'), ('Material.003', 'white'), ('miror', 'chrome'),
        ('Material.004', 'glass'), ('klosz|Cube', None), ('plastic1', 'gloss'), ('invisible', 'matte'), ('', None)]),
    # "toyota camry v80" by s122 (Sketchfab), CC BY 4.0, as it is in the garage
    sedan_camry=dict(read=lambda at: gltf(os.path.join(GARAGE, 'camry.glb')), length=4.88, plates=(.45, .82), kinds=[('body.*[|]gloss', 'glass')] + OWN),
    # "Tesla Model 3" by wintrez (Sketchfab), CC BY 4.0
    sedan_model3=dict(read=lambda at: gltf(at('osds/data/art/traffic/model3-3a602469/scene.gltf')), length=4.69, turn=180, plates=(.43, .75), kinds=[
        ('carpaint', 'paint'), ('BlackWash', 'gloss'), ('glass', 'glass'), ('Orange', 'amber'), ('Mirror', 'chrome'), ('Silver', 'gloss'), ('innerLights$', 'head'), ('innerLightM', 'chrome'), ('RedLight', 'tail'), ('Tire_Rims', 'rim:alloy'), ('', None)]),
    # Lincoln MKZ and Toyota Prius by the CARLA team, CC BY 4.0
    sedan_lincoln=dict(read=lambda at: gltf(at('swim-engine/src/assets/carla-lincoln-reviewed.glb')), length=4.93, turn=90, plates=(.49, .55), rim='sedan_camry', kinds=[
        ('Wheels', 'rim:alloy'), ('Paint', 'paint'), ('Glass', 'glass'), ('HeadlightLens|LicensePlate', None), ('HeadLamps', 'head'), ('TailLamps', 'tail'), ('Details', (('gloss', .1), ('satin', .35), ('chrome', 1))), ('', 'matte')]),
    hatchback_prius=dict(read=lambda at: gltf(at('swim-engine/src/assets/carla-prius-reviewed.glb')), length=4.54, turn=90, plates=(.47, .85), rim='sedan_corolla', kinds=[
        ('CoverWheel', 'rim:alloy'), ('Rubber|Skyblue|HeadlightLens|LicensePL', None), ('Paint', 'paint'), ('Glass', 'glass'), ('HeadLamps', 'head'), ('RedLamp', 'tail'), ('OrangeMetal', None), ('AluminiumBlack', 'gloss'), ('lumin', 'chrome'), ('', 'gloss')]),
    # "Mini Countryman", "Hyundai Tucson", "Audi Q7" and "Fiat Ducato" by razor24 (Sketchfab), CC BY 4.0, in OpenX Assets by Dogan Ulus, MPL 2.0
    hatchback_mini=dict(read=lambda at: blend(at('bogazici.blend'), 'countryman'), length=4.3, turn=180, plates=(.38, .92), kinds=BLENDER),
    suv_tucson=dict(read=lambda at: blend(at('bogazici.blend'), 'tucson'), length=4.48, turn=180, plates=(.52, .86), kinds=BLENDER),
    suv_q7=dict(read=lambda at: blend(at('bogazici.blend'), 'q7'), length=5.05, turn=180, plates=(.5, .85), kinds=BLENDER),
    van_promaster=dict(read=lambda at: blend(at('bogazici.blend'), 'ducato'), length=5.1, turn=180, plates=(.5, .95), far=True, kinds=BLENDER),
    # "2025 Honda CR-V" by Palma123 (Sketchfab), CC BY 4.0
    suv_crv=dict(read=lambda at: gltf(at('osds/data/art/traffic/crv25-91c66738/scene.gltf')), length=4.69, turn=180, plates=(.51, 1.03), far=True, kinds=[
        ('paintBlue|blue.001', 'paint'), ('winshield', 'glass'), ('GlassClear', None), ('redLamp', 'tail'), ('chromeLamp', 'head'), ('blackRim|chromeRim', 'rim:alloy'), ('Tyre|license', None), ('chromeGrille', 'chrome'), ('blackBlinn|black100', 'gloss'), ('_paint|material$|Material.00[45]', None), ('', 'matte')]),
    # BMW X5 by BMW Car IT, CC BY 4.0, as it is in the garage
    suv_x5=dict(read=lambda at: gltf(os.path.join(GARAGE, 'x5.glb')), length=4.92, plates=(.5, .95), whole=True, apart=True, kinds=OWN),
    # "Honda Odyssey" by MattDoesBlender (Sketchfab), CC BY 4.0
    minivan_odyssey=dict(read=lambda at: gltf(at('osds/data/art/traffic/odyssey-175ce6fb/scene.gltf')), length=5.1, turn=180, plates=(.5, .98), rim='suv_crv', glass=.55, kinds=[
        ('ban_', 'rim:alloy'), ('glassLamp|DoorVisor|exhaust', None), ('[|]Body', 'paint'), ('kaca', 'glass'), ('lamp_', odyssey_lamps), ('chrome', 'chrome'), ('Black80|blackGloss|black.001', 'gloss'), ('', 'matte')]),
    # Tesla Model Y by 763468712 and Ford Ranger by Asadawut.Kaewma (Sketchfab), CC BY 4.0, as made lighter for Bogotown by Julian Nunez, MIT
    suv_modely=dict(read=lambda at: packed(at('bogotown/dist/autos'), 'modely'), length=4.75, plates=(.45, .95), kinds=BOGOTOWN),
    pickup_ranger=dict(read=lambda at: packed(at('bogotown/dist/autos'), 'ranger'), length=5.37, plates=(.55, .65), far=True, kinds=BOGOTOWN),
)


def sort(id, at):
    """The parts of a car in its real size, nose toward -Z: (what it is made of, mesh), and the parts of its wheels."""
    how = CARS[id]
    parts = []
    for name, mesh, material, file in how['read'](at):
        look = next((look for find, look in how['kinds'] if re.search(find, name)), None)
        for l, m in by_light(mesh, material, file, look) if isinstance(look, tuple) else look(mesh, material, file) if callable(look) else [(look, mesh)]: parts.append((l, m.moved(turn('y', how.get('turn', 0))), name))
    parts = [p for p in parts if len(p[1])]
    shown = [m for look, m, _ in parts if look]
    lo, hi = np.min([m.box[0] for m in shown], 0), np.max([m.box[1] for m in shown], 0)
    low = min(m.box[0][1] for _, m, _ in parts)        # tires too
    k = how['length'] / (hi[2] - lo[2])
    M = place(scale=k) @ place(-(lo[0] + hi[0]) / 2, -low, -(lo[2] + hi[2]) / 2)
    return [(look, m.moved(M), name) for look, m, name in parts]


# ---------------------------------------------------------------- wheels

def tire(radius, rim, width, segments, rings):
    """A tire around the X axis, its outer side toward -X and closed on the other, where one can see it under a car."""
    h, bulge = width / 2, .012
    line = [(-h + .02, rim - .004), (-h, rim + .012), (-h - bulge, (rim + radius) / 2), (-h + .012, radius - .014), (-h + .035, radius), (h - .035, radius), (h, radius - .03), (h, .001)]
    if not rings: line = [(-h, rim), (-h + .01, radius), (h, radius), (h, .001)]
    elif rings < 7: line = [line[0], line[2], line[3], line[5], line[7]]
    m = lathe(line[::-1], segments, crease=50)
    if (m.flat() * (m.middles() * [0, 1, 1])).sum() < 0: m.I = m.I[:, ::-1]
    return m.shade(50).colored(TINT['tire'])


def wheel(parts):
    """Where the wheels are, and the rim of one of them, for the left side with its middle at the origin."""
    rims = [(look[4:], m) for look, m, _ in parts if look and look.startswith('rim:')]
    every = join([Mesh(m.V, m.I, m.N) for _, m in rims])
    mid = every.middles()
    left = mid[:, 0] < 0
    front, rear = [[(a.min() + a.max()) / 2 for a in (every.corners()[left & side][..., 1], every.corners()[left & side][..., 2])] for side in (mid[:, 2] < 0, mid[:, 2] > 0)]
    got = []
    for look, m in rims:
        c = m.middles()
        got.append((look, m.only((c[:, 0] < 0) & (c[:, 2] < 0)).at(y=-front[0], z=-front[1])))
    return front, rear, [g for g in got if len(g[1])]


RIMS = {}


def rim(id, at):
    """The rim of a car, 1 m in radius."""
    if id not in RIMS:
        front, _, got = wheel(sort(id, at))
        r = max(np.hypot(m.V[:, 1], m.V[:, 2]).max() for _, m in got)
        RIMS[id] = [(look, m.moved(place(scale=1 / r))) for look, m in got]
    return RIMS[id]


def outer(meshes, clear=(), low=-.12, views=200, size=1300, facing=None):
    """What can be seen of each mesh from outside, with each triangle turned to the side it is seen from."""
    V = np.vstack([m.V for m in meshes]).astype(np.float32)
    at = np.cumsum([0] + [len(m.V) for m in meshes])
    I = np.vstack([m.I + o for m, o in zip(meshes, at)]).astype(np.uint32)
    see = np.zeros(len(I), np.uint8)
    lo, hi = V.min(0), V.max(0)
    flat = np.vstack([unit(m.flat()) for m in meshes])
    total, side = np.zeros(len(I)), np.zeros(len(I))
    for d in sides(views, low):
        if facing is not None and d @ facing < .15: continue
        count = np.zeros(len(I), np.uint32)
        FAST.look(ptr(V), ptr(I), ptr(see), len(I), ptr(view(d, (lo + hi) / 2, np.linalg.norm(hi - lo) / 2 * 1.02, size)), size, ptr(count))
        total += count
        side += count * np.sign(flat @ d)
    cuts, out = np.cumsum([0] + [len(m.I) for m in meshes]), []
    for m, a, b in zip(meshes, cuts, cuts[1:]):
        m = m.copy()
        wrong = side[a:b] < 0
        m.I[wrong] = m.I[wrong][:, ::-1]
        # Each corner's normal has to be on the same side as its triangles
        m = m.only(spread(m, total[a:b] >= 2, reach=.015, rounds=1))
        out.append(m)
    return out


def upright(m):
    """Gives corners whose normal points into the car, or nowhere, the normal of their triangles."""
    if not len(m): return m
    m = Mesh(m.V[m.I].reshape(-1, 3), np.arange(len(m.I) * 3).reshape(-1, 3), m.N[m.I].reshape(-1, 3))
    f = np.repeat(unit(m.flat()), 3, 0)
    with_ = (m.N * f).sum(1)
    with_ = np.where(np.isfinite(with_), with_, 0)
    m.N = np.where((with_ > .5)[:, None], m.N, np.where((with_ < -.5)[:, None], -m.N, f))
    return m.welded(2e-5)


def windows(m, share):
    """Glass without what covers the lamps: what is not up where the windows are."""
    piece = np.unique(m.pieces(), return_inverse=True)[1]
    top = m.box[1][1]
    high = np.array([m.corners()[piece == k][..., 1].mean() for k in range(piece.max() + 1)])
    return m.only(high[piece] > top * share)


def bar(lo, hi):
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    return block(hi - lo, (lo + hi) / 2)


def core(box, front, rear, radius, face):
    """What stops one from looking through a car: dark boxes between the wheels and under the floor. `face` is how far out
    the wheels are."""
    lo, hi = box
    r, inner, wide = radius * 1.1, face - .3, face - .13
    return join([bar((-inner, .26, lo[2] + .7), (inner, .66, hi[2] - .7)), bar((-wide, .28, front + r), (wide, .66, rear - r))]).shade(10)


# Letters and digits as strokes of a grid, from the lower left (-1, -1) to the upper right (1, 1)
SIGNS = {'1': [(0, -1, 0, 1)], '4': [(-1, 0, -1, 1), (-1, 0, 1, 0), (1, -1, 1, 1)], '7': [(-1, 1, 1, 1), (1, -1, 1, 1)], '3': [(-1, 1, 1, 1), (-1, 0, 1, 0), (-1, -1, 1, -1), (1, -1, 1, 1)],
         '6': [(-1, 1, 1, 1), (-1, -1, -1, 1), (-1, 0, 1, 0), (-1, -1, 1, -1), (1, -1, 1, 0)], '9': [(-1, 1, 1, 1), (-1, 0, -1, 1), (-1, 0, 1, 0), (1, -1, 1, 1)], 'L': [(-1, -1, -1, 1), (-1, -1, 1, -1)],
         'F': [(-1, -1, -1, 1), (-1, 1, 1, 1), (-1, 0, .5, 0)], 'H': [(-1, -1, -1, 1), (1, -1, 1, 1), (-1, 0, 1, 0)], 'E': [(-1, -1, -1, 1), (-1, 1, 1, 1), (-1, 0, .5, 0), (-1, -1, 1, -1)], 'T': [(0, -1, 0, 1), (-1, 1, 1, 1)]}
PLATES = '3FH719', '9LE436', '6TH174', '1EF943', '4HL367', '7TE614'


def plate(body, height, facing, close):
    """A Massachusetts number plate, as far as one can make it out: white, with red letters."""
    w, h = .305, .152
    z = body.depth(np.array([-.13, 0, .13] * 3), np.repeat([height - .06, height, height + .06], 3), facing)
    z = np.nanmax(z * facing) * facing + .006 * facing if np.isfinite(z).any() else None
    if z is None: return []
    def card(x0, x1, y0, y1, out):
        P = np.array([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], float) * [facing, 1, 1] + [0, height, z + out * facing]
        return Mesh(P, [[0, 1, 2], [0, 2, 3]], [[0, 0, facing]] * 4)
    # Cut up, so that a crash bends it along with its letters
    across, up = (6, 3) if close else (1, 1)
    at = lambda i, n, size: size * (i / n - .5)
    out = [('plate', join([card(at(i, across, w), at(i + 1, across, w), at(k, up, h), at(k + 1, up, h), 0) for i in range(across) for k in range(up)]))]
    if close:
        strokes = [card(-.07, .07, .045, .057, .004)]
        for x, sign in zip((-.112, -.074, -.036, .036, .074, .112), PLATES[int(height * 100) % len(PLATES)]):
            for (x0, y0, x1, y1) in SIGNS[sign]: strokes.append(card(x + x0 * .013 - .003, x + x1 * .013 + .003, -.018 + y0 * .026 - .003, -.018 + y1 * .026 + .003, .004))
        out.append(('ink', join(strokes)))
    else: out.append(('smudge', join([card(-.125, -.022, -.045, .01, .002), card(.022, .125, -.045, .01, .002)])))
    return out


FEEL['ink'], TINT['ink'] = (0, .5), '#8a2026'
FEEL['smudge'], TINT['smudge'] = (0, .5), '#b98f90'      # what is left of the letters from further away


ROUGH = dict(matte=2, dark=4, tire=2.5, satin=1.6, chrome=.8, head=.9, tail=.9, glass=1, paint=1, gloss=1.5, alloy=.8)


def lighter(parts, target, least=.0003, most=.02, small=0):
    """The parts of a car with at most `target` triangles, or as few as an error of `most` meters gives. Pieces that are
    `small` go."""
    if small:
        kept = []
        for look, m in parts:
            piece = np.unique(m.pieces(), return_inverse=True)[1]
            size = np.array([np.linalg.norm(np.ptp(m.corners()[piece == k].reshape(-1, 3), axis=0)) for k in range(piece.max() + 1)])
            m = m.only(size[piece] > (small if look not in ('head', 'tail') else small * .4))
            if len(m): kept.append((look, m))
        parts = kept
    todo = [(look, m.welded()) for look, m in parts]
    if sum(len(m) for _, m in todo) <= target: return todo
    at_ = lambda e: [(look, m.simpler(0, e * ROUGH.get(look, 1), .006) if look in SMOOTH and e < .02 else m.plainer(0, e * ROUGH.get(look, 1))) for look, m in todo]
    lo, hi = np.log(least), np.log(most)
    done = at_(most)
    if sum(len(m) for _, m in done) <= target:
        for _ in range(7):
            mid = (lo + hi) / 2
            got = at_(np.exp(mid))
            if sum(len(m) for _, m in got) > target: lo = mid
            else: hi, done = mid, got
    print(f'  off by about {np.exp(hi) * 1000:.1f} mm, {sum(len(m) for _, m in done)} triangles')
    return [(look, m) for look, m in done if len(m)]


def whole(parts, target, snap, most, normals=.012, crease=40, small=0):
    """Like `lighter`, but the car is simplified in one piece, so that no gaps open between its parts. What is closer than
    `snap` meters grows together first, seams too."""
    looks = [look for look, _ in parts]
    code = np.array([[i % 3, i // 3 % 3, i // 9] for i in range(len(parts))], float) * 2
    m = join([Mesh(m.V, m.I, m.N, code[i]) for i, (_, m) in enumerate(parts)])
    V = m.V
    for shift in (0, .5):
        to = np.unique(np.floor(V / snap + shift).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)
        sums = np.zeros((to.max() + 1, 3))
        np.add.at(sums, to, V)
        V = (sums / np.bincount(to)[:, None])[to]
    m.V = V
    if not normals: m.N = np.tile([0, 0, 1.0], (len(m.V), 1))
    m = m.welded()
    if small:
        piece = np.unique(m.pieces(), return_inverse=True)[1]
        size = np.array([np.linalg.norm(np.ptp(m.corners()[piece == k].reshape(-1, 3), axis=0)) for k in range(piece.max() + 1)])
        m = m.only(size[piece] > small)
    weight = normals or .012
    m = m._simpler(np.hstack([m.N * normals, m.C * weight * 2]), target, most, weight)
    which = np.linalg.norm(m.C[:, None] - code[None], axis=2).argmin(1)[m.I]
    which = np.where(which[:, 1] == which[:, 2], which[:, 1], which[:, 0])
    out = []
    for i, look in enumerate(looks):
        part = m.only(which == i)
        part.C = None
        if len(part): out.append((look, part if normals and look in SMOOTH else part.shade(crease)))
    return out


def arches(parts, axles, radius):
    """Whatever a wheel arch was made of, on the side toward the wheel it is black."""
    out, dark = [], []
    for look, m in parts:
        c, n = m.middles(), unit(m.flat())
        inside = np.zeros(len(m), bool)
        for z in axles:
            to = np.stack([radius - c[:, 1], z - c[:, 2]], 1)
            far = np.linalg.norm(to, axis=1)
            inside |= (far < radius * 1.45) & ((to / np.maximum(far, 1e-9)[:, None] * n[:, 1:]).sum(1) > .4)
        out.append((look, m.only(~inside)))
        if inside.any(): dark.append(m.only(inside))
    return [p for p in out if len(p[1])] + ([('tire', join(dark))] if dark else [])


def build(id, at):
    how = CARS[id]
    parts = sort(id, at)
    front, rear, own = wheel(parts)
    radius = front[0]
    size = max(np.hypot(m.V[:, 1], m.V[:, 2]).max() for _, m in own)
    face = min(m.box[0][0] for _, m in own)
    if 'rim' in how: size, own = radius * .7, [(look, m.moved(place(scale=radius * .7))) for look, m in rim(how['rim'], at)]
    width = .245 if id.startswith(('suv', 'pickup', 'van')) else .22
    middle = face + width / 2 + .004                             # of the tire, to the left
    own = [(look, m.at(x=-min(k.box[0][0] for _, k in own) - width / 2 - .002)) for look, m in own]

    body = {}
    for look, m, _ in parts:
        if look and not look.startswith('rim:'): body.setdefault(look, []).append(m)
    if 'glass' in body: body['glass'] = [windows(join([Mesh(m.V, m.I, m.N) for m in body['glass']]), how.get('glass', .66))]
    looks, meshes = list(body), [join([Mesh(m.V, m.I, m.N) for m in body[look]]) for look in body]
    box = np.min([m.box[0] for m in meshes], 0), np.max([m.box[1] for m in meshes], 0)
    hidden = core(box, front[1], rear[1], radius, -face)
    seen_ = outer(meshes + [hidden])
    skin = arches([(look, upright(m)) for look, m in zip(looks + ['dark'], seen_) if len(m)], (front[1], rear[1]), radius)
    print(f'{id}: {sum(len(m) for m in meshes)} triangles, {sum(len(m) for _, m in skin)} can be seen; wheels {front[1]:.2f}, {rear[1]:.2f}, {radius:.3f}, {-middle:.3f}; rim {size / radius:.2f}')
    turning = [(look, upright(m)) for (look, _), m in zip(own, outer([m for _, m in own], low=-1, facing=np.array([-1, 0, 0])))]

    levels, before = {}, skin
    everything = join([m for _, m in skin])
    for level, most in dict(close=CLOSE, mid=MID, **({'far': FAR} if how.get('far') else {})).items():
        segments, rings, share = dict(close=(32, 7, 700), mid=(18, 4, 170), far=(10, 0, 0))[level]
        one = [('tire', tire(radius, size, width, segments, rings))]
        if share: one += lighter(turning, share, most=.03)
        hub = lathe([(-width * .1, size), (-width * .1, .001)], segments, crease=50)
        if hub.flat()[:, 0].sum() > 0: hub.I = hub.I[:, ::-1]
        one.append(('gloss' if share else 'alloy', hub.shade(50)))
        four = []
        for z, axle in ((front[1], 1), (rear[1], 2)):
            for half in (0, 180):
                M = place(-middle if half else middle, radius, z) @ turn('y', half)
                four += [(look, m.moved(M), axle) for look, m in one]
        room = most - sum(len(m) for _, m, _ in four)
        if level == 'close' and not how.get('whole'): shell = lighter(skin, room, most=.03)
        elif level == 'mid' and how.get('apart'): shell = lighter(before, room, most=.08, small=.06)
        else:
            # Coarser and coarser, until it is light enough
            first, crease, small = dict(close=(.002, 40, 0), mid=(.01, 45, .05), far=(.03, 60, .3))[level]
            for again in range(14):
                k = 1.18 ** again
                shell = whole(before, room, first * k, dict(close=.03, mid=.06, far=.2)[level], dict(close=.008, mid=.004, far=0)[level] / k ** 2, crease, small)
                if sum(len(m) for _, m in shell) < room * 1.08: break
            print(f'  {level} in one piece: {sum(len(m) for _, m in shell)} triangles, {first * k * 1000:.0f} mm grown together')
        before = shell
        if level != 'far': shell = shell + plate(everything, how['plates'][0], -1, level == 'close') + plate(everything, how['plates'][1], 1, level == 'close')
        levels[level] = [(look, m, 0) for look, m in shell] + four
    return dict(id=id, levels=levels, box=box, facts=dict(
        size=[2 * width_of(everything, box), box[1][1], box[1][2] - box[0][2]], wheels=[front[1], rear[1], radius, -middle],
        head=lamp(skin, 'head', -1), tail=lamp(skin, 'tail', 1)))


def width_of(m, box):
    """Half its width at the doors, without the mirrors."""
    c = m.middles()
    return np.percentile(np.abs(c[(c[:, 1] < box[1][1] * .5) & (np.abs(c[:, 2]) < box[1][2] * .5), 0]), 99)


def lamp(parts, look, end):
    """The middle of the right lamp, at its outer side."""
    m = join([m for k, m in parts if k == look])
    c, size = m.middles(), np.linalg.norm(m.flat(), axis=1)
    on = (c[:, 0] > .35) & (c[:, 2] * end > 0) & (c[:, 1] > .45) & (c[:, 1] < c[:, 1].max() * .5 + .75)
    x, y, _ = (c[on] * size[on, None]).sum(0) / size[on].sum()
    z = c[on][np.abs(c[on][:, 0] - x) < .15, 2]
    return [x, y, (z * end).max() * end + .02 * end]


# ---------------------------------------------------------------- packing

def shaded(parts, box, ground=True):
    """Darkens what light hardly reaches."""
    meshes = [m for _, m, _ in parts]
    for (look, m, _), light in zip(parts, shadows(meshes, meshes, [False] * len(meshes), views=90, size=512)):
        d = .3 if look in ('glass', 'plate', 'ink', 'smudge', 'tail', 'head', 'amber', 'white') else .62
        m.C = np.broadcast_to(linear(TINT[look]), (len(m.V), 3)) * (1 - d + d * np.clip(light * 1.35, 0, 1))[:, None]


def write(car, credit):
    """One file with a node for each level: a mesh with everything a corner needs, packed."""
    out, plain, views, accessors, meshes, nodes = bytearray(), 0, [], [], [], []

    def pack(a, triangles=False, how='NONE'):
        nonlocal plain
        a = np.ascontiguousarray(a)
        count, size = (a.size, a.dtype.itemsize) if triangles else (len(a), a.dtype.itemsize * a.shape[1])
        room = (C.c_uint8 * (a.nbytes * 2 + 4096))()
        n = FAST.pack_triangles(ptr(a.astype(np.uint32)), count, room) if triangles else FAST.pack_vertices(ptr(a), count, size, room)
        while len(out) % 4: out.append(0)
        m = dict(buffer=0, byteOffset=len(out), byteLength=n, byteStride=size, count=count, mode='TRIANGLES' if triangles else 'ATTRIBUTES')
        if how != 'NONE': m['filter'] = how
        v = dict(buffer=1, byteOffset=plain, byteLength=a.nbytes, target=34963 if triangles else 34962, extensions=dict(EXT_meshopt_compression=m))
        if not triangles: v['byteStride'] = size
        out.extend(bytes(room[:n]))
        plain += a.nbytes + (-a.nbytes % 4)
        views.append(v)
        return len(views) - 1

    def access(a, kind, code, triangles=False, how='NONE', count=None, **extra):
        accessors.append(dict(bufferView=pack(a, triangles, how), componentType=code, count=count or len(a), type=kind, **extra))
        return len(accessors) - 1

    for level, parts in car['levels'].items():
        rows = []
        at, I = 0, []
        for look, m, axle in parts:
            m = m.welded(2e-5)
            metal, rough = FEEL[look]
            L = np.tile(np.round(np.array([metal, rough, look == 'paint', axle / 2]) * 255), (len(m.V), 1))
            rows.append(np.c_[m.V, m.N, np.round(np.clip(m.C, 0, 1) * 255), L])
            I.append(m.I + at)
            at += len(m.V)
        R, I = np.vstack(rows), np.ascontiguousarray(np.vstack(I), np.uint32).copy()
        FAST.order_triangles(ptr(I), len(I), len(R))
        used, first = np.unique(I.reshape(-1), return_index=True)
        order = used[np.argsort(first)]
        new = np.empty(len(R), np.uint32)
        new[order] = np.arange(len(order))
        R, I = R[order], new[I]
        lo = R[:, :3].min(0)
        step = float(np.ptp(R[:, :3], axis=0).max()) / 65535
        P = np.round((R[:, :3] - lo) / step).astype(np.uint16)
        N = unit(np.where(np.abs(R[:, 3:6]).sum(1, keepdims=True) > .1, R[:, 3:6], [0, 1, 0]))
        o = N / np.abs(N).sum(1, keepdims=True)
        fold = np.where(o[:, 2:3] < 0, (1 - np.abs(o[:, 1::-1])) * np.where(o[:, :2] >= 0, 1, -1), o[:, :2])
        O = np.c_[np.round(fold * 1023), np.full(len(o), 1023), np.zeros(len(o))].astype(np.int16)
        ix = I.astype(np.uint16).reshape(-1)
        assert len(R) < 65535
        meshes.append(dict(primitives=[dict(attributes=dict(
            POSITION=access(np.c_[P, np.zeros(len(P), np.uint16)], 'VEC3', 5123, min=P.min(0).tolist(), max=P.max(0).tolist()),
            NORMAL=access(O, 'VEC3', 5122, how='OCTAHEDRAL', normalized=True),
            COLOR_0=access(np.c_[R[:, 6:9], np.full(len(R), 255)].astype(np.uint8), 'VEC4', 5121, normalized=True),
            _LOOK=access(R[:, 9:13].astype(np.uint8), 'VEC4', 5121, normalized=True)),
            indices=access(ix, 'SCALAR', 5123, True, count=len(ix)), material=0)]))
        nodes.append(dict(name=level, mesh=len(meshes) - 1, translation=[float(x) for x in lo], scale=[step] * 3))
    extensions = ['EXT_meshopt_compression', 'KHR_mesh_quantization']
    j = dict(asset=dict(version='2.0', generator='revere-street-drive scripts/models/street_cars.py', extras=credit), extensionsUsed=extensions, extensionsRequired=extensions, scene=0, scenes=[dict(nodes=list(range(len(nodes))))],
             nodes=nodes, meshes=meshes, materials=[dict(name='car', pbrMetallicRoughness=dict(metallicFactor=.2, roughnessFactor=.4))], accessors=accessors, bufferViews=views)
    while len(out) % 4: out.append(0)
    j['buffers'] = [dict(byteLength=len(out)), dict(byteLength=plain, extensions=dict(EXT_meshopt_compression=dict(fallback=True)))]
    t = json.dumps(j, separators=(',', ':')).encode()
    t += b' ' * (-len(t) % 4)
    whole = struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(out)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(out), 0x004E4942) + bytes(out)
    os.makedirs(OUT, exist_ok=True)
    open(f'{OUT}{car["id"]}.glb', 'wb').write(whole)
    lo, hi = car['box']
    print(f'  {", ".join(f"{k} {sum(len(m) for _, m, _ in v)}" for k, v in car["levels"].items())} triangles; {len(whole) / 1000:.0f} KB; {hi[0] - lo[0]:.2f} x {hi[1]:.2f} x {hi[2] - lo[2]:.2f} m')


if __name__ == '__main__':
    folder, ids = sys.argv[1], sys.argv[2:] or list(CARS)
    known = os.path.join(REPO, 'src/data/streetCars.json')
    facts = json.load(open(known)) if os.path.exists(known) else {}
    for id in ids:
        made = build(id, lambda path: os.path.join(folder, path))
        for parts in made['levels'].values(): shaded(parts, made['box'])
        write(made, dict(note='See public/models/CREDITS.md'))
        facts[id] = {k: [round(float(x), 3) for x in v] for k, v in made['facts'].items()}
    with open(known, 'w') as f: f.write('{\n' + ',\n'.join(f'  "{id}": {json.dumps(facts[id])}' for id in CARS if id in facts) + '\n}\n')
