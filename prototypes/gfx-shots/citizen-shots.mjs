// Screenshot driver for the citizens work (not shipped). Real game, headless Chrome, software GL. Output: prototypes/gfx-shots/out/<label>-<scene>-<w>x<h>.png
// Run: node prototypes/gfx-shots/citizen-shots.mjs <label> [scenes comma list] [extra query]
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const ROOT = new URL('../../', import.meta.url).pathname; const OUT = join(ROOT, 'prototypes/gfx-shots/out'); await mkdir(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const server = createServer(async (req, res) => { try { const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, ''); const f = join(ROOT, p.endsWith('/') ? p + 'index.html' : p); const b = await readFile(f); res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end('nf'); } });
await new Promise((r) => server.listen(0, r));
process.env.GAME_URL = `http://localhost:${server.address().port}/index.html`; process.env.CDP_PORT = String(11000 + Math.floor(Math.random() * 2000));
const { launch } = await import('../../tools/cdp.mjs');
const [label = 'c', scenesArg = 'street,talk', extra = ''] = process.argv.slice(2); const scenes = scenesArg.split(',');
const SETUP = `(async () => { const S = globalThis.__dharmastra.sim; const C = await import('/src/citizens.js'); globalThis.__C = C; return S.world.tileSize + ' ' + S.citizens.map(c => c.id + ':' + c.name + '@' + Math.round(c.x) + ',' + Math.round(c.y)).join(' ') + ' P@' + Math.round(S.chariot.x) + ',' + Math.round(S.chariot.y); })()`;
const place = (x, y, ang = 0) => `(() => { const S = globalThis.__dharmastra.sim; S.chariot.x = ${x}; S.chariot.y = ${y}; S.chariot.angle = ${ang}; return 1; })()`;
const recruit = (names) => `(async () => { const S = globalThis.__dharmastra.sim; const C = globalThis.__C; S.pack.coins = 30; for (const nm of ${JSON.stringify(names)}) { const c = S.citizens.find(q => q.name === nm); c.trust = 10; c.x = S.chariot.x - 40 - Math.random() * 20; c.y = S.chariot.y + 10; const r = C.act(S, c.id, 'recruit'); } return S.crew.order.length; })()`;
for (const [w, h, mobile] of [[390, 844, true], [1280, 800, false]]) {
  const t = await launch({ w, h, mobile, tag: 'shot' });
  try {
    await t.ev(`localStorage.setItem('dharmastra.traveller', JSON.stringify({look:'veer',name:'Veer',outfit:'saffron'}))`);
    await t.send('Page.navigate', { url: `${process.env.GAME_URL}?mission=sangam-staff&dev=1&q=medium&gov=0${extra}` }); await t.sleep(3500);
    await t.ev(`document.getElementById('start-btn').click()`); await t.sleep(5000);
    console.log(w, await t.ev(SETUP));
    for (const sc of scenes) {
      const ts = 64; // overwritten below from the setup line
      if (sc === 'street') { // near the lamp seller and the child; the prompt marker shows on the nearest
        await t.ev(place(160, 215, 0)); await t.sleep(2500); await t.shot(join(OUT, `${label}-street-${w}x${h}.png`));
      }
      if (sc === 'crowd') { await t.ev(place(560, 330, 0)); await t.sleep(2500); await t.shot(join(OUT, `${label}-crowd-${w}x${h}.png`)); }
      if (sc === 'band') { await t.ev(place(560, 300, 0)); console.log('recruited', await t.ev(recruit(['Poovan', 'Anbu']))); await t.sleep(1500); await t.key('ArrowUp', 'ArrowUp', true); await t.sleep(1800); await t.shot(join(OUT, `${label}-band-${w}x${h}.png`)); await t.key('ArrowUp', 'ArrowUp', false); await t.sleep(600); }
      if (sc === 'close') { await t.ev(place(560, 300, 0)); await t.ev(recruit(['Poovan'])); await t.sleep(1500); await t.ev(`(() => { const S = globalThis.__dharmastra.sim; const c = S.citizens.find(q => q.crew); c.x = S.chariot.x + 60; c.y = S.chariot.y + 30; c.angle = S.chariot.angle + 3.14; return 1; })()`); await t.ev(`(() => { const o = globalThis.__gfxCam(); return 1; })()`); await t.sleep(1200); await t.shot(join(OUT, `${label}-close-${w}x${h}.png`)); }
      if (sc === 'talk') { await t.ev(place(235, 285, 3.6)); await t.sleep(1500); await t.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', key: 'n', bubbles: true }))`); await t.sleep(300); await t.shot(join(OUT, `${label}-talk-mid-${w}x${h}.png`)); await t.sleep(1800); await t.shot(join(OUT, `${label}-talk-${w}x${h}.png`)); await t.ev(`document.getElementById('cs-close')?.click()`); await t.sleep(300); await t.shot(join(OUT, `${label}-talk-back-mid-${w}x${h}.png`)); await t.sleep(1500); await t.shot(join(OUT, `${label}-talk-back-${w}x${h}.png`)); }
    }
    console.log(label, w, h, await t.ev(`JSON.stringify(window.__gfxInfo||null)`));
  } catch (e) { console.log('ERR', e.message); }
  if (t.logs.length) console.log('console:', t.logs.slice(0, 8).join(' | '));
  t.close();
}
server.close(); process.exit(0);
