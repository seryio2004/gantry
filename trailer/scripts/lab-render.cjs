// node render.cjs [--foto]  -> gantry-lab-trailer.mp4 (48 s, 1080p60). Refuses to run without the NVIDIA GPU.
// Env: CHROME = browser exe (default: installed Chrome, then Edge), FFMPEG = ffmpeg exe.
const { chromium } = require('playwright-core'), { spawn } = require('child_process'), http = require('http'), fs = require('fs'), path = require('path');
const FPS = 60, TOTAL = 48, WEB = path.join(__dirname, 'web'), MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(WEB, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end(); r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const args = ['--use-gl=angle', process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-software-rasterizer']; let b;
  for (const o of process.env.CHROME ? [{ executablePath: process.env.CHROME }] : [{ channel: 'chrome' }, { channel: 'msedge' }]) { try { b = await chromium.launch({ headless: true, args, ...o }); break; } catch (e) { console.log(e.message.split('\n')[0]); } }
  if (!b) throw new Error('No browser. Set CHROME.');
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); let fallo = 0; p.on('pageerror', e => { fallo = 1; console.log('ERROR', e.message); }); p.setDefaultTimeout(0);
  await p.goto(`http://127.0.0.1:${srv.address().port}/lab.html`); await p.evaluate(() => window.listo);
  const gpu = await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }), e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'none'; }); console.log('GPU:', gpu);
  if (!/nvidia/i.test(gpu)) { await b.close(); srv.close(); throw new Error('Not on the NVIDIA GPU. Stopping: never render on CPU.'); }
  const saca = async t => Buffer.from((await p.evaluate(t => window.fotograma(t, .96), t)).split(',')[1], 'base64');
  if (process.argv.includes('--foto')) { fs.writeFileSync('foto.jpg', await saca(17.5)); await b.close(); srv.close(); return console.log('foto.jpg'); }
  const ff = spawn(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', path.join(__dirname, 'musica.wav'), '-map', '0:v', '-map', '1:a', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'h264_nvenc', '-preset', 'p7', '-rc', 'vbr', '-cq', '18', '-b:v', '0', '-profile:v', 'high', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', 'gantry-lab-trailer.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  const fin = new Promise((r, x) => { ff.on('close', c => c ? x(new Error('ffmpeg ' + c)) : r()); ff.on('error', x); }); fin.catch(() => {}); ff.stdin.on('error', () => {});
  const t0 = Date.now(); for (let i = 0; i < FPS * TOTAL; i++) { if (ff.exitCode !== null) break; if (!ff.stdin.write(await saca(i / FPS))) await Promise.race([new Promise(r => ff.stdin.once('drain', r)), fin]); if (i % 100 === 0) console.log(i, ((Date.now() - t0) / 1000).toFixed(0) + ' s'); }
  ff.stdin.end(); await fin; await b.close(); srv.close(); if (fallo) throw new Error('Page error'); console.log('DONE gantry-lab-trailer.mp4');
})().catch(e => { console.error(e.message); process.exit(1); });
