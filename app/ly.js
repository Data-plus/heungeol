// 가사 세 줄을 그리는 공용 함수
const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const THEMES = [['anime', '애니 자막'], ['karaoke', '노래방'], ['card', '앨범 카드'], ['neon', '네온'], ['pen', '손글씨'], ['story', '명조']];
// 색 채우기: kf = [[글자 비율, 줄 시작부터 몇 초], …]. el = 줄이 시작된 지 몇 초(음수면 아직)
function sing(f, l, el, o) {
  const D = Math.max(0.3, l.dur || 2), at = (x) => `inset(-90% ${(100 - x * 100).toFixed(1)}% -90% 0)`; const fr = [{ offset: 0, clipPath: 'inset(-90% 100% -90% 0)' }];
  for (const [x, t] of l.kf || []) if (t < D - 0.05) fr.push({ offset: t / D, clipPath: at(x) }); fr.push({ offset: 1, clipPath: 'inset(-90% -4% -90% 0)' });
  const a = f.animate(fr, { duration: (D * 1000) / (o.rate || 1), delay: (-(el || 0) * 1000) / (o.rate || 1), fill: 'both' }); if (o.paused) a.pause();
}
function lyRow(l, c, o) {
  const r = mk('div', 'row ' + c), n = mk('span', 'ln'); n.append(mk('span', 'b', l ? l.ko : ' '));
  const el = c === 'cur' ? o.el : o.pel, go = l?.ko && o.sweep !== false && (c === 'cur' || (c === 'prev' && l.dur && el < l.dur)); // 앞줄을 아직 부르는 중이면 앞줄도 이어서 채운다
  if (go) { const f = mk('span', 'f', l.ko); f.setAttribute('aria-hidden', 'true'); if (o.full) f.style.clipPath = `inset(-90% ${100 - o.full}% -90% 0)`; else sing(f, l, el, o); n.append(f); if (c === 'prev') { r.classList.add('on'); if (!o.paused) r.animate([{ opacity: 0.82 }, { opacity: 0.5 }], { duration: 300, delay: Math.max(0, l.dur - el) * 1000, fill: 'forwards' }); } }
  r.append(n); if (c === 'cur' && o.orig && (l?.orig || o.wide)) r.append(mk('small', '', l?.orig || '\u00a0')); return r; // 원문이 없는 줄도 자리는 비워 둬서 높이가 그대로다
}
// 이 곡에서 쓸 가사 폭. 곡이 바뀔 때만 다시 잰다
const wides = new Map();
function wideOf(box, o) {
  const k = [o.theme, o.size, o.wide].join('|'); if (wides.has(k)) return wides.get(k);
  const t = mk('div', box.className); t.style.cssText = box.style.cssText + ';position:absolute;visibility:hidden;width:max-content;max-width:none;left:0;top:0'; const r = lyRow({ ko: o.wide }, 'cur', { sweep: false }); t.append(r); box.parentElement.append(t);
  const w = Math.ceil(r.firstChild.getBoundingClientRect().width); t.remove(); wides.set(k, w); return w;
}
/** o: {theme,rows,orig,size,bg,art,el,sweep,full,wide}, L: {prev,cur,next,next2,count}
 *  wide(그 곡의 긴 줄)를 주면 줄이 바뀌어도 가로세로 크기가 변하지 않는다 */
function drawLy(box, L, o) {
  box.className = `ly t-${o.theme}${o.bg ? ' back' : ''}`; box.style.setProperty('--s0', o.size + 'px'); if (!['neon', 'pen'].includes(o.theme)) box.style.setProperty('--s', o.size + 'px'); else box.style.removeProperty('--s'); box.style.setProperty('--bg', (o.bg || 0) / 100);
  const rows = []; if (o.rows >= 3) rows.push(lyRow(L.prev, 'prev', o));
  if (L.cur) rows.push(lyRow(L.cur, 'cur', o)); else { const r = mk('div', 'row cur'), d = mk('span', 'dots'); for (let i = 0; i < (L.count > 0 && L.count <= 5 ? L.count : 3); i++) { const k = mk('i'); if (!(L.count <= 5)) k.style.opacity = 0.4; d.append(k); } r.append(d); if (o.orig && o.wide) r.append(mk('small', '', '\u00a0')); rows.push(r); }
  rows.push(lyRow(L.next, 'next', o)); if (o.rows >= 4) rows.push(lyRow(L.next2, 'next', o));
  const card = o.theme === 'card', g = mk('div', 'rows'); g.append(...rows); box.replaceChildren(); if (card) { const i = mk('img', 'cv'); i.alt = ''; if (o.art) i.src = o.art; box.append(i); } box.append(g);
  let max = (o.max || box.parentElement.clientWidth) - (card ? o.size * 5 : o.size * 0.6 + (o.bg ? o.size * 1.6 : 0)); box.style.width = '';
  if (o.wide) { max = Math.min(max, Math.max(o.size * 8, wideOf(box, o))); if (card) g.style.width = max + 'px'; else { const c = getComputedStyle(box); box.style.width = max + parseFloat(c.paddingLeft) + parseFloat(c.paddingRight) + 'px'; } }
  // 유난히 긴 줄은 그 줄 글자만 줄이고, 그래도 길면 같은 높이 안에서 두 줄로
  for (const r of rows) { const n = r.firstChild, w = n.getBoundingClientRect().width; if (w > max + 1) { const k = max / w, lh = parseFloat(getComputedStyle(r).lineHeight); if (k > 0.6) { n.style.fontSize = Math.floor(k * 1000) / 1000 + 'em'; n.style.lineHeight = lh + 'px'; } else { r.classList.add('wrap'); n.style.cssText = `max-width:${max}px;font-size:${Math.min(0.52, k * 1.75).toFixed(3)}em;line-height:${lh / 2}px`; } } }
}
function setColors(el, c) { for (const k of ['a', 'al', 'ad', 'ad2', 'dk']) el.style.setProperty('--' + k, c[k]); }
