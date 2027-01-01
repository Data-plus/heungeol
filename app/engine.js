// 지금 무슨 노래의 몇 초인지 판단하는 핵심. 화면·네트워크와 분리해 두어 단독 테스트가 가능하다.
const { EventEmitter } = require('events');
const { parseTitle, parseTimestamps, isMedley, sim, songKey } = require('./title');
const { parseLrc, mergeLrc } = require('./lyrics');
const { isJapanese } = require('./reading');
const { align, fill, refine, spoken, morae, EARLY } = require('./align');
const { pickLyrics } = require('./page-lyrics');

const SAMPLE_SEC = 6, LONG_SEC = 10;
const P = 32000; // 16kHz 16bit 모노의 초당 바이트
const noDb = (id) => typeof id === 'string' && id.startsWith('shz-'); // 가사 DB에 없는 곡
class Engine extends EventEmitter {
  constructor({ capture, recognize, lyrics, trackDuration, reader, store, settings, names = null, asr = null, now = Date.now }) {
    super();
    Object.assign(this, { capture, recognize, lyrics, trackDuration, reader, store, settings, names, asr, now });
    this.st = null; this.vid = null; this.seg = null; this.ask = null; this.note = null;
    this.busy = false; this.nextRec = 0; this.misses = 0; this.epoch = 0; this.last = '';
  }

  // ── 확장에서 온 재생 상태 ──
  onState(s) {
    const prev = this.st; const before = prev && this.pos();
    const at = s.ts || this.now(); this.st = { ...s, at };
    if (prev && prev.videoId === s.videoId && !prev.paused && !s.paused && !prev.ad && !s.ad && !prev.buffering && !s.buffering && prev.rate === s.rate) {
      // 브라우저가 알려주는 재생 시각은 매번 조금씩 튄다. 작은 차이는 천천히 따라가서 가사가 떨리지 않게 한다
      const e = s.t - (prev.t + ((at - prev.at) / 1000) * (s.rate || 1)); if (Math.abs(e) < 0.25) this.st.t = s.t - e * 0.85;
    }
    if (!this.vid || this.vid.id !== s.videoId) return this._load(s);
    if (s.title && s.title !== this.vid.title) { this._meta(s); if (!this.seg && !this.ask) { this.epoch++; this._begin(); } }
    if (!this.vid.duration && s.duration) this._meta(s);
    if (Math.abs(this.pos() - before) > 1.5) this._seeked();
  }
  pos() {
    const s = this.st; if (!s) return 0;
    return s.paused || s.ad || s.buffering ? s.t : s.t + ((this.now() - s.at) / 1000) * (s.rate || 1);
  }
  _meta(s) {
    const chapters = s.chapters?.length >= 3 ? s.chapters : parseTimestamps(s.description);
    this.vid = { id: s.videoId, title: s.title, channel: s.channel, duration: s.duration, chapters };
    this.vid.medley = isMedley(this.vid);
  }
  _load(s) {
    this.epoch++; this._closeSeg(); this.ask = null; this.note = null; this.misses = 0; this.nextRec = this.now() + 800; this.cands = [];
    this._meta(s);
    this._begin();
  }
  get rec() { return this.store.video(this.vid.id); }

  async _begin() {
    if (this._useLearned()) return;
    if (this.vid.medley || !this.vid.title) return;
    const ep = this.epoch;
    this.busy = true;
    try {
      const found = await this.lyrics.find(parseTitle(this.vid.title, this.vid.channel), { upper: this.vid.duration, channel: this.vid.channel });
      if (ep !== this.epoch || this.seg) return;
      this.cands = found; this._merge(found);
      if (found[0]?.conf >= 0.82) this._setSeg({ from: 0, to: this.vid.duration, offset: 0, source: 'title', verified: 0 }, found[0]);
    } catch (e) { this._say('가사 서버에 연결하지 못했어요. 잠시 뒤 다시 시도합니다.'); }
    finally { if (ep === this.epoch) { this.busy = false; this.nextRec = this.now() + 300; } }
  }

