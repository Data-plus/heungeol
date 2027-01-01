// 앱 안 업데이트: 깃허브에 공개된 파일 중 바뀐 것만 받아, 지문(SHA-256)이 맞을 때만 바꿔 넣는다. 사용자가 누를 때만 적용한다.
const fs = require('fs'), path = require('path'), { createHash } = require('crypto');
const REPO = 'Data-plus/heungeol', RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
/** 실행 엔진이나 부품이 바뀌면 파일만 갈아 끼울 수 없으므로, 그때는 설치 파일을 새로 받게 한다 */
const baseOf = (electron, deps) => sha(electron + JSON.stringify(Object.entries(deps || {}).sort())).slice(0, 16);

class Updater {
  constructor({ dirs, pkg, tmp, electron = process.versions.electron, raw = RAW, fetchImpl = fetch }) { Object.assign(this, { dirs, pkg, tmp, electron, raw, fetch: fetchImpl }); this.state = 'idle'; this.info = null; }
  get version() { return JSON.parse(fs.readFileSync(this.pkg, 'utf8')).version; }
  async _get(p) { const r = await this.fetch(this.raw + p.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store', signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${p} ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
  _local(p) { const m = /^(app|extension)\/([\w.\-]+(?:\/[\w.\-]+)*)$/.exec(p); if (!m || p.split('/').includes('..')) throw new Error('잘못된 경로 ' + p); return path.join(this.dirs[m[1]], ...m[2].split('/')); }
  async check() {
    if (this.state === 'working') return; this.state = 'checking';
    try {
      const u = JSON.parse(await this._get('update.json')), pj = JSON.parse(fs.readFileSync(this.pkg, 'utf8'));
      this.info = u; this.state = !newer(u.version, pj.version) ? 'latest' : u.base === baseOf(this.electron, pj.dependencies) ? 'ready' : 'installer';
    } catch (e) { this.state = 'offline'; this.error = e.message; }
  }
  async apply() {
    if (this.state !== 'ready') return false; this.state = 'working'; const done = [];
    try {
      const need = Object.entries(this.info.files).filter(([p, h]) => { const f = this._local(p); return !fs.existsSync(f) || sha(fs.readFileSync(f)) !== h; });
      fs.rmSync(this.tmp, { recursive: true, force: true }); fs.mkdirSync(this.tmp, { recursive: true }); const got = [];
      for (const [i, [p, h]] of need.entries()) { const b = await this._get(p); if (sha(b) !== h) throw new Error('받은 파일이 배포한 것과 달라요: ' + p); const t = path.join(this.tmp, String(i)); fs.writeFileSync(t, b); got.push([p, t]); }
      for (const [p, t] of got) { const f = this._local(p), old = fs.existsSync(f) ? fs.readFileSync(f) : null; fs.mkdirSync(path.dirname(f), { recursive: true }); done.push([f, old]); fs.copyFileSync(t, f); }
      const pj = JSON.parse(fs.readFileSync(this.pkg, 'utf8')); pj.version = this.info.version; fs.writeFileSync(this.pkg, JSON.stringify(pj, null, 2));
      fs.rmSync(this.tmp, { recursive: true, force: true }); this.state = 'done'; return true;
    } catch (e) { // 하나라도 잘못되면 전부 되돌린다
      for (const [f, old] of done.reverse()) try { old ? fs.writeFileSync(f, old) : fs.rmSync(f, { force: true }); } catch {}
      this.state = 'failed'; this.error = e.message; return false;
    }
  }
}
module.exports = { Updater, sha, newer, baseOf, REPO };
