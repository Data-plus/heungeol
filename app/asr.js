const { utilityProcess } = require('electron'); const path = require('path'), fs = require('fs'); const { EventEmitter } = require('events');
const TOTAL = 252e6; // 모델 내려받기 크기(표시용)
class Asr extends EventEmitter {
  constructor(dir) { super(); this.dir = dir; this.state = 'off'; this.pct = 0; this.n = 0; this.wait = new Map(); }
  get downloaded() { return fs.existsSync(path.join(this.dir, 'onnx-community')) && fs.existsSync(path.join(this.dir, '.ok')); }
  start() {
    if (this.p) return; this.state = this.downloaded ? 'loading' : 'downloading';
    this.p = utilityProcess.fork(path.join(__dirname, 'asr-worker.js'), [], { serviceName: 'heungeol-asr' });
    try { const os = require('os'); this.p.on('spawn', () => { try { os.setPriority(this.p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} }); } catch {}
    this.p.on('message', (m) => {
      if (m.type === 'progress') { this.pct = Math.min(99, Math.round((m.loaded / TOTAL) * 100)); this.emit('change'); }
      if (m.type === 'ready') { this.state = 'ready'; fs.writeFileSync(path.join(this.dir, '.ok'), ''); this.emit('change'); }
      if (m.type === 'done' || m.type === 'fail') { const w = this.wait.get(m.id); this.wait.delete(m.id); if (m.type === 'fail') { this.emit('log', 'asr: ' + m.error); if (this.state !== 'ready') { this.state = 'error'; this.retryAt = Date.now() + 60000; } } w?.(m.type === 'done' ? m.chunks : null); this.emit('change'); }
    });
    const me = this.p; this.p.on('exit', () => { if (this.p !== me) return; this.p = null; this.state = 'off'; for (const w of this.wait.values()) w(null); this.wait.clear(); this.emit('change'); });
    this.p.postMessage({ type: 'load', dir: this.dir });
  }
  get busy() { return this.wait.size >= 2; }
  run(pcm, lang) {
    if (this.state === 'error') { if (Date.now() < this.retryAt) return Promise.resolve(null); this.state = 'downloading'; }
    this.start(); const id = ++this.n; clearTimeout(this.idle); this.idle = setTimeout(() => { if (!this.wait.size) this.stop(); }, 240000); // 안 쓰면 메모리에서 내린다
    return new Promise((ok) => { this.wait.set(id, ok); this.p.postMessage({ type: 'run', id, dir: this.dir, pcm: new Uint8Array(pcm), lang }); });
  }
  stop() { this.p?.kill(); }
}
module.exports = { Asr };