  // ── 구간 ──
  _useLearned() {
    const t = this.pos();
    const s = this.rec.segments.find((x) => t >= x.from - 0.3 && t < x.to);
    if (!s) return false;
    if (this.seg?.raw === s) return true;
    this._closeSeg(); this._activate(s); this.ask = null;
    return true;
  }
  async _activate(raw) {
    const ep = this.epoch; this.seg = { raw, lines: null, at: this.now() };
    try {
      this._name(raw);
      if (noDb(raw.lyricId) && !this.store.data.customLrc[raw.lyricId]) return this._build();
      const custom = this.store.data.customLrc[raw.lyricId];
      const lrc = custom || this.store.data.lrc[raw.lyricId] || (raw.lyricId ? (await this.lyrics.byId(raw.lyricId))?.syncedLyrics : '');
      if (ep === this.epoch && this.seg?.raw === raw) this._lines(lrc);
    } catch { if (this.seg?.raw === raw) { this.seg = null; this.nextRec = this.now() + 5000; } }
  }
  _setSeg(p, lyr, remember = true) {
    this._closeSeg();
    const raw = { from: Math.max(0, p.from), to: p.to, offset: p.offset, source: p.source, verified: p.verified || 0, seen: this.pos(),
      title: lyr.title, artist: lyr.artist, key: p.key || songKey(lyr.title, lyr.artist), lyricId: lyr.id, ldur: lyr.duration };
    if (p.st) Object.assign(raw, p.st);
    this.seg = { raw, lines: null, at: this.now() }; this._name(raw);
    if (noDb(lyr.id) && !this.store.data.customLrc[lyr.id]) this._build(); else this._lines(this.store.data.customLrc[lyr.id] || lyr.lrc);
    if (remember) this._remember(raw);
    this.misses = 0; this.note = null;
  }
  _remember(raw) {
    const r = this.rec; r.at = this.now(); r.title = this.vid.title;
    r.segments = r.segments.filter((x) => x !== raw && !(x.from >= raw.from - 1 && x.to <= raw.to + 1));
    for (const x of r.segments) { if (x.from < raw.from && x.to > raw.from) x.to = raw.from; else if (x.from >= raw.from && x.from < raw.to) x.from = raw.to; }
    r.segments = r.segments.filter((x) => x.to - x.from > 1); r.segments.push(raw); r.segments.sort((a, b) => a.from - b.from);
    this.store.save();
  }
  _closeSeg() { if (this.seg) { this.seg = null; this.store.save(); } this.drift = null; }
  // 같은 음원이면 가사 버전이 달라도 '들은 기록'을 함께 쓴다
  _hk(r) { return r.shz ? 'shz-' + r.shz : String(r.lyricId); }
  _heard(r) { return spoken(this.store.data.heard[this._hk(r)]?.c || [], this.reader); }
  _dur(r) { return r.adur || r.ldur || 240; }
  _lines(lrc) {
    const r = this.seg.raw, D = this.store.data, id = r.lyricId; this.seg.lrc = lrc;
    if (id && !noDb(id) && lrc && !D.customLrc[id]) D.lrc[id] = lrc; // 다음엔 바로 뜨도록 보관
    const ls = parseLrc(lrc).map((l) => ({ ...l, kana: l.text ? this.reader.kana(l.text) : '' })); this._show(ls, refine(ls, this._heard(r), this._dur(r)));
  }
  _show(ls, f) {
    const fix = this.store.data.lineFix[this.seg.raw.lyricId] || {}, ja = ls.some((l) => isJapanese(l.text)) || ls.some((l) => /[\u3400-\u9fff]/.test(l.text));
    const rate = []; f.lines.forEach((x, i) => { if (x.end) rate.push((x.end - x.t) / Math.max(2, morae(ls[i].kana).length)); }); rate.sort((a, b) => a - b);
    this.seg.pace = Math.max(0.1, Math.min(0.4, rate.length > 2 ? rate[rate.length >> 1] : 0.2)); this.seg.exact = f.lines.filter((x) => x.ok).length; this.seg.sung = ls.filter((l) => l.text).length;
    this.seg.lines = ls.map((l, i) => ({ t: Math.round(f.lines[i].t * 100) / 100, end: f.lines[i].end, kf: f.lines[i].kf, n: morae(l.kana || '').length, orig: l.text, ko: l.text && ja ? fix[l.text] || this.reader.read(l.text) : l.text, fixed: !!fix[l.text] }));
    // 화면 폭의 기준이 될 줄: 가장 긴 줄. 다만 혼자만 유난히 길면(평소 긴 줄의 1.1배 초과) 그 줄은 글자를 줄여서 맞춘다
    const len = (x) => [...x].reduce((a, c) => a + (c === ' ' ? 0.3 : c < '\u0250' ? 0.56 : 1), 0), by = this.seg.lines.map((l) => [len(l.ko), l.ko]).filter((x) => x[0]).sort((a, b) => a[0] - b[0]);
    const lim = by.length ? by[Math.floor((by.length - 1) * 0.9)][0] * 1.1 : 0; this.seg.wide = by.filter((x) => x[0] <= lim).pop()?.[1] || '';
    this.last = '';
  }
  // ── 시각 없는 가사를 소리에 맞추기 ──
  // 글자(plain)와 지금까지 들은 것(heard)으로 줄별 시각을 계산한다. 들을수록 정확해진다.
  _build() {
    const r = this.seg?.raw; if (!r) return; const D = this.store.data, dur = this._dur(r), heard = this._heard(r); let ls = [], f = { lines: [] };
    if (D.plain[r.lyricId]) {
      const src = D.plain[r.lyricId].split('\n').filter(Boolean).map((text) => ({ text, kana: this.reader.kana(text) })); const ts = fill(src, align(src, heard, dur), dur);
      if (ts) { ls = src.map((l, i) => ({ ...l, t: Math.max(0, ts[i] - EARLY) })); f = refine(ls, heard, dur); }
    } else { const h = heardLines(D.heard[this._hk(r)]?.c || []); ls = h.map((l) => ({ t: l.t, text: l.text, kana: this.reader.kana(l.text) })); f = { lines: h.map((l) => ({ t: l.t, end: l.end })) }; } // 글자도 없으면 들리는 대로 받아쓴 줄
    const a = [], b = []; ls.forEach((l, i) => { a.push(l); b.push(f.lines[i]); const e = f.lines[i].end, n = f.lines[i + 1]; if (e && n && n.t - e > 6) { a.push({ text: '', kana: '' }); b.push({ t: e + 0.8 }); } });
    this._show(a, { lines: b });
  }
  get autoOn() { return !!this.asr && this.settings.precise !== false && (this.settings.precise === true || this.asr.downloaded); }
  _spanned(r, t) { return (this.store.data.heard[this._hk(r)]?.s || []).some(([a, b]) => t >= a - 1 && t < b - 4); }
  _wantAsr() {
    const r = this.seg?.raw; if (!r || !this.autoOn || r.source !== 'audio' || !r.verified || r.noFit || this.asr.busy || (this.st.rate || 1) !== 1) return false;
    const x = this.pos() - r.offset; if (x < 0 || x > this._dur(r) - 4 || this.store.data.customLrc[r.lyricId] || this._spanned(r, x)) return false;
    return noDb(r.lyricId) || this._sings(x, x + LONG_SEC);
  }
  _sings(a, b) { return !!this.seg?.lines?.some((l, i, L) => l.orig && l.t < b && (L[i + 1]?.t ?? l.t + 6) > a); }
  async _listen(raw, pcm, x0) {
    const x1 = x0 + pcm.length / P, free = noDb(raw.lyricId); let b = this.buf;
    if (b?.raw === raw && x0 - b.x1 > -0.2 && x0 - b.x1 < 3) b = { raw, pcm: Buffer.concat([b.pcm, Buffer.alloc(Math.max(0, Math.round((x0 - b.x1) * 16000)) * 2), pcm]), x0: b.x0, x1 }; else b = { raw, pcm, x0, x1 };
    // 가사가 있는 곡은 20초씩 모아서 한 번에(계산 절반), 없는 곡은 10초마다 바로
    if (!free && x1 - b.x0 < 19 && x1 < this._dur(raw) - 12 && this._sings(x1, x1 + LONG_SEC)) { this.buf = b; return; }
    const cut = Math.max(0, b.pcm.length - (free ? 10 : 5) * P) & ~1; this.buf = { raw, pcm: Buffer.from(b.pcm.subarray(cut)), x0: b.x0 + cut / P, x1 };
    const L = this.seg.lines || [], t = raw.title + raw.artist, lang = /[가-힣]/.test(t) && !L.some((l) => isJapanese(l.orig)) ? 'korean' : L.length && !L.some((l) => isJapanese(l.orig)) ? (L.some((l) => /[가-힣]/.test(l.orig)) ? 'korean' : 'english') : 'japanese';
    const ch = await this.asr.run(b.pcm, lang); if (!ch) return; x0 = b.x0;
    const c = ch.filter((y) => y.text.trim() && y.text.length < 60 && !/視聴|字幕|ご覧|チャンネル登録/.test(y.text) && y.b > y.a).map((y) => ({ t0: +(x0 + y.a).toFixed(2), t1: +(x0 + y.b).toFixed(2), text: y.text.trim() }));
    const k = this._hk(raw), h = (this.store.data.heard[k] ??= { c: [], s: [] }), o = h.s.find((y) => y[0] <= x0 && y[1] > x0), m = o ? x0 + (Math.min(o[1], x1) - x0) / 2 : x0; // 겹친 부분은 가운데를 경계로 이어 붙인다
    h.c = h.c.filter((y) => y.t0 < m || y.t0 >= x1).concat(c.filter((y) => y.t0 >= m)).sort((a, z) => a.t0 - z.t0);
    h.s.push([x0, x1]); h.s.sort((a, z) => a[0] - z[0]); h.s = h.s.reduce((a, y) => { const l = a[a.length - 1]; if (l && y[0] <= l[1] + 1.5) l[1] = Math.max(l[1], y[1]); else a.push([...y]); return a; }, []);
    this.store.save(); if (this.seg?.raw !== raw) return;
    if (free) return this._build();
    this._lines(this.seg.lrc); await this._check(raw);
    const got = h.s.reduce((a, y) => a + y[1] - y[0], 0); if (got > 70 && !this.seg?.exact) { raw.noFit = true; this.emit('log', '이 곡은 소리로 줄을 맞추지 못함'); }
  }
  // 싱크가 크게 틀린 가사 걸러내기: 실제로 들린 시각과 비교해서 더 잘 맞는 가사로 교체
  async _check(raw) {
    if ((raw.checks || 0) >= 4 || !this.seg?.lrc) return; raw.checks = (raw.checks || 0) + 1;
    const heard = this._heard(raw), dur = this._dur(raw); if (heard.length < 3) return; const a = heard[0].t0, b = heard[heard.length - 1].t1;
    const err = (lrc) => { const src = parseLrc(lrc).filter((l) => l.text).map((l) => ({ ...l, kana: this.reader.kana(l.text) })); const e = align(src, heard, dur).map((x, i) => (x.t != null && x.t > a - 2 && x.t < b && x.conf > 0.5 ? x.t - EARLY - src[i].t : null)).filter((x) => x != null); return e.length >= 3 ? e.map(Math.abs).sort((x, y) => x - y)[Math.floor(e.length * 0.7)] : null; };
    const cur = err(this.seg.lrc); if (cur == null) return; if (cur < 1) { raw.checks = 9; this.store.save(); return; }
    const list = (await this.lyrics.find([{ title: raw.title, artist: raw.artist, w: 1 }], { duration: dur }).catch(() => [])).filter((x) => x.id !== raw.lyricId && Math.abs(x.duration - dur) <= 4 && x.conf > 0.6).slice(0, 12);
    const best = list.map((x) => [err(x.lrc), x]).filter((x) => x[0] != null).sort((x, y) => x[0] - y[0])[0];
    this.emit('log', `싱크 검사: 지금 ${cur.toFixed(2)}초 차이, 다른 가사 ${best ? best[0].toFixed(2) : '-'}초`);
    if (best && best[0] < 0.8 && best[0] < cur - 0.5 && this.seg?.raw === raw) { const l = best[1]; Object.assign(raw, { lyricId: l.id, ldur: l.duration, checks: 9 }); this._lines(l.lrc); const k = this.store.data.known[raw.key]; if (k) k.lyricId = l.id; this.store.save(); this._say('싱크가 더 잘 맞는 가사로 바꿨어요', 2500); }
  }
  /** 사람이 찾아온 가사 글자. 반환: 줄 수 */
  setText(text, target = null) {
    if (target && target !== this.seg?.raw && target.lyricId !== this.seg?.raw?.lyricId) { // 지금 나오는 곡이 아닌, 전에 못 찾은 곡
      const D = this.store.data, got = pickLyrics(text, this.reader); if (!got) return 0;
      D.plain[target.lyricId] = got.lines.join('\n'); if (got.read) D.lineFix[target.lyricId] = { ...D.lineFix[target.lyricId], ...got.fix }; this.store.save(); return got.lines.length;
    }
    if (!this.vid) return 0; if (parseLrc(text).length >= 4) return this.pasteLrc(text) ? parseLrc(text).length : 0;
    const got = pickLyrics(text, this.reader); if (!got) return 0;
    let r = this.seg?.raw;
    if (!r) { this._setSeg({ from: this.vid.medley ? this.pos() : 0, to: this.vid.medley ? this.pos() + 0.5 : this.vid.duration, offset: 0, source: 'title', verified: 0 }, { id: 'shz-v' + this.vid.id, title: this.vid.title, artist: this.vid.channel, lrc: '', duration: this.vid.duration }); r = this.seg.raw; }
    if (!noDb(r.lyricId)) { r.lyricId = 'shz-' + (r.shz || r.key); }
    const D = this.store.data; delete D.customLrc[r.lyricId]; D.plain[r.lyricId] = got.lines.join('\n'); if (got.read) D.lineFix[r.lyricId] = { ...D.lineFix[r.lyricId], ...got.fix };
    const k = D.known[r.key]; if (k) k.lyricId = r.lyricId;
    this.store.save(); this._build(); this.nextRec = this.now(); this._say(`가사 ${got.lines.length}줄을 가져왔어요. 노래를 들으면서 싱크를 맞춥니다.`, 5000); return got.lines.length;
  }
  // 등록된 가사가 여러 벌이면 줄마다 가운데 값을 써서 한 사람의 실수를 줄인다
  _merge(list) { if (list[0]) list[0] = { ...list[0], lrc: mergeLrc(list) }; }
  _name(raw) {
    if (!this.names) return; const t = raw.st || raw.title, a = raw.sa || raw.artist; raw.nm ??= null; const q = this.names.quick(t, a); if (!raw.nm || q.anime) raw.nm = pickName(q);
    this.names.get(t, a, raw.apple).then((n) => { raw.nm = pickName(n); this.last = ''; this.store.save(); }, () => {});
  }
  reloadLines() { if (this.seg) this._activate(this.seg.raw); }

