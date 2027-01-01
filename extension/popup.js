const m = document.getElementById('m'); let last = '', tab = null;
const el = (t, x, c) => { const e = document.createElement(t); e.textContent = x; if (c) e.className = c; return e; };
function btn(x, msg, c) { const b = el('button', x, c); b.onclick = () => { b.disabled = true; chrome.runtime.sendMessage(msg, () => setTimeout(() => { last = ''; draw(); }, 350)); }; return b; }
function draw() {
  chrome.runtime.sendMessage({ type: 'status' }, (r) => {
    const k = JSON.stringify([r, tab?.id]); if (k === last) return; last = k; m.replaceChildren();
    if (!r?.connected) { m.append(el('h1', 'PC 앱이 꺼져 있어요'), el('p', '흥얼을 실행하면 몇 초 안에 자동으로 연결됩니다.')); return; }
    const row = el('div', '', 'r'), v = r.view || {}, t = v.want || v.song, web = tab && /^https?:/.test(tab.url || '') && !/^https:\/\/(www|music)\.youtube\.com/.test(tab.url);
    if (r.imported) m.append(r.imported.n ? el('h1', `${r.imported.title} 가사 ${r.imported.n}줄을 가져왔어요`) : el('h1', '이 페이지에서 가사를 못 찾았어요'), el('p', r.imported.n ? '노래를 들으면 싱크가 맞춰집니다.' : '가사 부분만 드래그해 두고 다시 눌러 보세요.'));
    if (v.ask) { const p = el('p', ''); p.append(el('b', v.ask.title), v.ask.artist); m.append(el('h1', '이 노래 맞나요?'), p); row.append(btn('맞아요', { type: 'answer', yes: true }, 'y'), btn('아니에요', { type: 'answer', yes: false })); }
    else if (web && t) { if (!r.imported?.n) { const p = el('p', ''); p.append(el('b', t.title), t.sub || t.artist || ''); m.append(el('h1', '이 곡의 가사를 가져옵니다'), p); row.append(btn('이 페이지 가사 가져오기', { type: 'grab', tab: tab.id }, 'y')); } }
    else { const p = el('p', ''); if (v.song) p.append(el('b', v.song.title), v.song.artist); else p.textContent = '유튜브에서 노래를 틀면 가사를 찾습니다.'; m.append(el('h1', v.song ? '가사 표시 중' : '연결됐어요'), p); row.append(btn('설정 열기', { type: 'open' })); }
    m.append(row);
  });
}
chrome.tabs.query({ active: true, currentWindow: true }, ([t]) => { tab = t; draw(); }); setInterval(draw, 800);
