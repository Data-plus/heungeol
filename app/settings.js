const $ = (i) => document.getElementById(i); let d = null, lk = '', editing = false, rec = null, resKey = '', artUrl = null, artData = null, guide = false, themeKey = '';
const call = (...a) => hum.call(...a), set = (o) => call('set', o).then(tick), act = (k) => call('act', k).then(tick);
const keyName = (k) => (k || '없음').replace('Control', 'Ctrl').replace('Right', '→').replace('Left', '←').replace('Up', '↑').replace('Down', '↓').replace(/\+/g, ' + '), mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const unit = (i) => (i.dataset.r === 'size' ? i.value + 'px' : i.dataset.r === 'lead' ? (+i.value).toFixed(1) + '초' : i.value + '%');
const on = (b, f) => { b.onclick = f; return b; };

hum.on('art', (x) => { artUrl = x.url; artData = x.data; const r = document.documentElement; setColors(r, x.colors); r.style.setProperty('--bg2', x.colors.bg2); r.style.setProperty('--tab', x.colors.bg2); $('bgi').classList.toggle('on', !!x.data); if (x.data) { $('bgi').src = x.data; $('cov').src = x.data; } else $('cov').removeAttribute('src'); themeKey = ''; if (d) themes(); });

function setup() {
  const s = $('setup'), need = !d.linked || d.extOld || guide; $('now').hidden = $('lines').hidden = need; s.hidden = !need; document.body.classList.toggle('guide', need);
  const k = JSON.stringify([need, d.linked, d.extOld, d.seen]); if (!need || s.dataset.k === k) return; s.dataset.k = k; s.replaceChildren();
  const h = mk('h1', '', d.portFail ? '흥얼이 이미 켜져 있거나, 다른 프로그램이 연결 통로를 쓰고 있어요' : d.extOld ? '확장을 새 버전으로 바꿔 주세요' : d.linked ? '브라우저와 연결돼 있어요' : d.seen ? '브라우저를 기다리고 있어요' : '브라우저에 확장만 넣으면 끝나요'); h.style.paddingTop = '34px';
  s.append(h); if (d.seen && !d.linked && !d.extOld) { const p = mk('p', 'say', '브라우저를 켜고 유튜브를 열면 자동으로 이어집니다. 이미 열려 있다면 그 탭을 새로고침하세요.'); p.style.padding = '0 0 20px'; s.append(p); }
  const ol = mk('ol'); const li = (n, t, p, ...x) => { const l = mk('li'), b = mk('div'); b.append(mk('b', '', t), mk('p', '', p), ...x); l.append(mk('i', '', n), b); ol.append(l); };
  const bs = mk('div', 'bs'); for (const b of d.browsers.length ? d.browsers : [{ id: 'chrome', name: '크롬' }]) { const x = on(mk('button', '', `${b.name} 열기`), async () => { await call('openBrowser', b.id); x.textContent = `복사했어요. ${b.name} 주소창에 붙여넣고 Enter`; }); bs.append(x); }
  li('1', '유튜브를 보는 브라우저에서 확장 관리 화면을 엽니다', '버튼을 누르면 주소를 복사해 드립니다.', bs);
  li('2', '오른쪽 위 ‘개발자 모드’를 켭니다', '이미 켜져 있으면 넘어가세요.');
  const dr = mk('div'); dr.id = 'drag'; dr.draggable = true; const im = mk('img'); im.src = 'icon.png'; im.alt = ''; im.draggable = false; dr.append(im, '이걸 확장 관리 화면으로 끌어다 놓으세요'); dr.ondragstart = (e) => { e.preventDefault(); hum.drag(); };
  li('3', '확장을 넣습니다', '끌어다 놓기가 안 되면 폴더를 열어 직접 고르세요.', dr, on(mk('button', 'lnk', '폴더 경로 복사하고 열기'), () => call('extFolder')));
  s.append(ol); if (d.linked && !d.extOld) { const b = on(mk('button', '', '돌아가기'), () => { guide = false; tick(); }); s.append(b); }
}
function head() {
  const s = d.song, n = s?.nm, v = d.video; $('state').textContent = !v ? '브라우저와 연결됐어요' : v.medley ? '여러 곡 모음 영상' : '한 곡 영상';
  $('ttl').textContent = n?.main || s?.title || (v ? '노래를 듣고 있어요' : '유튜브에서 노래를 틀어 보세요'); $('sub').textContent = n?.sub || (!s && v ? v.title : ''); $('art').textContent = n?.artist || s?.artist || '';
  const a = $('askbox'), k = JSON.stringify(d.ask && [d.ask.title, d.ask.sub, d.ask.artist]); if (a.dataset.k !== k) { a.dataset.k = k; a.hidden = !d.ask; if (d.ask) { const t = mk('div'); t.append(mk('span', '', '이 노래 맞나요?'), mk('b', '', d.ask.title), mk('span', '', [d.ask.sub, d.ask.artist].filter(Boolean).join('  /  '))); a.replaceChildren(t, on(mk('button', '', '맞아요'), () => act('yes')), on(mk('button', '', '아니에요'), () => act('no'))); } }
}
function lines() {
  const box = $('lines'), s = d.song, k = JSON.stringify([s?.lyricId, d.lines.map((l) => l.ko), !!d.video, s?.auto?.text, d.asr.state]);
  if (k !== lk && !editing) {
    const keep = box.scrollTop; lk = k; box.replaceChildren();
    if (!d.lines.length) box.append(mk('p', 'say', s ? (s.auto?.text ? '가사는 찾았고, 노래를 들으면서 싱크를 맞추고 있어요. 첫 줄이 나오기까지 20초쯤 걸립니다.' : d.asr.state === 'downloading' ? `자동 싱크에 쓸 음성 인식 모델을 내려받고 있어요 (${d.asr.pct}%). 처음 한 번만 받습니다.` : !d.asr.on ? '등록된 가사가 없는 곡이에요. 오른쪽 ‘가사’에서 찾아올 수 있어요.' : '등록된 가사가 없어서 들리는 대로 받아쓰고 있어요. 다음에 들을 때부터 제대로 따라 부를 수 있어요.') : d.video ? '보통 10초 안에 찾습니다.' : '가사가 여기와 게임 화면에 같이 나옵니다.'));
    d.lines.forEach((l, i) => { if (!l.orig) return; const r = mk('div', 'l' + (l.fixed ? ' fx' : '')); r.dataset.i = i; const t = mk('div'); t.append(mk('div', 'ko', l.ko)); if (l.orig !== l.ko) t.append(mk('div', 'or', l.orig)); const o = mk('div', 'ops'); o.append(on(mk('button', '', '지금 이 줄'), () => call('syncHere', i)), on(mk('button', '', '독음 고치기'), () => edit(t, l, i))); r.append(t, o); box.append(r); });
    box.scrollTop = keep;
  }
  const old = box.querySelector('.cur'), nw = box.querySelector(`[data-i="${d.cur}"]`);
  if (nw && old !== nw) { old?.classList.remove('cur'); nw.classList.add('cur'); if (!editing && !box.matches(':hover')) box.scrollTo({ top: nw.offsetTop - box.offsetTop - box.clientHeight * 0.3, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }
}
function edit(t, l, i) {
  editing = true; const n = mk('input'); n.value = l.ko; n.setAttribute('aria-label', '독음'); t.firstChild.replaceWith(n); n.focus(); n.select();
  const end = async (sv) => { if (!editing) return; editing = false; lk = ''; if (sv && n.value !== l.ko) await call('fixLine', i, n.value); tick(); };
  n.onkeydown = (e) => { if (e.isComposing) return; if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }; n.onblur = () => end(true);
}
const SAMPLE = { prev: null, cur: { ko: '키미토 우타우', orig: '君と歌う' }, next: null };
function themes() {
  const c = d.cfg, k = JSON.stringify([c.theme, c.autoColor, c.color, artUrl]); if (k === themeKey) return; themeKey = k;
  if (!$('themes').children.length) for (const [id, n] of THEMES) { const b = mk('button', 'th'); b.setAttribute('role', 'radio'); b.dataset.id = id; b.append(mk('div'), mk('em', '', n)); b.onclick = () => set({ theme: id }); $('themes').append(b); }
  for (const b of $('themes').children) { b.setAttribute('aria-checked', String(b.dataset.id === c.theme)); drawLy(b.firstChild, SAMPLE, { theme: b.dataset.id, rows: 1, size: b.dataset.id === 'card' ? 17 : 25, orig: false, full: 58, art: artData, max: 170 }); b.firstChild.querySelectorAll('.next').forEach((x) => x.remove()); }
}
const SW = ['#FF7EB0', '#FFD24A', '#6FD8FF', '#8DE07A', '#B59BFF', '#FF8A5C'];
function controls() {
  const c = d.cfg; themes();
  document.querySelectorAll('[data-k]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(c[g.dataset.k] ?? '') === b.dataset.v)));
  document.querySelectorAll('[data-r]').forEach((i) => { if (document.activeElement !== i) i.value = c[i.dataset.r]; i.nextElementSibling.textContent = unit(i); });
  $('cf').hidden = c.autoColor !== false; if (!$('sw').children.length) { for (const x of SW) { const b = on(mk('button'), () => set({ color: x })); b.style.background = x; b.dataset.c = x; b.setAttribute('aria-label', '색 ' + x); $('sw').append(b); } const i = mk('input'); i.type = 'color'; i.setAttribute('aria-label', '다른 색'); i.oninput = () => call('set', { color: i.value }); $('sw').append(i); } for (const b of $('sw').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.c === c.color)); if (document.activeElement !== $('sw').lastChild) $('sw').lastChild.value = c.color;
  $('dspf').hidden = d.displays.length < 2; const ds = JSON.stringify(d.displays); if ($('dsp').dataset.k !== ds) { $('dsp').dataset.k = ds; $('dsp').replaceChildren(...d.displays.map((x) => { const o = mk('option', '', x.name + (x.primary ? ' 주 모니터' : '')); o.value = x.id; return o; })); } $('dsp').value = c.display ?? d.displays.find((x) => x.primary).id;
  if (!rec) { const hk = JSON.stringify([c.keys, d.badKeys]); if ($('hk').dataset.k !== hk) { $('hk').dataset.k = hk; $('hk').replaceChildren(); for (const [k, n] of Object.entries(d.keyNames)) { const s = mk('span', '', n); if (d.badKeys.includes(k)) s.append(mk('span', 'hint bad', '  다른 프로그램이 사용 중')); const b = mk('button', '', keyName(c.keys[k])); b.onclick = () => record(k, b); $('hk').append(s, b); } } }
  const wk = JSON.stringify(d.words); if ($('wl').dataset.k !== wk) { $('wl').dataset.k = wk; $('wl').replaceChildren(...Object.entries(d.words).map(([a, b]) => { const r = mk('div', 'wd'); r.append(mk('span', '', `${a}  ${b}`), on(mk('button', '', '지우기'), () => call('word', a, '').then(tick))); return r; })); }
  const A = d.asr; $('asr').textContent = '노래를 들으면서 줄마다 실제로 부르기 시작하는 때에 맞춥니다. 가사가 등록되지 않은 곡도 이걸로 맞춥니다. 소리는 이 PC 밖으로 나가지 않습니다. ' + ({ downloading: `모델을 내려받는 중입니다 (${A.pct}%).`, error: '모델을 내려받지 못했습니다. 잠시 뒤 다시 시도합니다.' }[A.state] || (A.downloaded ? '준비돼 있습니다.' : '켜면 음성 인식 모델을 한 번 내려받습니다(약 250MB).'));
}
function pad() {
  const p = $('pad'), c = d.cfg, z = d.screenSize; p.style.aspectRatio = z.width + '/' + z.height; if (!p.hold) { p.firstChild.style.left = c.x * 0.66 + '%'; p.firstChild.style.top = c.y * 0.85 + '%'; } p.setAttribute('aria-valuetext', `가로 ${Math.round(c.x)}%, 세로 ${Math.round(c.y)}%`); $('mv').textContent = d.moving ? '다 옮겼어요' : '화면에서 끌어 옮기기';
}
function offer() { // 정밀 싱크를 켤지 처음 한 번 묻는다
  const o = $('offer'), A = d.asr, k = d.cfg.precise == null && !A.downloaded && d.linked ? 'ask' : A.state === 'downloading' && d.cfg.precise ? 'load' : ''; o.hidden = !k; if (k === 'load') { o.dataset.k = k; o.replaceChildren(mk('b', '', `정밀 싱크를 내려받고 있어요 ${A.pct}%`)); return; } if (o.dataset.k === k) return; o.dataset.k = k; if (!k) return;
  o.replaceChildren(mk('b', '', '싱크를 더 정확하게 맞출까요?'), mk('p', '', '등록된 가사는 사람이 손으로 시각을 찍은 거라 줄마다 조금씩 빠르거나 느립니다. 정밀 싱크를 켜면 노래를 들으면서 줄마다 바로잡습니다. 처음 한 번 250MB를 내려받고, 처음 듣는 곡에서만 CPU를 조금 씁니다.'), on(mk('button', '', '켜기'), () => set({ precise: true })), on(mk('button', '', '안 쓸래요'), () => set({ precise: false })));
}
function news() {
  const u = d.upd, go = u && (u.state === 'ready' || u.state === 'installer'); $('ur').hidden = !u; $('dot2').hidden = !go; if (!u) return;
  $('up').textContent = { ready: `${u.version} 버전으로 업데이트`, installer: `${u.version} 설치 파일 받기`, working: '받는 중', done: '다시 켜는 중', checking: '확인하는 중', offline: '다시 확인하기', failed: '다시 해보기' }[u.state] || '확인하기'; $('up').disabled = ['working', 'done', 'checking'].includes(u.state);
  const n = { ready: u.notes, installer: u.notes, latest: '최신 버전입니다.', offline: '확인하지 못했습니다. 인터넷 연결을 확인하세요.', failed: '업데이트하지 못해서 원래대로 되돌렸습니다. 잠시 뒤 다시 해보세요.' }[u.state] || ''; $('un').textContent = n; $('un').hidden = !n;
}
function song() {
  news(); pad(); offer(); const s = d.song, a = s?.auto, j = s?.adj || 0; $('adj').textContent = (j > 0 ? '+' : j < 0 ? '−' : '') + Math.abs(j).toFixed(1) + '초'; $('all').hidden = $('zero').hidden = !j || !s; document.querySelectorAll('.step button').forEach((b) => (b.disabled = !s));
  $('sync').textContent = !s ? '노래가 잡히면 여기서 조정할 수 있습니다.' : a && !a.custom ? (a.text ? `들으면서 싱크를 맞추는 곡입니다. 지금까지 ${Math.min(100, Math.round(a.heard * 100))}% 들었습니다.` : '들리는 대로 받아쓴 가사라 틀린 곳이 있을 수 있습니다. 아래에서 가사를 찾아오면 정확해집니다.') : (s.source === 'title' ? '제목으로 찾은 가사입니다. 소리로 위치를 확인하는 중입니다.' : s.exact ? `${s.sung}줄 중 ${s.exact}줄을 실제 노래에 맞췄습니다.` : d.asr.on ? '노래를 들으면서 줄마다 맞추는 중입니다.' : '소리로 재생 위치를 확인했습니다. 줄마다 맞추려면 설정에서 정밀 싱크를 켜세요.') + ' ＋는 빠르게, −는 느리게입니다.';
  $('prog').hidden = !(a && !a.custom); if (a) $('prog').firstChild.style.width = Math.min(100, a.heard * 100) + '%';
  $('needbox').hidden = $('dot').hidden = !d.need.length; const nk = JSON.stringify(d.need); if ($('need').dataset.k !== nk) { $('need').dataset.k = nk; $('need').replaceChildren(...d.need.map((x) => { const l = mk('li'), b = mk('div', 'btns'); b.append(on(mk('button', '', '네이버에서 찾기'), () => call('web', x.id, 'naver')), on(mk('button', '', '구글에서 찾기'), () => call('web', x.id, 'google'))); l.append(mk('b', '', x.main), mk('small', '', `${x.title} / ${x.artist}`), b); return l; })); }
  const rk = JSON.stringify([d.cands, s?.lyricId]); if (!$('q').value && rk !== resKey) { resKey = rk; results(d.cands, s?.lyricId); }
  const t = d.stats; $('st').textContent = `영상 ${t.videos}개, 확인한 곡 ${t.songs}개, 싱크를 맞춘 곡 ${t.shifts}개, 고친 독음 ${t.fixes}개를 기억하고 있습니다. 버전 ${d.version}`;
}
function record(k, b) {
  rec = k; b.classList.add('rec'); b.textContent = '키를 누르세요';
  const h = (e) => { e.preventDefault(); if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return; removeEventListener('keydown', h, true); rec = null; $('hk').dataset.k = '';
    if (e.key !== 'Escape') { const m = []; if (e.ctrlKey) m.push('Control'); if (e.altKey) m.push('Alt'); if (e.shiftKey) m.push('Shift'); set({ keys: { ...d.cfg.keys, [k]: [...m, e.code.replace(/^Key|^Digit|^Arrow/, '').replace(/^Numpad(\d)$/, 'num$1')].join('+') } }); } else tick(); };
  addEventListener('keydown', h, true);
}
const results = (list, sel) => $('res').replaceChildren(...list.map((r) => { const li = mk('li'), b = on(mk('button', r.id === sel ? 'sel' : ''), () => call('chooseId', r.id).then(tick)); b.append(r.title, mk('small', '', `${r.artist}, ${mmss(r.duration)}${r.album ? ', ' + r.album : ''}`)); li.append(b); return li; }));
async function tick() { d = await call('detail'); setup(); head(); lines(); controls(); song(); }

document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => { document.querySelectorAll('nav button').forEach((x) => x.setAttribute('aria-selected', String(x === b))); document.querySelectorAll('[data-p]').forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t)); }));
document.querySelectorAll('[data-k] button').forEach((b) => (b.onclick = () => { let v = b.dataset.v; v = v === 'true' ? true : v === 'false' ? false : isNaN(v) ? v : +v; set({ [b.parentElement.dataset.k]: v }); }));
document.querySelectorAll('[data-r]').forEach((i) => (i.oninput = () => { i.nextElementSibling.textContent = unit(i); call('set', { [i.dataset.r]: +i.value }); }));
$('dsp').onchange = (e) => set({ display: +e.target.value }); document.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => call('nudge', +b.dataset.n).then(tick))); $('zero').onclick = () => call('setAdj', 0).then(tick); $('all').onclick = () => call('adjAll').then(tick);
$('mv').onclick = () => call('move').then(tick); $('mid').onclick = () => set({ x: 50, y: 50 });
{ const p = $('pad'), go = (e) => { const r = p.getBoundingClientRect(), x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width - 0.17) / 0.66 * 100)), y = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height - 0.075) / 0.85 * 100)); const q = { x: Math.abs(x - 50) < 3 ? 50 : Math.round(x), y: Math.abs(y - 50) < 3 ? 50 : Math.round(y) }; p.firstChild.style.left = q.x * 0.66 + '%'; p.firstChild.style.top = q.y * 0.85 + '%'; call('set', q); };
  p.onpointerdown = (e) => { p.hold = true; p.setPointerCapture(e.pointerId); go(e); }; p.onpointermove = (e) => p.hold && go(e); p.onpointerup = p.onpointercancel = () => { p.hold = false; };
  p.onkeydown = (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!m) return; e.preventDefault(); const c = d.cfg, lim = (v) => Math.max(0, Math.min(100, v)); set({ x: lim(c.x + m[0]), y: lim(c.y + m[1]) }); }; }
