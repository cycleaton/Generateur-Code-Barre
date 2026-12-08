// Enregistre la démo : Chrome sans fenêtre piloté par CDP, images capturées par screencast.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const FRAMES = path.join(DIR, 'frames');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = 'http://127.0.0.1:8791/GenerateurCodeBarre.html';
const DUR = JSON.parse(fs.readFileSync(path.join(DIR, 'durations.json'), 'utf8')); // secondes par scène (audio)

fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
const profile = path.join(DIR, 'chrome-profile');
fs.rmSync(profile, { recursive: true, force: true });

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9334', '--user-data-dir=' + profile,
  '--window-size=1600,900', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--force-color-profile=srgb', '--lang=fr-FR', 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  let targets;
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch('http://127.0.0.1:9334/json/list')).json(); if (targets.length) break; } catch (e) { }
    await sleep(200);
  }
  const page = targets.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pending = new Map(); const handlers = {};
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method && handlers[m.method]) handlers[m.method](m.params);
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text);
    return r.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1.2, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await send('Page.navigate', { url: URL }); await sleep(2500);
  await evaluate('localStorage.clear(); location.reload(); 1'); await sleep(2500);
  await evaluate(fs.readFileSync(path.join(DIR, 'demo-helpers.js'), 'utf8'));

  // Préparation hors caméra : quelques favoris pour l'historique, puis état de départ.
  await evaluate(`(async () => {
    const $ = (s) => document.querySelector(s);
    const set = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    demo.hideCursor(true);
    for (const [f, v] of [['gs1-128','(01)09521234543213(3103)000123'],['datamatrix','Data Matrix 2D'],['code128','COLIS-2026-0042'],['qrcode','https://exemple.fr'],['ean13','590123412345']]) {
      set('bcid', f); set('value', v); await demo.wait(150); $('#favOne').click(); await demo.wait(100);
    }
    set('bcid', 'code128'); set('value', ''); set('caption', '');
    $('#toast').className = 'toast';
    demo.overlay('<img src="' + $('#brandLogo').src + '"><h1>Générateur de codes-barres</h1><div class="bar"></div><div class="sub">Version 2.0 — la nouvelle génération</div><div class="tags"><span>100 % hors ligne</span><span>Windows &amp; navigateur</span><span>Plus de 50 formats</span></div>');
    return 1; })()`);
  await sleep(300);

  // Capture des images
  const frames = [];
  handlers['Page.screencastFrame'] = (p) => {
    const t = Date.now();
    const f = path.join(FRAMES, String(frames.length).padStart(6, '0') + '.jpg');
    fs.writeFileSync(f, Buffer.from(p.data, 'base64'));
    frames.push({ file: f, t });
    send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => { });
  };
  await send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const T0 = Date.now();
  // Force une première image
  await evaluate('document.body.style.outline="0px solid transparent"; 1');

  const scenes = require('./scenes.js');
  const marks = [];
  for (let i = 0; i < scenes.length; i++) {
    const start = Date.now();
    marks.push((start - T0) / 1000);
    const total = scenes[i].pad + (DUR[i] || 0);
    const body = `(async () => { const t0 = performance.now(); const at = (s) => demo.wait(Math.max(0, t0 + s * 1000 - performance.now()));
      const $ = (s) => document.querySelector(s);
      const setv = (sel, v) => { const el = $(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      ${scenes[i].js}
      return 1; })()`;
    try { await evaluate(body); } catch (e) { console.error('Scène', i, e.message); }
    const left = start + total * 1000 - Date.now();
    if (left > 0) await sleep(left); else console.log('Scène', i, 'dépasse de', (-left / 1000).toFixed(2), 's');
  }
  const END = (Date.now() - T0) / 1000;
  await send('Page.stopScreencast');
  await sleep(300);

  // Liste pour ffmpeg (durée de chaque image = jusqu'à la suivante)
  let list = '';
  const rel = frames.map(f => ({ file: f.file, t: Math.max(0, (f.t - T0) / 1000) }));
  if (rel.length) rel[0].t = 0;
  for (let i = 0; i < rel.length; i++) {
    const next = i + 1 < rel.length ? rel[i + 1].t : END;
    const d = Math.max(0.001, next - rel[i].t);
    list += `file '${rel[i].file.replace(/\\/g, '/')}'\nduration ${d.toFixed(3)}\n`;
  }
  list += `file '${rel[rel.length - 1].file.replace(/\\/g, '/')}'\n`;
  fs.writeFileSync(path.join(DIR, 'frames.txt'), list);
  fs.writeFileSync(path.join(DIR, 'marks.json'), JSON.stringify({ marks, end: END, frames: frames.length }));
  console.log('Images :', frames.length, '— durée', END.toFixed(1), 's — débuts de scènes', marks.map(m => m.toFixed(2)).join(', '));
  ws.close(); chrome.kill();
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
