"""Takes the pictures of the guns that the Armory and the switcher show: public/models/guns/thumbs/<gun>.webp, from the right with the muzzle
to the right. Needs Chrome or Chromium and the Python packages playwright, numpy and pillow.

    python3 scripts/models/gun_pictures.py [pistol smg ...]
    python3 scripts/models/gun_pictures.py --sheet out.png [--turn 35] [--only slide] [pistol ...]     all on one sheet, to look them over

The pictures are cut to the gun. src/data/gunFits.json gets their shape, so that a card can keep the room before they are there.
"""
import base64
import io
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

from guns import FITS, GUNS, OUT
from kit import File

PAGE = '''<!doctype html><canvas id=c></canvas><script>
const VS = `#version 300 es
in vec3 p, n; in vec2 u; in vec3 k; uniform mat4 v; out vec3 N, P; out vec2 U; out vec3 K;
void main() { P = p; N = n; U = u; K = k; gl_Position = v * vec4(p, 1.); }`;
const FS = `#version 300 es
precision highp float;
in vec3 N, P; in vec2 U; in vec3 K; out vec4 o;
uniform vec3 c, right, up, back; uniform float me, ro; uniform sampler2D t, mr, nm; uniform vec3 has;
float box(vec3 r, vec3 d, float wide, float s) { return smoothstep(cos(wide + s * .9), cos(wide * (1. - s * .8)), dot(r, normalize(d))) / (1. + s * 2.5); }
// A photo studio: a large soft light above, one from the front, a thin one behind, and a gray room
vec3 room(vec3 r, float s) {
  vec3 g = mix(vec3(.06, .065, .075), vec3(.42, .44, .47), smoothstep(-1., 1., r.y + s * .3));
  return g + vec3(2.6, 2.55, 2.5) * box(r, vec3(-.1, .95, .5), .42, s) + vec3(1.5, 1.55, 1.65) * box(r, vec3(.75, .25, .6), .3, s) + vec3(1.2) * box(r, vec3(-.8, .3, -.1), .3, s);
}
void main() {
  vec3 q = c * K; if (has.x > .5) q *= pow(texture(t, U).rgb, vec3(2.2));
  float M = me, R = ro; if (has.y > .5) { vec4 x = texture(mr, U); M *= x.b; R *= x.g; } R = clamp(R, .08, 1.);
  vec3 n = normalize(N);
  if (has.z > .5) {
    vec3 a = dFdx(P), b = dFdy(P); vec2 e = dFdx(U), f = dFdy(U);
    vec3 A = cross(b, n), B = cross(n, a), T = A * e.x + B * f.x, W = A * e.y + B * f.y;
    float m = inversesqrt(max(max(dot(T, T), dot(W, W)), 1e-20)); vec3 x = texture(nm, U).xyz * 2. - 1.; x.y = -x.y;
    n = normalize(mat3(T * m, W * m, n) * vec3(x.xy, x.z));
  }
  if (dot(n, back) < 0.) n = -n;
  vec3 s = vec3(dot(n, right), dot(n, up), dot(n, back)), r = reflect(vec3(0, 0, -1), s);
  float g = pow(1. - max(s.z, 0.), 5.); vec3 F = mix(vec3(.04), q, M); F += (max(vec3(1. - R), F) - F) * g;
  float l = .55 + .35 * s.y + max(dot(s, normalize(vec3(-.2, .9, .6))), 0.) * 1.3 + max(dot(s, normalize(vec3(.7, .2, .6))), 0.) * .7;
  vec3 z = (q * (1. - M) * l * .7 + room(r, R) * F) * 1.15;
  z = clamp((z * (2.51 * z + .03)) / (z * (2.43 * z + .59) + .14), 0., 1.);
  o = vec4(pow(z, vec3(1. / 2.2)), 1.);
}`;
const bytes = b => Uint8Array.from(atob(b), x => x.charCodeAt(0));
let g, P;
async function draw(parts, view, w, h) {
  const C = document.getElementById('c'); C.width = w; C.height = h;
  if (!g) {
    g = C.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false }); P = g.createProgram();
    for (const [k, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) { const x = g.createShader(k); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(x)); g.attachShader(P, x); }
    g.linkProgram(P); g.useProgram(P);
  }
  const L = n => g.getUniformLocation(P, n), keep = {}, fine = g.getExtension('EXT_texture_filter_anisotropic');
  const picture = async (b, unit) => {
    g.activeTexture(g.TEXTURE0 + unit);
    if (!keep[b]) { const x = keep[b] = g.createTexture(), i = await createImageBitmap(new Blob([bytes(b)], { type: 'image/webp' })); g.bindTexture(g.TEXTURE_2D, x); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, i); g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); if (fine) g.texParameterf(g.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
    g.bindTexture(g.TEXTURE_2D, keep[b]);
  };
  g.viewport(0, 0, w, h); g.clearColor(0, 0, 0, 0); g.enable(g.DEPTH_TEST); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
  g.uniformMatrix4fv(L('v'), false, view.m); for (const k of ['right', 'up', 'back']) g.uniform3fv(L(k), view[k]);
  ['t', 'mr', 'nm'].forEach((n, i) => g.uniform1i(L(n), i));
  for (const q of parts) {
    for (const [n, k] of [['p', 3], ['n', 3], ['u', 2], ['k', 3]]) { const at = g.getAttribLocation(P, n); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, bytes(q[n]), g.STATIC_DRAW); g.enableVertexAttribArray(at); g.vertexAttribPointer(at, k, g.FLOAT, false, 0, 0); }
    g.uniform3fv(L('c'), q.color); g.uniform1f(L('me'), q.metal); g.uniform1f(L('ro'), q.rough); g.uniform3fv(L('has'), [q.base, q.orm, q.normal].map(b => b ? 1 : 0));
    let unit = 0; for (const b of [q.base, q.orm, q.normal]) { if (b) await picture(b, unit); unit++; }
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer()); const I = bytes(q.i); g.bufferData(g.ELEMENT_ARRAY_BUFFER, I, g.STATIC_DRAW); g.drawElements(g.TRIANGLES, I.length / 4, g.UNSIGNED_INT, 0);
  }
  g.finish(); return C.toDataURL('image/png');
}
</script>'''
b64 = lambda a: base64.b64encode(a).decode()