  _seeked() {
    this.epoch++; this.busy = false; this.drift = null;
    if (this._useLearned()) return;
    if (this.ask) this.ask = null;
    const r = this.seg?.raw, t = this.pos();
    if (r && !(t >= r.offset && t < r.offset + (r.ldur || 240))) this._closeSeg();
    this.misses = 0; this.nextRec = this.now() + 600;
  }

  // 메들리에서 곡이 바뀌었는지 다시 들어보는 간격. 챕터가 있으면 챕터가 알려주므로 느슨하게
  get checkGap() { return this.vid.medley ? (this.vid.chapters.length ? 25 : 8) : 20; }

  // ── 주기 처리 (main에서 50ms마다 호출) ──
  tick() {
    const s = this.st; if (!s || !this.vid) return this._emit();
    const playing = !s.paused && !s.ad && !s.buffering;
    const stale = this.now() - s.at > 6000 && !s.paused;
    if (playing && !stale) {
      const t = this.pos(); const r = this.seg?.raw;
      if (r) {
        r.seen = t;
        if (t >= r.to) {
          if (!this._useLearned() || this.seg?.raw === r) {
            const end = r.offset + (r.ldur || 240);
            const chap = this.vid.chapters.find((c) => c.start > r.from + 5 && c.start <= t && c.start > r.to - 3);
            if (t < end && !chap && this.vid.medley) r.to = t + 0.5; // 들은 만큼 구간을 늘려 간다
            else if (this.vid.medley) { this._closeSeg(); this.misses = 0; this.nextRec = this.now() + 500; }
          }
        }
      } else if (this.rec.segments.length) this._useLearned();
      if (this._wantRec() && this.now() >= this.nextRec && !this.busy) this._recognize();
    }
    if (this.ask && t_expired(this.ask, this.pos())) this.ask = null;
    this._emit();
  }
  _wantRec() {
    if (this.ask) return this.now() - this.ask.at > 12000;
    const r = this.seg?.raw; if (!r) return true;
    if (this._wantAsr()) return true;
    if (r.source === 'manual' && r.verified >= 1) return false;
    if (!this.vid.medley) return r.verified < 2;
    const t = this.pos(); if (this.rec.segments.some((x) => x !== r && x.from <= r.to + 1 && x.to > t + 3)) return false;
    return r.to - t < 3; // 이미 배운 구간 안에서는 다시 인식하지 않는다
  }

