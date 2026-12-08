// Outils injectés dans la page pour la démo : curseur, saisie animée, titres, cartes.
window.demo = (function () {
  const $ = (s) => typeof s === 'string' ? document.querySelector(s) : s;
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const st = document.createElement('style');
  st.textContent = `
  #dCursor{position:fixed;left:0;top:0;width:26px;height:26px;z-index:99999;pointer-events:none;
    transition:transform .55s cubic-bezier(.4,.0,.2,1);transform:translate(800px,600px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
  #dRing{position:fixed;z-index:99998;pointer-events:none;border:3px solid #f28a1e;border-radius:50%;width:10px;height:10px;opacity:0}
  #dRing.go{animation:dring .45s ease-out}
  @keyframes dring{0%{opacity:1;width:10px;height:10px;margin:-5px 0 0 -5px}100%{opacity:0;width:56px;height:56px;margin:-28px 0 0 -28px}}
  .dHL{outline:3px solid #f28a1e !important;outline-offset:3px;border-radius:8px;transition:outline-color .3s}
  #dCap{position:fixed;left:28px;bottom:26px;z-index:99990;background:rgba(13,43,78,.92);color:#fff;
    font:600 20px 'Segoe UI',sans-serif;padding:10px 20px 10px 16px;border-radius:10px;border-left:5px solid #f28a1e;
    box-shadow:0 8px 30px rgba(0,0,0,.3);opacity:0;transform:translateY(16px);transition:all .45s}
  #dCap.on{opacity:1;transform:none}
  #dOv{position:fixed;inset:0;z-index:99995;display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:radial-gradient(circle at 50% 40%,#16406f 0%,#0d2b4e 55%,#081a30 100%);color:#fff;font-family:'Segoe UI',sans-serif;
    opacity:0;transition:opacity .8s;pointer-events:none;text-align:center}
  #dOv.on{opacity:1}
  #dOv img{width:230px;height:230px;margin-bottom:18px;animation:dpop 1s cubic-bezier(.2,1.4,.4,1) both}
  #dOv h1{font-size:58px;margin:0;font-weight:700;letter-spacing:.5px;animation:dup .9s .25s both}
  #dOv .sub{font-size:26px;color:#9fd3ee;margin-top:12px;animation:dup .9s .5s both}
  #dOv .tags{display:flex;gap:14px;margin-top:30px;animation:dup .9s .75s both}
  #dOv .tags span{border:2px solid #1fa6d6;border-radius:30px;padding:8px 20px;font-size:20px;font-weight:600}
  #dOv .url{margin-top:30px;font-size:22px;color:#f2a24a;font-weight:600;animation:dup .9s 1s both}
  #dOv .bar{width:160px;height:5px;background:#f28a1e;border-radius:3px;margin-top:22px;animation:dup .9s .4s both}
  @keyframes dpop{from{opacity:0;transform:scale(.6) rotate(-8deg)}to{opacity:1;transform:none}}
  @keyframes dup{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}`;
  document.head.appendChild(st);
  const cur = document.createElement('div');
  cur.id = 'dCursor';
  cur.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7.5 19 2.6-7.6L21 11z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(cur);
  const ring = document.createElement('div'); ring.id = 'dRing'; document.body.appendChild(ring);
  const cap = document.createElement('div'); cap.id = 'dCap'; document.body.appendChild(cap);
  const ov = document.createElement('div'); ov.id = 'dOv'; document.body.appendChild(ov);
  let cx = 800, cy = 600;

  function center(el) { const r = el.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 120), r.top + r.height / 2]; }
  async function reveal(el) {
    const r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 20) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); await wait(450); }
  }
  async function moveTo(sel) {
    const el = $(sel); await reveal(el);
    [cx, cy] = center(el);
    cur.style.transform = `translate(${cx - 4}px,${cy - 3}px)`;
    await wait(600);
    return el;
  }
  function pulse() { ring.style.left = cx + 'px'; ring.style.top = cy + 'px'; ring.classList.remove('go'); void ring.offsetWidth; ring.classList.add('go'); }
  async function click(sel) { const el = await moveTo(sel); pulse(); await wait(120); el.click(); await wait(250); return el; }
  async function type(sel, text, ms = 70, clear = true) {
    const el = await moveTo(sel); pulse(); el.focus();
    if (clear) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); }
    for (const ch of text) { el.value += ch; el.dispatchEvent(new Event('input', { bubbles: true })); await wait(ms); }
    return el;
  }
  async function select(sel, value) {
    const el = await moveTo(sel); pulse(); hl(el, 700);
    el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(200); return el;
  }
  async function setNum(sel, to, steps = 6, ms = 90) {
    const el = await moveTo(sel); pulse(); hl(el, 900);
    const from = parseFloat(el.value), dec = String(to).includes('.') ? 2 : 0;
    for (let i = 1; i <= steps; i++) { el.value = (from + (to - from) * i / steps).toFixed(dec); el.dispatchEvent(new Event('input', { bubbles: true })); await wait(ms); }
  }
  function hl(sel, ms = 1200) { const el = $(sel); el.classList.add('dHL'); setTimeout(() => el.classList.remove('dHL'), ms); }
  async function point(sel, ms = 900) { const el = await moveTo(sel); hl(el, ms); await wait(ms - 600 > 0 ? ms - 600 : 0); }
  function caption(t) { if (!t) { cap.classList.remove('on'); return; } cap.classList.remove('on'); setTimeout(() => { cap.textContent = t; cap.classList.add('on'); }, t && cap.textContent ? 250 : 0); }
  function overlay(html) { if (html == null) { ov.classList.remove('on'); return; } ov.innerHTML = html; ov.classList.add('on'); }
  function hideCursor(h) { cur.style.opacity = h ? 0 : 1; }
  return { wait, moveTo, click, type, select, setNum, hl, point, caption, overlay, hideCursor, pulse };
})();
'ok';
