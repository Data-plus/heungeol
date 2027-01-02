const $ = (i) => document.getElementById(i); let cfg = { fx: false, rows: 3, orig: true, keys: {}, theme: 'anime', size: 40 }, v = {}, art = {}, out = null, size = null, lastLy = '', lastTop = '', moving = false, grab = null, at = 0, deck = null, hold = 0, holdT = 0, swap = 0, swapT = 0, mo = null, pulled = null;
const HOW = { where: ['노래에 맞추는 중', '노래에 맞추는 중'], ear: ['노랫소리에 맞추는 중', '노래를 따라가고 있어요'], write: ['들으면서 가사를 만드는 중', '들으면서 가사를 만드는 중'] };
const SAMPLE = { i: 'm', prev: { ko: '이 줄은 지나간 가사' }, cur: { ko: '지금 부르는 줄이 여기에 나와요', orig: '今うたう歌詞', dur: 4 }, next: { ko: '다음에 부를 가사' } };
const keyName = (k) => (k || '').replace('Control', 'Ctrl').replace('Right', '→').replace('Left', '←').replace('Up', '↑').replace('Down', '↓');
function info(box, s, q) {
  const img = mk('img'); img.alt = ''; const p = mk('p'); const a = (s.art && art.url === s.art && art.data) || (s === v.song && cover()); if (a) img.src = a; box.classList.toggle('noart', !a);
  if (q) p.append(mk('span', 'q', q)); p.append(mk('b', '', s.main), mk('span', 's', [s.sub, s.artist].filter(Boolean).join('  /  '))); box.replaceChildren(img, p);
}
/* 지금 곡의 그림. 앨범 그림이 오기 전에는 고른 카드에 있던 그림을 쓴다 */
const cover = () => (v.song?.art && art.url === v.song.art && art.data) || (pulled && v.song?.main === pulled.main && pulled.pic) || null;
// 가로 0~100%: 왼쪽 끝 ~ 오른쪽 끝, 세로도 같다. 가사 길이가 달라져도 화면 밖으로 나가지 않는다
function layout() {
  const W = innerWidth, H = innerHeight, x = (cfg.x ?? 50) / 100, y = (cfg.y ?? 50) / 100, b = $('ly'), t = $('top'), P = 14; document.body.classList.toggle('al-l', x < 0.3); document.body.classList.toggle('al-r', x > 0.7);
  const bw = b.offsetWidth, bh = b.offsetHeight, top = P + Math.max(0, H - bh - 2 * P) * y; b.style.left = P + Math.max(0, W - bw - 2 * P) * x + 'px'; b.style.top = top + 'px';
  const th = t.offsetHeight, tw = t.offsetWidth, line = bh || cfg.size * 3, base = bh ? top : P + Math.max(0, H - line - 2 * P) * y; t.style.left = P + Math.max(0, W - tw - 2 * P) * x + 'px'; t.style.top = (base - th - 12 >= 0 ? base - th - 12 : Math.min(H - th - 4, base + line + 12)) + 'px';
  const M = 30; if ($('pick').offsetHeight) t.style.top = M + Math.max(0, H - th - 2 * M) * y + 'px'; /* 카드가 떠 있으면 가사가 없으니 가사 줄을 피하지 않고 정한 위치에 둔다. 여백은 그림자와 고를 때 커지는 몫 */
  const w = $('wait'); if (w.className) { w.style.left = P + Math.max(0, W - w.offsetWidth - 2 * P) * x + 'px'; w.style.top = P + Math.max(0, H - w.offsetHeight - 2 * P) * y + 'px'; }
  if (moving) { const d = $('done'), dh = d.offsetHeight; d.style.left = Math.max(P, Math.min(W - d.offsetWidth - P, b.offsetLeft + bw / 2 - d.offsetWidth / 2)) + 'px'; d.style.top = (top - dh - 18 >= 4 ? top - dh - 18 : top + bh + 18) + 'px'; }
  mo?.aim();
}
/* 도착할 곳. 여럿이면 가사가 먼저다 */
const landing = () => (v.lines && $('ly').firstChild ? $('ly') : $('wait').className === 'on' ? $('wait') : ['card', 'ask', 'note'].map($).find((e) => e.classList.contains('on')));
const unfold = (s, T) => { mo?.end(); const me = (mo = spread(s, T, { box: T.id !== 'ly' || /t-card|back/.test(T.className), cv: T.querySelector(':scope>.cv,:scope>.wc,:scope>img'), done: () => { if (mo === me) mo = null; } })); };
/* 뽑힌 카드를 펼친다. 다음에 보여 줄 것이 아직 없으면 조금 기다린다 */
function open(n = 0) {
  const D = $('deck'), c = D.querySelector('.hit'), next = v.lines || v.finding || v.note || (v.card && v.song) || v.lost; if (c && v.song && !next && n < 8) { hold = performance.now() + 80; holdT = setTimeout(() => open(n + 1), 80); return; }
  const s = c && next && !calmQ.matches ? shoot(c, c.querySelector('.pic')) : null; hold = 0; $('pick').className = 'pop'; D.replaceChildren(); delete D.dataset.deck; lastTop = ''; draw(); const T = s && landing(); if (T) unfold(s, T);
}
/* 싱크를 맞추는 동안의 알약. 맞으면 게이지가 끝까지 차고, 그대로 가사로 펼쳐진다 */
function waiting() {
  const W = $('wait'), F = !moving && !hold && !v.ask && !v.lost && v.finding, st = W.className; if (F) {
    clearTimeout(swapT); swap = 0; if (st !== 'on') W.className = 'on'; $('wn').textContent = v.song?.main || ''; $('wh').textContent = HOW[F.how][F.long ? 1 : 0]; W.style.setProperty('--p', Math.max(0.06, F.p)); W.style.setProperty('--ws', cfg.size);
    const im = W.querySelector('img'), a = cover(); if (a) { if (im.src !== a) im.src = a; } else im.removeAttribute('src'); return;
  }
  W.style.animation = ''; if (st !== 'on') return; const ok = !!v.lines || !!(v.song && !v.ask);
  if (v.lines && !v.ask && !calmQ.matches) { /* 게이지가 마저 차고, 알약이 그대로 가사 상자로 펼쳐진다 */
    W.className = 'full'; const ms = Math.max(190, mo ? mo.until - performance.now() : 0); swap = performance.now() + ms; clearTimeout(swapT); swapT = setTimeout(() => { const s = shoot(W, W.querySelector('.wc')); swap = 0; W.className = ''; lastLy = ''; draw(); const T = landing(); if (T) unfold(s, T); }, ms); return;
  }
  W.className = ok ? 'done' : 'bye'; const ms = calmQ.matches ? 0 : ok ? 440 : 220; swap = ok ? performance.now() + ms : 0; clearTimeout(swapT); swapT = setTimeout(() => { swap = 0; W.className = ''; lastLy = ''; draw(); }, ms);
}
function draw() { /* 폭이 달라지면 줄이 넘어가는 움직임에 맞춰 스르르 늘고 준다. 도중에 다시 그려도(글꼴·커버 도착) 이어진다 */
  const b = $('ly'), id = b.at, was = b.firstChild && id ? b.getBoundingClientRect() : null, T = performance.now(); size?.a.cancel(); paint(); layout(); slideDeck($('deck')); if (!b.firstChild || !b.at || calm.matches) return void (size = null);
  const from = b.at !== id ? was && { l: was.left, w: was.width, t: T } : size && T - size.t < MOVE ? size : null; size = null; if (!from) return;
  const now = b.getBoundingClientRect(); if (Math.abs(now.width - from.w) < 1) return;
  size = { ...from, a: b.animate([{ left: from.l + 'px', width: from.w + 'px' }, { left: now.left + 'px', width: now.width + 'px' }], { duration: MOVE, easing: EASE }) }; size.a.currentTime = T - from.t;
}
function paint() {
  const P = v.ask?.picks, D = $('deck'); if (P) deck = P; else if (deck) { // 고른 카드가 커졌다가 곡 카드로 넘어간다
    let i = v.song ? deck.findIndex((x) => x.title === v.song.main) : -1; if (i < 0 && v.song) { const same = deck.filter((x) => x.artist === v.song.artist); if (same.length === 1) i = deck.indexOf(same[0]); } /* 고른 뒤에 이름만 다듬어진 곡 */
    pulled = i < 0 ? null : { main: v.song.main, pic: deck[i].pic }; deck = null; choose(D, i < 0 ? null : i); $('pick').classList.add('off'); hold = performance.now() + 240; clearTimeout(holdT); holdT = setTimeout(open, 240); }
  if (P) { mo?.end(); pulled = null; clearTimeout(holdT); hold = 0; $('pick').className = 'pop on' + (v.ask.small ? ' small' : ''); drawDeck(D, P); const one = v.ask.one, [say, how] = deckSay(P, v.ask); $('hows').textContent = say; $('how').textContent = one ? keyName(cfg.keys.yes) : how.replace('맞으면 ', ''); $('hw').textContent = one || how.startsWith('맞') ? '맞아요' : '고르기'; $('hx').textContent = one ? '아니에요' : '없어요'; $('left').textContent = v.ask.left ? `${v.ask.left}초 뒤 시작` : ''; $('hown').textContent = keyName(cfg.keys.no); $('hno').hidden = !cfg.keys.no; }
  if (pulled && v.song?.main !== pulled.main) pulled = null; const showCard = v.card && v.song && !v.ask && !v.note && !hold && !(pulled && (v.lines || v.finding)) /* 방금 고른 곡이면 이름을 또 띄우지 않는다 */, one = v.ask && !P && !hold ? v.ask : null, lost = !v.ask && !v.note && !hold && v.lost, k = JSON.stringify([one, !!P, lost, showCard && v.song, v.note, art.url, cfg.keys.yes, cfg.keys.no, cfg.keys.find]);
  if (k !== lastTop) {
    lastTop = k; const a = $('ask'), c = $('card'), n = $('note');
    a.className = 'pop' + (one ? (one.small ? ' on small' : ' on') : lost ? (lost.small ? ' on small' : ' on') : '');
    const keys = (l) => { const ks = mk('div', 'keys'); for (const [id, t] of l) { const d = mk('div'); d.append(mk('kbd', '', keyName(cfg.keys[id])), t); ks.append(d); } return ks; };
    if (one) { info(a, { ...one, main: one.title }, one.again ? '다시 들어도 이 노래로 들려요' : '이 노래 맞나요?'); a.append(keys([['yes', '맞아요'], ['no', '아니에요']])); }
    else if (lost) { const p = mk('p'); p.append(mk('span', 'q', '제목을 적으면 찾아 드려요'), mk('b', '', '어떤 노래인지 못 찾았어요')); a.classList.add('noart'); a.replaceChildren(p, keys([['find', '제목 적기'], ['no', '닫기']])); }
    c.className = 'pop' + (showCard ? ' on' : ''); if (showCard) info(c, v.song);
    n.className = 'pop' + (v.note && !v.ask && !hold ? ' on' : ''); n.textContent = v.note || ''; for (const e of [a, c, n]) if (!e.classList.contains('on')) e.style.animation = '';
  }
  document.body.classList.toggle('paused', !!v.paused); waiting(); if (hold || swap) return; // 고른 카드가 물러난 다음에 가사를 띄운다
  const L = moving ? v.lines || SAMPLE : P ? null : v.lines, lk = JSON.stringify([L && { ...L, el: 0, pel: 0, count: L.count > 3 ? 9 : L.count }, { ...cfg, x: 0, y: 0 }, art.url, !!v.paused, v.jump, v.wide, v.dual, moving]); if (lk === lastLy) return; lastLy = lk;
  const box = $('ly'); if (!L) { if (!box.firstChild || out) return; // 노래가 끝나면 스르르 사라진다
    const gone = () => { out?.cancel(); out = null; box.replaceChildren(); box.at = box.step = null; }; if (calm.matches) return gone();
    out = box.animate([{ opacity: getComputedStyle(box).opacity }, { opacity: 0 }], { duration: 320, easing: 'ease-in', fill: 'forwards' }); out.onfinish = () => { gone(); layout(); }; return; }
  if (out) { const a = out; out = null; a.onfinish = null; a.cancel(); } // 사라지는 중에 다시 나오면 되돌린다
  const late = v.paused ? 0 : ((performance.now() - at) / 1000) * (L.rate || 1); // 글꼴·커버가 늦게 와서 다시 그릴 때도 색 채우기가 이어지게
  drawLy(box, L, { ...cfg, art: cover() || art.data, el: (L.el || 0) + late, pel: (L.pel || 0) + late, rate: L.rate, paused: v.paused, max: innerWidth - 28, wide: v.wide || (moving ? SAMPLE.cur.ko : ''), dual: v.lines ? v.dual : true, jump: v.jump, glide: !moving, still: !cfg.fx });
}
hum.on('view', (x) => { v = x; at = performance.now(); draw(); });
hum.on('art', (x) => { art = x; setColors(document.documentElement, x.colors); lastTop = ''; draw(); });
const FONT = { neon: 'Dongle', pen: 'NanumPen', story: 'GowunBatang' };
hum.on('style', (c) => { cfg = c; calm.off = !c.fx; document.body.classList.toggle('still', !c.fx); document.fonts.load(`700 40px ${FONT[c.theme] || 'Pretendard'}`, '가사'); // 첫 줄부터 제 글꼴로 재도록 미리 읽어 둔다
  document.body.style.opacity = c.opacity / 100; draw(); });
addEventListener('resize', () => { lastLy = ''; draw(); }); document.fonts.ready.then(() => { lastLy = ''; draw(); });
document.fonts.addEventListener('loadingdone', () => { wides.clear(); lastLy = ''; draw(); });
hum.on('move', (on) => { moving = on; document.body.classList.toggle('move', on); lastLy = ''; draw(); if (on) $('done').querySelector('button').focus(); });
$('done').querySelector('button').onclick = () => hum.call('moveDone');
addEventListener('keydown', (e) => { if (moving && (e.key === 'Enter' || e.key === 'Escape')) hum.call('moveDone'); });
$('ly').addEventListener('pointerdown', (e) => { if (!moving) return; const r = $('ly').getBoundingClientRect(); grab = { gx: e.clientX - r.left, gy: e.clientY - r.top, bw: r.width, bh: r.height }; $('ly').setPointerCapture(e.pointerId); document.body.classList.add('hold'); });
$('ly').addEventListener('pointermove', () => { if (grab) hum.call('moveTo', grab); });
for (const k of ['pointerup', 'pointercancel']) $('ly').addEventListener(k, () => { grab = null; document.body.classList.remove('hold'); });
