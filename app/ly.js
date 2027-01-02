// 가사 세 줄을 그리는 공용 함수
const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const THEMES = [['anime', '애니 자막'], ['karaoke', '노래방'], ['card', '앨범 카드'], ['neon', '네온'], ['pen', '손글씨'], ['story', '명조']];
// 색 채우기: kf = [[글자 비율, 줄 시작부터 몇 초], …]. el = 줄이 시작된 지 몇 초(음수면 아직)
function sing(f, l, el, o) {
  const D = Math.max(0.3, l.dur || 2), at = (x) => `inset(-90% ${(100 - x * 100).toFixed(1)}% -90% 0)`; const fr = [{ offset: 0, clipPath: 'inset(-90% 100% -90% 0)' }];
  for (const [x, t] of l.kf || []) if (t < D - 0.05) fr.push({ offset: t / D, clipPath: at(x) }); fr.push({ offset: 1, clipPath: 'inset(-90% -4% -90% 0)' });
  const a = f.animate(fr, { duration: (D * 1000) / (o.rate || 1), delay: (-(el || 0) * 1000) / (o.rate || 1), fill: 'both' }); if (o.paused) a.pause();
}
const MOVE = 520, EASE = 'cubic-bezier(.32,.06,.12,1)', FADE = 420; // 줄이 넘어가는 시간(ms)
function lyRow(l, c, o) {
  const r = mk('div', 'row ' + c), n = mk('span', 'ln'); n.append(mk('span', 'b', l ? l.ko : ' ')); if (l?.ko) r.dataset.k = (o.jump ?? '') + ':' + (l.k ?? l.ko);
  const el = c === 'cur' ? o.el : o.pel, left = c === 'prev' && l?.dur ? l.dur - el : 0; // 앞줄에서 아직 남은 노래 시간
  const gone = c === 'prev' ? (left > 0 ? -left * 1000 : Math.min(o.since ?? 1e9, -left * 1000)) : 0; // 앞줄의 색이 빠지기 시작한 지 몇 ms
  if (o.still) r.classList.add('still');
  if (l?.ko && (o.still || o.sweep !== false) && (c === 'cur' || (c === 'prev' && !o.still && l.dur && gone < FADE))) {
    const f = mk('span', 'f', l.ko); f.setAttribute('aria-hidden', 'true'); if (o.full) f.style.clipPath = `inset(-90% ${100 - o.full}% -90% 0)`; else if (o.still) f.style.clipPath = 'none'; else if (c === 'cur' || left > 0) sing(f, l, el, o); else f.style.clipPath = 'none'; n.append(f);
    if (c === 'prev') { r.classList.toggle('on', left > 0); r.left = Math.max(0, left * 1000); if (!o.paused) f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE, delay: -gone, fill: 'both' }); }
  }
  r.append(n); if (c === 'cur' && o.orig && (l?.orig || o.dual)) r.append(mk('small', '', l?.orig || '\u00a0')); return r; // 원문이 없는 줄도 자리는 비워 둬서 높이가 그대로다
}
// ── 줄이 넘어가는 움직임: 같은 줄은 지금 보이는 자리·크기에서 새 자리로 미끄러지고, 없어지는 줄은 위로 흐려지고, 새 줄은 아래에서 떠오른다 ──
/* 폭이 바뀌는 동안 글자가 기댈 곳: 왼쪽 0, 가운데 0.5, 오른쪽 1 */
const edge = (box) => ({ left: 0, start: 0, right: 1, end: 1 })[getComputedStyle(box).textAlign] ?? 0.5;
const rowsIn = (box) => [...box.querySelectorAll('.row')].filter((r) => !r.classList.contains('bye'));
function snap(box) {
  const b = box.getBoundingClientRect(), e = edge(box) * b.width; return rowsIn(box).map((el) => { const n = el.firstChild, q = n.getBoundingClientRect(), r = el.getBoundingClientRect(); return { el, k: el.dataset.k, cx: q.left + q.width / 2 - b.left - e, cy: q.top + q.height / 2 - b.top, top: r.top - b.top, left: r.left - b.left - e, w: r.width, fs: parseFloat(getComputedStyle(n).fontSize) * (q.height / (n.offsetHeight || 1)), op: +getComputedStyle(el).opacity }; });
}
function glide(box, from, since) {
  const t = Math.max(0, since), b = box.getBoundingClientRect(), e = edge(box) * b.width, used = new Set(), run = (e, fr, p) => { const a = e.animate(fr, { duration: MOVE, easing: EASE, fill: 'backwards', ...p }); a.currentTime = t; return a; };
  const now = rowsIn(box).map((el) => { const n = el.firstChild, q = n.getBoundingClientRect(); return { el, n, q, op: +getComputedStyle(el).opacity, fs: parseFloat(getComputedStyle(n).fontSize) }; }); // 먼저 다 잰 다음에 움직인다
  for (const x of now) {
    const { el, n, q } = x, old = el.dataset.k && from.find((y) => y.k === el.dataset.k && !used.has(y));
    if (old) {
      used.add(old); const s = old.fs / x.fs; n.style.transformOrigin = '50% 50%'; run(n, [{ transform: `translate(${(old.cx - (q.left + q.width / 2 - b.left - e)).toFixed(2)}px,${(old.cy - (q.top + q.height / 2 - b.top)).toFixed(2)}px) scale(${s.toFixed(4)})` }, { transform: 'none' }]);
      if (!el.left) run(el, [{ opacity: old.op }, { opacity: x.op }]);
      const sm = el.querySelector('small'); if (sm) run(sm, [{ opacity: 0 }, { opacity: 0, offset: 0.42 }, { opacity: getComputedStyle(sm).opacity }], { easing: 'linear' });
    } else { if (!el.left) run(el, [{ opacity: 0 }, { opacity: x.op }]); if (el.dataset.k) run(n, [{ transform: 'translateY(.55em)' }, { transform: 'none' }]); }
  }
  for (const y of from) { // 없어지는 줄. 이어지는 줄이라도 밑에 달린 원문은 따로 흐려진다
    const kept = used.has(y), sm = y.el.querySelector('small'); if ((kept && !sm) || t > MOVE * 0.6 || (!kept && !y.el.textContent.trim() && !y.el.querySelector('.dots'))) continue;
    const g = y.el; g.classList.add('bye'); g.style.cssText = `position:absolute;margin:0;top:${y.top.toFixed(1)}px;left:calc(${edge(box) * 100}% + ${y.left.toFixed(1)}px);width:${y.w.toFixed(1)}px;max-width:none;pointer-events:none`; if (kept) g.firstChild.style.visibility = 'hidden';
    box.append(g); for (const a of g.getAnimations()) if (a.effect.getKeyframes().some((k) => 'opacity' in k)) a.cancel();
    const a = run(g, kept ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: y.op, transform: 'none' }, { opacity: 0, transform: 'translateY(-.45em)' }], { duration: MOVE * (kept ? 0.2 : 0.6), fill: 'both' }); a.onfinish = () => g.remove();
  }
}
// 기준 줄 [글자, 배율]로 정한 가사 폭. 같은 줄은 다시 재지 않는다
const wides = new Map();
function wideOf(box, o) {
  const [ref, f] = Array.isArray(o.wide) ? o.wide : [o.wide, 1], k = [o.theme, o.size, ref, f].join('|'); if (wides.has(k)) return wides.get(k);
  const t = mk('div', box.className); t.style.cssText = box.style.cssText + ';position:absolute;visibility:hidden;width:max-content;max-width:none;left:0;top:0'; const r = lyRow({ ko: ref }, 'cur', { sweep: false }); t.append(r); box.parentElement.append(t);
  const w = Math.ceil(r.firstChild.getBoundingClientRect().width * f); t.remove(); if (wides.size > 400) wides.clear(); wides.set(k, w); return w;
}
const calmQ = matchMedia('(prefers-reduced-motion: reduce)'), calm = { off: false, get matches() { return this.off || calmQ.matches; } }; /* off: 움직이는 효과를 꺼 둔 가사 창 */
/** o: {theme,rows,orig,size,bg,art,el,sweep,still,full,wide,dual,jump}, L: {i,prev,cur,next,next2,count}
 *  dual(원문이 따로 있는 곡)이면 원문 자리를 늘 비워 두고, wide(폭의 기준이 될 줄)를 주면 줄이 바뀌어도 가로세로 크기가 변하지 않는다. glide를 주면 줄이 바뀔 때 부드럽게 넘어간다. still이면 움직이지 않고 지금 줄을 처음부터 부른 색으로 그린다 */
