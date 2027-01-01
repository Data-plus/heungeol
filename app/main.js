/* 껍데기: 창과 트레이를 붙들고 알맹이(core.js)를 켠다. 업데이트하면 앱을 끄지 않고 알맹이만 새것으로 갈아 끼운다.
   이 파일은 켜져 있는 동안 바꿀 수 없어서, 이 파일이 바뀐 버전만 껐다 켠다. 그러니 되도록 건드리지 않는다. */
const { app, ipcMain } = require('electron'), path = require('path');
if (!app.requestSingleInstanceLock()) app.quit();
app.setName('흥얼'); app.setAppUserModelId('heungeol.overlay');
const dir = process.env.HEUNGEOL_DATA || path.join(app.getPath('appData'), 'heungeol'); app.setPath('userData', path.join(dir, 'electron'));
const keep = { dir, overlay: null, win: null, tray: null, opened: false, logs: [] }; let core = null;
const load = () => { for (const k of Object.keys(require.cache)) if (k.startsWith(__dirname + path.sep) && k !== __filename) delete require.cache[k]; return require('./core')(keep); };
keep.swap = async (touched, version) => {
  const next = load(); await next.boot(); /* 여기까지 실패하면 옛 알맹이는 멈춘 적도 없다 */
  const old = core, carry = await old.stop(touched);
  try { await next.start({ ...carry, touched, version }); core = next; }
  catch (e) { try { await next.stop(); } catch {} await old.start({ ...carry, touched }); throw e; }
};
ipcMain.handle('call', (e, ...a) => core?.call(...a) ?? null);
app.on('window-all-closed', () => {});
app.on('will-quit', () => core?.quit());
app.whenReady().then(async () => { core = load(); if (!process.argv.includes('--hidden')) await core.greet(); await core.boot(); await core.start(); });
