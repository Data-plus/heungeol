const { app, BrowserWindow, Tray, Menu, globalShortcut, screen, ipcMain, shell, clipboard, nativeImage } = require('electron');
const fs = require('fs'), path = require('path');
const { Engine } = require('./engine'), { Store } = require('./store'), { Reader } = require('./reading');
const { Names } = require('./names'), { Asr } = require('./asr'), { loadArt, fromHex } = require('./art'), { Updater, REPO } = require('./update');
const { Lyrics, appleDuration } = require('./lyrics'), shazam = require('./shazam'), { Link } = require('./server');

if (!app.requestSingleInstanceLock()) app.quit();
app.setName('흥얼'); app.setAppUserModelId('heungeol.overlay');
const DIR = process.env.HEUNGEOL_DATA || path.join(app.getPath('appData'), 'heungeol'); app.setPath('userData', path.join(DIR, 'electron'));
const EXT = (app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, '..', 'extension'));
const EXT_VER = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version;
const SFILE = path.join(DIR, 'settings.json');

const KEYS = {
  yes: ['맞아요', 'Control+Alt+Y'], no: ['아니에요', 'Control+Alt+N'],
  faster: ['가사 0.1초 빠르게', 'Control+Alt+Right'], slower: ['가사 0.1초 느리게', 'Control+Alt+Left'],
  up: ['위치 위로', 'Control+Alt+Up'], down: ['위치 아래로', 'Control+Alt+Down'], left: ['위치 왼쪽으로', 'Control+Alt+Shift+Left'], right: ['위치 오른쪽으로', 'Control+Alt+Shift+Right'],
  toggle: ['가사 숨기기/보이기', 'Control+Alt+H'], other: ['다른 가사로 바꾸기', 'Control+Alt+L'], relisten: ['다시 인식하기', 'Control+Alt+R'],
};
const DEF = { ver: 2, rows: 3, size: 40, x: 50, y: 50, opacity: 100, orig: true, bg: 0, color: '#FF7EB0', autoColor: true, theme: 'anime', sweep: true, precise: null, boot: false, seen: false, display: null, askMode: 'new', lead: 0.8, longStyle: 'vowel',
  keys: Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, v[1]])) };
let cfg = structuredClone(DEF);
try { const j = JSON.parse(fs.readFileSync(SFILE, 'utf8')); if (!(j.ver >= 2)) { delete j.lead; delete j.autoSync; } j.ver = 2; cfg = { ...cfg, ...j, keys: { ...cfg.keys, ...j.keys } }; } catch {}
let sT; const saveCfg = () => { clearTimeout(sT); sT = setTimeout(() => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(SFILE, JSON.stringify(cfg, null, 2)); }, 400); };

let overlay, win, tray, engine, link, reader, hidden = false, linked = false, extVer = null, names, asr, upd = null, want = null, artNow = { url: null, data: null, colors: fromHex(cfg.color) }, portFail = false, badKeys = [], view = {}, ready = false, opened = false;
const store = new Store(path.join(DIR, 'learned.json'));
const logs = []; const log = (m) => { logs.push(`${new Date().toLocaleTimeString()} ${m}`); if (logs.length > 200) logs.shift(); if (process.env.HEUNGEOL_LOG) console.log(m); };

