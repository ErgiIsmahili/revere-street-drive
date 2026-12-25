"""Prepares the textures of the motorcycle, see build.mjs.

    python3 scripts/models/motorcycle/pictures.py supersport.glb work/

Packs the stickers and letters that are used onto a sheet of half the size, next to a number plate, and writes down
where everything went in sheet.json. Needs the Python package pillow.
"""
import io, json, os, struct, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

source, work = sys.argv[1:3]
os.makedirs(work, exist_ok=True)
data = open(source, 'rb').read()
length = struct.unpack('<I', data[12:16])[0]
gltf, blob = json.loads(data[20:20 + length]), data[28 + length:]
SHEET = (1024, 512)
FONTS = '/usr/share/fonts/truetype/adf/GilliusADF-Bold%s.otf'


def picture(i):
    view = gltf['bufferViews'][gltf['images'][i]['bufferView']]
    start = view.get('byteOffset', 0)
    return Image.open(io.BytesIO(blob[start:start + view['byteLength']]))


def save(image, name, **how):
    image.save(os.path.join(work, name), 'WEBP', method=6, **how)


# Place on the original sheet, how much smaller it gets, and whether its gray letters turn silver with a dark edge,
# so that they can be read on any paint
STICKERS = [
    ((8, 38, 538, 308), .72, False),       # gauge
    ((23, 766, 962, 883), .74, True),       # SUPERSPORT S, left
    ((13, 893, 954, 1014), .74, True),      # SUPERSPORT S, right
    ((26, 562, 388, 661), .8, True),      # tank, right
    ((31, 684, 393, 780), .8, True),      # tank, left
    ((402, 579, 797, 649), .6, True),      # under the seat
    ((403, 676, 797, 747), .6, True),
    ((511, 511, 728, 560), .6, True),      # nose
    ((19, 329, 289, 388), .6, False),      # engine
    ((817, 458, 1015, 525), .55, False),
    ((21, 401, 293, 474), .66, True),      # brakes
    ((21, 484, 293, 557), .66, True),
    ((421, 358, 500, 437), .6, False),
    ((305, 448, 498, 546), .55, False),    # suspension
    ((845, 614, 1012, 671), .7, False),
    ((847, 679, 1014, 737), .7, False),
    ((822, 210, 990, 314), .6, False),     # fender
    ((823, 330, 991, 435), .6, False),
    ((673, 47, 816, 204), .7, False),      # shield behind the screen
    ((822, 47, 991, 187), .5, False),      # shield on the seat
    ((670, 178, 818, 327), .4, False),     # oil window
    ((544, 55, 595, 262), .35, False),     # brake fluid
    ((609, 42, 660, 288), .35, False),
    ((508, 388, 614, 494), .66, False),    # ignition
    ((300, 325, 403, 428), .5, False),     # fork
    ((515, 292, 562, 356), .6, False),     # switches
    ((585, 305, 632, 369), .6, False),
    ((635, 338, 804, 548), .6, False),
]


def silver(piece):
    """Neutral letters become light silver on a thin dark edge. Colored ones only get the edge."""
    big = Image.new('RGBA', (piece.width + 12, piece.height + 12))
    big.paste(piece, (6, 6))
    r, g, b, a = big.split()
    spread = ImageChops.subtract(ImageChops.lighter(ImageChops.lighter(r, g), b), ImageChops.darker(ImageChops.darker(r, g), b))
    neutral = spread.point(lambda v: 255 if v < 40 else 0)
    face = Image.composite(Image.new('RGB', big.size, (226, 228, 232)), Image.merge('RGB', (r, g, b)), neutral)
    edge = a.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(.8)).point(lambda v: int(v * .72))
    out = Image.new('RGBA', big.size, (16, 16, 18, 0))
    out.putalpha(edge)
    out.alpha_composite(Image.merge('RGBA', (*face.split(), a)))
    return out.crop((6, 6, 6 + piece.width, 6 + piece.height))


