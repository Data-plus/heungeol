/* 알맹이: 노래 찾기, 가사, 싱크, 창 안의 내용. 업데이트 때 이 파일과 나머지 app/*.js가 통째로 새것으로 바뀐다.
   창·트레이는 껍데기(main.js)의 keep에 남아서 앱은 꺼지지 않는다. 밖에 거는 것(이벤트, 타이머)은 꼭 on()·every()로 걸어야 stop()에서 풀린다. */
const { app, BrowserWindow, Tray, Menu, globalShortcut, screen, ipcMain, shell, clipboard, nativeImage } = require('electron');
const fs = require('fs'), path = require('path');
const { Engine } = require('./engine'), { Store } = require('./store'), { Reader } = require('./reading');
const { Names } = require('./names'), { Asr } = require('./asr'), { loadArt, loadThumb, fromHex } = require('./art'), { Updater, REPO } = require('./update');
const { Lyrics, appleDuration } = require('./lyrics'), shazam = require('./shazam'), { Link } = require('./server');

module.exports = (keep) => {
const DIR = keep.dir, off = [], on = (t, e, f) => { t.on(e, f); off.push(() => { try { t.removeListener(e, f); } catch {} }); }, every = (ms, f) => { const t = setInterval(f, ms); off.push(() => clearInterval(t)); }, later = (ms, f) => { const t = setTimeout(f, ms); off.push(() => clearTimeout(t)); };
const EXT = (app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, '..', 'extension'));
const EXT_VER = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version;
const SFILE = path.join(DIR, 'settings.json');

const KEYS = {
  pause: ['일시정지/다시 시작', 'Control+Alt+P'],
  yes: ['이 노래 맞아요', 'Control+Alt+Y'], no: ['이 노래 아니에요', 'Control+Alt+N'],
  faster: ['가사 0.1초 빠르게', 'Control+Alt+Right'], slower: ['가사 0.1초 느리게', 'Control+Alt+Left'],
  up: ['위치 위로', 'Control+Alt+Up'], down: ['위치 아래로', 'Control+Alt+Down'], left: ['위치 왼쪽으로', 'Control+Alt+Shift+Left'], right: ['위치 오른쪽으로', 'Control+Alt+Shift+Right'],
  toggle: ['가사 숨기기/보이기', 'Control+Alt+H'], other: ['다른 가사로 바꾸기', 'Control+Alt+L'], relisten: ['다시 인식하기', 'Control+Alt+R'], find: ['제목 적어서 찾기', 'Control+Alt+F'],
};
const DEF = { ver: 2, rows: 3, size: 40, x: 50, y: 50, opacity: 100, orig: true, bg: 0, color: '#FF7EB0', autoColor: true, theme: 'anime', top: false, fx: false, sweep: true, precise: null, boot: false, seen: false, display: null, askMode: 'new', lead: 0.8, longStyle: 'vowel',
  keys: Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, v[1]])) };
const cfg = structuredClone(DEF), readCfg = () => { try { const j = JSON.parse(fs.readFileSync(SFILE, 'utf8')); if (!(j.ver >= 2)) { delete j.lead; delete j.autoSync; } j.ver = 2; Object.assign(cfg, j, { keys: { ...cfg.keys, ...j.keys } }); } catch {} }; readCfg();
const VER = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;
let sT; const writeCfg = () => { clearTimeout(sT); sT = null; fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(SFILE, JSON.stringify(cfg, null, 2)); }, saveCfg = () => { clearTimeout(sT); sT = setTimeout(writeCfg, 400); };

let overlay = keep.overlay, win = keep.win, engine, link, reader, hidden = false, linked = false, extVer = null, names, asr, upd = null, want = null, artNow = { url: null, data: null, colors: fromHex(cfg.color) }, portFail = false, badKeys = [], view = {}, ready = false, touched = null, graceT, bornAt = Date.now();
let store;
const logs = keep.logs; const log = (m) => { logs.push(`${new Date().toLocaleTimeString()} ${m}`); if (logs.length > 200) logs.shift(); if (process.env.HEUNGEOL_LOG) console.log(m); };

