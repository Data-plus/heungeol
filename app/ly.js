// 가사 세 줄을 그리는 공용 함수
const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const THEMES = [['anime', '애니 자막'], ['karaoke', '노래방'], ['card', '앨범 카드'], ['neon', '네온'], ['pen', '손글씨'], ['story', '명조']];
// 색 채우기: kf = [[글자 비율, 줄 시작부터 몇 초], …]. el = 줄이 시작된 지 몇 초(음수면 아직)
function sing(f, l, el, o) {
  const D = Math.max(0.3, l.dur || 2), at = (x) => `inset(-90% ${(100 - x * 100).toFixed(1)}% -90% 0)`; const fr = [{ offset: 0, clipPath: 'inset(-90% 100% -90% 0)' }];
  for (const [x, t] of l.kf || []) if (t < D - 0.05) fr.push({ offset: t / D, clipPath: at(x) }); fr.push({ offset: 1, clipPath: 'inset(-90% -4% -90% 0)' });
  const a = f.animate(fr, { duration: (D * 1000) / (o.rate || 1), delay: (-(el || 0) * 1000) / (o.rate || 1), fill: 'both' }); if (o.paused) a.pause();
}
const MOVE = 760, EASE = 'cubic-bezier(.42,.02,.18,1)', FADE = 560, STEP = 36; // 줄이 넘어가는 시간(ms). 천천히 떠나서 살며시 멈춘다. STEP: 아랫줄은 이만큼씩 늦게 따라온다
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
/* 눈에 보이는 글자의 진하기: 줄 투명도와 글자색 투명도를 곱한 것. 카드 모양은 부르기 전 글자가 반투명이라, 줄 투명도만 이으면 넘어가는 순간 어두워졌다 밝아진다 */
const inkOf = (r) => { const b = r.querySelector('.b'), f = r.querySelector('.f'), m = b && getComputedStyle(b).color.match(/[\d.]+/g); return f && !/100%/.test(getComputedStyle(f).clipPath) ? 1 : m?.length > 3 ? +m[3] : 1; };
const rowsIn = (box) => [...box.querySelectorAll('.row')].filter((r) => !r.classList.contains('bye'));
function snap(box) {
  const b = box.getBoundingClientRect(), e = edge(box) * b.width; return rowsIn(box).map((el) => { const n = el.firstChild, q = n.getBoundingClientRect(), r = el.getBoundingClientRect(); return { el, k: el.dataset.k, cx: q.left + q.width / 2 - b.left - e, cy: q.top + q.height / 2 - b.top, top: r.top - b.top, left: r.left - b.left - e, w: r.width, fs: parseFloat(getComputedStyle(n).fontSize) * (q.height / (n.offsetHeight || 1)), op: +getComputedStyle(el).opacity, ink: inkOf(el) }; });
}
function glide(box, from, since) {
  const t = Math.max(0, since), b = box.getBoundingClientRect(), e = edge(box) * b.width, used = new Set(), run = (e, fr, p) => { const a = e.animate(fr, { duration: MOVE, easing: EASE, fill: 'backwards', ...p }); a.currentTime = t; return a; };
  let nth = 0; const now = rowsIn(box).map((el) => { const n = el.firstChild, q = n.getBoundingClientRect(); return { el, n, q, op: +getComputedStyle(el).opacity, ink: inkOf(el), late: el.classList.contains('next') ? ++nth * STEP : 0, fs: parseFloat(getComputedStyle(n).fontSize) }; }); // 먼저 다 잰 다음에 움직인다
  for (const x of now) {
    const { el, n, q } = x, old = el.dataset.k && from.find((y) => y.k === el.dataset.k && !used.has(y));
    if (old) {
      used.add(old); const s = old.fs / x.fs; n.style.transformOrigin = '50% 50%'; run(n, [{ transform: `translate(${(old.cx - (q.left + q.width / 2 - b.left - e)).toFixed(2)}px,${(old.cy - (q.top + q.height / 2 - b.top)).toFixed(2)}px) scale(${s.toFixed(4)})` }, { transform: 'none' }], { delay: x.late });
      if (!el.left) run(el, [{ opacity: Math.min(1, (old.op * old.ink) / x.ink) }, { opacity: x.op }], { delay: x.late });
      const sm = el.querySelector('small'); if (sm) run(sm, [{ opacity: 0 }, { opacity: 0, offset: 0.34 }, { opacity: getComputedStyle(sm).opacity }], { easing: 'linear' });
    } else { if (!el.left) run(el, [{ opacity: 0 }, { opacity: x.op }], { delay: x.late }); if (el.dataset.k) run(n, [{ transform: 'translateY(.7em)' }, { transform: 'none' }], { delay: x.late }); }
  }
  for (const y of from) { // 없어지는 줄. 이어지는 줄이라도 밑에 달린 원문은 따로 흐려진다
    const kept = used.has(y), sm = y.el.querySelector('small'); if ((kept && !sm) || t > MOVE * 0.6 || (!kept && !y.el.textContent.trim() && !y.el.querySelector('.dots'))) continue;
    const g = y.el; g.classList.add('bye'); g.style.cssText = `position:absolute;margin:0;top:${y.top.toFixed(1)}px;left:calc(${edge(box) * 100}% + ${y.left.toFixed(1)}px);width:${y.w.toFixed(1)}px;max-width:none;pointer-events:none`; if (kept) g.firstChild.style.visibility = 'hidden';
    box.append(g); for (const a of g.getAnimations()) if (a.effect.getKeyframes().some((k) => 'opacity' in k)) a.cancel();
    const a = run(g, kept ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: y.op, transform: 'none' }, { opacity: 0, transform: 'translateY(-.45em)' }], { duration: MOVE * (kept ? 0.3 : 0.62), fill: 'both' }); a.onfinish = () => g.remove();
  }
}
/* 움직이는 효과를 꺼 둔 때: 자리는 바로 바뀌되 0.26초 동안만 스며들듯 나타난다. 그 뒤로는 다시 그리지 않는다 */
function melt(box, id) { if (box.melt === id) return; const first = box.melt == null; box.melt = id; if (first) return; for (const r of rowsIn(box)) { const o = +getComputedStyle(r).opacity; r.animate([{ opacity: o * 0.4 }, { opacity: o }], { duration: 260, easing: 'ease-out' }); } }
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
  const step = box.step && T - box.step.t < MOVE + STEP * 3 ? box.step : null; o = { ...o, since: box.step ? T - box.step.t : 1e9 };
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
  if (step) glide(box, step.from, T - step.t); else if (o.still && o.glide !== false && !calmQ.matches) melt(box, o.jump + ':' + L.i);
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
 * 이미 놓인 카드는 그대로 두고 달라진 것만 고친다. 새 카드가 들어오면 있던 카드는 옆으로 밀린다(slideDeck)
 */