  async _recognize() {
    const ep = this.epoch; this.busy = true; let wait = 4;
    try {
      const long = this._wantAsr(), was = this.seg?.raw; const cap = await this.capture(long ? LONG_SEC : SAMPLE_SEC);
      if (ep !== this.epoch) return;
      if (!cap || cap.videoId !== this.vid.id) { wait = 5; return; }
      const full = cap.pcm, x0 = cap.t; if (long) { const cut = Math.max(0, full.length - SAMPLE_SEC * 32000) & ~1; cap.pcm = full.subarray(cut); cap.t += cut / 32000; }
      const sure = long && was && was.verified >= 2 && was.to - this.pos() > 2 && Math.abs(was.to - (was.seen || 0)) > 3; // 이미 배운 구간이면 곡 확인은 건너뛴다
      const hit = sure ? { status: 'known' } : await this.recognize(cap.pcm);
      const keep = () => { if (long && was && this.seg?.raw === was) this._listen(was, full, x0 - was.offset).catch((e) => this.emit('log', String(e))); };
      if (ep !== this.epoch) return; if (sure) { keep(); wait = 0.1; return; }
      this.emit('log', `인식 ${cap.t.toFixed(1)}초: ${hit.status} ${hit.title || ''} ${hit.status === 'match' ? (cap.t - hit.offset).toFixed(2) : hit.code || ''}`);
      if (ep !== this.epoch) return;
      if (hit.status === 'match') {
        hit.videoOffset = cap.t - hit.offset * 1; hit.at = cap.t; const o = was?.offset; wait = await this._onHit(hit, ep); if (was && this.seg?.raw === was && Math.abs(was.offset - o) < 0.5) { keep(); if (this._wantAsr()) wait = 0.1; }
      } else if (hit.status === 'limited') { this._say('음악 인식 요청이 많아 잠시 쉬었다가 다시 시도해요.'); wait = 90; }
      else if (hit.status === 'silent') wait = 2;
      else {
        this.misses++; wait = Math.min(30, 2 + this.misses * 3);
        if (this.seg) { keep(); wait = this._wantAsr() ? 0.1 : this.vid.medley && this.misses < 3 ? 1 : this.checkGap; if (!this.vid.medley && this.misses >= 3) { this.seg.raw.verified = 2; if (this.seg.raw.source === 'title') this._say('소리로는 싱크 확인이 안 되는 영상이에요. 밀리면 Ctrl+Alt+←/→', 7000); } }
        else if (this.misses >= 2) this._fromChapter();
      }
    } catch (e) { if (ep === this.epoch) { this.misses++; wait = Math.min(40, 5 + this.misses * 5); this.emit('log', String(e?.message || e)); } }
    finally { if (ep === this.epoch) { this.busy = false; if (wait < 60 && this._wantAsr()) wait = 0.1; this.nextRec = this.now() + wait * 1000; } }
  }

