const $ = (i) => document.getElementById(i); let cfg = { rows: 3, orig: true, keys: {}, theme: 'anime', size: 40 }, v = {}, art = {}, lastI = null, lastLy = '', lastTop = '', moving = false, grab = null;
const SAMPLE = { i: 0, prev: { ko: '이 줄은 지나간 가사' }, cur: { ko: '지금 부르는 줄이 여기에 나와요', orig: '今うたう歌詞', dur: 4 }, next: { ko: '다음에 부를 가사' } };
const keyName = (k) => (k || '').replace('Control', 'Ctrl').replace('Right', '→').replace('Left', '←').replace('Up', '↑').replace('Down', '↓');
function info(box, s, q) {
  const img = mk('img'); img.alt = ''; const p = mk('p'); const a = s.art && art.url === s.art && art.data; if (a) img.src = a; box.classList.toggle('noart', !a);
  if (q) p.append(mk('span', 'q', q)); p.append(mk('b', '', s.main), mk('span', 's', [s.sub, s.artist].filter(Boolean).join('  /  '))); box.replaceChildren(img, p);
}
// 가로 0~100%: 왼쪽 끝 ~ 오른쪽 끝, 세로도 같다. 가사 길이가 달라져도 화면 밖으로 나가지 않는다
function layout() {
  const W = innerWidth, H = innerHeight, x = (cfg.x ?? 50) / 100, y = (cfg.y ?? 50) / 100, b = $('ly'), t = $('top'), P = 14; document.body.classList.toggle('al-l', x < 0.3); document.body.classList.toggle('al-r', x > 0.7);
  const bw = b.offsetWidth, bh = b.offsetHeight, top = P + Math.max(0, H - bh - 2 * P) * y; b.style.left = P + Math.max(0, W - bw - 2 * P) * x + 'px'; b.style.top = top + 'px';
  const th = t.offsetHeight, tw = t.offsetWidth, line = bh || cfg.size * 3, base = bh ? top : P + Math.max(0, H - line - 2 * P) * y; t.style.left = P + Math.max(0, W - tw - 2 * P) * x + 'px'; t.style.top = (base - th - 12 >= 0 ? base - th - 12 : Math.min(H - th - 4, base + line + 12)) + 'px';
  if (moving) { const d = $('done'), dh = d.offsetHeight; d.style.left = Math.max(P, Math.min(W - d.offsetWidth - P, b.offsetLeft + bw / 2 - d.offsetWidth / 2)) + 'px'; d.style.top = (top - dh - 18 >= 4 ? top - dh - 18 : top + bh + 18) + 'px'; }
}
function draw() { paint(); layout(); }
function paint() {
  const showCard = v.card && v.song && !v.ask && !v.note, k = JSON.stringify([v.ask, showCard && v.song, v.note, art.url, cfg.keys.yes, cfg.keys.no]);
  if (k !== lastTop) {
    lastTop = k; const a = $('ask'), c = $('card'), n = $('note');
    a.className = 'pop' + (v.ask ? (v.ask.small ? ' on small' : ' on') : '');
    if (v.ask) { info(a, { ...v.ask, main: v.ask.title }, '이 노래 맞나요?'); const ks = mk('div', 'keys'); for (const [id, t] of [['yes', '맞아요'], ['no', '아니에요']]) { const d = mk('div'); d.append(mk('kbd', '', keyName(cfg.keys[id])), t); ks.append(d); } a.append(ks); }
    c.className = 'pop' + (showCard ? ' on' : ''); if (showCard) info(c, v.song);
    n.className = 'pop' + (v.note && !v.ask ? ' on' : ''); n.textContent = v.note || '';
  }
  document.body.classList.toggle('paused', !!v.paused);
  const L = moving ? v.lines || SAMPLE : v.lines, lk = JSON.stringify([L && { ...L, el: 0, pel: 0 }, { ...cfg, x: 0, y: 0 }, art.url, !!v.paused, v.jump, moving]); if (lk === lastLy) return; lastLy = lk;
  const box = $('ly'); if (!L) { box.replaceChildren(); lastI = null; return; }
  drawLy(box, L, { ...cfg, art: art.data, el: L.el || 0, pel: L.pel || 0, rate: L.rate, paused: v.paused, max: innerWidth - 28 });
  if (lastI !== null && L.i === lastI + 1) { void box.offsetWidth; box.classList.add('step'); } lastI = L.i;
}
hum.on('view', (x) => { v = x; draw(); });
hum.on('art', (x) => { art = x; setColors(document.documentElement, x.colors); lastTop = ''; draw(); });
hum.on('style', (c) => { cfg = c; document.body.style.opacity = c.opacity / 100; draw(); });
addEventListener('resize', () => { lastLy = ''; draw(); }); document.fonts.ready.then(() => { lastLy = ''; draw(); });
hum.on('move', (on) => { moving = on; document.body.classList.toggle('move', on); lastLy = ''; draw(); if (on) $('done').querySelector('button').focus(); });
$('done').querySelector('button').onclick = () => hum.call('moveDone');
addEventListener('keydown', (e) => { if (moving && (e.key === 'Enter' || e.key === 'Escape')) hum.call('moveDone'); });
$('ly').addEventListener('pointerdown', (e) => { if (!moving) return; const r = $('ly').getBoundingClientRect(); grab = { gx: e.clientX - r.left, gy: e.clientY - r.top, bw: r.width, bh: r.height }; $('ly').setPointerCapture(e.pointerId); document.body.classList.add('hold'); });
$('ly').addEventListener('pointermove', () => { if (grab) hum.call('moveTo', grab); });
for (const k of ['pointerup', 'pointercancel']) $('ly').addEventListener(k, () => { grab = null; document.body.classList.remove('hold'); });
