// node prototypes/gfx-shots/slide.mjs <result.json> [skipFrames]  Foot slide in cm from animlab feet data: per stance segment, how far the planted point travels in world z.
import { readFileSync } from 'node:fs';
const [file, skip = '60'] = process.argv.slice(2); const R = JSON.parse(readFileSync(file)); const F = R.feet.slice(Number(skip)); const U = 38.4;
const res = {}; let floorMin = 1e9;
for (const s of ['L', 'R']) for (const f of F) floorMin = Math.min(floorMin, f['foot_' + s][1], f['toe_' + s][1]);
for (const s of ['L', 'R']) {
  const low = F.map((f) => { const a = f['foot_' + s]; const b = f['toe_' + s]; return a[1] < b[1] ? a : b; });
  const segs = []; let cur = null;
  low.forEach((p, i) => { const on = p[1] - floorMin < (Number(process.env.THR||1.0)/100) * U; if (on) { if (!cur) segs.push(cur = []); cur.push(p); } else cur = null; });
  const sl = segs.filter((g) => g.length >= 6).map((g) => { const z = g.map((p) => p[2]); return (Math.max(...z) - Math.min(...z)) / U * 100; }); const lat = segs.filter((g) => g.length >= 6).map((g) => { const x = g.map((p) => p[0]); return (Math.max(...x) - Math.min(...x)) / U * 100; });
  res[s] = { segments: sl.length, slideCm: sl.map((x) => +x.toFixed(1)), maxCm: +Math.max(0, ...sl).toFixed(1), latMaxCm: +Math.max(0, ...lat).toFixed(1), meanCm: +(sl.reduce((a, b) => a + b, 0) / Math.max(1, sl.length)).toFixed(1) };
}
const hy = F.map((f) => f.hips_root[1]); res.hipBobCm = +((Math.max(...hy) - Math.min(...hy)) / U * 100).toFixed(1);
console.log(JSON.stringify(res));
