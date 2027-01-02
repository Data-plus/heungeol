// 학습 저장소: 한 번 알려준 것은 다시 묻지 않는다
const fs = require('fs'), path = require('path');
const EMPTY = { v: 1, videos: {}, known: {}, adj: {}, lineFix: {}, words: {}, customLrc: {}, lrc: {}, plain: {}, heard: {}, names: {}, skip: {} };
class Store {
  constructor(file) { this.file = file; this.data = structuredClone(EMPTY); this._load(); }
  _load() {
    if (!this.file) return;
    for (const f of [this.file, this.file + '.bak']) {
      try { this.data = { ...structuredClone(EMPTY), ...JSON.parse(fs.readFileSync(f, 'utf8')) }; this.migrate(); return; } catch {}
    }
  }
  // 1.0에서 "가사 없음"으로 굳어 버린 구간은 지워서 다시 찾게 한다
  migrate() { delete this.data.shift; for (const v of Object.values(this.data.videos)) v.segments = v.segments.filter((s) => s.lyricId && !(s.source === 'title' && !s.ear && !s.ch && s.from > 5) && !(s.from === 0 && s.offset > s.to)); } /* 뒤쪽 조건: 1.2.1이 챕터 이름만 보고 잘게 쪼개 저장한 구간. 지워야 싱크를 새로 맞춘다. 곡의 시작이 구간 끝보다 뒤인 것은 1.5.2까지가 영상 길이를 잘못 알고 저장한 구간 */
  save() { if (!this.file) return; clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 800); }
  flush() {
    if (!this.file) return; clearTimeout(this._t);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const vids = Object.entries(this.data.videos);
    if (vids.length > 1500) { vids.sort((a, b) => (b[1].at || 0) - (a[1].at || 0)); this.data.videos = Object.fromEntries(vids.slice(0, 1200)); }
    const ids = Object.keys(this.data.lrc); if (ids.length > 800) for (const k of ids.slice(0, ids.length - 600)) delete this.data.lrc[k];
    const hs = Object.keys(this.data.heard); if (hs.length > 700) for (const k of hs.slice(0, hs.length - 500)) delete this.data.heard[k];
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
    try { fs.copyFileSync(this.file, this.file + '.bak'); } catch {}
    fs.renameSync(this.file + '.tmp', this.file);
  }
  video(id) { return (this.data.videos[id] ??= { segments: [], rejected: [], at: Date.now() }); }
  /** 노랫소리를 들은 기록이 있는 곡 수. 카드만 띄웠다가 고르지 않은 곡은 세지 않는다 */
  _synced() { const S = new Set(); for (const v of Object.values(this.data.videos)) for (const r of v.segments) { const k = r.ear || (r.shz ? 'shz-' + r.shz : String(r.lyricId)); if (this.data.heard[k]) S.add(k); } return S.size; }
  stats() {
    const d = this.data;
    return { videos: Object.values(d.videos).filter((v) => v.segments.length).length, songs: Object.keys(d.known).length, shifts: Object.keys(d.adj).length, exact: this._synced(),
      fixes: Object.values(d.lineFix).reduce((a, x) => a + Object.keys(x).length, 0) + Object.keys(d.words).length };
  }
}
module.exports = { Store };
