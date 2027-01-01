const $ = (i) => document.getElementById(i); let cfg = { rows: 3, orig: true, keys: {}, theme: 'anime', size: 40 }, v = {}, art = {}, out = null, size = null, lastLy = '', lastTop = '', moving = false, grab = null, at = 0;
const SAMPLE = { i: 'm', prev: { ko: '이 줄은 지나간 가사' }, cur: { ko: '지금 부르는 줄이 여기에 나와요', orig: '今うたう歌詞', dur: 4 }, next: { ko: '다음에 부를 가사' } };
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
function draw() { /* 폭이 달라지면 줄이 넘어가는 움직임에 맞춰 스르르 늘고 준다. 도중에 다시 그려도(글꼴·커버 도착) 이어진다 */
  const b = $('ly'), id = b.at, was = b.firstChild && id ? b.getBoundingClientRect() : null, T = performance.now(); size?.a.cancel(); paint(); layout(); if (!b.firstChild || !b.at || calm.matches) return void (size = null);
  const from = b.at !== id ? was && { l: was.left, w: was.width, t: T } : size && T - size.t < MOVE ? size : null; size = null; if (!from) return;
  const now = b.getBoundingClientRect(); if (Math.abs(now.width - from.w) < 1) return;
  size = { ...from, a: b.animate([{ left: from.l + 'px', width: from.w + 'px' }, { left: now.left + 'px', width: now.width + 'px' }], { duration: MOVE, easing: EASE }) }; size.a.currentTime = T - from.t;
}
function paint() {
  const showCard = v.card && v.song && !v.ask && !v.note, lost = !v.ask && !v.note && v.lost, k = JSON.stringify([v.ask, v.lost, showCard && v.song, v.note, art.url, cfg.keys.yes, cfg.keys.no]);
  if (k !== lastTop) {
    lastTop = k; const a = $('ask'), c = $('card'), n = $('note');
    const P = v.ask?.picks; a.className = 'pop' + (v.ask ? (v.ask.small ? ' on small' : ' on') + (P ? ' list' : '') : lost ? (lost.small ? ' on small' : ' on') : '');
    if (P) { const hd = mk('div', 'hd'); hd.append(mk('span', 'q', '이 중에 있나요?'), mk('span', 'how', 'Ctrl+Alt+숫자')); const rows = P.map((x, i) => { const r = mk('div', 'pk'), t = mk('p'); t.append(mk('b', '', x.title), mk('span', 's', [x.sub, x.artist].filter(Boolean).join('  /  '))); r.append(mk('kbd', '', String(i + 1)), t); return r; }), no = mk('div', 'hd'); no.append(mk('span', 'how', '없으면 ' + keyName(cfg.keys.no))); a.replaceChildren(hd, ...rows, no); }
    else if (lost) { const p = mk('p'), ks = mk('div', 'keys'); p.append(mk('span', 'q', '제목을 적으면 찾아 드려요'), mk('b', '', '어떤 노래인지 못 찾았어요')); for (const [id, t] of [['find', '제목 적기'], ['no', '닫기']]) { const d = mk('div'); d.append(mk('kbd', '', keyName(cfg.keys[id])), t); ks.append(d); } a.classList.add('noart'); a.replaceChildren(p, ks); }
    else if (v.ask) { info(a, { ...v.ask, main: v.ask.title }, v.ask.again ? '다시 들어도 이 노래로 들려요' : '이 노래 맞나요?'); const ks = mk('div', 'keys'); for (const [id, t] of [['yes', '맞아요'], ['no', '아니에요']]) { const d = mk('div'); d.append(mk('kbd', '', keyName(cfg.keys[id])), t); ks.append(d); } a.append(ks); }
    c.className = 'pop' + (showCard ? ' on' : ''); if (showCard) info(c, v.song);
    n.className = 'pop' + (v.note && !v.ask ? ' on' : ''); n.textContent = v.note || '';
  }
  document.body.classList.toggle('paused', !!v.paused);
  const L = moving ? v.lines || SAMPLE : v.lines, lk = JSON.stringify([L && { ...L, el: 0, pel: 0, count: L.count > 3 ? 9 : L.count }, { ...cfg, x: 0, y: 0 }, art.url, !!v.paused, v.jump, v.wide, v.dual, moving]); if (lk === lastLy) return; lastLy = lk;
  const box = $('ly'); if (!L) { if (!box.firstChild || out) return; // 노래가 끝나면 스르르 사라진다
    const gone = () => { out?.cancel(); out = null; box.replaceChildren(); box.at = box.step = null; }; if (calm.matches) return gone();
    out = box.animate([{ opacity: getComputedStyle(box).opacity }, { opacity: 0 }], { duration: 320, easing: 'ease-in', fill: 'forwards' }); out.onfinish = () => { gone(); layout(); }; return; }
  if (out) { const a = out; out = null; a.onfinish = null; a.cancel(); } // 사라지는 중에 다시 나오면 되돌린다
  const late = v.paused ? 0 : ((performance.now() - at) / 1000) * (L.rate || 1); // 글꼴·커버가 늦게 와서 다시 그릴 때도 색 채우기가 이어지게
  drawLy(box, L, { ...cfg, art: art.data, el: (L.el || 0) + late, pel: (L.pel || 0) + late, rate: L.rate, paused: v.paused, max: innerWidth - 28, wide: v.wide || (moving ? SAMPLE.cur.ko : ''), dual: v.lines ? v.dual : true, jump: v.jump, glide: !moving });
}
hum.on('view', (x) => { v = x; at = performance.now(); draw(); });
hum.on('art', (x) => { art = x; setColors(document.documentElement, x.colors); lastTop = ''; draw(); });
const FONT = { neon: 'Dongle', pen: 'NanumPen', story: 'GowunBatang' };
hum.on('style', (c) => { cfg = c; document.fonts.load(`700 40px ${FONT[c.theme] || 'Pretendard'}`, '가사'); // 첫 줄부터 제 글꼴로 재도록 미리 읽어 둔다
  document.body.style.opacity = c.opacity / 100; draw(); });
addEventListener('resize', () => { lastLy = ''; draw(); }); document.fonts.ready.then(() => { lastLy = ''; draw(); });
document.fonts.addEventListener('loadingdone', () => { wides.clear(); lastLy = ''; draw(); });
hum.on('move', (on) => { moving = on; document.body.classList.toggle('move', on); lastLy = ''; draw(); if (on) $('done').querySelector('button').focus(); });
$('done').querySelector('button').onclick = () => hum.call('moveDone');
addEventListener('keydown', (e) => { if (moving && (e.key === 'Enter' || e.key === 'Escape')) hum.call('moveDone'); });
$('ly').addEventListener('pointerdown', (e) => { if (!moving) return; const r = $('ly').getBoundingClientRect(); grab = { gx: e.clientX - r.left, gy: e.clientY - r.top, bw: r.width, bh: r.height }; $('ly').setPointerCapture(e.pointerId); document.body.classList.add('hold'); });
$('ly').addEventListener('pointermove', () => { if (grab) hum.call('moveTo', grab); });
for (const k of ['pointerup', 'pointercancel']) $('ly').addEventListener(k, () => { grab = null; document.body.classList.remove('hold'); });