const disp = () => screen.getAllDisplays().find((d) => d.id === cfg.display) || screen.getPrimaryDisplay();
function place() {
  if (!overlay) return; const b = disp().bounds;
  const w = Math.min(b.width, Math.round(Math.max(900, b.width * 0.62))), h = Math.min(b.height, Math.round(cfg.size * 8.4 + 120));
  overlay.setBounds({ x: b.x + Math.round(((b.width - w) * cfg.x) / 100), y: b.y + Math.round(((b.height - h) * cfg.y) / 100), width: w, height: h });
}
let moving = false;
function moveMode(on) { // 가사를 마우스로 끌어 옮기는 상태. 평소에는 클릭이 게임으로 그대로 통과한다
  moving = on; overlay.setIgnoreMouseEvents(!on); overlay.setFocusable(on); if (on) { if (hidden) setHidden(false); overlay.show(); overlay.focus(); } else { overlay.blur(); overlay.setSkipTaskbar(true); overlay.setAlwaysOnTop(true, 'screen-saver'); win?.focus(); }
  overlay.webContents.send('move', on);
}
function moveTo(g) {
  if (!moving) return; const c = screen.getCursorScreenPoint(), d = screen.getDisplayNearestPoint(c), b = d.bounds, P = 14;
  const snap = (v) => { v = Math.max(0, Math.min(100, v)); return Math.abs(v - 50) < 1.2 ? 50 : Math.round(v * 10) / 10; };
  change({ x: snap(((c.x - b.x - g.gx - P) / Math.max(1, b.width - g.bw - 2 * P)) * 100), y: snap(((c.y - b.y - g.gy - P) / Math.max(1, b.height - g.bh - 2 * P)) * 100), display: d.id });
}
function makeOverlay() {
  overlay = new BrowserWindow({ width: 900, height: 300, transparent: true, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, show: false, fullscreenable: false, title: '흥얼 가사',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false } });
  overlay.setIgnoreMouseEvents(true); overlay.setAlwaysOnTop(true, 'screen-saver'); overlay.setVisibleOnAllWorkspaces(true);
  overlay.loadFile(path.join(__dirname, 'overlay.html'));
  overlay.webContents.on('did-finish-load', () => { overlay.webContents.send('style', cfg); overlay.webContents.send('art', artNow); overlay.webContents.send('view', view); place(); if (!hidden) overlay.showInactive(); });
  setInterval(() => { if (!hidden && !moving && view.lines) overlay.setAlwaysOnTop(true, 'screen-saver'); }, 3000); // 게임이 맨 앞을 가져가도 다시 위로
}
const BAR = 44; /* 창 위쪽 띠 높이. settings.css의 --bar와 같아야 한다 */
function openSettings(intro) {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  const ink = artNow.colors.ink; /* 창은 바탕색으로 바로 뜨고, 그 위에 화면이 그려진다 */
  win = new BrowserWindow({ width: 1180, height: 820, minWidth: 900, minHeight: 600, title: '흥얼', icon: path.join(__dirname, 'icon.png'), backgroundColor: ink, show: false, titleBarStyle: 'hidden', titleBarOverlay: { color: ink, symbolColor: '#ffffff', height: BAR }, webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.removeMenu(); win.loadFile(path.join(__dirname, 'settings.html'), { hash: encodeURIComponent(JSON.stringify({ c: artNow.colors, intro: intro === true && !opened })) }); opened = true;
  const w = win, show = () => { if (!w.isDestroyed() && !w.isVisible()) w.show(); }; w.once('ready-to-show', show); setTimeout(show, 700); /* 첫 화면이 그려진 다음에 보여서 빈 창이 번쩍이지 않는다 */
  win.on('closed', () => { if (win === w) win = null; }); w.webContents.on('did-finish-load', () => { if (!w.isDestroyed()) w.webContents.send('art', artNow); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}
function frame() { /* 창 틀 버튼 바탕을 화면 바탕색에 맞춘다 */
  if (!win || win.isDestroyed()) return; const ink = artNow.colors.ink; try { win.setBackgroundColor(ink); win.setTitleBarOverlay({ color: ink, symbolColor: '#ffffff', height: BAR }); } catch {}
}
const both = (ch, d) => { for (const w of [overlay, win]) if (w && !w.isDestroyed()) w.webContents.send(ch, d); };
let artWant; async function showArt(url) { // 커버와 강조색을 두 창에 보낸다
  artWant = url; let a = null; try { a = url && (await loadArt(url)); } catch (e) { log('커버: ' + e.message); } if (artWant !== url) return;
  artNow = { url: a?.url || null, data: a?.data || null, colors: cfg.autoColor && a ? a.colors : fromHex(cfg.color) }; both('art', artNow); frame();
}
function setHidden(h) { hidden = h; h ? overlay.hide() : overlay.showInactive(); }

const act = {
  yes: () => engine.accept(), no: () => engine.reject(), faster: () => engine.nudge(0.1), slower: () => engine.nudge(-0.1),
  up: () => change({ y: Math.max(0, cfg.y - 2) }), down: () => change({ y: Math.min(100, cfg.y + 2) }), left: () => change({ x: Math.max(0, cfg.x - 2) }), right: () => change({ x: Math.min(100, cfg.x + 2) }),
  toggle: () => setHidden(!hidden), other: () => engine.nextLyrics(), relisten: () => engine.relisten(),
};
function bindKeys() {
  globalShortcut.unregisterAll(); badKeys = [];
  for (const [k, acc] of Object.entries(cfg.keys)) { if (!acc) continue; let ok = false; try { ok = globalShortcut.register(acc, () => act[k]()); } catch {} if (!ok) badKeys.push(k); }
}
function change(p) {
  Object.assign(cfg, p); saveCfg(); place(); overlay?.webContents.send('style', cfg);
  if ('keys' in p) bindKeys(); if ('color' in p || 'autoColor' in p) showArt(artWant);
  if ('boot' in p && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!cfg.boot, args: ['--hidden'] });
  if (p.precise === false) asr.stop(); if (p.precise === true && !asr.downloaded) asr.start();
  if ('longStyle' in p) { reader.longStyle = cfg.longStyle; engine.reloadLines(); }
}

const query = (r) => `${r.st || r.title} ${r.sa || r.artist} 가사 독음`;
function needList() { // 가사를 못 구한 곡 (들은 영상 기록에서)
  const D = store.data, m = new Map(); for (const v of Object.values(D.videos)) for (const s of v.segments) if (String(s.lyricId).startsWith('shz-') && !D.plain[s.lyricId] && !D.customLrc[s.lyricId]) m.set(s.lyricId, s);
  return [...m.values()].reverse();
}
function detail() {
  return { ...engine.detail(), need: needList().slice(0, 12).map((s) => ({ id: s.lyricId, main: s.nm?.main || s.title, title: s.st || s.title, artist: s.nm?.artist || s.artist })), asr: { on: engine.autoOn, state: asr.state, pct: asr.pct, downloaded: asr.downloaded }, extOld: linked && extVer !== EXT_VER, seen: cfg.seen, version: app.getVersion(), linked, portFail, hidden, upd: upd && { state: upd.state, version: upd.info?.version, notes: upd.info?.notes || '' }, cfg, browsers: browsers().map(({ id, name }) => ({ id, name })), moving, screenSize: disp().bounds, badKeys, words: store.data.words, log: logs.slice(-30),
    keyNames: Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, v[0]])), displays: screen.getAllDisplays().map((d, i) => ({ id: d.id, name: `${i + 1}번 (${d.bounds.width}×${d.bounds.height})`, primary: d.id === screen.getPrimaryDisplay().id })) };
}
let found; function browsers() { // 설치된 크로미엄 계열 브라우저
  return (found ??= [['whale', '웨일', 'Naver/Naver Whale/Application/whale.exe'], ['chrome', '크롬', 'Google/Chrome/Application/chrome.exe'], ['edge', '엣지', 'Microsoft/Edge/Application/msedge.exe'], ['brave', '브레이브', 'BraveSoftware/Brave-Browser/Application/brave.exe']].map(([id, name, rel]) => ({ id, name, exe: [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, rel)).find((f) => fs.existsSync(f)) })).filter((b) => b.exe));
}
async function update() { // 받아서 바꾸고 다시 켠다
  if (!upd) return; if (upd.state === 'installer') return shell.openExternal(`https://github.com/${REPO}/releases/latest`);
  if (upd.state !== 'ready') return upd.check(); if (await upd.apply()) { store.flush(); app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') }); app.quit(); } else log('업데이트: ' + upd.error);
}
const calls = {
  update,
  detail, set: change, move: () => moveMode(!moving), moveDone: () => moving && moveMode(false), moveTo, setAdj: (v) => engine.setAdj(+v), nudge: (v) => engine.nudge(+v), adjAll: () => { const a = engine.adj(); change({ lead: Math.max(0, Math.min(3, Math.round((cfg.lead + a) * 10) / 10)) }); engine.setAdj(0); }, act: (k) => act[k]?.(), syncHere: (i) => engine.syncHere(i), fixLine: (i, ko) => engine.fixLine(i, ko),
  choose: (l) => engine.choose(l), paste: (t) => engine.setText(t),
  web: (id, where) => { want = needList().find((x) => x.lyricId === id) || null; if (!want) return; const q = encodeURIComponent(query(want)); link.send({ type: 'openTab', url: where === 'google' ? 'https://www.google.com/search?q=' + q : 'https://search.naver.com/search.naver?query=' + q }); pushStatus(); },
  openBrowser: (id) => { const b = browsers().find((x) => x.id === id); clipboard.writeText(`${id}://extensions`); if (b) require('child_process').spawn(b.exe, ['--new-tab'], { detached: true, stdio: 'ignore' }).unref(); return !!b; },
  search: async (q) => (await engine.lyrics.search(q)).slice(0, 20).map((r) => ({ id: r.id, title: r.trackName, artist: r.artistName, album: r.albumName, duration: r.duration })),
  chooseId: async (id) => { const r = await engine.lyrics.byId(id); if (r) engine.choose({ id: r.id, title: r.trackName, artist: r.artistName, duration: r.duration, lrc: r.syncedLyrics }); },
  word: (k, v) => { k = String(k || '').trim(); if (!k) return; if (v) store.data.words[k] = String(v).trim(); else delete store.data.words[k]; store.save(); reader.setWords(store.data.words); engine.reloadLines(); },
  extFolder: () => { clipboard.writeText(EXT); shell.showItemInFolder(path.join(EXT, 'manifest.json')); }, dataFolder: () => shell.openPath(DIR), forgetVideo: () => engine.forgetVideo(),
};
ipcMain.handle('call', async (e, name, ...a) => { if (!ready || !Object.hasOwn(calls, name)) return null; /* 사전을 읽는 동안에는 null. 설정 창이 곧 다시 묻는다 */ return calls[name](...a); });

ipcMain.on('drag-ext', (e) => e.sender.startDrag({ file: EXT, icon: nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 64 }) }));
function pushStatus() { const r = engine.seg?.raw, v = view; const t = want || (r && String(r.lyricId).startsWith('shz-') ? r : null); link.status({ ask: v.ask && { title: v.ask.title, artist: [v.ask.sub, v.ask.artist].filter(Boolean).join(' / ') }, song: r && { title: r.nm?.main || r.title, artist: [r.nm?.sub, r.nm?.artist || r.artist].filter(Boolean).join(' / ') }, want: t && { title: t.nm?.main || t.title, sub: t.st || t.title } }); }

