// content.js ↔ PC 앱(127.0.0.1) 중계
const URL_ = 'ws://127.0.0.1:47321'; let ws = null, lastTry = 0, view = null, imported = null; const ports = new Map();
function badge(t, c) { chrome.action.setBadgeText({ text: t }); if (c) chrome.action.setBadgeBackgroundColor({ color: c }); }
function connect() {
  if (ws || Date.now() - lastTry < 2500) return; lastTry = Date.now();
  const s = new WebSocket(URL_); ws = s;
  s.onopen = () => { badge(''); s.send(JSON.stringify({ type: 'hello', v: chrome.runtime.getManifest().version })); };
  s.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'capture') { const p = ports.get(m.tab); if (p) p.postMessage(m); else send({ type: 'audio', id: m.id, error: 'no-tab' }); }
    if (m.type === 'openTab' && /^https:\/\/(www\.google\.com|search\.naver\.com)\//.test(m.url)) chrome.tabs.create({ url: m.url });
    if (m.type === 'reload') chrome.runtime.reload();
    if (m.type === 'imported') { imported = { ...m, at: Date.now() }; badge(m.n ? '완료' : '없음', m.n ? '#2B8A3E' : '#C92A2A'); setTimeout(() => badge(''), 4000); }
    if (m.type === 'status') { view = m; badge(m.ask ? '?' : '', '#D9480F'); }
  };
  s.onclose = s.onerror = () => { if (ws === s) { ws = null; view = null; badge('꺼짐', '#868E96'); } };
}
function send(m) { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } connect(); return false; }
chrome.runtime.onConnect.addListener((p) => {
  const tab = p.sender?.tab?.id; if (p.name !== 'yt' || tab == null) return;
  ports.set(tab, p);
  p.onMessage.addListener((m) => send({ ...m, tab }));
  p.onDisconnect.addListener(() => { if (ports.get(tab) === p) ports.delete(tab); });
});
chrome.tabs.onRemoved.addListener((tab) => send({ type: 'gone', tab }));
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'status') { connect(); reply({ connected: ws?.readyState === 1, view, imported: imported && Date.now() - imported.at < 20000 ? imported : null }); }
  if (m.type === 'grab') { imported = null; grab(m.tab).then((ok) => reply({ ok })); return true; }
  if (m.type === 'answer') reply({ ok: send({ type: 'answer', yes: m.yes }) });
  if (m.type === 'open') reply({ ok: send({ type: 'open' }) });
});

// 사용자가 누른 그 페이지에서만 글자를 읽는다(activeTab). 드래그해 둔 부분이 있으면 그 부분만.
async function grab(tab) {
  try {
    const rs = await chrome.scripting.executeScript({ target: { tabId: tab, allFrames: true }, func: () => { const s = String(getSelection() || ''); return s.split('\n').filter((x) => x.trim()).length >= 4 ? { sel: s } : { all: (document.body?.innerText || '').slice(0, 400000) }; } });
    const sel = rs.map((r) => r.result?.sel).find(Boolean); return send({ type: 'page', text: sel || rs.map((r) => r.result?.all || '').join('\n'.repeat(12)) });
  } catch { imported = { n: 0, at: Date.now() }; return false; }
}
chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.create({ id: 'grab', title: '흥얼: 이 페이지 가사 가져오기', contexts: ['page', 'selection'] }, () => void chrome.runtime.lastError));
chrome.contextMenus.onClicked.addListener((i, t) => { if (i.menuItemId === 'grab' && t?.id) grab(t.id); });
connect();