  async _onHit(hit, ep) {
    this.misses = 0;
    const r = this.seg?.raw;
    const same = r && (r.key === songKey(hit.title, hit.artist) || r.shz === hit.key || (sim(r.title, hit.title) > 0.8 && sim(r.artist, hit.artist) > 0.4)
      || (!this.vid.medley && sim(this.vid.title, hit.title) >= 0.72));
    if (same) return this._calibrate(hit, ep);
    if (r && !this.vid.medley) { // 제목으로 찾은 곡과 소리가 다르다 → 두 번 연속이면 물어본다
      if (this.wrong !== hit.key) { this.wrong = hit.key; return 2; }
      this.vid.medley = true; r.heard ??= hit.at - 8; // 한 곡인 줄 알았는데 다른 곡이 이어지는 영상
    }
    return this._propose(hit, ep);
  }

  async _calibrate(hit, ep) {
    const r = this.seg.raw; r.shz = hit.key; if (!r.st) { Object.assign(r, { st: hit.title, sa: hit.artist, apple: hit.appleId, art: hit.art }); this._name(r); } if (Math.abs(hit.videoOffset - r.offset) < 1) r.heard = hit.at + SAMPLE_SEC;
    if (r.source === 'manual') { r.verified = 2; return 20; }
    if (!r.adur) {
      r.adur = await this.trackDuration(hit); if (ep !== this.epoch || this.seg?.raw !== r) return 2;
      if (r.adur && Math.abs((r.ldur || 0) - r.adur) > 3) { // 가사가 다른 버전(MV용 등) 기준이면 음원 기준 가사로 교체
        const alt = (await this.lyrics.find([{ title: hit.title, artist: hit.artist, w: 1 }, { title: r.title, artist: r.artist, w: 1 }], { duration: r.adur }))
          .find((x) => Math.abs(x.duration - r.adur) <= 3 && x.conf > 0.6);
        if (ep !== this.epoch || this.seg?.raw !== r) return 2;
        if (!alt) { r.verified = 2; this.store.save(); return 20; } // 바꿀 가사가 없으면 영상 길이 기준 싱크를 유지
        Object.assign(r, { lyricId: alt.id, ldur: alt.duration, title: alt.title, artist: alt.artist });
        this._lines(this.store.data.customLrc[alt.id] || alt.lrc);
      }
    }
    const d = hit.videoOffset - r.offset;
    if (Math.abs(d) <= 1) { r.offset = r.verified ? r.offset + d / 2 : hit.videoOffset; r.verified++; r.source = 'audio'; this.drift = null; this.store.save(); return this.vid.medley ? this.checkGap : 12; }
    if (r.source === 'title' && !r.verified) { r.offset = hit.videoOffset; r.source = 'audio'; r.verified = 1; this.store.save(); return 8; }
    if (this.drift != null && Math.abs(this.drift - hit.videoOffset) < 1) { // 두 번 연속 같은 값 → 반복 재생이거나 편집된 지점
      this.drift = null;
      if (this.vid.medley) {
        const cut = this._boundary(r, hit);
        r.to = cut; const n = { ...r, from: cut, to: hit.at + 1, offset: hit.videoOffset, verified: 1, heard: hit.at + SAMPLE_SEC };
        this._remember(n); this.seg = { raw: n, lines: this.seg.lines };
      } else { r.offset = hit.videoOffset; r.verified = 1; this.store.save(); }
      return 15;
    }
    this.drift = hit.videoOffset; return 1;
  }

