// node prototypes/gfx-shots/animlab.mjs <scenario> <outdir>   Scenarios: walk | fight | crowd | sheet  (see below). Prints JSON of measurements.
import { createServer } from 'node:http'; import { readFile, mkdir, writeFile } from 'node:fs/promises'; import { extname, join, normalize } from 'node:path';
const ROOT = new URL('../../', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };
const server = createServer(async (req, res) => { try { const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); const b = await readFile(join(ROOT, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end('nf'); } });
await new Promise((r) => server.listen(0, r));
process.env.CDP_PORT = String(12000 + Math.floor(Math.random() * 2000));
const [scenario = 'walk', outDir = '/tmp/animlab/out', query = 'looks=hero'] = process.argv.slice(2); await mkdir(outDir, { recursive: true });
process.env.GAME_URL = `http://localhost:${server.address().port}/prototypes/gfx-shots/animlab.html?${query}`;
const { launch } = await import('../../tools/cdp.mjs');
const t = await launch({ w: 360, h: 480, mobile: false, tag: 'animlab' });
for (let k = 0; k < 160 && !(await t.ev('window.__ready===true')); k++) await t.sleep(250);
const out = { scenario, console: t.logs.slice(0, 6) };
const shot = async (name, i, view, dist, hy) => { await t.ev(`__lab.cam(${i},'${view}',${dist},${hy});__lab.render(360,480);true`); await t.shot(join(outDir, name)); };
const script = JSON.parse(process.env.SCRIPT || 'null');
out.clips = await t.ev('__lab.CLIPS()');
if (script) { // {frames:[{n, ctx}], shots:[{at, name, i, view, dist, hy}], feetEvery:1}
  const feet = []; let fr = 0; const shots = script.shots || []; const total = script.steps.reduce((a, s) => a + s.n, 0);
  for (const s of script.steps) { for (let k = 0; k < s.n; k++) { await t.ev(`__lab.step(1, ${JSON.stringify(s.ctx)}${s.only !== undefined ? ',' + s.only : ''});true`); fr++;
    if (script.feetIdx !== undefined) feet.push({ f: fr, ...(await t.ev(`JSON.stringify(__lab.feet(${script.feetIdx}))`).then(JSON.parse)) });
    for (const sh of shots) if (sh.at === fr) await shot(sh.name, sh.i ?? 0, sh.view || 'side', sh.dist || 120, sh.hy || 34); } }
  out.feet = feet;
}
await writeFile(join(outDir, 'result.json'), JSON.stringify(out)); console.log(JSON.stringify({ ...out, feet: out.feet ? out.feet.length : 0 }));
t.close(); server.close(); process.exit(0);
