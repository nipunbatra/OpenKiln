"""Measure one version of OpenKiln and add it to the history.

    npm run build && npm run quality

Renders fixed views of the built site in headless Chrome, compares their image
statistics with photographs, counts the geometry, and runs the tests and the
simulator checks. Results go to src/data/quality.json and public/quality/.

Needs: pip install playwright opencv-python-headless numpy scipy
"""
import argparse
import base64
import functools
import gzip
import hashlib
import http.server
import json
import pathlib
import subprocess
import threading

import cv2
import numpy as np
from playwright.sync_api import sync_playwright

from features import Photographs, prepare, readable, vector

ROOT = pathlib.Path(__file__).resolve().parents[2]
HISTORY = ROOT / 'src/data/quality.json'
SHOTS = ROOT / 'public/quality'

# name, title, script that sets the view. Overlays are off: the photographs have none.
VIEWS = [
    ('site', 'Whole site', "a.setView('site',true)"),
    ('eye', 'Eye level in the yard', "a.setView('site',true); eye()"),
    ('firing', 'Firing', "a.setView('process',true); a.setStage(5)"),
    ('loading', 'Loading', "a.setView('process',true); a.setStage(3)"),
    ('unloading', 'Unloading', "a.setView('process',true); a.setStage(7)"),
    ('moulding', 'Moulding', "a.setView('process',true); a.setStage(1)"),
    ('cutaway', 'Cutaway', "a.setView('cutaway',true)"),
    ('plan', 'Plan', "a.setView('plan',true)"),
]
SETUP = """() => {
  const a = window.a = openkiln, s = a.stage; a.running = false; a.clock.playing = false; a.setCompare(false);
  s.adapt = () => {};
  Object.assign(s.host.style, { position: 'fixed', left: 0, top: 0, width: '1440px', height: '960px', zIndex: 99 });
  s.resize();
  window.eye = () => { const e = a.slots[0].world.model.extent; s.cams[0].position.set(-e.x * 0.1, 1.75, e.z + 27); s.controls.target.set(-e.x * 0.12, 4.2, 0); };
}"""
CAPTURE = """(js) => {
  const a = openkiln, s = a.stage, r = s.renderer; (0, eval)(js);
  a.setLayer('labels', false); a.setLayer('heat', false); a.setLayer('flow', false);
  s.tween = null; for (let i = 0; i < 3; i++) { r.shadowMap.needsUpdate = true; a.tick(0.03); }
  r.shadowMap.needsUpdate = false; s.frameNo = 100; a.tick(0.001);
  const i = r.info.render, out = { triangles: i.triangles, calls: i.calls, url: r.domElement.toDataURL('image/png') };
  return out;
}"""
SCENE = """() => {
  let triangles = 0, instances = 0, meshes = 0; const seen = new Set(); let texels = 0;
  const w = openkiln.slots[0].world, tex = (t) => { if (!t || seen.has(t.uuid)) return; seen.add(t.uuid); const i = t.image; if (i) texels += (i.width || 0) * (i.height || 0); };
  w.scene.traverse((o) => { if (!o.geometry || !(o.isMesh || o.isPoints)) return; const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3, k = o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1;
    if (o.isMesh) { triangles += n * (Number.isFinite(k) ? k : 1); meshes++; if (k > 1 && Number.isFinite(k)) instances += k; }
    for (const m of [o.material].flat()) for (const v of Object.values(m)) if (v && v.isTexture) tex(v); });
  return { triangles: Math.round(triangles), instances, meshes, texels, textures: seen.size };
}"""


def fingerprint(root):
    """Hash of the code that decides what is drawn and simulated. tests/release.test.ts computes the same."""
    h = hashlib.sha256()
    for d in ('src/assets', 'src/scene', 'src/sim'):
        for f in sorted((root / d).rglob('*'), key=lambda f: f.relative_to(root).as_posix()) if (root / d).exists() else []:
            if f.is_file():
                h.update(f.relative_to(root).as_posix().encode()); h.update(f.read_bytes())
    return h.hexdigest()[:16]


def serve(folder):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(folder)))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return f'http://127.0.0.1:{s.server_port}/'