function drawLy(box, L, o) {
  const id = (o.jump ?? '') + ':' + L.i, T = performance.now(); if (!o.glide || calm.matches) box.step = null; else if (box.at !== id) box.step = { from: box.at != null ? snap(box) : [], t: T }; box.at = o.glide ? id : null; // 넘어가는 도중에 다시 그려도(커버 도착 등) 움직임이 이어진다
  const step = box.step && T - box.step.t < MOVE ? box.step : null; o = { ...o, since: box.step ? T - box.step.t : 1e9 };
  box.className = `ly t-${o.theme}${o.bg ? ' back' : ''}`; box.style.setProperty('--s0', o.size + 'px'); if (!['neon', 'pen'].includes(o.theme)) box.style.setProperty('--s', o.size + 'px'); else box.style.removeProperty('--s'); box.style.setProperty('--bg', (o.bg || 0) / 100);
  const rows = []; if (o.rows >= 3) rows.push(lyRow(L.prev, 'prev', o));
  if (L.cur) rows.push(lyRow(L.cur, 'cur', o)); else { // 쉬는 구간: 점 세 개가 시작 3초 전부터 하나씩 꺼진다
    const r = mk('div', 'row cur'), d = mk('span', 'dots'), n = L.count; for (let i = 0; i < 3; i++) { const k = mk('i'), on = n > 3 || n == null ? 0.38 : i < n ? 1 : 0.16; k.style.opacity = on; if (!calm.matches && n <= 3 && (n === 3 || i === n)) k.animate([{ opacity: n === 3 ? 0.38 : 1 }, { opacity: on }], { duration: 300, easing: 'ease-out' }); d.append(k); }
    r.append(d); if (o.orig && o.dual) r.append(mk('small', '', '\u00a0')); rows.push(r);
  }
  rows.push(lyRow(L.next, 'next', o)); if (o.rows >= 4) rows.push(lyRow(L.next2, 'next', o));
  const card = o.theme === 'card', g = mk('div', 'rows'); g.append(...rows); const cv = card && box.querySelector('.cv'); box.replaceChildren(); if (card) { const i = cv || mk('img', 'cv'); i.alt = ''; if (o.art ? i.src !== o.art : i.hasAttribute('src')) { if (o.art) i.src = o.art; else i.removeAttribute('src'); } box.append(i); } box.append(g);
  let max = (o.max || box.parentElement.clientWidth) - (card ? o.size * 5 : o.size * 0.6 + (o.bg ? o.size * 1.6 : 0)); box.style.width = '';
  if (o.wide) { max = Math.min(max, Math.max(o.size * 7, wideOf(box, o))); if (card) g.style.width = max + 'px'; else { const c = getComputedStyle(box); box.style.width = max + parseFloat(c.paddingLeft) + parseFloat(c.paddingRight) + 'px'; } }
  // 유난히 긴 줄은 그 줄 글자만 줄이고, 그래도 길면 같은 높이 안에서 두 줄로
  for (const r of rows) { const n = r.firstChild, w = n.getBoundingClientRect().width; if (w > max + 1) { const k = max / w, lh = parseFloat(getComputedStyle(r).lineHeight); if (k > 0.6) { n.style.fontSize = Math.floor(k * 1000) / 1000 + 'em'; n.style.lineHeight = lh + 'px'; } else { r.classList.add('wrap'); n.style.cssText = `max-width:${max}px;font-size:${Math.min(0.52, k * 1.75).toFixed(3)}em;line-height:${lh / 2}px`; } } }
  if (step) glide(box, step.from, T - step.t);
  for (const r of rows) if (r.left) { const a = step?.from.find((y) => y.k && y.k === r.dataset.k)?.op ?? 0, hi = +getComputedStyle(r).opacity; r.classList.remove('on'); const lo = +getComputedStyle(r).opacity; r.classList.add('on'); // 앞줄을 아직 부르는 중: 다 부를 때까지 밝게 두었다가 가라앉힌다
    const s = o.since, end = r.left + (s < MOVE ? s : 0), D = end + FADE, m = Math.min(MOVE, end); if (!o.paused) { const k = r.animate([{ opacity: s < MOVE ? a : hi, easing: 'ease-out' }, { opacity: hi, offset: m / D }, { opacity: hi, offset: end / D, easing: 'ease-in-out' }, { opacity: lo }], { duration: D, fill: 'forwards' }); if (s < MOVE) k.currentTime = s; } }
}
/* 앨범 그림 아래쪽에서 많이 쓰인 색을 어둡게 해서 카드 바탕(--t)으로. 색이 있는 점일수록 크게 친다 */
function tint(img, card) {
  try {
    const k = document.createElement('canvas'), g = k.getContext('2d', { willReadFrequently: true }); k.width = k.height = 16; g.drawImage(img, 0, 0, 16, 16); const d = g.getImageData(0, 8, 16, 8).data, a = [0, 0, 0]; let n = 0;
    for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), w = 0.06 + (hi - Math.min(d[i], d[i + 1], d[i + 2])) / 255; n += w; for (let j = 0; j < 3; j++) a[j] += d[i + j] * w; }
    const [R, G, B] = a.map((x) => x / n / 255), hi = Math.max(R, G, B), lo = Math.min(R, G, B), c = hi - lo, h = !c ? 0 : hi === R ? ((G - B) / c + 6) % 6 : hi === G ? (B - R) / c + 2 : (R - G) / c + 4, s = c / (1 - Math.abs(hi + lo - 1) || 1);
    card.style.setProperty('--t', `hsl(${Math.round(h * 60)} ${Math.round(Math.min(0.46, s * 0.8) * 100)}% ${Math.round(13 + (hi + lo) * 3)}%)`);
  } catch {}
}
/**
 * 미니 카드: 후보를 앨범 그림 카드로 나란히. picks: [{title, sub, artist, pic}], pick이 있으면 누를 수 있는 단추가 된다
 * 같은 후보를 다시 그릴 때는 늦게 온 그림만 끼워 넣는다(나타나는 움직임이 다시 시작되지 않게)
 */