def pieces(path, only=None):
    """What the page needs of a file, and all its corners."""
    file, out, every = File(path), [], []
    raw = lambda t: b64(file.view(file.j['images'][file.j['textures'][t['index']]['extensions']['EXT_texture_webp']['source']]['bufferView'])[0]) if t else None
    for name, mat, m in file.parts():
        if only and f'/{only}__' not in name: continue
        r = mat['pbrMetallicRoughness']
        f = lambda a, n: b64(np.ascontiguousarray(np.broadcast_to(1 if a is None else a, (len(m.V), n)), np.float32).tobytes())
        out.append(dict(p=f(m.V, 3), n=f(m.N, 3), u=f(m.T, 2), k=f(m.C, 3), i=b64(np.ascontiguousarray(m.I, np.uint32).tobytes()), color=r.get('baseColorFactor', [1, 1, 1, 1])[:3], metal=r.get('metallicFactor', 1), rough=r.get('roughnessFactor', 1),
                        base=raw(r.get('baseColorTexture')), orm=raw(r.get('metallicRoughnessTexture')), normal=raw(mat.get('normalTexture'))))
        every.append(m.V)
    return out, np.vstack(every) if every else np.array([[0, 0, 0], [.01, .01, .01]])


def shoot(page, path, long=1600, turn=0, tilt=0, only=None):
    """A picture without a background, cut to the gun, `long` pixels along its longer side."""
    parts, V = pieces(path, only)
    a, e = math.radians(turn), math.radians(tilt)
    # Seen from the gun's right (-Z), turned around the upright (+X)
    back = np.array([math.sin(e), math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e)])
    right = np.array([0, math.cos(a), math.sin(a)])
    up = np.cross(back, right)
    B = np.stack([right, up, back])
    Q = V @ B.T
    lo, hi = Q.min(0), Q.max(0)
    mid, half = (lo + hi) / 2, (hi - lo) / 2
    k = long / max(half[0], half[1])
    w, h = max(8, round(half[0] * k)), max(8, round(half[1] * k))
    S = np.eye(4)
    S[:3, :3] = B / half[:, None] * np.array([1, 1, -.98])[:, None]
    S[:3, 3] = -mid / half * [1, 1, -.98]
    data = page.evaluate('([p, v, w, h]) => draw(p, v, w, h)', [parts, dict(m=S.T.reshape(-1).tolist(), right=right.tolist(), up=up.tolist(), back=back.tolist()), w, h])
    return Image.open(io.BytesIO(base64.b64decode(data.split(',')[1])))


def main(*args):
    args, how = list(args), dict(sheet=None, turn=0, tilt=0, only=None)
    for k in how:
        if f'--{k}' in args:
            i = args.index(f'--{k}')
            how[k] = args[i + 1]
            del args[i:i + 2]
    names = args or list(GUNS)
    with sync_playwright() as p:
        chrome = os.environ.get('CHROME', '/usr/bin/google-chrome')
        browser = p.chromium.launch(executable_path=chrome if os.path.exists(chrome) else None, args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'])
        page = browser.new_page()
        page.set_content(PAGE)
        if how['sheet']:
            W, H = 1000, 380
            sheet = Image.new('RGB', (W * 2, H * math.ceil(len(names) / 2)), '#8f959c')
            for i, name in enumerate(names):
                im = shoot(page, f'{OUT}{name}.glb', 1800, float(how['turn']), float(how['tilt']), how['only'])
                im.thumbnail((W - 40, H - 40), Image.LANCZOS)
                at = (i % 2 * W + 20, i // 2 * H + 30)
                sheet.paste(im, at, im)
                ImageDraw.Draw(sheet).text((at[0], at[1] - 20), name, fill='#111')
            sheet.save(how['sheet'])
        else:
            fits = json.load(open(FITS))
            os.makedirs(OUT + 'thumbs', exist_ok=True)
            for name in names:
                im = shoot(page, f'{OUT}{name}.glb', 2400)
                im = im.resize((900, max(1, round(900 * im.height / im.width))), Image.LANCZOS)
                path = f'{OUT}thumbs/{name}.webp'
                im.save(path, 'WEBP', quality=84, alpha_quality=90, method=6)
                fits[name]['picture'] = im.size
                print(f'{name}: {im.width} x {im.height}, {os.path.getsize(path) / 1000:.0f} KB')
            open(FITS, 'w').write('{\n' + ',\n'.join(f'  {json.dumps(n)}: {json.dumps(fits[n])}' for n in GUNS if n in fits) + '\n}\n')
        browser.close()


if __name__ == '__main__':
    main(*sys.argv[1:])
