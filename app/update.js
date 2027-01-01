// 앱 안 업데이트: 깃허브에 공개된 파일 중 바뀐 것만 받아, 지문(SHA-256)이 맞을 때만 바꿔 넣는다. 사용자가 누를 때만 적용한다.
const fs = require('fs'), path = require('path'), { createHash } = require('crypto');
const REPO = 'Data-plus/heungeol', RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const PACE = 1400; const sha = (b) => createHash('sha256').update(b).digest('hex');
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
/** 실행 엔진이나 부품이 바뀌면 파일만 갈아 끼울 수 없으므로, 그때는 설치 파일을 새로 받게 한다 */
const baseOf = (electron, deps) => sha(electron + JSON.stringify(Object.entries(deps || {}).sort())).slice(0, 16);

class Updater {
  constructor({ dirs, pkg, tmp, electron = process.versions.electron, raw = RAW, fetchImpl = fetch }) { Object.assign(this, { dirs, pkg, tmp, electron, raw, fetch: fetchImpl }); this.state = 'idle'; this.info = null; this.got = 0; this.t0 = 0; }
  get pct() { return Math.round(Math.min(this.got, ((Date.now() - this.t0) / PACE) * 100)); } /* 작은 업데이트도 게이지가 툭 차지 않고 쭉 차오르게. 실제로 받은 것보다 앞서가지는 않는다 */
  get version() { return JSON.parse(fs.readFileSync(this.pkg, 'utf8')).version; }
  async _get(p, tick) { const r = await this.fetch(this.raw + p.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store', signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${p} ${r.status}`);
    if (!tick || !r.body) return Buffer.from(await r.arrayBuffer()); const l = []; for await (const c of r.body) { l.push(c); tick(c.length); } return Buffer.concat(l); }
  _local(p) { const m = /^(app|extension)\/([\w.\-]+(?:\/[\w.\-]+)*)$/.exec(p); if (!m || p.split('/').includes('..')) throw new Error('잘못된 경로 ' + p); return path.join(this.dirs[m[1]], ...m[2].split('/')); }
  async check() {
    if (['working', 'applying'].includes(this.state)) return; this.state = 'checking';
    try {
      const u = JSON.parse(await this._get('update.json')), pj = JSON.parse(fs.readFileSync(this.pkg, 'utf8'));
      this.info = u; this.state = !newer(u.version, pj.version) ? 'latest' : u.base === baseOf(this.electron, pj.dependencies) ? 'ready' : 'installer';
    } catch (e) { this.state = 'offline'; this.error = e.message; }
  }
  /** 바뀐 파일을 받아서 바꿔 넣는다. 받는 동안 pct가 0→100으로 찬다. 성공하면 this.undo로 되돌릴 수 있고, this.touched에 바뀐 파일이 남는다 */
  async apply() {
    if (this.state !== 'ready') return false; this.state = 'working'; this.got = 0; this.t0 = Date.now(); const done = [];
    this.undo = () => { for (const [f, old] of done.reverse()) try { old ? fs.writeFileSync(f, old) : fs.rmSync(f, { force: true }); } catch {} done.length = 0; };
    try {
      const need = Object.entries(this.info.files).filter(([p, h]) => { const f = this._local(p); return !fs.existsSync(f) || sha(fs.readFileSync(f)) !== h; }), size = this.info.size || {};
      const all = need.reduce((a, [p]) => a + (size[p] || 20000), 0) || 1; let had = 0; const step = (n) => { had += n; this.got = Math.min(100, (had / all) * 100); };
      fs.rmSync(this.tmp, { recursive: true, force: true }); fs.mkdirSync(this.tmp, { recursive: true }); const got = [], queue = [...need.entries()];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let q; (q = queue.shift());) {
          const [i, [p, h]] = q; let n = 0; const b = await this._get(p, (k) => { n += k; step(k); }); step((size[p] || 20000) - n);
          if (sha(b) !== h) throw new Error('받은 파일이 배포한 것과 달라요: ' + p); const t = path.join(this.tmp, String(i)); fs.writeFileSync(t, b); got.push([p, t]);
        }
      }));
      await new Promise((ok) => setTimeout(ok, Math.max(0, PACE - (Date.now() - this.t0)))); this.got = 100; this.state = 'applying';
      const write = (f, b) => { done.push([f, fs.existsSync(f) ? fs.readFileSync(f) : null]); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); };
      for (const [p, t] of got) write(this._local(p), fs.readFileSync(t));
      const pj = JSON.parse(fs.readFileSync(this.pkg, 'utf8')); pj.version = this.info.version; write(this.pkg, JSON.stringify(pj, null, 2));
      fs.rmSync(this.tmp, { recursive: true, force: true }); this.touched = got.map((x) => x[0]); return true;
    } catch (e) { /* 하나라도 잘못되면 전부 되돌린다 */
      this.fail(e); return false;
    }
  }
  fail(e) { this.undo?.(); this.state = 'failed'; this.error = String(e?.message || e); }
}
module.exports = { Updater, sha, newer, baseOf, REPO };
