const $ = (i) => document.getElementById(i); let d = null, lk = '', editing = false, rec = null, held = false, late = null, later = 0, flight = null, resKey = '', artUrl = null, artData = null, guide = false, themeKey = '', pvKey = '', chKey = '', lastJ = '', booted = false, fastT = null, okShown = false, minDone = null;
const call = (...a) => hum.call(...a), refresh = () => { lastJ = ''; return tick(); }, set = (o) => { if (d) { Object.assign(d.cfg, o); controls(); pad(); } return call('set', o).then(refresh); }, /* 누르는 즉시 화면부터 바꾼다 */ act = (k) => call('act', k).then(refresh);
const keyName = (k) => (k || '없음').replace('Control', 'Ctrl').replace('Right', '→').replace('Left', '←').replace('Up', '↑').replace('Down', '↓').replace(/\+/g, ' + '), mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${p}` : `${m}:${p}`; };
const unit = (i) => (i.dataset.r === 'size' ? i.value + 'px' : i.dataset.r === 'lead' ? (+i.value).toFixed(1) + '초' : i.value + '%'), fillOf = (i) => i.style.setProperty('--p', (i.value - i.min) / (i.max - i.min));
const on = (b, f) => { b.onclick = f; return b; }, keep = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} }, kept = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ROOT = document.documentElement, EASE_UI = 'cubic-bezier(.32,.06,.12,1)';

/* 늘어났다 붙는 움직임: 가는 쪽을 먼저 알려 주고 자리를 바꾼다 */
function slide(el, at, put) { const was = el.at; if (was === at) return; el.dataset.go = was != null && at > was ? 'r' : 'l'; el.at = at; put(); }
/* 숫자가 바뀌면 커지는 쪽으로 굴러간다 */
function roll(box, text, up) {
  const a = box.lastElementChild; if (a && a.textContent === text) return; const b = mk('span', '', text); if (!a || calm.matches || !booted) { box.replaceChildren(b); return; }
  const o = { duration: 420, easing: 'cubic-bezier(.3,1.35,.5,1)' }, y = up ? 1 : -1; for (const x of [...box.children].slice(0, -1)) x.remove(); a.style.cssText = 'position:absolute;inset:0'; box.append(b);
  a.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${-70 * y}%)`, opacity: 0 }], { duration: 240, easing: 'ease-in', fill: 'forwards' }).finished.then(() => a.remove(), () => {}); b.animate([{ transform: `translateY(${70 * y}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], o);
}
/* 커버를 작게 줄여 한 번만 흐리게 그려 둔다. 창에 살아 있는 blur 필터를 두지 않으려는 것 */
function backdrop(data) {
  const g = $('gla'); if (!data) { g.classList.remove('on'); return; }
  const im = new Image(); im.onload = () => { if (artData !== data) return; const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); x.filter = 'blur(10px) saturate(1.3) brightness(.66)'; x.drawImage(im, -20, -20, 136, 136); g.style.backgroundImage = `url(${c.toDataURL('image/jpeg', 0.82)})`; g.classList.add('on'); }; im.src = data;
}
const onArt = (x) => { if (held) return void (late = x); /* 카드가 뽑히는 동안 온 그림은 펼쳐질 때 바꾼다 */ artUrl = x.url; artData = x.data; setColors(ROOT, x.colors); for (const k of ['bg1', 'ink']) if (x.colors[k]) ROOT.style.setProperty('--' + k, x.colors[k]); keep('colors', JSON.stringify(x.colors)); backdrop(x.data); if (x.data) $('cov').src = x.data; else $('cov').removeAttribute('src'); themeKey = pvKey = ''; if (d) { themes(); idle(); } }; hum.on('art', onArt);

function setup() {
  const s = $('setup'), need = (!d.linked && !d.soon) || d.extOld || guide; $('now').hidden = $('lines').hidden = need; s.hidden = !need; document.body.classList.toggle('guide', need);
  const k = JSON.stringify([need, d.linked, d.extOld, d.seen, d.portFail]); if (!need || s.dataset.k === k) return; s.dataset.k = k; s.replaceChildren();
  s.append(mk('h1', '', d.portFail ? '흥얼이 이미 켜져 있거나, 다른 프로그램이 연결 통로를 쓰고 있어요' : d.extOld ? '확장을 새 버전으로 바꿔 주세요' : d.linked ? '브라우저와 연결돼 있어요' : d.seen ? '브라우저를 기다리고 있어요' : '브라우저에 확장만 넣으면 끝나요'));
  s.append(mk('p', 'say', d.seen && !d.linked && !d.extOld ? '브라우저를 켜고 유튜브를 열면 자동으로 이어집니다. 이미 열려 있다면 그 탭을 새로고침하세요. 확장을 지웠다면 아래 순서로 다시 넣으면 됩니다.' : d.linked && !d.extOld ? '다른 브라우저에도 넣으려면 같은 순서로 하면 됩니다.' : '한 번만 해 두면 됩니다. 1분쯤 걸려요.'));
  const ol = mk('ol'); const li = (n, t, p, ...x) => { const l = mk('li'), b = mk('div'); b.append(mk('b', '', t), mk('p', '', p), ...x); l.append(mk('i', '', n), b); ol.append(l); };
  const bs = mk('div', 'bs'); for (const b of d.browsers.length ? d.browsers : [{ id: 'chrome', name: '크롬' }]) { const x = on(mk('button', '', `${b.name} 열기`), async () => { await call('openBrowser', b.id); x.textContent = `복사했어요. ${b.name} 주소창에 붙여넣고 Enter`; }); bs.append(x); }
  li('1', '유튜브를 보는 브라우저에서 확장 관리 화면을 엽니다', '버튼을 누르면 주소를 복사해 드립니다.', bs);
  li('2', '오른쪽 위 ‘개발자 모드’를 켭니다', '이미 켜져 있으면 넘어가세요.');
  const dr = mk('div'); dr.id = 'drag'; dr.draggable = true; const im = mk('img'); im.src = 'icon.png'; im.alt = ''; im.draggable = false; dr.append(im, '이걸 확장 관리 화면으로 끌어다 놓으세요'); dr.ondragstart = (e) => { e.preventDefault(); hum.drag(); };
  li('3', '확장을 넣습니다', '끌어다 놓기가 안 되면 폴더를 열어 직접 고르세요.', dr, on(mk('button', 'lnk', '폴더 경로 복사하고 열기'), () => call('extFolder')));
  s.append(ol); if (d.linked && !d.extOld) s.append(on(mk('button', '', '돌아가기'), () => { guide = false; refresh(); }));
}
function head() {
  const s = d.song, n = s?.nm, v = d.video, L = v?.list?.length || 0; $('ear').hidden = !(v && ((v.listening && !s) || v.finding)); $('cov').hidden = !(s || d.ask);
  { const b = $('rest'), p = !!d.off; document.body.classList.toggle('off', p); b.setAttribute('aria-pressed', String(p)); $('restt').textContent = p ? '다시 시작' : '일시정지'; const k = d.cfg.keys.pause && !d.badKeys.includes('pause') ? ` (${keyName(d.cfg.keys.pause)})` : ''; b.title = (p ? '다시 듣고 가사를 띄웁니다' : '흥얼만 멈춥니다. 유튜브는 그대로 나옵니다') + k; b.setAttribute('aria-label', p ? '다시 시작' : '일시정지'); }
  $('statet').textContent = d.off ? '일시정지' : !v ? '기다리는 중' : v.finding && !v.paused ? ({ where: '노래에 맞추는 중', ear: '노랫소리에 맞추는 중', write: '들으면서 가사를 만드는 중' })[v.finding.how] : v.medley ? (s && L > 1 && v.ci >= 0 ? `모음 영상 ${v.ci + 1}/${L}` : '모음 영상') : '한 곡 영상';
  $('not').hidden = !s || !!d.ask; { const b = $('back'), u = d.undo; b.hidden = !u; if (u) { b.title = `방금 나오던 ‘${u}’ 가사로 되돌리기`; b.setAttribute('aria-label', b.title); } } $('ttl').textContent = d.off ? '쉬고 있어요' : n?.main || s?.title || (v ? (d.ask ? '어떤 노래인지 확인하고 있어요' : d.lost && !d.lost.soft ? '어떤 노래일까요?' : v.paused ? '영상이 멈춰 있어요' : '노래를 듣고 있어요') : '유튜브에서 노래를 틀어 보세요'); $('sub').textContent = d.off ? '듣지도 찾지도 않습니다' : n?.sub || (!s && v ? v.title : ''); $('art').textContent = n?.artist || s?.artist || (!s && v ? v.channel || '' : '');
  { const F = v?.finding, g = $('wg'); g.hidden = !F; if (F) g.style.setProperty('--v', Math.max(0.05, F.p)); }
  ask();
}
/* 단추 앞에 붙는 그림. 자리가 아주 좁으면 글은 숨고 그림만 남는다 */
const MARK = { yes: 'M3.2 8.6l3.1 3.1 6.5-7.2', no: 'M4.4 4.4l7.2 7.2M11.6 4.4l-7.2 7.2' }, mark = (k) => { const N = 'http://www.w3.org/2000/svg', g = document.createElementNS(N, 'svg'), p = document.createElementNS(N, 'path'); g.setAttribute('viewBox', '0 0 16 16'); g.setAttribute('aria-hidden', 'true'); p.setAttribute('d', MARK[k]); g.append(p); return g; };
/* 카드를 고르면: 뽑히는 동안(0.24초) 화면을 붙잡아 두었다가, 그 카드가 위쪽 노래 이름 자리로 펼쳐진다. 단축키로 골랐거나 저절로 시작했을 때도 같다 */
function pull(l, i, act) { if (held) return; choose(l, i); held = true; const t = Date.now(); Promise.race([Promise.resolve(act()).catch(() => {}), new Promise((ok) => setTimeout(ok, 5000))]).then(() => setTimeout(() => { held = false; if (late) onArt(late); late = null; refresh(); }, calm.matches ? 0 : Math.max(0, 240 - (Date.now() - t)))); }
function picked(a) { const c = !calm.matches && booted && d.song && !a.hidden && (a.querySelector('.cd.hit') || (a.asked && [...a.querySelectorAll('.cd:not(.gone)')].find((x) => x.querySelector('b').textContent === (d.song.nm?.main || d.song.title)))); return c ? shoot(c, c.querySelector('.pic')) : null; }
function alight(s) { const T = $('now'), cv = $('cov'); flight?.end(); if (!d.song || T.hidden || !T.offsetWidth) return; if (s.src && d.song.art !== artUrl) cv.src = s.src; /* 진짜 그림이 올 때까지 카드에 있던 그림을 쓴다 */ flight = spread(s, T, { box: false, cv, done: () => (flight = null) }); if (document.body.classList.contains('fold')) { const y = s.rem - $('rem').getBoundingClientRect().top; if (Math.abs(y) > 2) $('rem').animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 380, easing: EASE_UI }); } $('lines').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 0, transform: 'translateY(10px)', offset: 0.42 }, { opacity: 1, transform: 'none' }], { duration: OPEN * 1.25, easing: 'ease-out' }); }
/* 묻는 상자: 이 노래 맞나요 / 이 중에 있나요(세 곡) / 제목을 적어 주세요 / 다른 노래 찾기(swap). 다른 노래를 고르기 전까지는 지금 노래를 건드리지 않는다 */
let swap = null; const swapTo = (v) => { swap = v ? d.song?.lyricId ?? null : null; ask(); fit(); if (v) $('lostq')?.focus(); };
function ask() {
  if (swap != null && (d.ask || d.lost || d.song?.lyricId !== swap)) swap = null; const W = swap != null; $('not').setAttribute('aria-expanded', String(W)); const a = $('askbox'), q = d.ask, L = d.lost || (W ? { q: '', soft: true } : null), kn = (k) => (d.cfg.keys[k] && !d.badKeys.includes(k) ? keyName(d.cfg.keys[k]) : ''), k = JSON.stringify(q ? [!!q.one, q.title, q.sub, q.artist, q.picks?.map((x) => [x.title, x.artist]), kn('yes'), kn('no')] : L ? ['lost', W, d.video?.title, L.q] : null); if (a.dataset.k === k) { if (q?.picks && a.deck) { drawDeck(a.deck, q.picks, a.pick); a.say(q); } return; }
  const shot = q || L ? null : picked(a); a.asked = !!q; if (shot) { shot.rem = $('rem').getBoundingClientRect().top; later = Date.now() + 200; setTimeout(fit, 210); /* 접은 창은 카드가 올라간 다음에 줄인다 */ queueMicrotask(() => alight(shot)); } a.dataset.k = k; a.hidden = !q && !L; a.className = q ? 'list soft q' + (q.one ? ' one' : '') : !q && L ? (L.soft ? 'list soft' : 'list') : ''; if (a.hidden) return; const line = (x) => [x.sub, x.artist].filter(Boolean).join('  /  '), t = mk('div'), btn = (x, key, f) => { const b = on(mk('button', key), f); if (MARK[key]) b.append(mark(key)); b.append(mk('span', '', x)); if (kn(key)) { b.append(mk('kbd', '', kn(key))); b.title = `${x} (${kn(key)})`; } else if (key) b.title = x; if (key) b.setAttribute('aria-label', x); return b; }, g = mk('p', 'ab');
  if (q) {
    const hb = mk('b'), tip = mk('span', 'tip'), tiny = mk('span', 'tip s'); /* tiny: 좁은 창에서 tip 대신 나오는 짧은 말 */ a.say = (x) => { const [s, h] = deckSay(x.picks, x), n = x.picks.findIndex((c) => c.heard) + 1, K = h.replace('맞으면 ', '').replace(/\+/g, ' + '); hb.textContent = s; tip.textContent = x.left ? (x.one ? `대답이 없으면 ${x.left}초 뒤에 시작합니다` : `대답이 없으면 ${x.left}초 뒤에 소리로 찾은 노래로 시작합니다`) : x.one ? '' : `게임 중에는 ${K}`; tiny.textContent = x.left ? `${x.left}초 뒤 ${n ? n + '번으로 ' : ''}시작` : x.one ? '' : K; }; a.say(q); t.append(hb, tip, tiny); const had = a.deck?.isConnected && a.deck.dataset.deck && !a.deck.querySelector('.hit,.bye') ? a.deck : null, l = a.deck = had || mk('div'); a.pick = (i) => pull(l, i, () => call('pick', i)); drawDeck(l, q.picks, a.pick); if (q.one) g.append(btn('맞아요', 'yes', () => a.pick(0))); g.append(btn(q.one ? '아니에요' : '없어요', 'no', () => held || call('none').then(refresh))); if (had) { /* 카드는 그대로 두고 위아래 글만 바꾼다 */ while (a.firstChild !== l) a.firstChild.remove(); while (l.nextSibling) l.nextSibling.remove(); a.prepend(t); a.append(g); slideDeck(l); return fit(); } return a.replaceChildren(t, l, g);
  }
  t.append(mk('b', '', W ? '어떤 노래로 바꿀까요?' : L.soft ? '노래가 나오고 있나요?' : '어떤 노래인지 못 찾았어요'), mk('span', '', W ? '고르기 전까지는 지금 가사가 그대로 나옵니다.' : '제목이나 가수를 적으면 바로 찾아 드려요. 번역된 제목도 됩니다.'));
  const f = mk('form'), i = mk('input'), l = mk('div', 'pk'); i.type = 'text'; i.value = L.q; i.id = 'lostq'; i.placeholder = '예) 나라는 것 미세스 그린애플'; i.setAttribute('aria-label', '노래 제목이나 가수'); f.append(i, mk('button', '', '찾기'));
  const foot = () => g.replaceChildren(btn('그대로 둘게요', '', () => swapTo(false)), btn('지우고 다시 듣기', '', () => call('notThis').then(refresh)));
  const show = (r) => { l.className = r.length ? '' : 'pk'; delete l.dataset.deck; const P = r.map((x) => ({ title: x.main || x.title, sub: x.sub, artist: x.artist + (x.plain ? ' (싱크 없음)' : '') })), take = (i) => pull(l, i, () => call('chooseId', r[i].id, W).then(() => (swap = null))); drawDeck(l, P, take); r.forEach((x, i) => call('pic', x).then((d) => { if (d && l.isConnected && l.dataset.deck) { P[i].pic = d; drawDeck(l, P, take); } }, () => {})); };
  f.onsubmit = async (e) => { e.preventDefault(); const w = i.value.trim(); if (!w) return; f.did = true; if (!W) g.replaceChildren(); l.className = 'pk'; delete l.dataset.deck; l.replaceChildren(mk('span', '', '찾는 중')); let r = null; try { r = await call('songs', w); } catch {}
    if (!r) return l.replaceChildren(mk('span', '', '찾지 못했습니다. 인터넷 연결을 살펴보고 다시 해보세요.'));
    if (r.length) show(r); else l.replaceChildren(mk('span', '', '맞는 노래가 없습니다. 가수 이름을 같이 적거나 원어 제목으로 적어 보세요.')); if (W) return;
    g.replaceChildren(btn('네이버에서 가사 찾기', '', () => call('webq', w))); if (d.asr.on) g.append(btn('들리는 대로 받아쓰기', '', () => call('scribe').then(refresh))); };
  a.replaceChildren(t, f, l, g); if (W) { foot(); f.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); swapTo(false); $('not').focus(); } }; call('others').then((r) => { if (r?.length && l.isConnected && !f.did) { show(r); fit(); } }, () => {}); }
}
/* 제목 적기 단축키를 눌렀을 때: 묻는 상자가 떠 있으면 거기, 아니면 가사 탭의 찾기 칸 */
let shut = null, fitKey = ''; const setShut = (v) => { if (shut === v) return; shut = v; call('set', { shut: v }); };
/* 창 크기 세 단계. full: 가사와 설정, mid: 노래와 설정, mini: 노래 이름만. 미니에서 갈래를 누르면 mid로 펴지고, 열린 갈래를 한 번 더 누르면 미니로 돌아간다. 고른 크기는 다음에 켤 때도 그대로다 */
const resize = (w) => { if (w !== 'full') setShut(w === 'mini'); set({ fold: w !== 'full' }); shapes(); if (w === 'mid') { tab(panel()?.dataset.p || 'look'); ring(); } };
const open = (t) => { if (document.body.classList.contains('fold')) setShut(false); tab(t); shapes(); if (t === 'song' && d) needs(); };
/* 창이 줄고 느는 동안(0.36초) 글이 출렁이지 않게: 접을 때는 먼저 흐려진 다음 줄고, 펼 때는 창이 거의 커진 다음 나타난다 */
let going = null; const fade = (L, a, o) => L.map((e) => e.animate(a, { easing: EASE_UI, ...o })), relay = () => { lk = ''; lines(); idle(); ink(); ring(); edges(); };
function shapes() {
  const B = document.body.classList, was = B.contains('fold'), f = !!d?.cfg.fold && !B.contains('guide'), w = $('dims'), put = () => { B.toggle('fold', f); B.toggle('shut', f && shut); }; { const k = !f ? 'full' : shut ? 'mini' : 'mid'; w.style.setProperty('--i', ['full', 'mid', 'mini'].indexOf(k)); for (const x of w.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.w === k)); }
  if (going) { if (going.f === f) return; clearTimeout(going.t); for (const a of going.A) a.cancel(); going = null; }
  if (was === f || !booted || calm.matches) { put(); fit(); if (was !== f && booted) relay(); return; }
  const me = (going = { f, A: [] });
  if (f) { me.A = fade([$('lines'), $('idle'), $('rem')], [{ opacity: 1 }, { opacity: 0 }], { duration: 130, fill: 'forwards' }); me.t = setTimeout(() => { going = null; put(); for (const a of me.A) a.cancel(); relay(); fit(); fade([$('rem')], [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 420 }); }, 120); }
  else { call('shape', { fold: false }); me.A = fade([$('rem')], [{ opacity: 1 }, { opacity: 0 }], { duration: 110, fill: 'forwards' }); me.t = setTimeout(() => { going = null; put(); for (const a of me.A) a.cancel(); fitKey = 'false|0'; relay(); fade([$('lines'), $('rem')], [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 340 }); }, 270); }
}
/* 접었을 때 창 높이를 내용에 맞춘다. low: 화면 아래쪽에 자리가 모자랄 때 줄여도 되는 높이(펼친 갈래는 안에서 굴려 본다) */
function fit() {
  if (going || Date.now() < later) return; const B = document.body.classList, f = B.contains('fold'); let h = 0, low = 0;
  if (f) { const K = [...$('stage').children].filter((x) => x.offsetParent), e = K.at(-1); /* 내용 전체 높이. 카드가 미끄러지는 동안 잠깐 삐져나온 몫은 빼려고 놓인 자리로 잰다 */ low = h = $('bar').offsetHeight + (e ? e.offsetTop - K[0].offsetTop + e.offsetHeight + parseFloat(getComputedStyle(e).marginBottom) : 0) + document.querySelector('nav').offsetHeight; if (!shut) { const s = panel(), l = [...s.children].filter((x) => x.offsetParent).at(-1); if (l) h += l.getBoundingClientRect().bottom - s.getBoundingClientRect().top + s.scrollTop + 22; low += Math.min(h - low, 260); } }
  const k = f + '|' + Math.ceil(h); if (k === fitKey) return; fitKey = k; call('shape', { fold: f, h: Math.ceil(h), low: Math.ceil(low), still: !booted || calm.matches });
}
function typeTitle() { const i = $('lostq'); if (i && !$('askbox').hidden) { i.focus(); i.select(); } else { open('song'); $('q').focus(); $('q').select(); } }
/* 위쪽 띠: 연결 상태, 가사 숨김, 새 버전 */
function bar() {
  const l = $('link'); l.classList.toggle('on', d.linked && !d.extOld); const [a, b] = d.portFail ? ['연결 통로를 쓸 수 없어요', '통로 막힘'] : d.extOld ? ['확장을 바꿔야 해요', '확장 바꾸기'] : d.linked ? ['브라우저 연결됨', '연결됨'] : d.soon ? ['브라우저와 연결하는 중', '연결하는 중'] : ['브라우저 기다리는 중', '연결 안 됨']; if (l.title !== a) { l.title = a; $('linkt').replaceChildren(mk('span', 'lg', a), mk('span', 'sm', b)); } $('hid').hidden = !d.hidden;
}
const PV = { i: 'p', prev: { ko: '호시가 미치오 테라시테루' }, cur: { ko: '키미토 우타우 코노 요루와', orig: '君と歌うこの夜は', dur: 3.4 }, next: { ko: '마도오 아케테 카제노 나카' }, next2: { ko: '아시타노 코토와 와스레요오' } };
/* 노래가 없을 때 왼쪽: 지금 고른 모양 미리보기, 또는 영상에 적힌 곡 목록 */
function idle() {
  const v = d.video, box = $('idle'), show = !d.song && !/guide|fold/.test(document.body.className); box.hidden = !show; if (!show) { pvKey = ''; return; }
  const ch = v && v.list.filter((c) => c.title).length >= 2 ? v.list : null; $('chw').hidden = !ch; $('pvw').hidden = !!ch;
  $('say').textContent = d.ask || d.lost ? '' : d.off ? '다른 영상을 편하게 보세요. 다시 시작을 누르면 그때 나오고 있는 영상부터 듣습니다.' : d.note || (!v ? '노래가 나오면 가사가 이 창과 게임 화면에 같이 나옵니다.' : v.paused ? '다시 재생하면 이어서 듣습니다.' : v.medley || ch ? '노래가 시작되면 10초쯤 듣고 찾습니다. 이야기하는 동안에는 가사 없이 기다립니다.' : '10초쯤 듣고 찾습니다. 처음 듣는 노래는 조금 더 걸릴 수 있어요.');
  tips(); if (ch) { pvKey = ''; return chapters(ch, v.ci); }
  const c = d.cfg, S = $('pvs'), W = S.clientWidth, H = S.clientHeight, ps = Math.round(Math.max(16, Math.min(c.size, W / 17, (H - 36) / (1.55 + 0.86 * (c.rows - 1) + (c.orig ? 0.62 : 0)))));
  const k = JSON.stringify([c.theme, c.rows, ps, c.orig, c.bg, c.sweep, c.fx, c.opacity, c.color, c.autoColor, artUrl, W, H]); if (k === pvKey) return; pvKey = k;
  $('pv').style.opacity = c.opacity / 100; drawLy($('pv'), PV, { theme: c.theme, rows: c.rows, size: ps, orig: c.orig, bg: c.bg, art: artData, sweep: c.sweep, still: !c.fx, el: 0, pel: 9, max: W - 28, ...(calm.matches ? { full: 62 } : {}) });
  $('pvc').textContent = ps < c.size ? `미리보기라서 줄여 보여줍니다. 게임 화면에서는 ${c.size}px 크기로 나옵니다.` : '게임 화면 위에 이렇게 나옵니다.';
}
function tips() { /* 게임 중에 쓸 만한 단축키 몇 개 */
  const K = d.cfg.keys, bad = d.badKeys, rows = [['pause', d.off ? '다시 시작' : '일시정지'], ['toggle', '가사 숨기기'], ['faster', '가사 빠르게'], ['slower', '가사 느리게'], ['relisten', '다시 인식']].filter(([k]) => K[k] && !bad.includes(k)), k = JSON.stringify(rows.map(([x, n]) => [K[x], n])), box = $('tips'); box.hidden = !rows.length; if (box.dataset.k === k) return; box.dataset.k = k;
  box.replaceChildren(...rows.map(([x, n]) => { const li = mk('li'); li.append(mk('kbd', '', keyName(K[x])), mk('span', '', n)); return li; }));
}
function chapters(ch, ci) {
  const box = $('chap'), k = JSON.stringify(ch); if (k !== chKey) { chKey = k; box.dataset.ci = ''; box.replaceChildren(...ch.map((c) => { const li = mk('li'); li.append(mk('time', '', mmss(c.start)), mk('span', '', c.title || '제목 없음')); return li; })); }
  const at = ci + '|' + box.clientHeight; if (box.dataset.ci !== String(ci)) { box.dataset.ci = ci;
  [...box.children].forEach((li, i) => { li.className = i === ci ? 'cur' : i < ci ? 'past' : ''; const e = li.querySelector('em'); if (i === ci) { if (!e) li.append(mk('em', '', '지금')); li.setAttribute('aria-current', 'true'); } else { e?.remove(); li.removeAttribute('aria-current'); } }); }
  const cur = box.children[ci]; if (cur && box.dataset.at !== at && box.clientHeight && !box.matches(':hover')) /* 카드가 뜨고 져서 목록 높이가 바뀌었을 때도 지금 곡을 보여 준다 */ { box.dataset.at = at; box.scrollTo({ top: box.scrollTop + cur.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight * 0.3, behavior: calm.matches ? 'auto' : 'smooth' }); }
}
function lines() {
  const box = $('lines'), s = d.song, k = JSON.stringify([s?.lyricId, d.lines.map((l) => l.ko), !!d.video, s?.auto?.text, d.asr.state, d.asr.pct, d.asr.on]); box.hidden = !s || document.body.classList.contains('guide');
  if (k !== lk && !editing) {
    const top = box.scrollTop; lk = k; box.replaceChildren();
    if (s && !d.lines.length) box.append(mk('p', 'say', s.auto?.text ? '가사는 찾았고, 노래를 들으면서 싱크를 맞추고 있어요. 첫 줄이 나오기까지 20초쯤 걸립니다.' : d.asr.state === 'downloading' ? `자동 싱크에 쓸 음성 인식 모델을 내려받고 있어요 (${d.asr.pct}%). 처음 한 번만 받습니다.` : !d.asr.on ? '등록된 가사가 없는 곡이에요. 오른쪽 ‘가사’에서 찾아올 수 있어요.' : '등록된 가사가 없어서 들리는 대로 받아쓰고 있어요. 다음에 들을 때부터 제대로 따라 부를 수 있어요.'));
    if (s && !d.lines.length && !s.auto?.text && d.asr.state !== 'downloading' && !d.asr.on) { const p = mk('p', 'say'); p.append(on(mk('button', 'btn', '가사 찾으러 가기'), () => { tab('song'); $('q').focus(); })); box.append(p); }
    d.lines.forEach((l, i) => { if (!l.orig) return; const r = mk('div', 'l' + (l.fixed ? ' fx' : '')); r.dataset.i = i; const t = mk('div'); t.append(mk('div', 'ko', l.ko)); if (l.orig !== l.ko) t.append(mk('div', 'or', l.orig)); const o = mk('div', 'ops'); o.append(on(mk('button', '', '지금 이 줄'), () => call('syncHere', i)), on(mk('button', '', '독음 고치기'), () => edit(t, l, i))); r.append(t, o); box.append(r); });
    box.scrollTop = top;
  }
  const old = box.querySelector('.cur'), nw = box.querySelector(`[data-i="${d.cur}"]`);
  if (nw && old !== nw) { old?.classList.remove('cur'); nw.classList.add('cur'); if (old) swell(old, nw); if (!editing && !box.matches(':hover')) box.scrollTo({ top: nw.offsetTop - box.offsetTop - box.clientHeight * 0.3, behavior: calm.matches ? 'auto' : 'smooth' }); }
}
/* 부르는 줄은 커지고 지나간 줄은 작아진다. 자리는 바로 바꾸고 보이는 크기만 이어 준다 */
function swell(a, b) { const x = a.querySelector('.ko'), y = b.querySelector('.ko'); if (!x || !y || calm.matches || document.hidden) return; const k = parseFloat(getComputedStyle(y).fontSize) / parseFloat(getComputedStyle(x).fontSize); for (const [e, v] of [[x, k], [y, 1 / k]]) e.animate([{ transform: `scale(${v})` }, { transform: 'none' }], { duration: 340, easing: EASE_UI }); }
function edit(t, l, i) {
  editing = true; const n = mk('input'); n.value = l.ko; n.setAttribute('aria-label', '독음'); t.firstChild.replaceWith(n); n.focus(); n.select();
  const end = async (sv) => { if (!editing) return; editing = false; lk = ''; if (sv && n.value !== l.ko) await call('fixLine', i, n.value); refresh(); };
  n.onkeydown = (e) => { if (e.isComposing) return; if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }; n.onblur = () => end(true);
}
const SAMPLE = { prev: null, cur: { ko: '우타우', orig: '歌う' }, next: null };
function themes() {
  const c = d.cfg, k = JSON.stringify([c.theme, c.autoColor, c.color, artUrl]); if (k === themeKey) return; themeKey = k;
  if (!$('themes').children.length) for (const [id, n] of THEMES) { const b = mk('button', 'th'); b.setAttribute('role', 'radio'); b.dataset.id = id; const sc = mk('span', 'sc scene'); sc.append(mk('div')); b.append(sc, mk('em', '', n)); b.onclick = () => { set({ theme: id }); sing1(b); }; b.onpointerenter = () => sing1(b); $('themes').append(b); } if (!$('ring')) { const r = mk('i'); r.id = 'ring'; $('themes').append(r); }
  for (const b of document.querySelectorAll('.th')) { b.setAttribute('aria-checked', String(b.dataset.id === c.theme)); drawLy(b.firstChild.firstChild, SAMPLE, { theme: b.dataset.id, rows: 1, size: { card: 13, neon: 30, pen: 28 }[b.dataset.id] || 23, orig: false, full: 58, art: artData, max: 150 }); b.firstChild.querySelectorAll('.next').forEach((x) => x.remove()); }
  ring();
}
function ring() { const t = document.querySelector('.th[aria-checked=true] .sc'), r = $('ring'); if (!t || !t.offsetWidth) return; r.style.cssText = `transform:translate(${t.offsetLeft}px,${t.offsetTop}px);width:${t.offsetWidth}px;height:${t.offsetHeight}px`; }
/* 모양을 고르거나 올려다보면 그 글자가 한 번 불린다 */
function sing1(b) { const f = b.querySelector('.f'); if (!f || calm.matches || f.getAnimations().length) return; const at = (v) => ({ clipPath: `inset(-90% ${v}% -90% 0)` }); f.animate([at(100), { ...at(-4), offset: 0.62 }, { ...at(-4), offset: 0.78 }, at(42)], { duration: 1150, easing: 'cubic-bezier(.4,.1,.4,1)' }); }
const SW = ['#FF7EB0', '#FFD24A', '#6FD8FF', '#8DE07A', '#B59BFF', '#FF8A5C'];
function controls() {
  const c = d.cfg; themes();
  document.querySelectorAll('.seg').forEach((g) => { const B = [...g.querySelectorAll('button')], i = Math.max(0, B.findIndex((b) => b.dataset.v === String(c[g.dataset.k] ?? ''))); B.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); const t = g.firstElementChild.firstElementChild; slide(t, i, () => g.style.setProperty('--i', i)); });
  document.querySelectorAll('[data-sw]').forEach((b) => b.setAttribute('aria-checked', String(String(c[b.dataset.sw] ?? '') === b.dataset.on)));
  document.querySelectorAll('[data-r]').forEach((i) => { if (document.activeElement !== i) i.value = c[i.dataset.r]; i.nextElementSibling.textContent = unit(i); fillOf(i); });
  $('pin').setAttribute('aria-pressed', String(!!c.top)); $('swp').hidden = !c.fx; $('cf').hidden = c.autoColor !== false; if (!$('sw').children.length) { for (const x of SW) { const b = on(mk('button'), () => set({ color: x })); b.style.background = x; b.dataset.c = x; b.setAttribute('aria-label', '색 ' + x); $('sw').append(b); } const i = mk('input'); i.type = 'color'; i.title = '다른 색'; i.setAttribute('aria-label', '다른 색'); i.oninput = () => call('set', { color: i.value }); $('sw').append(i); } for (const b of $('sw').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.c === c.color)); if (document.activeElement !== $('sw').lastChild) $('sw').lastChild.value = c.color;
  $('dspf').hidden = d.displays.length < 2; const ds = JSON.stringify(d.displays); if ($('dsp').dataset.k !== ds) { $('dsp').dataset.k = ds; $('dsp').replaceChildren(...d.displays.map((x) => { const o = mk('option', '', x.name + (x.primary ? ' 주 모니터' : '')); o.value = x.id; return o; })); } if (document.activeElement !== $('dsp')) $('dsp').value = c.display ?? d.displays.find((x) => x.primary)?.id;
  if (!rec) { const hk = JSON.stringify([c.keys, d.badKeys]); if ($('hk').dataset.k !== hk) { $('hk').dataset.k = hk; $('hk').replaceChildren(); for (const [k, n] of Object.entries(d.keyNames)) { const s = mk('span', '', n); if (d.badKeys.includes(k)) s.append(mk('small', 'bad', '다른 프로그램이 사용 중')); const b = mk('button', 'btn', keyName(c.keys[k])); b.setAttribute('aria-label', `${n} 단축키 ${keyName(c.keys[k])}. 바꾸려면 누르세요`); b.onclick = () => record(k, b); $('hk').append(s, b); } } }
  const wk = JSON.stringify(d.words); if ($('wl').dataset.k !== wk) { $('wl').dataset.k = wk; $('wl').replaceChildren(...Object.entries(d.words).map(([a, b]) => { const r = mk('div', 'wd'); r.append(mk('span', '', `${a}  ${b}`), on(mk('button', '', '지우기'), () => call('word', a, '').then(refresh))); return r; })); }
  const A = d.asr; $('asr').textContent = A.state === 'downloading' ? `음성 인식 모델을 받는 중입니다 (${A.pct}%).` : A.state === 'error' ? '모델을 받지 못했습니다. 잠시 뒤 다시 받습니다.' : c.precise || A.downloaded ? '노래를 들으면서 줄마다 싱크를 맞춥니다.' : '켜면 음성 인식 모델을 받습니다(250MB).'; $('asr').title = '소리는 이 PC 밖으로 나가지 않습니다';
}
/* 가사를 못 찾은 곡: 세 곡 높이 안에서 굴려 본다. 새로 생긴 곡이 있을 때만 갈래 이름에 점을 찍는다 */
function needs() {
  const N = d.need, box = $('need'), top = N[0]?.id, seen = N.length && !$('p-song').hidden && !document.body.classList.contains('shut'); $('needbox').hidden = !N.length; $('dot').hidden = !N.length || seen || d.cfg.needSeen === top; if (seen && d.cfg.needSeen !== top) { d.cfg.needSeen = top; call('set', { needSeen: top }); }
  const k = JSON.stringify(N.map((x) => x.id)); const edge = () => box.classList.toggle('more', box.scrollHeight - box.scrollTop - box.clientHeight > 4); requestAnimationFrame(edge); if (box.dataset.k === k) return; box.dataset.k = k; $('needn').textContent = N.length; $('needx').hidden = N.length < 2;
  const gone = async (l, id) => { if (!calm.matches) await l.animate([{ opacity: 1, height: l.offsetHeight + 'px' }, { opacity: 0, height: 0 }], { duration: 200, easing: EASE_UI }).finished.catch(() => {}); await call('skip', id); refresh(); };
  box.replaceChildren(...N.map((x) => { const l = mk('li'), t = mk('div'), w = (n, where) => { const b = on(mk('button', 'btn', n), () => call('web', x.id, where)); b.title = `${n}에서 가사 찾기`; return b; }, c = on(mk('button', 'x'), () => gone(l, x.id)); t.title = `${x.title} / ${x.artist}`; t.append(mk('b', '', x.main), mk('small', '', x.main === x.title ? x.artist : `${x.title} / ${x.artist}`)); c.title = '목록에서 치우기'; c.setAttribute('aria-label', `${x.main} 목록에서 치우기`); l.append(t, w('네이버', 'naver'), w('구글', 'google'), c); return l; })); box.onscroll = edge; fit();
}
function pad() {
  const p = $('pad'), c = d.cfg, z = d.screenSize; p.style.aspectRatio = z.width + '/' + z.height; if (!p.hold) { p.firstChild.style.left = c.x * 0.66 + '%'; p.firstChild.style.top = c.y * 0.85 + '%'; } p.setAttribute('aria-valuetext', `가로 ${Math.round(c.x)}%, 세로 ${Math.round(c.y)}%`); $('mv').textContent = d.moving ? '다 옮겼어요' : '끌어서 옮기기';
}
function offer() { /* 정밀 싱크를 켤지 처음 한 번 묻는다 */
  const o = $('offer'), A = d.asr, k = document.body.classList.contains('guide') ? '' : d.cfg.precise == null && !A.downloaded && d.linked ? 'ask' : A.state === 'downloading' && d.cfg.precise ? 'load' : ''; o.hidden = !k;
  if (k === 'load') { if (o.dataset.k !== k) { o.dataset.k = k; const g = mk('div', 'gauge'); g.append(mk('i')); o.replaceChildren(mk('b'), g); } o.firstChild.textContent = `정밀 싱크를 내려받고 있어요 ${A.pct}%`; o.lastChild.style.setProperty('--v', (A.pct || 0) / 100); return; }
  if (o.dataset.k === k) return; o.dataset.k = k; if (!k) return;
  o.replaceChildren(mk('b', '', '싱크를 더 정확하게 맞출까요?'), mk('p', '', '등록된 가사는 사람이 손으로 시각을 찍은 거라 줄마다 조금씩 빠르거나 느립니다. 정밀 싱크를 켜면 노래를 들으면서 줄마다 바로잡습니다. 처음 한 번 250MB를 내려받고, 처음 듣는 곡에서만 CPU를 조금 씁니다.'), on(mk('button', '', '켜기'), () => set({ precise: true })), on(mk('button', '', '안 쓸래요'), () => set({ precise: false })));
}
/* 업데이트: 알림 → 게이지 → 적용 → (창이 다시 읽힌 뒤) 바뀌었다는 한 줄. 앱은 내내 켜져 있다 */
function news() {
  const u = d.upd, st = u?.state, go = st === 'ready' || st === 'installer', run = st === 'working' || st === 'applying' || st === 'done', pct = typeof u?.pct === 'number' ? Math.max(0, Math.min(100, Math.round(u.pct))) : null, v = st === 'working' ? (pct ?? 0) / 100 : 1;
  const n = $('new'); n.hidden = !(go || run); n.classList.toggle('run', run); n.disabled = false; $('newt').textContent = go ? `새 버전 ${u.version}` : st === 'working' ? (pct == null ? '업데이트 받는 중' : `업데이트 ${pct}%`) : '적용하는 중'; n.title = $('newt').textContent; n.setAttribute('aria-label', n.title); n.style.setProperty('--v', v);
  const ok = BOOT.updated && !go && !run && st !== 'failed'; if (ok && !okShown) { okShown = true; const o = $('okv'); o.replaceChildren(mark('yes'), mk('span', '', BOOT.updated), mk('span', 'lg', document.body.classList.contains('fold') ? '적용 완료' : '버전으로 바뀌었어요')); o.hidden = false; setTimeout(() => o.classList.add('out'), 9000); setTimeout(() => (o.hidden = true), 9700); }
  $('dot2').hidden = !go; const top = go || run || st === 'failed'; $('ur').hidden = !top; $('vr').hidden = top; $('vt').textContent = `버전 ${d.version}`; $('up2').hidden = !u; $('up2').disabled = st === 'checking'; $('vs').textContent = st === 'checking' ? '새 버전이 있는지 확인하고 있어요.' : st === 'offline' ? '확인하지 못했습니다. 인터넷 연결을 살펴보세요.' : ok ? '방금 바뀌었어요.' : st === 'latest' ? '최신 버전입니다.' : ''; if (!top) { if (fastT) { clearInterval(fastT); fastT = null; } return; }
  $('uv').textContent = go ? `${u.version} 버전이 나왔어요` : st === 'working' ? `${u.version || '새'} 버전을 받고 있어요` : run ? '적용하는 중이에요' : '업데이트하지 못했어요';
  const notes = (go || run) && u.notes ? u.notes : ''; $('un').textContent = notes; $('un').hidden = !notes;
  const g = $('ug'); g.hidden = !run; g.classList.toggle('idk', st === 'working' && pct == null); g.style.setProperty('--v', v); g.setAttribute('role', 'progressbar'); g.setAttribute('aria-label', '업데이트 진행'); if (pct != null && st === 'working') g.setAttribute('aria-valuenow', pct); else g.removeAttribute('aria-valuenow');
  const say = st === 'working' ? `${pct == null ? '' : pct + '% 받았습니다. '}가사는 계속 나옵니다.` : run ? '곧 이 창이 한 번 새로 그려집니다.' : st === 'installer' ? '이번 버전은 설치 파일을 새로 받아 설치해야 합니다.' : st === 'failed' ? '바뀐 것은 없습니다. 잠시 뒤 다시 해보세요.' : ''; $('us').textContent = say; $('us').hidden = !say;
  const b = $('up'); b.hidden = run || !u; b.classList.toggle('pri', go); b.textContent = st === 'ready' ? '지금 업데이트' : st === 'installer' ? `${u.version} 설치 파일 받기` : '다시 해보기';
  if (run && !fastT) fastT = setInterval(tick, 120); else if (!run && fastT) { clearInterval(fastT); fastT = null; }
}
function song() {
  news(); pad(); offer(); const s = d.song, a = s?.auto, j = s?.adj || 0; { const A = $('adj'), up = j > (A.was ?? 0); A.was = j; roll(A, (j > 0 ? '+' : j < 0 ? '−' : '') + Math.abs(j).toFixed(1) + '초', up); } $('all').hidden = $('zero').hidden = !j || !s; document.querySelectorAll('.step button').forEach((b) => (b.disabled = !s));
  $('sync').textContent = !s ? '노래가 나오면 여기서 맞출 수 있습니다.' : a && !a.custom ? (a.text ? `들으면서 맞추고 있습니다. ${Math.min(100, Math.round(a.heard * 100))}% 들었습니다.` : '들리는 대로 받아쓴 가사라 틀릴 수 있습니다.') : d.video?.finding ? '지금 몇 초 지점인지 소리로 확인하고 있습니다. 확인되면 가사가 나옵니다.' : s.source === 'title' && !s.exact ? '제목으로 찾았습니다.' : s.exact ? `${s.sung}줄 중 ${s.exact}줄을 실제 노래에 맞췄습니다.` : d.asr.on ? '노래를 들으면서 줄마다 맞추고 있습니다.' : '줄마다 맞추려면 설정에서 정밀 싱크를 켜세요.';
  $('prog').hidden = !(a && !a.custom); if (a) $('prog').style.setProperty('--v', Math.min(1, a.heard));
  needs();
  const rk = JSON.stringify([d.cands, s?.lyricId]); if (!$('q').value && rk !== resKey) { resKey = rk; results(d.cands, s?.lyricId); }
  const t = d.stats, sk = JSON.stringify([t.videos, t.songs, t.exact, t.fixes]); if ($('st').dataset.k !== sk) { $('st').dataset.k = sk; $('st').replaceChildren(...[['들은 영상', t.videos], ['확인한 곡', t.songs], ['싱크 맞춘 곡', t.exact], ['고친 독음', t.fixes]].map(([n, v]) => { const x = mk('div'); x.append(mk('dt', '', n), mk('dd', '', String(v))); return x; })); }
}
function record(k, b) {
  rec = k; b.classList.add('rec'); b.textContent = '키를 누르세요';
  const h = (e) => { e.preventDefault(); if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return; removeEventListener('keydown', h, true); rec = null; $('hk').dataset.k = '';
    if (e.key !== 'Escape') { const m = []; if (e.ctrlKey) m.push('Control'); if (e.altKey) m.push('Alt'); if (e.shiftKey) m.push('Shift'); set({ keys: { ...d.cfg.keys, [k]: [...m, e.code.replace(/^Key|^Digit|^Arrow/, '').replace(/^Numpad(\d)$/, 'num$1')].join('+') } }); } else refresh(); };
  addEventListener('keydown', h, true);
}
const results = (list, sel) => $('res').replaceChildren(...list.map((r) => { const li = mk('li'), b = on(mk('button', r.id === sel ? 'sel' : ''), () => call('chooseId', r.id).then(refresh)); b.append(r.title, mk('small', '', `${r.artist}, ${mmss(r.duration)}${r.album ? ', ' + r.album : ''}`)); li.append(b); return li; }));

/* 오른쪽 칸이 더 이어지면 아래를 흐리게, 내려와 있으면 위에 선을 긋는다 */
const panel = () => document.querySelector('#rem section:not([hidden])');
function edges() { const s = panel(), r = $('rem'); if (!s) return; r.classList.toggle('more', s.scrollHeight - s.scrollTop - s.clientHeight > 6); r.classList.toggle('scrolled', s.scrollTop > 2); }
const TABS = ['look', 'song', 'etc'];
function ink() { const b = document.querySelector('nav button[aria-selected=true]'), i = $('ink'); if (!b.offsetWidth) return; slide(i, TABS.indexOf(b.dataset.t), () => {}); i.style.setProperty('--l', b.offsetLeft + 'px'); i.style.setProperty('--r', b.parentElement.clientWidth - b.offsetLeft - b.offsetWidth + 'px'); }
function tab(t, focus) {
  const old = panel()?.dataset.p; document.querySelectorAll('nav button').forEach((x) => { const me = x.dataset.t === t; x.setAttribute('aria-selected', String(me)); x.tabIndex = me ? 0 : -1; if (me && focus) x.focus(); }); document.querySelectorAll('[data-p]').forEach((p) => (p.hidden = p.dataset.p !== t)); keep('tab', t); ink(); if (t === 'look') ring(); if (t === 'song' && d) needs(); edges();
  if (old && old !== t && booted && !calm.matches) { const x = TABS.indexOf(t) > TABS.indexOf(old) ? 18 : -18; [...panel().children].filter((b) => !b.hidden).forEach((b, i) => b.animate([{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }], { duration: 380, delay: i * 35, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'backwards' })); }
}
/* 듣는 중 막대는 창이 보이고, 앞에 있거나 뒤로 간 지 얼마 안 됐을 때만 움직인다 */
let blurAt = 0;
function live() { document.body.classList.toggle('live', !document.hidden && (document.hasFocus() || Date.now() - blurAt < 12000)); }
addEventListener('blur', () => { blurAt = Date.now(); setTimeout(live, 12100); }); addEventListener('focus', live); document.addEventListener('visibilitychange', live);

function render() { const g = document.body.classList.contains('guide'); setup(); if (g && !document.body.classList.contains('guide')) { ink(); ring(); } /* 안내가 걷히면 숨어 있던 설정의 밑줄과 테두리를 제자리에 놓는다 */ shapes(); head(); lines(); controls(); song(); idle(); bar(); edges(); fit(); flight?.aim(); }
async function tick() {
  if (held) return; const r = await call('detail'); if (!r || held) return; const j = JSON.stringify(r); if (j === lastJ) return; lastJ = j; d = r; shut ??= d.cfg.shut ?? kept('shut') !== '0'; render();
  if (!booted) { booted = true; first(); }
}
/* 첫 화면: '세부 조정'은 자리가 넉넉하면 펴 두고, 업데이트 뒤라면 보던 자리로 돌아간다 */
function first() {
  const m = $('more'); let pref = null; try { pref = localStorage.getItem('more'); } catch {} m.open = pref ? pref === '1' : true; if (!pref) { const s = $('p-look'); if (s.scrollHeight > s.clientHeight + 2) m.open = false; }
  m.addEventListener('toggle', () => { try { localStorage.setItem('more', m.open ? '1' : '0'); } catch {} edges(); }); for (const x of document.querySelectorAll('details')) { x.addEventListener('toggle', edges); x.addEventListener('transitionend', edges); }
  if (BOOT.updated) { const t = kept('tab'); if (t && $('p-' + t)) { tab(t); panel().scrollTop = +kept('scroll') || 0; } }
  document.querySelectorAll('#rem section').forEach((s) => s.addEventListener('scroll', () => { edges(); keep('scroll', s.scrollTop); }, { passive: true }));
  ink(); ring(); edges(); live(); land(); requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('ready'))); /* 자리를 잡은 다음부터 움직인다 */
}
function hello() {
  if (!BOOT.intro) { minDone = Promise.resolve(); return; } $('brand').classList.add('wait'); const w = $('hw');
  minDone = Promise.race([document.fonts.load('800 76px Pretendard', '흥얼').catch(() => {}), new Promise((ok) => setTimeout(ok, 400))]).then(() => new Promise((ok) => { w.classList.add('in'); setTimeout(ok, calm.matches ? 0 : 780); }));
}
async function land() {
  await minDone; document.body.classList.remove('boot'); if (!BOOT.intro) return; const w = $('hw'), b = $('brand'), done = () => { b.classList.remove('wait'); $('hello').remove(); };
  if (calm.matches) return done();
  const to = b.getBoundingClientRect(), from = w.getBoundingClientRect(), k = parseFloat(getComputedStyle(b).fontSize) / parseFloat(getComputedStyle(w).fontSize);
  w.animate([{ transform: 'none' }, { transform: `translate(${(to.left - from.left).toFixed(2)}px,${(to.top + to.height / 2 - from.top - (from.height * k) / 2).toFixed(2)}px) scale(${k.toFixed(4)})` }], { duration: 540, easing: EASE_UI, fill: 'forwards' }).finished.then(done, done);
}

document.querySelectorAll('nav button').forEach((b, i, all) => { b.onclick = () => { if (!document.body.classList.contains('fold')) return tab(b.dataset.t); if (!shut && b.getAttribute('aria-selected') === 'true') { setShut(true); shapes(); } else open(b.dataset.t); }; b.onkeydown = (e) => { const m = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!m) return; e.preventDefault(); open(all[(i + m + all.length) % all.length].dataset.t); all[(i + m + all.length) % all.length].focus(); }; }); for (const x of document.querySelectorAll('#dims button')) x.onclick = () => d && resize(x.dataset.w); new ResizeObserver(() => fit()).observe($('stage')); for (const x of document.querySelectorAll('#rem section>*')) new ResizeObserver(() => fit()).observe(x);
for (const g of document.querySelectorAll('.seg')) { const w = mk('i'), t = mk('i', 'mv'); w.setAttribute('aria-hidden', 'true'); w.append(t); g.style.setProperty('--n', g.children.length); g.prepend(w); } $('ink').className = 'mv';
document.querySelectorAll('[data-sw]').forEach((b) => (b.onclick = () => set({ [b.dataset.sw]: ((v) => (v === 'true' ? true : v === 'false' ? false : v))(b.getAttribute('aria-checked') === 'true' ? b.dataset.off : b.dataset.on) })));
document.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => { let v = b.dataset.v; v = v === 'true' ? true : v === 'false' ? false : isNaN(v) ? v : +v; set({ [b.parentElement.dataset.k]: v }); }));
document.querySelectorAll('[data-r]').forEach((i) => (i.oninput = () => { i.nextElementSibling.textContent = unit(i); fillOf(i); call('set', { [i.dataset.r]: +i.value }); }));
$('dsp').onchange = (e) => set({ display: +e.target.value }); document.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => call('nudge', +b.dataset.n).then(refresh))); $('zero').onclick = () => call('setAdj', 0).then(refresh); $('all').onclick = () => call('adjAll').then(refresh);
$('mv').onclick = () => call('move').then(refresh); $('mid').onclick = () => set({ x: 50, y: 50 }); $('hid').onclick = () => act('toggle'); $('rest').onclick = () => act('pause'); $('new').onclick = () => { open('etc'); panel().scrollTop = 0; edges(); $('up').focus({ preventScroll: true }); };
{ const p = $('pad'), go = (e) => { const r = p.getBoundingClientRect(), x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width - 0.17) / 0.66 * 100)), y = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height - 0.075) / 0.85 * 100)); const q = { x: Math.abs(x - 50) < 3 ? 50 : Math.round(x), y: Math.abs(y - 50) < 3 ? 50 : Math.round(y) }; p.firstChild.style.left = q.x * 0.66 + '%'; p.firstChild.style.top = q.y * 0.85 + '%'; call('set', q); };
  p.onpointerdown = (e) => { p.hold = true; p.classList.add('hold'); p.setPointerCapture(e.pointerId); go(e); }; p.onpointermove = (e) => p.hold && go(e); p.onpointerup = p.onpointercancel = () => { p.hold = false; p.classList.remove('hold'); };
  p.onkeydown = (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!m) return; e.preventDefault(); const c = d.cfg, lim = (v) => Math.max(0, Math.min(100, v)); set({ x: lim(c.x + m[0]), y: lim(c.y + m[1]) }); }; }
$('needx').onclick = () => call('skip', d.need.map((x) => x.id)).then(refresh); $('not').onclick = () => swapTo(swap == null); $('back').onclick = () => call('bring').then(refresh); $('pin').onclick = () => set({ top: !d.cfg.top }); $('re').onclick = () => act('relisten'); $('other').onclick = () => act('other');
$('sf').onsubmit = async (e) => { e.preventDefault(); const q = $('q').value.trim(); if (!q) { resKey = ''; return refresh(); } $('res').replaceChildren(mk('li', 'hint', '찾는 중')); try { const r = await call('search', q); r.length ? results(r, d.song?.lyricId) : $('res').replaceChildren(mk('li', 'hint', '맞는 노래가 없습니다. 가수 이름을 같이 적어 보세요.')); } catch { $('res').replaceChildren(mk('li', 'hint bad', '가사 서버가 답하지 않습니다. 잠시 뒤 다시 찾아 보세요.')); } edges(); };
$('wf').onsubmit = (e) => { e.preventDefault(); if ($('w1').value && $('w2').value) call('word', $('w1').value, $('w2').value).then(() => { $('w1').value = $('w2').value = ''; refresh(); }); };
$('lrcb').onclick = async () => { const n = await call('paste', $('lrc').value); $('lrce').textContent = n ? `${n}줄을 붙였습니다.` : '가사로 보이는 줄이 네 줄 이상 있어야 합니다.'; if (n) $('lrc').value = ''; refresh(); };
$('up').onclick = $('up2').onclick = () => call('update').then(refresh); $('fg').onclick = () => call('forgetVideo').then(refresh); $('df').onclick = () => call('dataFolder'); $('ex').onclick = () => { guide = true; $('setup').dataset.k = ''; refresh(); };
let rsT; addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => { if (d) { idle(); ink(); ring(); edges(); } }, 120); });
addEventListener('hashchange', () => { if (/^#updated=/.test(location.hash)) location.reload(); }); /* 주소 뒤만 바뀌면 페이지가 다시 읽히지 않아서 직접 읽는다 */
hello(); tick(); { const bt = setInterval(() => (booted ? clearInterval(bt) : tick()), 70); } setInterval(() => { if (!document.hidden) tick(); }, 350);
