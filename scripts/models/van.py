"""The passenger van, after "Old Chevy van - Low poly model" by Daniel Zhabotinsky, CC BY 4.0. It came as a panel van:
this gives it windows all around and two benches, for eight people.

python3 -I scripts/models/van.py <van.obj, with its textures next to it>
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import plates
import wheels as W

SOURCE = 'https://sketchfab.com/3d-models/shvan-92-low-poly-model-09d718c9cf72401b8534d265a06a803f'
SIZE = 1.02
AXLE = 0.357, -1.683, 1.520        # height, front, rear
TRACK = 0.831
PLATE = '8PA 151'
WHEEL_AT = -.420, 1.300, -1.262
DRIVER_X = .404
# How far back people sit in each row, and across in those with three
ROWS, ACROSS = (-.97, .03, 1.03), (-.51, 0, .51)

CHROME, BLACK, SLATS = '#d3d6da', '#141516', '#1b1c1e'
WALLS, TRIM, CARPET, CLOTH, DASH = '#a39c8e', '#6f695f', '#2b2a29', '#5f6470', '#2a2b2d'

SKIP = ('Engine_bay', 'Hood_inner', 'Transfer_case', 'Suspension', 'Numberplate', 'badges', 'Badges', 'GENERIC', 'Wheel_')


def load(path):
    """The model's parts, turned nose forward and in real size."""
    M = np.eye(4)
    M[:3, :3] = np.array([[0, 0, -1], [0, 1, 0], [1, 0, 0]]) * SIZE       # its nose points along -X
    M[1, 3] = 2.05 * SIZE
    return [(name, material, mesh.moved(M)) for name, material, mesh in read_obj(path)]


# Windows, as seen from the side (z, y) and from behind (x, y). All sit in the hollows its panels have for them.
LOW, HIGH = 1.462, 1.832
SIDE = [rounded([(-.485, LOW), (.605, LOW), (.605, HIGH), (-.485, HIGH)], .055), rounded([(.86, LOW), (2.165, LOW), (1.985, HIGH), (.86, HIGH)], .055)]
BACK = [rounded([(s * .105, LOW), (s * .585, LOW), (s * .560, HIGH), (s * .105, HIGH)], .055) for s in (-1, 1)]


DIVIDERS = .06, 1.49                # where the side windows are split in two


def wider(outline, by):
    """The same outline, larger all around."""
    d = outline - (outline.max(0) + outline.min(0)) / 2
    return outline + d * by / np.abs(d).max(0)


def open_up(m, by=0.0):
    """Cuts the windows into a part, `by` larger all around. Returns it and the panes."""
    panes = []
    for outlines, axes, here in ([SIDE, (2, 1), lambda p: p[:, 0] < -.55], [SIDE, (2, 1), lambda p: p[:, 0] > .55], [BACK, (0, 1), lambda p: p[:, 2] > 2.2]):
        for o in outlines:
            near = here(m.middles())
            cut, pane = m.only(near).cut_out(wider(o, by), axes)
            m = join([m.only(~near), cut])
            panes.append((o, axes, pane))
    return m, panes


def seal(outline, axes, pane, radius=.0125):
    """The rubber around a pane."""
    third = 3 - sum(axes)
    path = np.zeros((len(outline), 3))
    path[:, axes[0]], path[:, axes[1]] = outline.T
    edge = pane.V[:, list(axes)]
    path[:, third] = [pane.V[np.argmin(((edge - p) ** 2).sum(1)), third] for p in outline]
    bars = [tube(path, radius, 6, closed=True)]
    if axes == (2, 1):
        for z in DIVIDERS:
            if outline[:, 0].min() < z < outline[:, 0].max():
                top, bottom = path[path[:, 1] > HIGH - .001].mean(0), path[path[:, 1] < LOW + .001].mean(0)
                bars.append(tube([[bottom[0], LOW, z], [top[0], HIGH, z]], .011, 6))
    return join(bars).colored(BLACK)


def by_picture(m, base, orm):
    """Splits a part by what its pictures show: what is chrome, and what is dark."""
    bright = (m.colors_in(orm)[:, 2] > .6) & (m.colors_in(base).mean(1) > .25)
    return m.only(bright), m.only(~bright)


