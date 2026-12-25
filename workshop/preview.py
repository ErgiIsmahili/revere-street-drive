"""
Turns a build (dist) into a folder that can be published as a private page to try:
    python3 /home/claude/deps/preview.py <repoDir> <outDir>
Published pages cannot load .glb, .bin and .hdr files, so those go in as JSON with their bytes in base64, and a few lines
at the top of the page unpack them. Leaves out files the game does not use.
"""
import base64, json, os, re, shutil, subprocess, sys
repo, out = map(os.path.abspath, sys.argv[1:3])
subprocess.run(['node', '/home/claude/deps/build.mjs', repo], check=True, env={**os.environ, 'MINIFY': '1'})
shutil.rmtree(out, ignore_errors=True); shutil.copytree(os.path.join(repo, 'dist'), out, symlinks=False)
UNUSED = ['models/soldier.glb', 'assets/polyhaven/hdri/golden.hdr', 'assets/polyhaven/hdri/night.hdr', 'models/CREDITS.md', 'models/humans/rpm_male.glb', 'models/humans/rpm_female.glb', 'models/humans/rpm_fem_tpose.glb']
code = open(os.path.join(out, 'assets/index.js')).read()
for f in UNUSED:
    if os.path.exists(os.path.join(out, f)): os.remove(os.path.join(out, f))
PACK = ('.glb', '.bin', '.hdr')
for d, _, files in os.walk(out):
    for f in files:
        p = os.path.join(d, f)
        if f.endswith(PACK):
            with open(p, 'rb') as src: data = base64.b64encode(src.read()).decode()
            with open(p + '.json', 'w') as dst: json.dump({'base64': data}, dst)
            os.remove(p)
        elif not re.search(r'\.(html|css|js|mjs|json|png|jpe?g|webp|svg|mp4|webm|mp3|wav|woff2?|wasm|txt)$', f): print('cannot be published:', os.path.relpath(p, out))
SHIM = r"""<script>
  // Published pages cannot load .glb, .bin and .hdr files, so theirs come as JSON with the bytes in base64
  (() => {
    const plain = window.fetch.bind(window);
    window.fetch = async (what, how) => {
      const url = new URL(typeof what === 'string' ? what : what.url ?? String(what), document.baseURI);
      if (!/\.(glb|bin|hdr)$/.test(url.pathname) || url.origin !== new URL(document.baseURI).origin) return plain(what, how);
      url.pathname += '.json';
      const answer = await plain(url.href, how && { signal: how.signal });
      if (!answer.ok) return answer;
      const { base64 } = await answer.json();
      const text = atob(base64);
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    };
  })();
  </script>
"""
p = os.path.join(out, 'index.html'); html = open(p).read()
html = re.sub(r'(<title>.*?</title>)', lambda m: '<title>02151, the big update</title>\n  <meta name="claude:search" content="A 3D driving game set in Revere, Massachusetts, on a phone or a computer. You make a character, drive, give rides for in-game money, buy vehicles and play basketball and tennis at real courts. It looks like a console city game, with a small map, a phone and touch controls.">\n  ' + SHIM, html, count=1, flags=re.S)
open(p, 'w').write(html)
n = sum(len(f) for _, _, f in os.walk(out)); size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(out) for f in fs)
print(n, 'files,', round(size / 2**20, 1), 'MiB')