def render(dist, folder):
    folder.mkdir(parents=True, exist_ok=True)
    out = []
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': 1500, 'height': 1000}, reduced_motion='reduce')
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(serve(dist)); pg.wait_for_function('window.openkiln', timeout=120000)
        pg.evaluate('window.openkilnReady || new Promise((r) => setTimeout(r, 4000))')
        pg.evaluate(SETUP)
        for name, title, js in VIEWS:
            r = pg.evaluate(CAPTURE, js)
            img = cv2.imdecode(np.frombuffer(base64.b64decode(r.pop('url').split(',')[1]), np.uint8), 1)
            cv2.imwrite(str(folder / f'{name}.webp'), cv2.resize(img, (1080, 720), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, 82])
            out.append((name, title, img, r))
            print(f'  {title}', flush=True)
        scene = pg.evaluate(SCENE)
        b.close()
    if errors:
        raise SystemExit('Page errors: ' + '; '.join(errors))
    return out, scene


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dist', default=str(ROOT / 'dist'))
    ap.add_argument('--source', default=str(ROOT), help='source tree the build came from')
    ap.add_argument('--version', default=json.loads((ROOT / 'package.json').read_text())['version'])
    ap.add_argument('--trial', action='store_true', help='print the results without recording them')
    a = ap.parse_args()

    ref = np.load(pathlib.Path(__file__).with_name('photographs.npz'))
    photos = Photographs(ref['vectors'].astype(float))
    names = [str(n) for n in ref['names']]
    folder = pathlib.Path('/tmp/openkiln-trial') if a.trial else SHOTS / a.version
    shots, scene = render(pathlib.Path(a.dist), folder)
    views = {}
    for name, title, img, info in shots:
        im = prepare(img)
        views[name] = {'distance': round(float(photos.distance(vector(im))[0]), 2), **{k: round(float(v), 2) for k, v in readable(im).items()},
                       'triangles': info['triangles'], 'calls': info['calls']}
    med = lambda k: round(float(np.median([v[k] for v in views.values()])), 2)
    files = [f for f in pathlib.Path(a.dist).rglob('*') if f.is_file() and 'quality' not in f.parts and f.name not in ('progress.html',)]
    size = sum(len(gzip.compress(f.read_bytes())) if f.suffix in ('.js', '.css', '.html') else f.stat().st_size for f in files if f.suffix != '.woff2' or 'latin-wght-normal' in f.name)
    entry = {
        'version': a.version,
        'source': fingerprint(pathlib.Path(a.source)),
        'image': {k: med(k) for k in ['distance', *names]},
        'views': views,
        'geometry': {**scene, 'drawn': views['site']['triangles'], 'calls': views['site']['calls']},
        'download': round(size / 1e6, 2),
    }
    report = pathlib.Path('/tmp/openkiln-tests.json')
    subprocess.run(['npx', 'vitest', 'run', '--exclude', 'tests/release.test.ts', '--reporter=json', f'--outputFile={report}'], cwd=a.source, capture_output=True)
    t = json.loads(report.read_text())
    entry['tests'] = {'passed': t['numPassedTests'], 'of': t['numTotalTests']}
    entry['model'] = json.loads(subprocess.run(['npx', 'tsx', 'scripts/quality/model.ts'], cwd=ROOT, capture_output=True, text=True).stdout)
    print(json.dumps({k: v for k, v in entry.items() if k != 'views'}))
    for n, v in views.items(): print(n, v)
    if a.trial: return

    hist = json.loads(HISTORY.read_text()) if HISTORY.exists() else {}
    q = lambda x, p: round(float(np.percentile(x, p)), 2)
    d = photos.distance(ref['vectors'].astype(float))
    hist['photographs'] = {'n': len(d), 'distance': [q(d, 5), q(d, 50), q(d, 95)],
                           **{k: [q(ref['readable'][:, i], 5), q(ref['readable'][:, i], 50), q(ref['readable'][:, i], 95)] for i, k in enumerate(names)}}
    hist['views'] = [[n, t] for n, t, _ in VIEWS]
    old = {e['version']: e for e in hist.get('versions', [])}
    if 'speed' in old.get(a.version, {}): entry['speed'] = old[a.version]['speed']
    old[a.version] = entry
    hist['versions'] = sorted(old.values(), key=lambda e: [int(x) for x in e['version'].split('.')])
    HISTORY.write_text(json.dumps(hist, indent=1) + '\n')


if __name__ == '__main__':
    main()