const disp = () => screen.getAllDisplays().find((d) => d.id === cfg.display) || screen.getPrimaryDisplay();
function place() {
  if (!overlay) return; const b = disp().bounds;
  const w = Math.min(b.width, Math.round(Math.max(900, b.width * 0.62))), h = Math.min(b.height, Math.round(Math.max(420, cfg.size * 8.4 + 120))); /* 글자가 작아도 후보 카드가 그림자까지 다 들어가는 높이 */
  overlay.setBounds({ x: b.x + Math.round(((b.width - w) * cfg.x) / 100), y: b.y + Math.round(((b.height - h) * cfg.y) / 100), width: w, height: h });
}
let moving = false;
function moveMode(on) { // 가사를 마우스로 끌어 옮기는 상태. 평소에는 클릭이 게임으로 그대로 통과한다
  moving = on; overlay.setIgnoreMouseEvents(!on); overlay.setFocusable(on); if (on) { if (hidden) setHidden(false); overlay.show(); overlay.focus(); } else { overlay.blur(); overlay.setSkipTaskbar(true); overlay.setAlwaysOnTop(true, 'screen-saver'); win?.focus(); rest(); }
  overlay.webContents.send('move', on);
}
function moveTo(g) {
  if (!moving) return; const c = screen.getCursorScreenPoint(), d = screen.getDisplayNearestPoint(c), b = d.bounds, P = 14;
  const snap = (v) => { v = Math.max(0, Math.min(100, v)); return Math.abs(v - 50) < 1.2 ? 50 : Math.round(v * 10) / 10; };
  change({ x: snap(((c.x - b.x - g.gx - P) / Math.max(1, b.width - g.bw - 2 * P)) * 100), y: snap(((c.y - b.y - g.gy - P) / Math.max(1, b.height - g.bh - 2 * P)) * 100), display: d.id });
}
function makeOverlay() {
  const old = overlay; overlay = keep.overlay = old || new BrowserWindow({ width: 900, height: 300, transparent: true, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, show: false, fullscreenable: false, title: '흥얼 가사',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false } });
  const fill = () => { overlay.webContents.send('style', cfg); overlay.webContents.send('art', artNow); overlay.webContents.send('view', view); place(); setHidden(hidden); }; on(overlay.webContents, 'did-finish-load', fill);
  if (!old) { overlay.setIgnoreMouseEvents(true); overlay.setAlwaysOnTop(true, 'screen-saver'); overlay.setVisibleOnAllWorkspaces(true); overlay.loadFile(path.join(__dirname, 'overlay.html')); }
  else if (!touched || touched.some((f) => /^app\/(overlay|ly|fonts|preload)/.test(f))) overlay.webContents.reload(); /* 가사 화면 파일이 바뀐 때만 다시 읽는다 */
  else fill();
  every(3000, () => { if (!moving && view.lines && overlay.isVisible()) overlay.setAlwaysOnTop(true, 'screen-saver'); }); // 게임이 맨 앞을 가져가도 다시 위로
}
const SIZE = () => { const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; return { width: Math.min(1200, a.width - 20), height: Math.min(840, a.height - 20) }; }; /* 모양 탭이 딱 들어가는 크기 */
const MINI = 420; /* 가사를 접었을 때의 폭 */
/** 창을 부드럽게 옮기고 키운다. 움직이는 도중에 갈 곳이 바뀌면 그 자리에서 이어서 간다 */
let slide = null, went = null; /* went: 방금 멈춘 자리. 운영체제가 알려 주는 크기는 조금 늦게 따라온다 */ const where = () => slide?.n || (went && Date.now() - went.at < 500 ? went.n : win.getBounds());
function glide(n, ms, done) {
  if (slide && ms && Math.abs(n.width - slide.n.width) < 200 && Math.abs(n.x - slide.n.x) < 200) { slide.n = n; if (done) slide.done = done; return; } /* 줄어드는 폭에 따라 내용 높이가 조금씩 달라질 때: 가던 길에서 목표만 고친다 */
  if (slide) clearInterval(slide.t); const b = slide ? slide.now || win.getBounds() : where(), K = ['x', 'y', 'width', 'height'], end = () => { const q = slide || { n, done }; slide = null; went = { n: q.n, at: Date.now() }; q.done?.(); }; if (K.every((k) => n[k] === b[k])) return end(); if (!ms || !win.isVisible() || win.isMinimized()) { win.setBounds(n); return end(); }
  const t0 = Date.now(), me = (slide = { n, done }); me.t = setInterval(() => { if (!win || win.isDestroyed()) { clearInterval(me.t); slide = null; return; } const k = Math.min(1, (Date.now() - t0) / ms), e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2, o = {}; for (const q of K) o[q] = Math.round(b[q] + (me.n[q] - b[q]) * e); win.setBounds(o); me.now = o; if (k === 1) { clearInterval(me.t); end(); } }, 8);
}
/** 사람이 창을 둔 자리(왼쪽 위). 우리가 마지막으로 놓은 곳과 다르면 사람이 끌어다 놓은 것이다 */
const home = (b) => { const s = keep.set; if (!keep.home || !s || Math.abs(b.x - s.x) > 3 || Math.abs(b.y - s.y) > 3) keep.home = { x: b.x, y: b.y }; return keep.home; };
/**
 * 설정 창 크기. 가사를 접으면 내용 높이(h)에 맞춘 작은 창이 되고, 펴면 접기 전 크기로 돌아간다.
 * 왼쪽 위는 움직이지 않고 오른쪽 아래로만 늘고 준다. 화면 끝에 닿으면 먼저 덜 늘리고(low: 접은 창이 꼭 필요한 높이), 그래도 모자랄 때만 잠깐 밀었다가 줄어들 때 제자리로 돌려놓는다
 */
