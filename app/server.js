// 브라우저 확장과의 연결. 이 PC 안에서만(127.0.0.1), 우리 확장에서 온 연결만 받는다.
const { WebSocketServer } = require('ws'); const { EventEmitter } = require('events');
const PORT = 47321, EXT_ID = 'ofnikalachifljjbgpblcpnhlmddopkm';
class Link extends EventEmitter {
  constructor(port = PORT) {
    super(); this.tabs = new Map(); this.cur = null; this.sock = null; this.wait = new Map(); this.n = 0;
    this.wss = new WebSocketServer({ host: '127.0.0.1', port, maxPayload: 8 << 20, verifyClient: ({ origin }) => origin === `chrome-extension://${EXT_ID}` });
    this.wss.on('error', (e) => this.emit('fail', e));
    this.wss.on('connection', (ws) => {
      this.sock = ws; this.emit('link', true); if (this.lastStatus) ws.send(this.lastStatus);
      ws.on('message', (d) => { try { this._msg(JSON.parse(d)); } catch (e) { this.emit('log', String(e)); } });
      ws.on('close', () => { if (this.sock === ws) { this.sock = null; this.tabs.clear(); this.cur = null; this.emit('link', false); } });
      ws.on('error', () => {});
    });
  }
  _msg(m) {
    if (m.type === 'state') {
      const was = this.tabs.get(m.tab), playing = !m.s.paused; this.tabs.set(m.tab, { playing });
      // 방금 재생을 시작한 탭이 우선
      if (this.cur == null || !this.tabs.has(this.cur) || (m.tab !== this.cur && playing && (!was?.playing || !this.tabs.get(this.cur).playing))) this.cur = m.tab;
      if (m.tab === this.cur) this.emit('state', m.s);
    } else if (m.type === 'gone') {
      this.tabs.delete(m.tab); if (this.cur === m.tab) { this.cur = null; this.emit('gone'); }
    } else if (m.type === 'audio') {
      const w = this.wait.get(m.id); if (w) { this.wait.delete(m.id); clearTimeout(w.timer); w.ok(m); }
    } else this.emit(m.type, m);
  }
  async capture(sec) {
    if (!this.sock || this.cur == null) return null; const id = ++this.n;
    const m = await new Promise((ok) => { const timer = setTimeout(() => { this.wait.delete(id); ok(null); }, (sec + 8) * 1000); this.wait.set(id, { ok, timer }); this.sock.send(JSON.stringify({ type: 'capture', id, sec, tab: this.cur })); });
    if (!m || m.error || !m.pcm) { if (m?.error) this.emit('log', 'capture: ' + m.error); return null; }
    return { videoId: m.videoId, t: m.t, pcm: Buffer.from(m.pcm, 'base64') };
  }
  send(m) { if (this.sock?.readyState === 1) this.sock.send(JSON.stringify(m)); }
  status(o) { const s = JSON.stringify({ type: 'status', ...o }); if (s === this.lastStatus) return; this.lastStatus = s; if (this.sock?.readyState === 1) this.sock.send(s); }
  close() { /* 붙어 있던 확장까지 끊어야 포트가 바로 풀린다. 확장은 곧 다시 붙는다 */
    for (const w of this.wait.values()) { clearTimeout(w.timer); w.ok(null); } this.wait.clear();
    return new Promise((ok) => { const t = setTimeout(ok, 1500); this.wss.close(() => { clearTimeout(t); ok(); }); for (const c of this.wss.clients) c.terminate(); });
  }
}
module.exports = { Link, PORT, EXT_ID };
