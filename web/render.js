// Driver Playwright untuk renderer 3D.
//   node web/render.js frame <storyboard.json> <scene(1..)> <detik> <out.png>
//   node web/render.js sheet <storyboard.json> <out.png>              (satu frame per scene -> PNG individual out.png dengan akhiran -NN)
//   node web/render.js video <storyboard.json> <out_silent.mp4> [awal] [akhir]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const [, , mode, sbPath, ...rest] = process.argv;
const FPS = 30;
(async () => {
  const sb = JSON.parse(fs.readFileSync(sbPath, 'utf8'));
  sb.scenes.forEach(s => { if (!s.durasi) s.durasi = Math.max(s.narasi.split(/\s+/).length / 2.7 + .4, 2); });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync'] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) console.error('[page]', m.text().slice(0, 600)); });
  page.on('pageerror', e => { console.error('[pageerror]', String(e).slice(0, 900)); });
  await page.goto('file://' + path.resolve(__dirname, 'index.html'));
  await page.evaluate(() => Promise.all([document.fonts.load('700 50px Poppins'), document.fonts.load('300 30px Poppins'), document.fonts.load('50px Anton'), document.fonts.load('50px Hand')]));
  const t0 = Date.now(); const info = await page.evaluate(sb => window.boot(sb), sb); console.error('boot', JSON.stringify(info), (Date.now() - t0) + 'ms');
  if (sb.env) await page.evaluate(e => { window.ENVA = e; }, sb.env);
  if (process.env.DBG) await page.evaluate(d => { window.DBG = JSON.parse(d); }, process.env.DBG);
  const shot = async (si, t, opts) => { await page.evaluate(([a, b]) => window.drawFrame(a, b), [si, t]); return page.screenshot(opts); };
  if (mode === 'frame') {
    const [si, t, out] = rest; const t1 = Date.now(); fs.writeFileSync(out, await shot(+si - 1, +t, { type: 'png' })); console.error('frame ms', Date.now() - t1);
  } else if (mode === 'sheet') {
    const [outPrefix] = rest;
    for (let i = 0; i < sb.scenes.length; i++) { const d = sb.scenes[i].durasi; fs.writeFileSync(`${outPrefix}-${String(i + 1).padStart(2, '0')}.png`, await shot(i, Math.min(d * .62, d - .05), { type: 'jpeg', quality: 90 }).then(b => b)); }
  } else if (mode === 'video') {
    const [out, a0, a1] = rest; const from = +(a0 || 0), to = a1 ? +a1 : sb.scenes.length;
    const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    let n = 0; const tStart = Date.now();
    for (let si = from; si < to; si++) {
      const frames = Math.round(sb.scenes[si].durasi * FPS);
      for (let f = 0; f < frames; f++) { const buf = await shot(si, f / FPS, { type: 'jpeg', quality: 93 }); if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r)); n++; }
      console.error(`scene ${si + 1}/${sb.scenes.length} ok  (${n} frame, ${((Date.now() - tStart) / 1000).toFixed(0)}s)`);
    }
    ff.stdin.end(); await new Promise(r => ff.on('close', r));
  }
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