function drawDeck(box, picks, pick) {
  const id = (x) => x.title + '|' + x.artist, k = JSON.stringify(picks.map(id)); box.classList.add('deck');
  if (box.dataset.deck !== k) {
    for (const c of box.querySelectorAll('.gone')) c.remove(); const old = box.dataset.deck ? [...box.children].filter((c) => !/hit|bye/.test(c.className)) : []; box.was = old.length ? { at: new Map(old.map((c) => [c, c.getBoundingClientRect()])), gone: [] } : null; box.dataset.deck = k;
    const make = (x, i) => { const c = mk(pick ? 'button' : 'div', 'cd'), p = mk('div', 'pic'); c.who = x.artist; c.style.setProperty('--k', box.was ? 0 : i); let h = 0; for (const y of x.title + x.artist) h = (h * 31 + y.codePointAt(0)) % 360; c.style.setProperty('--h', h); p.append(mk('i')); c.append(p, mk('kbd'), mk('b'), mk('small', '', x.artist)); return c; };
    const used = new Set(), take = (f) => { const c = old.find((c, j) => !used.has(c) && f(c, j)); if (c) used.add(c); return c; }, hit = picks.map((x) => take((c) => c.who === x.artist && c.querySelector('b').textContent === x.title)), L = picks.map((x, i) => hit[i] || take((c, j) => j === i && c.who === x.artist) /* 이름만 더 나은 것으로 바뀐 같은 카드 */ || make(x, i)); if (box.was && !L.some((c) => old.includes(c))) box.was = null; for (const c of [...box.children]) if (!L.includes(c)) { if (box.was && old.includes(c)) box.was.gone.push(c); c.remove(); } L.forEach((c, i) => { if (box.children[i] !== c) box.insertBefore(c, box.children[i] || null); });
  }
  box.classList.toggle('solo', picks.length === 1); box.style.setProperty('--n', picks.length);
  picks.forEach((x, i) => { const c = box.children[i], p = c.firstChild; c.querySelector('kbd').textContent = i + 1; { const b = c.querySelector('b'); if (b.textContent !== x.title) b.textContent = x.title; } if (pick) { c.type = 'button'; c.title = [x.title, x.sub, x.artist].filter(Boolean).join(' / '); c.onclick = () => pick(i, c); }
    if (x.pic && !p.querySelector('img')) { const m = mk('img'); m.alt = ''; m.onload = () => tint(m, c); m.src = x.pic; p.append(m); }
    if (!!x.heard !== c.classList.contains('ear')) { c.classList.toggle('ear', !!x.heard); if (x.heard) c.append(mk('em', '', '소리로 찾음')); else c.querySelector('em')?.remove(); } });
}
/** 카드가 늘거나 빠졌을 때의 움직임: 있던 카드는 전에 있던 자리에서 밀려나고, 새 카드는 오른쪽에서 들어온다. 묶음이 제자리를 잡은 뒤에 부른다 */
function slideDeck(box) {
  const w = box.was; box.was = null; if (!w) return; const B = box.getBoundingClientRect(), E = { duration: 560, easing: 'cubic-bezier(.3,.9,.25,1)' };
  for (const c of box.children) { const a = w.at.get(c), b = c.getBoundingClientRect(); for (const x of c.getAnimations()) if (x.animationName === 'deal') x.cancel(); if (calm.matches) continue;
    if (a) { c.style.transformOrigin = '0 0'; c.animate([{ transform: `translate(${(a.left - b.left).toFixed(1)}px,${(a.top - b.top).toFixed(1)}px) scale(${(a.width / b.width).toFixed(4)})` }, { transform: 'none' }], E).onfinish = () => (c.style.transformOrigin = ''); }
    else c.animate([{ opacity: 0, transform: `translateX(${Math.round(b.width * 0.7)}px) scale(.94)` }, { opacity: 1, offset: 0.6 }, { opacity: 1, transform: 'none' }], { ...E, delay: 70, fill: 'backwards' }); }
  if (!calm.matches) for (const c of w.gone) { const a = w.at.get(c); c.style.cssText += `;position:absolute;margin:0;left:${a.left - B.left}px;top:${a.top - B.top}px;width:${a.width}px;height:${a.height}px;animation:none;pointer-events:none`; c.classList.add('gone'); box.append(c); c.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${Math.round(-a.width * 0.6)}px) scale(.94)` }], { ...E, duration: 380, fill: 'forwards' }).onfinish = () => c.remove(); }
}
/** 카드 묶음 위에 적는 말과 누를 키 */
const deckSay = (P, q) => { if (q?.one) return [q.again ? '다시 들어도 이 노래로 들려요' : '이 노래 맞나요?', ''];  const i = P.findIndex((x) => x.heard); return i < 0 ? ['이 중에 있나요?', `Ctrl+Alt+1${P.length > 1 ? '~' + P.length : ''}`] : ['소리로 찾았어요', `맞으면 Ctrl+Alt+${i + 1}`]; };
/** 고른 카드는 커지고 나머지는 내려가며 사라진다 */
function choose(box, i) { [...box.children].forEach((c, j) => c.classList.add(i == null ? 'bye' : i === j ? 'hit' : 'bye')); }
/* ── 카드가 펼쳐지는 움직임: 뽑힌 카드가 옆으로 쫙 펴지면서 그대로 다음 상자(가사, 싱크 맞추는 중, 곡 카드)가 된다. 알약이 가사로 바뀔 때도 같다. 한 번뿐이라 움직이는 효과를 꺼 두었어도 보여 준다 ── */
const OPEN = 680, SPREAD = 'linear(0,.083 4%,.261 9%,.459 14%,.638 19%,.782 24%,.885 30%,.954 36%,.995 43%,1.014 50%,1.019 57%,1.014 65%,1.006 75%,1.001 87%,1)';
/* 떠나는 상자의 지금 모습을 떠 둔다. pic: 그 안의 그림 */
function shoot(el, pic) {
  const r = el.getBoundingClientRect(), k = r.width / (el.offsetWidth || 1), c = getComputedStyle(el), b = el.cloneNode(true), im = pic?.querySelector('img[src]'), p = im && pic.getBoundingClientRect(); if (im) b.querySelector(pic.className === 'pic' ? '.pic' : '.wc')?.classList.add('out'); for (const x of [b, ...b.querySelectorAll('[id]')]) x.removeAttribute('id'); if (el.id === 'wait') b.className = 'wcp full';
  b.style.cssText += `;left:0;top:0;width:${el.offsetWidth}px;height:${el.offsetHeight}px;transform:scale(${k.toFixed(4)})`; return { r, k, b, deck: el.classList.contains('cd'), t: c.getPropertyValue('--t'), bg: c.background, rad: parseFloat(c.borderTopLeftRadius) * k, src: im?.src, p: p && { left: p.left, top: p.top, width: p.width, height: p.height }, pr: pic && (pic.className === 'pic' ? [1, 1, 0, 0].map((x) => x * parseFloat(c.borderTopLeftRadius) * k) : Array(4).fill(parseFloat(getComputedStyle(pic).borderTopLeftRadius) * k)) };
}
/** s(shoot으로 떠 둔 상자)가 T 자리로 펼쳐지며 T가 된다. box: T에 바탕이 있는지, cv: T 안에서 그림이 앉을 곳, done: 끝났을 때. 반환: {until, aim(), end()} */
function spread(s, T, { box, cv, done }) {
  const g = mk('div'), to = mk('div', 'to'), sk = mk('div', 'sk' + (s.deck ? ' deck' : '')), px = (o) => `${o.toFixed(1)}px`; g.id = 'mo'; g.style.background = s.bg; if (s.t) g.style.setProperty('--t', s.t); sk.append(s.b); g.append(to, sk); let mp = null, pa = null; if (s.src) { const i = mk('img'); i.src = s.src; i.alt = ''; mp = mk('div'); mp.id = 'mp'; if (s.t) mp.style.setProperty('--t', s.t); mp.append(i, mk('u')); mp.lastChild.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OPEN * 0.3, fill: 'forwards' }); }
  document.body.prepend(g); /* 글자는 펼쳐지는 몸통 위에 얹힌다 */ const c = getComputedStyle(T); T.style.animation = 'none'; /* 제 등장 움직임은 쓰지 않는다. 다음에 다시 나올 때 되돌린다 */ to.style.background = c.background; to.style.boxShadow = c.boxShadow;
  if (mp) { if (cv && cv.offsetWidth) document.body.append(mp); else g.after(mp); } /* 그림이 앉을 자리가 없는 글자 모양이면 글자 밑에서 흐려진다 */
  const at = (q, rad) => ({ left: px(q.left), top: px(q.top), width: px(q.width), height: px(q.height), borderRadius: [].concat(rad).map(px).join(' ') }), E = { duration: OPEN, easing: SPREAD, fill: 'both' };
  /* 도중에 도착할 곳의 크기가 바뀌면(줄이 넘어감) 그쪽으로 다시 겨눈다 */
  const frames = () => { const q = T.getBoundingClientRect(), i = cv && cv.offsetWidth ? cv.getBoundingClientRect() : null, h = s.p && Math.min(s.p.height, q.height); return [[at(s.r, s.rad), at(q, parseFloat(getComputedStyle(T).borderTopLeftRadius) || q.height / 4)], s.p && [at(s.p, s.pr), i ? at(i, cv.tagName === 'IMG' && !cv.className ? [16, 0, 0, 16] : Array(4).fill(parseFloat(getComputedStyle(cv).borderTopLeftRadius) || 0)) : at({ left: q.left, top: q.top, width: h, height: h }, [q.height / 4, 0, 0, q.height / 4])], [s.r, q].map((z, j) => ({ clipPath: `inset(${px(z.top - q.top)} ${px(q.right - z.right)} ${px(q.bottom - z.bottom)} ${px(z.left - q.left)}${j && !box ? '' : ` round ${px(j ? parseFloat(getComputedStyle(T).borderTopLeftRadius) || 0 : s.rad)}`})` }))]; };
  const [gf, pf, cf] = frames(), ga = g.animate(gf, E), ca = T.animate(cf, { ...E, fill: 'backwards' }); if (mp) { pa = mp.animate(pf, E); if (T.classList.contains('pop') && cv && cv.offsetWidth) { mp.style.mask = 'linear-gradient(90deg,#000 62%,transparent) no-repeat'; mp.animate([{ maskSize: '165% 100%' }, { maskSize: '100% 100%' }], E); } } if (cv && mp) cv.style.visibility = 'hidden';
  sk.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OPEN * 0.3, easing: 'ease-in', fill: 'both' }); to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN * 0.6, easing: 'ease-in-out', fill: 'both' });
  const ta = T.animate([{ opacity: 0 }, { opacity: 0, offset: 0.16 }, {}], { duration: OPEN * 0.72, easing: 'linear' }); if (s.deck) g.animate([{ boxShadow: '0 0 0 3px var(--al),0 16px 36px rgba(0,0,0,.46)' }, { boxShadow: '0 0 0 0 transparent,0 14px 34px rgba(0,0,0,.34)' }], { duration: OPEN * 0.45, easing: 'ease-out' }); if (mp && !(cv && cv.offsetWidth)) mp.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: OPEN * 0.75, fill: 'both' });
  const fa = g.animate(box ? [{ opacity: 1 }, { opacity: 1, offset: 0.84 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0, offset: 0.9 }, { opacity: 0 }], { duration: OPEN * 1.1, fill: 'both' });
  let on = true; const me = { until: performance.now() + OPEN, aim() { if (!T.offsetWidth) return me.end(); const [a, b, k] = frames(); ga.effect.setKeyframes(a); pa?.effect.setKeyframes(b); ca.effect.setKeyframes(k); }, end() { if (!on) return; on = false; fa.onfinish = null; ta.cancel(); ca.cancel(); g.remove(); mp?.remove(); if (cv) cv.style.visibility = ''; done?.(); } }; fa.onfinish = me.end;
  ga.onfinish = () => { if (cv && on) { cv.style.visibility = ''; if (cv.offsetWidth) mp?.remove(); } }; /* 날아온 그림이 제자리에 앉으면 진짜 그림으로 바꾼다 */ return me;
}
function setColors(el, c) { for (const k of ['a', 'al', 'ad', 'ad2', 'dk']) el.style.setProperty('--' + k, c[k]); }