function drawDeck(box, picks, pick) {
  const k = JSON.stringify(picks.map((x) => [x.title, x.artist])); box.classList.add('deck'); box.classList.toggle('solo', picks.length === 1); box.style.setProperty('--n', picks.length);
  if (box.dataset.deck !== k) { box.dataset.deck = k; box.replaceChildren(...picks.map((x, i) => { const c = mk(pick ? 'button' : 'div', 'cd'), p = mk('div', 'pic'); c.style.setProperty('--k', i); let h = 0; for (const y of x.title + x.artist) h = (h * 31 + y.codePointAt(0)) % 360; c.style.setProperty('--h', h); p.append(mk('i')); c.append(p, mk('kbd', '', String(i + 1)), mk('b', '', x.title), mk('small', '', x.artist)); if (pick) { c.type = 'button'; c.title = [x.title, x.sub, x.artist].filter(Boolean).join(' / '); c.onclick = () => pick(i, c); } return c; })); }
  picks.forEach((x, i) => { const p = box.children[i]?.firstChild; if (x.pic && p && !p.querySelector('img')) { const m = mk('img'); m.alt = ''; m.onload = () => tint(m, p.parentElement); m.src = x.pic; p.append(m); }
    const c = box.children[i]; if (c && !!x.heard !== c.classList.contains('ear')) { c.classList.toggle('ear', !!x.heard); if (x.heard) c.append(mk('em', '', '소리로 찾음')); else c.querySelector('em')?.remove(); } });
}
/** 카드 묶음 위에 적는 말과 누를 키 */
const deckSay = (P, q) => { if (q?.one) return [q.again ? '다시 들어도 이 노래로 들려요' : '이 노래 맞나요?', ''];  const i = P.findIndex((x) => x.heard); return i < 0 ? ['이 중에 있나요?', `Ctrl+Alt+1${P.length > 1 ? '~' + P.length : ''}`] : ['소리로 찾았어요', `맞으면 Ctrl+Alt+${i + 1}`]; };
/** 고른 카드는 커지고 나머지는 내려가며 사라진다 */
function choose(box, i) { [...box.children].forEach((c, j) => c.classList.add(i == null ? 'bye' : i === j ? 'hit' : 'bye')); }
function setColors(el, c) { for (const k of ['a', 'al', 'ad', 'ad2', 'dk']) el.style.setProperty('--' + k, c[k]); }
