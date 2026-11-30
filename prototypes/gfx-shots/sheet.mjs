// node prototypes/gfx-shots/sheet.mjs <out.png> '<spec json>' [query]   Contact strip from the anim lab (see __lab.strip in animlab.js). Not shipped.
import { createServer } from 'node:http'; import { readFile, writeFile } from 'node:fs/promises'; import { extname, join, normalize } from 'node:path';
const ROOT = new URL('../../', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };
const server = createServer(async (req, res) => { try { const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); const b = await readFile(join(ROOT, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
await new Promise((r) => server.listen(0, r));
process.env.CDP_PORT = String(12000 + Math.floor(Math.random() * 2000));
const [out, spec, query = 'looks=hero'] = process.argv.slice(2);
process.env.GAME_URL = `http://localhost:${server.address().port}/prototypes/gfx-shots/animlab.html?${query}`;
const { launch } = await import('../../tools/cdp.mjs');
const t = await launch({ w: 360, h: 480, mobile: false, tag: 'sheet' });
for (let k = 0; k < 200 && !(await t.ev('window.__ready===true')); k++) await t.sleep(250);
const url = await t.ev(`__lab.strip(${spec})`);
if (typeof url !== 'string' || !url.startsWith('data:')) console.log('ERR', String(url).slice(0, 400), t.logs.slice(0, 5)); else await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
console.log('ok', out, t.logs.slice(0, 4)); t.close(); server.close(); process.exit(0);