def plate(w=272, h=156):
    """A Massachusetts plate. Revere got its name in 1871."""
    k = 4
    im = Image.new('RGBA', (w * k, h * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w * k - 1, h * k - 1), 13 * k, (243, 245, 246, 255))
    d.rounded_rectangle((5 * k, 5 * k, (w - 5) * k, (h - 5) * k), 9 * k, outline=(178, 28, 34, 255), width=2 * k)
    blue, red = (24, 62, 138, 255), (182, 22, 30, 255)

    def line(text, y, size, color, stretch=1.0, cond=''):
        font = ImageFont.truetype(FONTS % cond, size * k)
        box = font.getbbox(text)
        word = Image.new('RGBA', (box[2] - box[0] + 4, box[3] - box[1] + 4), (*color[:3], 0))
        ImageDraw.Draw(word).text((2 - box[0], 2 - box[1]), text, font=font, fill=color)
        word = word.resize((round(word.width * stretch), word.height), Image.LANCZOS)
        im.alpha_composite(word, ((w * k - word.width) // 2, y * k))

    line('MASSACHUSETTS', 14, 22, blue)
    line('MC 1871', 45, 82, red, 1.0, 'Cond')
    line('The Spirit of America', 124, 17, blue)
    for x in (34, w - 34):
        d.ellipse(((x - 5) * k, 20 * k, (x + 5) * k, 30 * k), (120, 124, 130, 255))
    return im.resize((w, h), Image.LANCZOS)


def pack(sizes, width, height, gap=3):
    """Finds a place for every rectangle, the tallest first: always the spot that leaves the least room beside it."""
    free, spots = [(0, 0, width, height)], {}
    for i in sorted(range(len(sizes)), key=lambda i: -max(sizes[i])):
        w, h = sizes[i][0] + gap, sizes[i][1] + gap
        fits = [f for f in free if f[2] >= w and f[3] >= h]
        if not fits:
            sys.exit(f'no room for sticker {i}')
        x, y, *_ = min(fits, key=lambda f: (min(f[2] - w, f[3] - h), f[1], f[0]))
        spots[i] = (x, y)
        rest = []
        for fx, fy, fw, fh in free:
            if x >= fx + fw or x + w <= fx or y >= fy + fh or y + h <= fy:
                rest.append((fx, fy, fw, fh))
                continue
            rest += [(fx, fy, x - fx, fh)] if x > fx else []
            rest += [(x + w, fy, fx + fw - x - w, fh)] if x + w < fx + fw else []
            rest += [(fx, fy, fw, y - fy)] if y > fy else []
            rest += [(fx, y + h, fw, fy + fh - y - h)] if y + h < fy + fh else []
        free = [f for f in rest if not any(g != f and g[0] <= f[0] and g[1] <= f[1] and g[0] + g[2] >= f[0] + f[2] and g[1] + g[3] >= f[1] + f[3] for g in rest)]
        free = list(dict.fromkeys(free))
    return [spots[i] for i in range(len(sizes))]


sheet = picture(0).convert('RGBA')
cuts = []
for box, scale, light in STICKERS:
    piece = sheet.crop(box)
    piece = silver(piece) if light else piece
    cuts.append(piece.resize((round(piece.width * scale), round(piece.height * scale)), Image.LANCZOS))
cuts.append(plate())
places = pack([c.size for c in cuts], *SHEET)
packed = Image.new('RGBA', SHEET, (110, 112, 116, 0))
for cut, at in zip(cuts, places):
    packed.paste(cut, at)
save(packed, 'decals.webp', quality=88, exact=False)
share = lambda box, size: [box[0] / size[0], box[1] / size[1], box[2] / size[0], box[3] / size[1]]
goes = [share((x, y, x + c.width, y + c.height), SHEET) for c, (x, y) in zip(cuts, places)]
json.dump({'moved': [{'from': share(s[0], sheet.size), 'to': to} for s, to in zip(STICKERS, goes)], 'plate': goes[-1]}, open(os.path.join(work, 'sheet.json'), 'w'))

save(picture(1).convert('RGB').resize((256, 256), Image.LANCZOS), 'leather.webp', quality=80)
save(picture(3).convert('RGB').resize((512, 512), Image.LANCZOS), 'tire.webp', quality=85)