def sort(path):
    """The model's parts as (look, mesh, how rough it may get), and the steering wheel."""
    pictures = os.path.join(os.path.dirname(path), 'textures')
    base, orm = (np.asarray(Image.open(f'{pictures}/UCB_BOTTOM_{k}.png').convert('RGB')) / 255 for k in ('baseColor', 'metallicRoughness'))
    parts, lamps, skin, steering = [], {}, [], None
    add = lambda look, m, color=None, rough=1: parts.append((look, m.colored(color) if color else m, rough)) if len(m.I) else None
    for name, material, m in load(path):
        if any(k in name for k in SKIP): continue
        if material == 'Body': skin.append(m)
        elif material == 'UCB_GLASS_CLEAN': add('glass', m)
        elif material == 'SHVAN95_HEADLIGHTS': lamps[name.split('_SHVAN')[0]] = m
        elif 'Steering_wheel' in name: steering = m
        elif 'Seats' in name: seats = m
        elif 'Interior' in name:
            # The ribs of a panel van would stand in the windows
            piece = m.pieces()
            keep = np.array([len(m.only(piece == k)) > 30 for k in range(piece.max() + 1)])
            inside, _ = open_up(m.only(keep[piece]), .012)
            y = inside.middles()[:, 1]
            add('matte_int', inside.only(y > 1.30), WALLS, 2)
            add('matte_int', inside.only((y <= 1.30) & (y > .70)), TRIM, 2)
            add('matte_int', inside.only(y <= .70), CARPET, 2)
        elif 'oorcard' in name: add('matte_int', open_up(m, .012)[0], TRIM if 'oorcard_R' in name or 'Trunk' in name else '#4e4a44', 2)
        elif any(k in name for k in ('Dashboard', 'Gearknob', 'Steering_column')): add('matte_int', m, DASH, 1.5)
        elif 'exhaust' in name: continue
        else:
            shiny, dark = by_picture(m, base, orm)
            add('chrome', shiny, CHROME)
            if 'Bottom' in name:
                piece = dark.pieces()
                for k in range(piece.max() + 1):
                    p = dark.only(piece == k)
                    lo, hi = p.box
                    marker = min(abs(lo[0]), abs(hi[0])) > .91 and np.ptp(p.V[:, 2]) < .2 and lo[1] > .9
                    if marker: add('satin', p, '#b5560f' if lo[2] < 0 else '#8e1014')
                    else: add('matte', open_up(p, .012)[0], '#0f1011', 2)
            else: add('matte', open_up(dark, .012)[0] if 'inner' in name or 'Door_F' in name else dark, SLATS if 'Grill' in name else BLACK)

    # Panels with windows
    body, panes = open_up(join(skin))
    add('paint', body)
    for outline, axes, pane in panes:
        add('glass', pane)
        add('matte', seal(outline, axes, pane))
    return parts, lamps, seats, steering


def main(path):
    car = Car('van')
    parts, lamps, seats, steering = sort(path)
    left = seats.only(seats.middles()[:, 0] < 0)
    parts.append(('matte_int', seats.colored(CLOTH), 1))
    for z in ROWS[1:]:
        for x in ACROSS:
            M = place(x, 0, z - ROWS[0]) @ np.diag([.87, 1, 1, 1]) @ place(DRIVER_X)
            parts.append(('matte_int', left.moved(M).colored(CLOTH), 1.3))
    parts.append(('chrome', tube([(.55, .42, 1.9), (.55, .40, 2.3), (.55, .375, 2.52)], .028, 12).colored(CHROME), 1))
    for look, mesh in finish(parts, 40000): car.add(look, mesh)

    car.add('tail', lamps['Stoplights_Glass_Rear'], lamps['Reverselights_glass'])
    car.add('satin', lamps['Turnsignal_glass_rear'].colored('#c06a10'))
    marks = Image.new('RGB', (512, 512))
    pictures = os.path.join(os.path.dirname(path), 'textures')
    marks.paste(Image.open(f'{pictures}/SHVAN95_HEADLIGHTS_baseColor.png').convert('RGB'))
    marks.paste(plates.picture(PLATE).resize((256, 128), Image.LANCZOS), (0, 384))
    car.look('tx_marks', base=marks, rough=.3, size=512)
    onto = lambda m: Mesh(m.V, m.I, m.N, None, m.T * [.5, .25] + [0, .75])
    car.add('tx_marks', lamps['Headlight_glass'], lamps['Turnsignals_Glass_front'], onto(plates.plate(-1)).at(0, .50, -2.40), onto(plates.plate(1)).at(0, .53, 2.63))
    piece = lamps['Headlight_glass'].pieces()
    for k in range(piece.max() + 1):
        lo, hi = lamps['Headlight_glass'].only(piece == k).box
        x, y = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2
        o = rounded([(x - .040, y - .022), (x + .040, y - .022), (x + .040, y + .022), (x - .040, y + .022)], .014, 3)
        n = len(o)
        car.add('head', Mesh(np.c_[np.vstack([[x, y], o]), np.full(n + 1, lo[2] - .004)], [(0, i + 1, (i + 1) % n + 1) for i in range(n)], np.tile([0, 0, -1.0], (n + 1, 1))))

    tire = W.tire(AXLE[0], .235, .200, 48)
    rim = join([W.rally(.200, -.108), *W.barrel(.200, -.090, .10, '#2a2c2f')[1:], W.shutter(.185, .0)])
    base, bumps = W.tread_pictures()
    car.look('tx_tire', base=base, normal=bumps, rough=.85, size=256, repeat=(20, 1))
    for name, x, z in (('wheel_fl', -TRACK, AXLE[1]), ('wheel_fr', TRACK, AXLE[1]), ('wheel_rl', -TRACK, AXLE[2]), ('wheel_rr', TRACK, AXLE[2])):
        car.wheel(name, (x, AXLE[0], z), tx_tire=tire, alloy=rim)
    car.node('steering_wheel', WHEEL_AT)
    car.add('satin_int', steering.at(y=.03, z=-.01).colored('#18191b'), node='steering_wheel')      # clear of long legs
    for i, at in enumerate([(-DRIVER_X, .885, ROWS[0] + .04), (DRIVER_X, .885, ROWS[0] + .04)] + [(x, .9, z + .02) for z in ROWS[1:] for x in ACROSS]): car.point(f'seat_{i}', *at)
    car.write(GARAGE + 'van.glb', dict(source=SOURCE, license='CC BY 4.0'))


if __name__ == '__main__':
    main(sys.argv[1])