app.on('second-instance', () => openSettings());
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  if (!process.argv.includes('--hidden')) { openSettings(true); await new Promise((r) => { win.once('ready-to-show', r); setTimeout(r, 700); }); } /* 창을 먼저 띄우고, 첫 화면이 그려진 뒤에 사전을 읽는다 */
  reader = new Reader(); reader.longStyle = cfg.longStyle; reader.setWords(store.data.words);
  await reader.init();
  link = new Link(); names = new Names({ reader, store }); asr = new Asr(path.join(DIR, 'models')); asr.on('log', log); fs.mkdirSync(path.join(DIR, 'models'), { recursive: true });
  engine = new Engine({ names, asr, capture: (s) => link.capture(s), recognize: shazam.recognize, lyrics: new Lyrics(), trackDuration: appleDuration, localize: shazam.localize, reader, store, settings: cfg });
  link.on('state', (s) => engine.onState(s)); link.on('gone', () => engine.stop()); link.on('log', log); engine.on('log', log);
  link.on('link', (on) => { linked = on; if (!on) { extVer = null; engine.stop(); } });
  link.on('hello', (m) => { extVer = m.v; if (m.v !== EXT_VER) { if (!link.told) { link.told = true; link.send({ type: 'reload' }); } } else if (!cfg.seen) change({ seen: true }); });
  link.on('page', (m) => { const t = want || engine.seg?.raw; const n = t ? engine.setText(m.text, t) : 0; if (n) want = null; link.send({ type: 'imported', n, title: t?.nm?.main || t?.title }); pushStatus(); }); link.on('fail', (e) => { portFail = true; log(e); });
  link.on('answer', (m) => (m.yes ? engine.accept() : engine.reject())); link.on('open', () => openSettings());
  engine.on('ask', (c) => log(`물어봄: ${c.title} / ${c.artist}`));
  engine.on('view', (v) => { view = v; overlay?.webContents.send('view', v); pushStatus(); const u = v.song?.art || v.ask?.art || null; if (u !== artWant) showArt(u); });
  makeOverlay(); bindKeys(); setInterval(() => engine.tick(), 50);
  screen.on('display-metrics-changed', place); screen.on('display-removed', place); screen.on('display-added', place);
  tray = new Tray(path.join(__dirname, 'tray.png')); tray.setToolTip('흥얼'); tray.on('click', () => openSettings());
  tray.setContextMenu(Menu.buildFromTemplate([{ label: '설정 열기', click: () => openSettings() }, { label: '가사 숨기기/보이기', click: act.toggle }, { type: 'separator' }, { label: '종료', click: () => app.quit() }]));
  if (cfg.precise === true && !asr.downloaded) asr.start();
  if (app.isPackaged) { upd = new Updater({ dirs: { app: __dirname, extension: EXT }, pkg: path.join(app.getAppPath(), 'package.json'), tmp: path.join(DIR, 'update') }); setTimeout(() => upd.check(), 8000); setInterval(() => upd.check(), 12 * 3600e3); }
  showArt(null); ready = true;
  if (process.env.HEUNGEOL_TEST && !app.isPackaged) require(process.env.HEUNGEOL_TEST)({ engine, overlay, win, cfg, change, logs, store });
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); store.flush(); link?.close(); asr?.stop(); });