  // 이전 곡이 마지막으로 들린 시점(heard)과 새 곡이 들린 시점 사이에서 바뀐 지점을 정한다
  _boundary(r, hit) {
    const lo = Math.max(r.from + 1, r.heard ?? r.from + 1), hi = Math.max(lo, hit.at);
    return hit.videoOffset >= lo - 3 && hit.videoOffset <= hi ? Math.max(lo - 3, hit.videoOffset) : (lo + hi) / 2;
  }

  async _propose(hit, ep) {
    const key = songKey(hit.title, hit.artist); const t = hit.at;
    if (this.seg && this.vid.medley) { hit.from = this._boundary(this.seg.raw, hit); this.seg.raw.to = hit.from; this._closeSeg(); }
    if (this.rec.rejected.some((x) => x.key === key && Math.abs(x.t - t) < 240)) { this._fromChapter(); return 15; }
    const adur = await this.trackDuration(hit);
    let hyps = [{ title: hit.title, artist: hit.artist, w: 1 }];
    let list = await this.lyrics.find(hyps, { duration: adur });
    if (ep !== this.epoch) return 1;
    if (!(list[0]?.conf >= 0.6) && this.localize) { // 일본어 표기로 못 찾으면 한국어·영어 표기로 한 번 더
      for (const lc of ['ko-KR', 'en-US']) {
        const alt = await this.localize(hit.key, lc); if (!alt) continue;
        list = await this.lyrics.find([{ ...alt, w: 1 }], { duration: adur }); if (ep !== this.epoch) return 1;
        if (list[0]?.conf >= 0.6) break;
      }
    }
    const good = list.filter((x) => x.conf >= 0.6);
    const pref = this.store.data.known[key]?.lyricId; const pi = good.findIndex((x) => x.id === pref); if (pi > 0) good.unshift(good.splice(pi, 1)[0]);
    if (!good.length) { // 라이브 메들리 음원 등으로 잘못 잡힌 경우가 많아서, 바로 단정하지 않고 몇 번 더 들어본다
      const live = /メドレー|medley/i.test(hit.title); this.blank = this.blank?.key === key ? { key, n: this.blank.n + 1 } : { key, n: 1 };
      if (live) return 4;
      if (this.blank.n < 2 && !this.store.data.plain['shz-' + hit.key] && !(await this.lyrics.findPlain(hyps).catch(() => null))) return ep === this.epoch ? 0.5 : 1;
      if (ep !== this.epoch) return 1;
    }
    this._merge(good);
    const cand = { st: { st: hit.title, sa: hit.artist, apple: hit.appleId, art: hit.art }, key, from: hit.from, heard: t + SAMPLE_SEC, shz: hit.key, title: hit.title, artist: hit.artist, offset: hit.videoOffset, t, list: good, adur, source: 'audio' };
    return this._offer(cand);
  }
  _offer(c) {
    const inTitle = !this.vid.medley && sim(this.vid.title, c.title) >= 0.7;
    const auto = this.settings.askMode === 'never' || this.store.data.known[c.key] || (inTitle && !this.seg);
    if (auto) { this._accept(c, false); return this.checkGap; }
    if (this.ask?.c.key === c.key) { this.ask.c.offset = c.offset; return this.checkGap; }
    if (this.names && c.st) { c.nm = pickName(this.names.quick(c.st.st, c.st.sa)); this.names.get(c.st.st, c.st.sa, c.st.apple).then((n) => { c.nm = pickName(n); }, () => {}); }
    this.ask = { c, at: this.now() }; this.emit('ask', c); return this.checkGap;
  }
  // 소리로 못 찾을 때: 챕터·설명란의 곡 이름을 후보로
  async _fromChapter() {
    const t = this.pos(); const i = this.vid.chapters.findLastIndex((c) => c.start <= t + 0.5); const c = this.vid.chapters[i];
    if (!c?.title || this.ask) return;
    const ep = this.epoch, hyps = parseTitle(c.title, ''); if (!hyps.length) return;
    const key = 'ch|' + songKey(hyps[0].title, hyps[0].artist);
    if (this.rec.rejected.some((x) => x.key === key)) return;
    try {
      const end = this.vid.chapters[i + 1]?.start ?? this.vid.duration;
      const list = (await this.lyrics.find(hyps, { upper: end - c.start })).filter((x) => x.conf >= 0.75);
      if (ep !== this.epoch || this.seg || this.ask || !list.length) return;
      this._offer({ key, title: list[0].title, artist: list[0].artist, offset: c.start, t, list, source: 'chapter' });
    } catch {}
  }