$('re').onclick = () => act('relisten'); $('other').onclick = () => act('other');
$('sf').onsubmit = async (e) => { e.preventDefault(); const q = $('q').value.trim(); if (!q) { resKey = ''; return tick(); } $('res').replaceChildren(mk('li', 'hint', '찾는 중')); try { const r = await call('search', q); r.length ? results(r, d.song?.lyricId) : $('res').replaceChildren(mk('li', 'hint', '싱크 가사가 없습니다. 원어 제목으로 찾거나 아래에 가사를 붙여넣어 보세요.')); } catch { $('res').replaceChildren(mk('li', 'hint bad', '가사 서버가 응답하지 않습니다. 잠시 뒤 다시 찾아 보세요.')); } };
$('wf').onsubmit = (e) => { e.preventDefault(); if ($('w1').value && $('w2').value) call('word', $('w1').value, $('w2').value).then(() => { $('w1').value = $('w2').value = ''; tick(); }); };
$('lrcb').onclick = async () => { const n = await call('paste', $('lrc').value); $('lrce').textContent = n ? `${n}줄을 붙였습니다.` : '가사로 보이는 줄을 찾지 못했습니다. 노래가 재생 중인지, 가사가 네 줄 이상인지 확인하세요.'; if (n) $('lrc').value = ''; tick(); };
$('up').onclick = () => call('update').then(tick); $('fg').onclick = () => call('forgetVideo').then(tick); $('df').onclick = () => call('dataFolder'); $('ex').onclick = () => { guide = true; $('setup').dataset.k = ''; tick(); };
tick(); setInterval(() => { if (!document.hidden) tick(); }, 350);