function shape({ fold, h, low, still }) {
  if (!win || win.isDestroyed()) return; const was = keep.fold ?? false; if (!fold && !was) return; if (fold && win.isMaximized()) win.unmaximize();
  const b = where(), p = home(b), a = screen.getDisplayMatching({ ...p, width: MINI, height: 160 }).workArea, ms = (big) => (still ? 0 : big ? 360 : 240), cut = (v, min, room, all) => Math.round(Math.min(all, v, Math.max(room, min)));
  const go = (w, t, mw, mt, m, done) => { w = cut(w, mw, a.x + a.width - p.x, a.width); t = cut(t, mt, a.y + a.height - p.y, a.height); glide((keep.set = { x: Math.min(p.x, a.x + a.width - w), y: Math.min(p.y, a.y + a.height - t), width: w, height: t }), m, done); };
  if (fold) {
    if (!slide && (!was || keep.rim == null)) keep.rim = Math.max(0, Math.min(60, win.getBounds().height - win.getContentBounds().height)); /* 창 테두리 몫. 움직이는 도중에는 값이 늦게 따라와서 가만히 있을 때 잰다 */
    const r = keep.rim || 0, s = keep.set; win.setMinimumSize(360, 120); if (!was) { cfg.wide = keep.want && s && Math.abs(b.width - s.width) < 4 && Math.abs(b.height - s.height) < 4 ? keep.want : [b.width, b.height]; saveCfg(); } /* 자리가 모자라 덜 늘렸던 크기는 기억하지 않는다 */
    const w = was ? b.width : MINI; go(w, Math.round(h) + r, w, Math.round(low ?? h) + r, ms(!was));
  } else { const z = SIZE(), w = cfg.wide || [z.width, z.height]; keep.want = [Math.max(900, w[0]), Math.max(600, w[1])]; go(...keep.want, 900, 600, ms(true), () => { if (win && !win.isDestroyed() && !keep.fold) win.setMinimumSize(900, 600); }); }
  keep.fold = !!fold;
}
/** 지난번에 창을 두었던 자리. 그 모니터가 없어졌으면 가운데 */
const spot = () => { keep.home = keep.set = keep.want = null; const p = cfg.at; if (!Array.isArray(p)) return {}; const a = screen.getAllDisplays().map((d) => d.workArea).find((a) => p[0] > a.x - 40 && p[0] < a.x + a.width - 200 && p[1] > a.y - 10 && p[1] < a.y + a.height - 100); if (!a) return {}; const z = SIZE(), f = cfg.fold; return { x: f ? p[0] : Math.min(p[0], a.x + a.width - z.width), y: f ? p[1] : Math.min(p[1], a.y + a.height - z.height) }; };
const BAR = 44; /* 창 위쪽 띠 높이. settings.css의 --bar와 같아야 한다 */
function openSettings(intro) {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  const ink = artNow.colors.ink; /* 창은 바탕색으로 바로 뜨고, 그 위에 화면이 그려진다 */
  win = keep.win = new BrowserWindow({ ...SIZE(), ...spot(), ...(cfg.fold ? { width: MINI, height: 190, minWidth: 360, minHeight: 120 } : { minWidth: 900, minHeight: 600 }), title: '흥얼', icon: path.join(__dirname, 'icon.png'), backgroundColor: ink, show: false, titleBarStyle: 'hidden', titleBarOverlay: { color: ink, symbolColor: '#ffffff', height: BAR }, webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  keep.fold = !!cfg.fold; win.removeMenu(); win.loadFile(path.join(__dirname, 'settings.html'), { hash: encodeURIComponent(JSON.stringify({ c: artNow.colors, intro: intro === true && !keep.opened })) }); keep.opened = true;
  const w = win, show = () => { if (!w.isDestroyed() && !w.isVisible()) w.show(); }; w.once('ready-to-show', show); setTimeout(show, 700); /* 첫 화면이 그려진 다음에 보여서 빈 창이 번쩍이지 않는다 */
  holdWin(); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}
function holdWin() { const w = win; onTop(); on(w, 'blur', () => later(120, () => { if (cfg.top && win === w && !w.isDestroyed() && w.isVisible() && !w.isMinimized()) onTop(); })); /* 다른 창을 눌러도 그 위에 남게 한 번 더 올린다 */ on(w, 'close', () => { if (win !== w || w.isMaximized() || w.isMinimized()) return; const p = home(where()); cfg.at = [p.x, p.y]; saveCfg(); }); on(w, 'closed', () => { if (win === w) win = keep.win = null; }); on(w.webContents, 'did-finish-load', () => { if (!w.isDestroyed()) w.webContents.send('art', artNow); }); }
/* 항상 위에. 'floating'은 쓰지 않는다: 창을 고를 때마다 작업 표시줄 바로 뒤로 옮겨지는데, 게임이 화면을 꽉 채우면 윈도우가 작업 표시줄을 맨 아래로 내려서 이 창도 같이 게임 밑으로 들어간다 */
const onTop = () => { if (win && !win.isDestroyed()) win.setAlwaysOnTop(!!cfg.top, 'pop-up-menu'); };
function frame() { /* 창 틀 버튼 바탕을 화면 바탕색에 맞춘다 */
  if (!win || win.isDestroyed()) return; const ink = artNow.colors.ink; try { win.setBackgroundColor(ink); win.setTitleBarOverlay({ color: ink, symbolColor: '#ffffff', height: BAR }); } catch {}
}
const both = (ch, d) => { for (const w of [overlay, win]) if (w && !w.isDestroyed()) w.webContents.send(ch, d); };
let artWant; async function showArt(url) { // 커버와 강조색을 두 창에 보낸다
  artWant = url; let a = null; try { a = url && (await loadArt(url)); } catch (e) { log('커버: ' + e.message); } if (artWant !== url) return;
  artNow = { url: a?.url || null, data: a?.data || null, colors: cfg.autoColor && a ? a.colors : fromHex(cfg.color) }; both('art', artNow); frame();
}
/* 띄울 것이 없으면 가사 창을 아예 내린다. 게임 위에 빈 창이라도 떠 있으면 윈도우가 화면을 한 번 더 합쳐야 한다 */
let lastVid = null, idleT = null; const busy = (v) => !!(moving || v.lines || v.ask || v.lost || v.finding || v.note || v.card);
function setHidden(h) { hidden = h; clearTimeout(idleT); idleT = null; h || !busy(view) ? overlay.hide() : overlay.showInactive(); }
function rest() { /* 사라지는 움직임이 끝날 시간을 주고 내린다. 다시 띄울 것이 생기면 바로 올린다 */
  if (!overlay || hidden) return; if (busy(view)) { clearTimeout(idleT); idleT = null; if (!overlay.isVisible()) overlay.showInactive(); } else if (!idleT && overlay.isVisible()) idleT = setTimeout(() => { idleT = null; if (!busy(view)) overlay.hide(); }, 1200);
}

/* 일시정지: 듣기와 가사를 통째로 멈춘다. 유튜브는 그대로 나온다. 프로그램을 껐다 켜면 풀린다 */
function pause(on) {
  const was = !!engine.halted, now = engine.pause(on); if (now === was) return; const k = (cfg.keys.pause || '').replace(/Control/, 'Ctrl'); engine._say(now ? `일시정지했어요${k && !badKeys.includes('pause') ? `. ${k}로 다시 시작` : ''}` : '다시 듣고 있어요', now ? 2600 : 1800); log(now ? '일시정지' : '다시 시작'); tray(); pushStatus();
}
/* 작업 표시줄 아이콘: 멈춰 있으면 흐린 회색 */
function tray() {
  const t = keep.tray; if (!t) return; const p = !!engine.halted; let im = nativeImage.createFromPath(path.join(__dirname, 'tray.png')); if (p) { const { width, height } = im.getSize(), b = im.toBitmap(); for (let i = 0; i < b.length; i += 4) { const g = Math.round((b[i] * 0.11 + b[i + 1] * 0.59 + b[i + 2] * 0.3) * 0.62); b[i] = b[i + 1] = b[i + 2] = g; b[i + 3] = Math.round(b[i + 3] * 0.62); } im = nativeImage.createFromBitmap(b, { width, height }); }
  t.setImage(im); t.setToolTip(p ? '흥얼 (일시정지)' : '흥얼'); t.setContextMenu(Menu.buildFromTemplate([{ label: '설정 열기', click: () => openSettings() }, { label: p ? '다시 시작' : '일시정지', click: act.pause }, { label: '가사 숨기기/보이기', click: act.toggle }, { type: 'separator' }, { label: '종료', click: () => app.quit() }]));
}
const act = {
  pause: () => pause(),
  yes: () => engine.halted || engine.accept(), no: () => engine.halted || engine.reject(), faster: () => engine.halted || engine.nudge(0.1), slower: () => engine.halted || engine.nudge(-0.1),
  up: () => change({ y: Math.max(0, cfg.y - 2) }), down: () => change({ y: Math.min(100, cfg.y + 2) }), left: () => change({ x: Math.max(0, cfg.x - 2) }), right: () => change({ x: Math.min(100, cfg.x + 2) }),
  toggle: () => setHidden(!hidden), other: () => engine.halted || engine.nextLyrics(), relisten: () => (engine.halted ? pause(false) : engine.relisten()), find: () => { pause(false); typeTitle(); },
};
function typeTitle() { /* 흥얼 창을 열고 제목 칸에 커서를 둔다 */
  openSettings(); const w = win, go = () => { if (!w.isDestroyed()) w.webContents.executeJavaScript('typeTitle()', true).catch(() => {}); }; w.webContents.isLoading() ? w.webContents.once('did-finish-load', () => setTimeout(go, 400)) : go();
}
let picks = 0; function pickKeys(n) { /* 후보를 고르는 동안에만 Ctrl+Alt+숫자를 쓴다 */
  if (n === picks) return; for (let i = 1; i <= picks; i++) globalShortcut.unregister('Control+Alt+' + i); picks = n; for (let i = 1; i <= n; i++) try { globalShortcut.register('Control+Alt+' + i, () => engine.accept(i - 1)); } catch {}
}
function bindKeys() {
  globalShortcut.unregisterAll(); badKeys = []; const n = picks; picks = 0; pickKeys(n);
  for (const [k, acc] of Object.entries(cfg.keys)) { if (!acc) continue; let ok = false; try { ok = globalShortcut.register(acc, () => act[k]()); } catch {} if (!ok) badKeys.push(k); }
}
function change(p) {
  Object.assign(cfg, p); saveCfg(); place(); overlay?.webContents.send('style', cfg);
  if ('keys' in p) bindKeys(); if ('color' in p || 'autoColor' in p) showArt(artWant);
  if ('top' in p) onTop(); if ('boot' in p && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!cfg.boot, args: ['--hidden'] });
  if (p.precise === false) asr.stop(); if (p.precise === true && !asr.downloaded) asr.start();
  if ('longStyle' in p) { reader.longStyle = cfg.longStyle; engine.reloadLines(); }
}

const query = (r) => `${r.st || r.title} ${r.sa || r.artist} 가사 독음`;
function needList() { // 가사를 못 구한 곡 (들은 영상 기록에서)
  const D = store.data, m = new Map(); for (const v of Object.values(D.videos)) for (const s of v.segments) if (String(s.lyricId).startsWith('shz-') && !D.plain[s.lyricId] && !D.customLrc[s.lyricId] && !D.skip[s.lyricId]) { m.delete(s.lyricId); m.set(s.lyricId, s); }
  return [...m.values()].reverse();
}
function detail() {
  return { ...engine.detail(), need: needList().slice(0, 60).map((s) => ({ id: s.lyricId, main: s.nm?.main || s.title, title: s.st || s.title, artist: s.nm?.artist || s.artist })), asr: { on: engine.autoOn, state: asr.state, pct: asr.pct, downloaded: asr.downloaded }, extOld: linked && extVer !== EXT_VER, seen: cfg.seen, soon: !linked && cfg.seen && !portFail && Date.now() - bornAt < 8000, version: VER, linked, portFail, hidden, upd: upd && { state: upd.state, version: upd.info?.version, notes: upd.info?.notes || '', pct: upd.pct }, cfg, browsers: browsers().map(({ id, name }) => ({ id, name })), moving, screenSize: disp().bounds, badKeys, words: store.data.words, log: logs.slice(-30),
    keyNames: Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, v[0]])), displays: screen.getAllDisplays().map((d, i) => ({ id: d.id, name: `${i + 1}번 (${d.bounds.width}×${d.bounds.height})`, primary: d.id === screen.getPrimaryDisplay().id })) };
}
let found; function browsers() { // 설치된 크로미엄 계열 브라우저
  return (found ??= [['whale', '웨일', 'Naver/Naver Whale/Application/whale.exe'], ['chrome', '크롬', 'Google/Chrome/Application/chrome.exe'], ['edge', '엣지', 'Microsoft/Edge/Application/msedge.exe'], ['brave', '브레이브', 'BraveSoftware/Brave-Browser/Application/brave.exe']].map(([id, name, rel]) => ({ id, name, exe: [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, rel)).find((f) => fs.existsSync(f)) })).filter((b) => b.exe));
}
async function update() { /* 켜 둔 채로 받아서 갈아 끼운다. 새 알맹이가 켜지지 않으면 파일까지 되돌리고 하던 대로 계속한다 */
  if (!upd) return; if (upd.state === 'installer') return shell.openExternal(`https://github.com/${REPO}/releases/latest`);
  if (upd.state !== 'ready') { const again = upd.state === 'failed'; await upd.check(); if (!again || upd.state !== 'ready') return; }
  if (!(await upd.apply())) return log('업데이트: ' + upd.error);
  if (upd.info.restart || upd.touched.includes('app/main.js')) { store.flush(); app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') }); return app.quit(); } /* 껍데기가 바뀐 버전만 껐다 켠다 */
  try { await keep.swap(upd.touched, upd.info.version); } catch (e) { upd.fail(e); log('업데이트: ' + upd.error); }
}
/* 후보 카드의 그림: 앨범 그림, 없으면 같은 노래를 올린 유튜브 영상의 썸네일 */
async function picOf(x) {
  const yt = x.vid ? `https://i.ytimg.com/vi/${x.vid}/mqdefault.jpg` : null, art = await Promise.race([engine.artOf(x).catch(() => null), new Promise((r) => setTimeout(r, yt ? 1500 : 6000, null))]);
  for (const u of [art, yt]) if (u) { const d = await loadThumb(u).catch(() => null); if (d) return d; } return null;
}
const brief = (l, k) => engine.lyrics.songs(l, k).map((l) => { const n = names.quick(l[0].title, l[0].artist); return { ...slim(l[0]), vid: l[0].vid, main: l[0].ko || n.main, sub: l[0].ko ? n.main : n.sub }; });
const slim = (r) => ({ id: r.id, title: r.title, artist: r.artist, album: r.album, duration: r.duration, plain: !!r.plain });
const calls = {
  update,
  detail, shape, set: change, move: () => moveMode(!moving), moveDone: () => moving && moveMode(false), moveTo, setAdj: (v) => engine.setAdj(+v), nudge: (v) => engine.nudge(+v), adjAll: () => { const a = engine.adj(); change({ lead: Math.max(0, Math.min(3, Math.round((cfg.lead + a) * 10) / 10)) }); engine.setAdj(0); }, act: (k) => act[k]?.(), syncHere: (i) => engine.syncHere(i), fixLine: (i, ko) => engine.fixLine(i, ko),
  choose: (l) => engine.choose(l), paste: (t) => engine.setText(t),
  skip: (ids) => { for (const id of [].concat(ids)) if (String(id).startsWith('shz-')) store.data.skip[id] = 1; store.save(); }, /* 가사를 못 찾은 곡 목록에서 치운다 */
  web: (id, where) => { want = needList().find((x) => x.lyricId === id) || null; if (!want) return; const q = encodeURIComponent(query(want)); link.send({ type: 'openTab', url: where === 'google' ? 'https://www.google.com/search?q=' + q : 'https://search.naver.com/search.naver?query=' + q }); pushStatus(); },
  openBrowser: (id) => { const b = browsers().find((x) => x.id === id); clipboard.writeText(`${id}://extensions`); if (b) require('child_process').spawn(b.exe, ['--new-tab'], { detached: true, stdio: 'ignore' }).unref(); return !!b; },
  search: async (q) => (await engine.find(q)).slice(0, 20).map(slim), songs: async (q) => brief(await engine.find(q), 5), pic: (x) => picOf({ title: String(x.title), artist: String(x.artist), duration: +x.duration || 0, vid: /^[\w-]{11}$/.test(x.vid) ? x.vid : null }),
  notThis: () => engine.notThis(), bring: () => engine.bring(), others: async () => brief(await engine.others(), 3), chooseId: (id, other) => { pause(false); return engine.take(id, !!other); }, pick: (i) => engine.accept(+i || 0), none: () => engine.reject(), scribe: () => engine.scribe(), typeTitle: () => typeTitle(),
  webq: (q) => link.send({ type: 'openTab', url: 'https://search.naver.com/search.naver?query=' + encodeURIComponent(String(q).slice(0, 80) + ' 가사') }),
  word: (k, v) => { k = String(k || '').trim(); if (!k) return; if (v) store.data.words[k] = String(v).trim(); else delete store.data.words[k]; store.save(); reader.setWords(store.data.words); engine.reloadLines(); },
  extFolder: () => { clipboard.writeText(EXT); shell.showItemInFolder(path.join(EXT, 'manifest.json')); }, dataFolder: () => shell.openPath(DIR), forgetVideo: () => engine.forgetVideo(),
};
function pushStatus() { const r = engine.halted ? null : engine.seg?.raw, v = view; const t = want || (r && String(r.lyricId).startsWith('shz-') ? r : null); link.status({ ask: v.ask && { title: v.ask.title, artist: [v.ask.sub, v.ask.artist].filter(Boolean).join(' / ') }, song: r && { title: r.nm?.main || r.title, artist: [r.nm?.sub, r.nm?.artist || r.artist].filter(Boolean).join(' / ') }, want: t && { title: t.nm?.main || t.title, sub: t.st || t.title } }); }


const boot = async () => { reader = new Reader(); }; /* 아직 아무것도 건드리지 않는다. 일본어 사전은 일본 노래가 나올 때 올린다 */
const greet = async () => { openSettings(true); await new Promise((r) => { win.once('ready-to-show', r); setTimeout(r, 700); }); }; /* 창을 먼저 띄우고, 첫 화면이 그려진 뒤에 나머지를 켠다 */
/** carry: 옛 알맹이가 넘겨준 것. 처음 켤 때는 없다 */
async function start(carry = null) {
  readCfg(); touched = carry?.touched || null; store = new Store(path.join(DIR, 'learned.json')); reader.longStyle = cfg.longStyle; reader.setWords(store.data.words);
  link = new Link(); names = new Names({ reader, store }); asr = carry?.asr || new Asr(path.join(DIR, 'models')); asr.on('log', log); fs.mkdirSync(path.join(DIR, 'models'), { recursive: true });
  engine = new Engine({ names, asr, capture: (s) => link.capture(s), recognize: shazam.recognize, lyrics: new Lyrics(), trackDuration: appleDuration, localize: shazam.localize, reader, store, settings: cfg });
  link.on('state', (s) => { if (s?.videoId !== lastVid) { lastVid = s?.videoId; reader.ahead(`${s?.title || ''} ${s?.channel || ''}`); } engine.onState(s); }); link.on('gone', () => engine.stop()); link.on('log', log); engine.on('log', log);
  link.on('link', (on) => { clearTimeout(graceT); linked = on; if (!on) { extVer = null; engine.stop(); } });
  link.on('hello', (m) => { extVer = m.v; if (m.v !== EXT_VER) { if (!link.told) { link.told = true; link.send({ type: 'reload' }); } } else if (!cfg.seen) change({ seen: true }); });
  link.on('page', (m) => { const t = want || engine.seg?.raw; const n = t ? engine.setText(m.text, t) : 0; if (n) want = null; link.send({ type: 'imported', n, title: t?.nm?.main || t?.title }); pushStatus(); }); link.on('fail', (e) => { portFail = true; log(e); });
  link.on('answer', (m) => (m.yes ? engine.accept() : engine.reject())); link.on('open', () => openSettings());
  const pic = (x, like) => { if (!x.pic) (async () => (like.art && (await loadThumb(like.art).catch(() => null))) || picOf(like))().then((d) => { x.pic = d; engine.last = ''; }, () => {}); };
  engine.on('ask', (c) => { log(`물어봄: ${c.title} / ${c.artist}`); const P = engine.ask?.picks; for (const x of P?.length > 1 ? P : [c]) pic(x, { title: x.title, artist: x.artist, duration: x.adur, ...x.list[0], vid: x.list[0]?.vid || engine.vid?.id, art: x.st?.art }); });
  engine.on('confirm', (c) => { log(`처음 듣는 곡: ${c.title} / ${c.artist}`); pic(c, c); });
  engine.on('view', (v) => { view = v; pickKeys(v.ask?.picks?.length || 0); overlay?.webContents.send('view', v); rest(); pushStatus(); const u = v.song?.art || v.ask?.art || null; if (u !== artWant) showArt(u); });
  if (carry) { /* 확장이 다시 붙을 때까지(1~2초) 하던 노래를 이어 간다 */
    hidden = carry.hidden; want = carry.want; linked = carry.linked; extVer = carry.extVer; if (linked) graceT = setTimeout(() => { linked = false; engine.stop(); }, 8000); artNow = carry.artNow; artWant = carry.artWant; engine.told = carry.told ?? true; if (carry.off) engine.pause(true); if (carry.st) engine.onState({ ...carry.st, ts: carry.st.at });
  }
  makeOverlay(); bindKeys(); let sick = 0; every(50, () => { try { engine.tick(); } catch (e) { if (sick++ < 20) log('다시 이어 감: ' + e.stack); engine.heal(); } });
  on(process, 'uncaughtException', (e) => log('오류: ' + (e?.stack || e))); /* 게임 위에 오류 창을 띄우지 않는다. 기록만 남기고 하던 일을 계속한다 */
  on(screen, 'display-metrics-changed', place); on(screen, 'display-removed', place); on(screen, 'display-added', place); on(app, 'second-instance', () => openSettings());
  on(ipcMain, 'drag-ext', (e) => e.sender.startDrag({ file: EXT, icon: nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 64 }) }));
  keep.tray ??= new Tray(path.join(__dirname, 'tray.png')); on(keep.tray, 'click', () => openSettings()); tray();
  if (cfg.precise === true && !asr.downloaded && asr.state !== 'downloading') asr.start();
  const raw = !app.isPackaged && process.env.HEUNGEOL_UPD; if (app.isPackaged || raw) { upd ??= new Updater({ dirs: { app: __dirname, extension: EXT }, pkg: path.join(__dirname, '..', 'package.json'), tmp: path.join(DIR, 'update'), ...(raw ? { raw } : {}) }); later(raw ? 300 : 8000, () => upd.state !== 'failed' && upd.check()); every(12 * 3600e3, () => upd.check()); }
  if (!carry) showArt(null); ready = true;
  if (carry && win && !win.isDestroyed()) { holdWin(); const b = win.getBounds(), z = SIZE(); if (carry.version && Math.abs(b.width - 1180) < 3 && Math.abs(b.height - 820) < 3 && !win.isMaximized()) win.setBounds({ x: b.x - Math.round((z.width - 1180) / 2), y: Math.max(0, b.y - Math.round((z.height - 820) / 2)), ...z }); /* 1.3.0의 기본 크기 그대로였으면 새 기본 크기로 */ if (carry.version) win.loadFile(path.join(__dirname, 'settings.html'), { query: { v: VER }, hash: 'updated=' + VER }); } /* 주소가 달라져야 새 파일로 다시 읽는다 */
  if (process.env.HEUNGEOL_TEST && !app.isPackaged && !carry) require(process.env.HEUNGEOL_TEST)({ engine, overlay, win, cfg, change, logs, store, keep, call, upd });
}
/** 밖에 걸어 둔 것을 모두 풀고, 새 알맹이가 이어받을 것을 돌려준다. 다시 start()로 켤 수도 있다 */
async function stop(files = []) {
  ready = false; if (moving) moveMode(false); if (slide) { clearInterval(slide.t); if (win && !win.isDestroyed()) win.setBounds(slide.n); slide.done?.(); slide = null; } for (const f of off.splice(0)) f(); clearTimeout(graceT); clearTimeout(idleT); idleT = null; globalShortcut.unregisterAll(); if (sT) writeCfg();
  const same = asr && !files.some((f) => /^app\/asr/.test(f)), carry = { told: !engine?.asking, off: !!engine?.halted, st: engine?.held ? { ...engine.held, at: engine.held.ts } : engine?.st, hidden, want, linked, extVer, artNow, artWant, asr: same ? asr : null };
  engine?.removeAllListeners(); engine?.stop(); asr?.removeAllListeners(); if (!same) asr?.stop(); if (store) { store.flush(); store.file = null; } /* 옛 알맹이에 남은 일이 나중에 끝나도 새 기록을 덮어쓰지 못하게 */
  link?.removeAllListeners(); link?.on('fail', () => {}); await link?.close(); reader?.rest(); return carry;
}
const quit = () => { globalShortcut.unregisterAll(); if (sT) writeCfg(); store?.flush(); link?.close(); asr?.stop(); };
const call = (name, ...a) => (ready && Object.hasOwn(calls, name) ? calls[name](...a) : null); /* 준비되기 전에는 null. 설정 창이 곧 다시 묻는다 */
return { greet, boot, start, stop, quit, call };
};