  // ── 사용자 응답 ──
  accept() { if (this.ask) { const c = this.ask.c; this.ask = null; this._accept(c, true); } }
  reject() {
    if (!this.ask) return; const c = this.ask.c; this.ask = null;
    this.rec.rejected.push({ key: c.key, t: c.t }); this.store.save(); this.wrong = null;
    this.nextRec = this.now() + 3000; if (c.source !== 'chapter') this._fromChapter();
    this._say('알겠어요. 다시 들어볼게요.', 3000);
  }
  _accept(c, byUser) {
    // 곡보다 훨씬 긴 영상이면 뒤에 다른 곡이 더 있다고 보고 계속 듣는다
    if (!this.vid.medley && c.adur && this.vid.duration > c.adur * 1.6) this.vid.medley = true;
    const prev = this.rec.segments.filter((x) => x.from < c.t && x.to <= c.t + 1).pop();
    const chap = this.vid.chapters.filter((x) => x.start <= c.t).pop();
    const now = this.pos(), m = this.vid.medley;
    const from = m ? c.from ?? Math.max(0, c.offset - 1, prev?.to ?? 0, chap && chap.start < c.t - 3 ? chap.start - 1 : 0) : 0;
    const p = { from, to: m ? now + 0.5 : this.vid.duration || 1e9, offset: c.offset, source: c.source === 'audio' ? 'audio' : 'title', verified: 1, key: c.key, st: { ...c.st, adur: c.adur, shz: c.shz, heard: c.heard } };
    const l = c.list[0];
    if (!l) {
      const id = 'shz-' + (c.shz || c.key); this._setSeg(p, { id, title: c.title, artist: c.artist, lrc: '', duration: c.adur || 240 }); const raw = this.seg.raw, D = this.store.data;
      if (!D.plain[id] && !D.customLrc[id]) this.lyrics.findPlain([{ title: c.title, artist: c.artist }]).catch(() => null).then((t) => {
        if (t && !D.plain[id]) { D.plain[id] = t.split('\n').map((x) => x.trim()).filter(Boolean).join('\n'); this.store.save(); if (this.seg?.raw === raw) this._build(); }
        else if (!t && this.seg?.raw === raw) this._say(this.autoOn ? '등록된 가사가 없어서 들리는 대로 받아쓰고 있어요' : '등록된 가사가 없어요. 설정 창에서 찾아올 수 있어요', 6000);
      });
    }
    else { this._setSeg(p, l); this.cands = c.list; }
    this.seg.raw.shz = c.shz; this.seg.raw.heard = c.heard; this.seg.raw.adur = c.adur;
    if (byUser || this.store.data.known[c.key]) { const k = (this.store.data.known[c.key] ??= { n: 0 }); Object.assign(k, { title: c.title, artist: c.artist, lyricId: l?.id ?? 'shz-' + c.shz }); k.n++; }
    this.store.save();
  }
  // 이 곡만의 보정(초). +면 가사가 빨라진다
  adj() { const r = this.seg?.raw; return r ? this.store.data.adj[this._hk(r)] || 0 : 0; }
  setAdj(v) {
    const r = this.seg?.raw; if (!r) return; v = Math.max(-15, Math.min(15, Math.round(v * 100) / 100)); const k = this._hk(r);
    if (v) this.store.data.adj[k] = v; else delete this.store.data.adj[k]; this.store.save(); this.last = '';
    this._say(v ? `이 곡 ${Math.abs(v).toFixed(1)}초 ${v > 0 ? '빠르게' : '느리게'}` : '이 곡 싱크 기본값', 1500);
  }
  nudge(sec) { this.setAdj(this.adj() + sec); }
  nextLyrics() { // 같은 곡의 다른 가사로 바꾸기
    const r = this.seg?.raw; if (!r || !(this.cands?.length > 1)) return this._say('다른 가사 후보가 없어요', 2500);
    const i = this.cands.findIndex((x) => x.id === r.lyricId); this.choose(this.cands[(i + 1) % this.cands.length]);
  }
  choose(l) {
    const r = this.seg?.raw;
    const keep = r && (sim(r.title, l.title) > 0.6 || sim(r.artist, l.artist) > 0.6);
    const t = this.pos(), m = this.vid?.medley; if (!this.vid) return;
    this.epoch++; this.busy = false; this.ask = null; this.nextRec = this.now() + 4000;
    if (keep) { Object.assign(r, { lyricId: l.id, title: l.title, artist: l.artist, ldur: l.duration }); this._lines(this.store.data.customLrc[l.id] || l.lrc); const k = this.store.data.known[r.key]; if (k) k.lyricId = l.id; }
    else this._setSeg({ from: m ? t : 0, to: m ? t + 0.5 : this.vid.duration, offset: m ? t : 0, source: 'title', verified: 0 }, l);
    this.store.save(); this._say(`가사 변경: ${l.title} — ${l.artist}`, 2500);
  }
  pasteLrc(text) {
    if (!this.vid || !parseLrc(text).length) return false;
    const r = this.seg?.raw; const id = r?.lyricId ?? 'my-' + this.vid.id;
    this.store.data.customLrc[id] = text;
    if (r) { r.lyricId = id; this._lines(text); } else this._setSeg({ from: 0, to: this.vid.duration, offset: 0, source: 'title', verified: 0 }, { id, title: this.vid.title, artist: this.vid.channel, lrc: text, duration: this.vid.duration });
    this.store.save(); return true;
  }
  syncHere(i) { // "지금 이 줄이야" — 누르는 데 걸리는 시간 0.2초를 뺀다
    const r = this.seg?.raw, l = this.seg?.lines?.[i]; if (!l) return; this.setAdj(l.t - (this.pos() - r.offset) + 0.2); this._say('이 줄에 싱크를 맞췄어요', 2000);
  }
  fixLine(i, ko) {
    const r = this.seg?.raw, l = this.seg?.lines?.[i]; if (!l) return;
    const f = (this.store.data.lineFix[r.lyricId] ??= {});
    if (ko && ko.trim()) f[l.orig] = ko.trim(); else delete f[l.orig];
    for (const x of this.seg.lines) if (x.orig === l.orig) { x.ko = f[l.orig] || this.reader.read(l.orig); x.fixed = !!f[l.orig]; }
    this.store.save(); this.last = '';
  }
  forgetVideo() { if (!this.vid) return; delete this.store.data.videos[this.vid.id]; this.store.save(); this.relisten(); }
  relisten() {
    if (!this.vid) return; this.epoch++; this.busy = false; const r = this.seg?.raw;
    if (r) this.rec.segments = this.rec.segments.filter((x) => x !== r);
    this._closeSeg(); this.ask = null; this.misses = 0; this.wrong = null; this.buf = null; this.nextRec = this.now(); this._say('다시 듣고 있어요…', 2500); this.store.save();
  }

  stop() { this.epoch++; this.busy = false; this._closeSeg(); this.ask = null; this.st = null; this.vid = null; this.cands = []; }

  // ── 화면 ──
  _say(text, ms = 5000) { this.note = { text, until: this.now() + ms }; }
  view() {
    const v = { ask: null, note: null, lines: null, idle: !this.st };
    if (this.note) { if (this.now() < this.note.until) v.note = this.note.text; else this.note = null; }
    if (this.ask) v.ask = { title: this.ask.c.nm?.main || this.ask.c.title, sub: this.ask.c.nm?.sub || '', artist: this.ask.c.nm?.artist || this.ask.c.artist, art: this.ask.c.st?.art || null, hasLyrics: this.ask.c.list.length > 0, small: this.now() - this.ask.at > 15000 };
    const s = this.st; v.paused = !!(s?.paused || s?.ad);
    const q = this.seg?.raw; if (q) { v.song = { main: q.nm?.main || q.title, sub: q.nm?.sub || '', artist: q.nm?.artist || q.artist, art: q.art || null }; v.card = this.now() - this.seg.at < 7000; }
    const L = this.seg?.lines;
    if (L?.length && !s.ad) {
      const x = this.pos() - this.seg.raw.offset + this.adj(), now = x + this.settings.lead; // x: 노래의 지금 위치
      const i = L.findLastIndex((l) => l.t <= now);
      if (i === L.length - 1 && x - (L[i].end ?? L[i].t) > 10) return v;
      const next = (k) => { while (L[k] && !L[k].orig) k++; return k; };
      const dur = (k) => { const l = L[k], nt = L[next(k + 1)]?.t ?? l.t + 9; return Math.round(Math.max(0.4, l.end ? Math.min(l.end - l.t, nt - l.t + 0.2) : Math.min(nt - l.t - 0.1, l.n * this.seg.pace + 0.25)) * 100) / 100; };
      const at = (k, sing) => (L[k] ? { ko: L[k].ko, orig: L[k].orig === L[k].ko ? '' : L[k].orig, ...(sing ? { dur: dur(k), kf: L[k].kf } : {}) } : null);
      const blank = i < 0 || !L[i].orig, n = next(i + 1); let p = i - 1; while (L[p] && !L[p].orig) p--;
      v.lines = { i, prev: blank ? null : at(p, true), cur: blank ? null : at(i, true), next: at(n), next2: at(next(n + 1)) }; v.jump = this.epoch; v.wide = this.seg.wide;
      if (blank && L[n]) v.lines.count = Math.ceil(L[n].t - x);
    } else if (!this.seg && !this.ask && s && !s.paused && !s.ad) v.listening = true;
    return v;
  }
  _emit() { const v = this.view(), k = JSON.stringify(v); if (k !== this.last) { this.last = k; if (v.lines?.cur) { const L = this.seg.lines, x = this.pos() - this.seg.raw.offset + this.adj(); let p = v.lines.i - 1; while (L[p] && !L[p].orig) p--; v.lines.el = x - L[v.lines.i].t; v.lines.pel = L[p] ? x - L[p].t : 0; v.lines.rate = this.st.rate || 1; } this.emit('view', v); } }
  detail() {
    const r = this.seg?.raw;
    return { video: this.vid && { title: this.vid.title, channel: this.vid.channel, medley: this.vid.medley, chapters: this.vid.chapters.length },
      song: r && { title: r.title, artist: r.artist, nm: r.nm, art: r.art, auto: noDb(r.lyricId) ? { text: !!this.store.data.plain[r.lyricId], fit: this.seg.fit || 0, heard: (this.store.data.heard[this._hk(r)]?.s || []).reduce((a, x) => a + x[1] - x[0], 0) / (r.adur || r.ldur || 240), custom: !!this.store.data.customLrc[r.lyricId] } : null, exact: this.seg.exact || 0, sung: this.seg.sung || 0, source: r.source, verified: r.verified, offset: r.offset, adj: this.adj(), lead: this.settings.lead, lyricId: r.lyricId },
      ask: this.view().ask, lines: this.seg?.lines || [], cur: this.view().lines?.i ?? -1,
      cands: (this.cands || []).slice(0, 8).map(({ id, title, artist, album, duration }) => ({ id, title, artist, album, duration })), stats: this.store.stats() };
  }
}
const pickName = (n) => ({ main: n.main, sub: n.sub, artist: n.artist, anime: n.anime });
// 받아쓴 조각을 부르기 좋은 길이의 줄로 묶는다
function heardLines(h) {
  const o = []; for (const c of h) { const p = o[o.length - 1]; if (p && c.t0 - p.end < 0.7 && p.text.length + c.text.length <= 22) { p.text += c.text; p.end = c.t1; } else o.push({ t: c.t0, end: c.t1, text: c.text }); } return o;
}
const t_expired = (a, t) => a.c.adur && t > a.c.offset + a.c.adur + 2;
module.exports = { Engine, SAMPLE_SEC };
