// 지금 무슨 노래의 몇 초인지 판단하는 핵심. 화면·네트워크와 분리해 두어 단독 테스트가 가능하다.
const { EventEmitter } = require('events');
const { parseTitle, parseTimestamps, isMedley, isSongList, workOf, sim, songKey, tokens, mains, names, artNames } = require('./title');
const { parseLrc, mergeLrc, alike, unesc } = require('./lyrics');
const { isJapanese } = require('./reading');
const { align, fill, refine, spoken, overlap, morae, EARLY } = require('./align');
const { pickLyrics } = require('./page-lyrics');

const SAMPLE_SEC = 6, FIRST_SEC = 4, LONG_SEC = 10, HOP = 5, LATE = 25, ASK_SEC = 8; // FIRST_SEC: 처음 한 번은 짧게 듣고 바로 물어본다(음원은 3초면 알아낸다). HOP: 노랫소리로 자리를 찾는 동안에는 이만큼씩 끊어서 받아쓴다. LATE: 이만큼(초) 들어도 모르면 사람에게 묻는다. ASK_SEC: 처음 듣는 곡인지 물어보고 대답이 없으면 이만큼 뒤에 시작한다
const P = 32000; // 16kHz 16bit 모노의 초당 바이트
const thumbOf = (id) => (/^[\w-]{11}$/.test(id || '') ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : null);
const noDb = (id) => typeof id === 'string' && id.startsWith('shz-'); // 가사 DB에 없는 곡
class Engine extends EventEmitter {
  constructor({ capture, recognize, lyrics, trackDuration, reader, store, settings, names = null, asr = null, now = Date.now }) {
    super();
    Object.assign(this, { capture, recognize, lyrics, trackDuration, reader, store, settings, names, asr, now });
    this.st = null; this.vid = null; this.seg = null; this.ask = null; this.note = null;
    this.busy = false; this.nextRec = 0; this.misses = 0; this.epoch = 0; this.last = ''; this.bare = new WeakSet(); /* 앨범 그림을 찾아봐도 없던 곡 */
  }

  // ── 확장에서 온 재생 상태 ──
  /**
   * 영상이 바뀌거나 뒤로 갔다 돌아온 직후, 유튜브는 잠깐 앞 영상이나 광고의 길이·시각을 그대로 알려 준다.
   * 그 값을 믿으면 한 시간짜리 모음 영상을 3분짜리 한 곡으로 착각한다. 진짜 값이 올 때까지 멈춘 것으로 본다
   */
  _settle(s) {
    const v = this.vid, same = v?.id === s.videoId; if (!same) this.stale = v && this.st?.raw && s.duration === this.st.raw ? { d: s.duration, at: this.now() } : null;
    if (this.stale && (s.duration !== this.stale.d || this.now() - this.stale.at > 4000)) this.stale = null;
    return s.ad || this.stale || (same && v.duration && !s.duration) ? { ...s, ad: true, raw: s.duration, t: same ? this.pos() : 0, duration: same ? v.duration : 0 } : { ...s, raw: s.duration };
  }
  onState(s) {
    if (this.halted) return void (this.held = s); /* 일시정지 중: 무슨 영상인지 들여다보지 않고 마지막 상태만 들고 있는다 */
    if (s.ad && this.vid?.id !== s.videoId) { if (this.st) this.st = { ...this.st, t: this.pos(), at: this.now(), ad: true, raw: s.duration }; return; } /* 광고가 끝나고 진짜 영상이 나올 때 시작한다 */
    s = this._settle(s); const prev = this.st; const before = prev && this.pos();
    const at = s.ts || this.now(); this.st = { ...s, at };
    if (prev && prev.videoId === s.videoId && !prev.paused && !s.paused && !prev.ad && !s.ad && !prev.buffering && !s.buffering && prev.rate === s.rate) {
      // 브라우저가 알려주는 재생 시각은 매번 조금씩 튄다. 작은 차이는 천천히 따라가서 가사가 떨리지 않게 한다
      const e = s.t - (prev.t + ((at - prev.at) / 1000) * (s.rate || 1)); if (Math.abs(e) < 0.25) this.st.t = s.t - e * 0.85;
    }
    if (!this.vid || this.vid.id !== s.videoId) return this._load(s);
    if (s.title && s.title !== this.vid.title) { this._meta(s); if (!this.seg && !this.ask) { this.epoch++; this.busy = false; this.looks = new Map(); this._begin(); } }
    if (!this.vid.duration && s.duration) this._sized(s);
    else if (!s.ad && s.duration && Math.abs(s.duration - this.vid.duration) > 1.5) { if (this.len === s.duration) this._resize(s); this.len = s.duration; } else this.len = null; /* 두 번 이어서 같은 값이면 진짜 길이다(생방송은 길이가 계속 늘어난다) */
    if (Math.abs(this.pos() - before) > 1.5) this._seeked();
  }
  pos() {
    const s = this.st; if (!s) return 0;
    return s.paused || s.ad || s.buffering ? s.t : s.t + ((this.now() - s.at) / 1000) * (s.rate || 1);
  }
  /** 영상 길이가 늦게 알려졌을 때 */
  _sized(s) {
    const was = this.vid.medley; this._meta(s); const r = this.seg?.raw; if (r && !this.vid.medley && r.from === 0) { r.to = this.vid.duration; if (r.ear) r.edur = this.vid.duration; this.store.save(); }
    if (this.vid.medley && !was) { this.epoch++; this.busy = false; if (r && r.source === 'title' && !r.pin) { this.rec.segments = this.rec.segments.filter((x) => x !== r); this._closeSeg(); } if (this.ask?.c.guess) this.ask = null; this.guess = []; this.nextRec = this.now() + 300; } // 한 곡인 줄 알았는데 긴 모음 영상
  }
  /** 잘못 알고 있던 영상 길이를 바로잡고, 그 길이로 내린 판단을 다시 한다 */
  _resize(s) {
    const was = this.vid, R = this.rec.segments, one = R.length < 2; this._meta(s); if (!one && was.medley) this.vid.medley = true; this.len = null; this.emit('log', `영상 길이를 바로잡음: ${Math.round(was.duration)}초 → ${Math.round(s.duration)}초`);
    if (this.vid.medley) { if (!was.medley) this.rec.segments = R.filter((x) => !(x.from === 0 && x.source === 'title' && !x.pin && !x.mine)); } else for (const x of R) if (x.from === 0 && one) { x.to = s.duration; if (x.ear) x.edur = s.duration; }
    this.store.save(); if (!this.seg || was.medley !== this.vid.medley) this._load(s);
  }
  _meta(s) {
    const chapters = s.chapters?.length >= 3 ? s.chapters : parseTimestamps(s.description);
    this.vid = { id: s.videoId, title: s.title, channel: s.channel, duration: s.duration, chapters, desc: s.description || '' };
    this.vid.medley = isMedley(this.vid); const k = tokens(s.title, s.channel); this.vid.cover = k.cover; this.vid.sung = k.sung; this.vid.music = k.music; this.vid.live = /\blive\b|라이브|ライブ|콘서트|공연|直播|弾き語り/i.test((s.title || '').normalize('NFKC')); this.vid.songs = isSongList(this.vid);
  }
  _load(s) {
    this.epoch++; this.busy = false; this._closeSeg(); this.ask = null; this.note = null; this.misses = 0; this.looks = new Map(); this.askedCh = null; /* busy를 풀지 않으면 앞 영상에서 듣던 중에 넘어왔을 때 영영 듣지 않는다 */
    this.nextRec = this.now() + 400; this.tape = this.wrote = null; this.looking = null; this.mute = 0; this.cands = []; this.guess = []; this.eager = 0; this.ci = -2; this.no = this.noSec = 0; this.lost = null; this.spent = 0; this.shown = false; this.looked = false;
    this._meta(s);
    this._begin();
  }
  get rec() { return this.store.video(this.vid.id); }

  async _begin() {
    if (this._useLearned()) return;
    if (this.vid.medley || !this.vid.title) return;
    const ep = this.epoch;
    let done; this.looking = new Promise((ok) => (done = ok)); /* 찾는 동안에도 소리는 듣고 있는다 */
    try {
      const found = await this.lyrics.lookup(this.vid.title, { upper: this.vid.duration, channel: this.vid.channel, desc: this.vid.desc });
      if (ep !== this.epoch || this.seg) return; this.looked = true; const no = this._nos(); if (no.size) for (let i = found.length - 1; i >= 0; i--) if (no.has(tiKey(found[i]))) found.splice(i, 1);
      const p = { from: 0, to: this.vid.duration || 1e9, offset: 0, source: 'title', verified: 0 }, text = found[0]?.plain && !found[0].guess ? found.shift() : null;
      this.cands = found; this.guess = found.filter((x) => x.guess);
      if (found[0]?.conf >= 0.82 && !found[0].guess) { this._merge(found); this._setSeg(p, found[0]); }
      else if (text && this.autoOn) { // 시각 없는 가사만 있는 곡: 소리를 들으면서 줄마다 시각을 만든다
        this._setSeg(p, this._plain(text)); }
      else if (this.vid.sung && this.guess.some((x) => !x.weak)) this._fromTitle(); // 커버는 소리로 곡을 알아내기 어려우니 바로 물어본다. 본인 라이브는 소리부터 들어 본다
    } catch (e) { this._say('가사 서버에 연결하지 못했어요. 잠시 뒤 다시 시도합니다.'); }
    finally { this.looking = null; done(); }
  }

  /** 시각 없는 가사를 이 영상 몫으로 담아 둔다 → 소리를 들으면서 시각을 만든다 */
  _plain(l, at = this.pos()) { const id = 'shz-v' + this.vid.id + (this.vid.medley ? '@' + Math.round(at) : ''); this.store.data.plain[id] = l.plain.split('\n').map((x) => x.trim()).filter((x) => x && !/^[\[【][^\]】]*[\]】]$/.test(x)).join('\n'); return { ...l, id, lrc: '' }; }

  // ── 구간 ──
  _useLearned() {
    const t = this.pos(); if (!this.vid.medley) for (const x of this.rec.segments) if (x.from === 0 && x.to <= 1) x.to = this.vid.duration || 1e9; /* 1.4.1이 영상 길이를 0으로 저장한 구간 */
    const s = this.rec.segments.find((x) => t >= x.from - 0.3 && t < x.to) || this._going(t);
    if (!s) return false;
    if (this.seg?.raw === s) return true;
    this._closeSeg(); this._activate(s); this.ask = null;
    return true;
  }
  /** 듣다가 떠난 곡. 기록은 들은 데까지만 있으니, 조금 뒤에서 이어져도 아직 부를 시간이면 그 곡이다 */
  _going(t) {
    const m = this.vid.medley, x = this.rec.segments.findLast((y) => y.from <= t); if (!x || t < x.to) return null; if (!m) { if (this.rec.segments.length > 1 || x.from !== 0) return null; x.to = Math.max(this.vid.duration || 0, t + 0.5); return x; }
    const end = x.offset + (x.ear ? x.edur : x.ldur || 240); if (t - x.to > 90 || t > end - 3 || (x.seen || 0) - x.to > 3 || this.vid.chapters.some((c) => c.start > Math.max(x.from + 5, x.to - 3) && c.start <= t) || this.rec.rejected.some((y) => y.t > x.to - 5 && y.t < t + 240)) return null; x.to = t + 0.5; return x;
  }
  async _activate(raw) {
    const ep = this.epoch; this.seg = { raw, lines: null, at: this.now() }; for (const k of ['title', 'artist', 'st', 'sa']) if (raw[k]?.includes('&')) raw[k] = unesc(raw[k]); for (const k of Object.keys(raw.nm || {})) if (typeof raw.nm[k] === 'string') raw.nm[k] = unesc(raw.nm[k]); if (raw.fresh && !this.told) this._confirm(); this.told = false; /* 대답을 듣기 전에 영상을 넘겼던 곡. told: 업데이트로 이어받을 때, 이미 물어보고 시작한 곡 */
    try {
      this._name(raw); if (!raw.art) this._art(raw).catch(() => {});
      if (noDb(raw.lyricId) && !this.store.data.customLrc[raw.lyricId]) return this._build();
      const custom = this.store.data.customLrc[raw.lyricId];
      const lrc = custom || this.store.data.lrc[raw.lyricId] || (raw.lyricId ? (await this.lyrics.byId(raw.lyricId))?.syncedLyrics : '');
      if (ep === this.epoch && this.seg?.raw === raw) { this._lines(lrc); if (!this.seg.exact) this._vet(raw).catch(() => {}); }
    } catch { if (this.seg?.raw === raw) { this.seg = null; this.nextRec = this.now() + 5000; } }
  }
  _setSeg(p, lyr, remember = true) {
    const was = this.seg; this._closeSeg();
    const raw = { from: Math.max(0, p.from), to: p.to, offset: p.offset, source: p.source, verified: p.verified || 0, seen: this.pos(),
      title: lyr.title, artist: lyr.artist, key: p.key || songKey(lyr.title, lyr.artist), lyricId: lyr.id, ldur: lyr.duration };
    if (lyr.ko) raw.ko = lyr.ko; if (p.st) Object.assign(raw, p.st);
    this.seg = { raw, lines: null, at: this.now() }; this.lost = null; this._name(raw);
    if (noDb(lyr.id) && !this.store.data.customLrc[lyr.id]) this._build(); else this._lines(this.store.data.customLrc[lyr.id] || lyr.lrc);
    if (remember) this._remember(raw); if (raw.source === 'title' && !raw.ear && this.autoOn && this._deaf) this._byEar(raw); /* 음원이 아닌 것을 이미 알면 바로 노랫소리로 맞춘다 */ if (!raw.art) this._art(raw).catch(() => {});
    this.misses = 0; this.note = null;
    if (was && (p.same || was.raw.key === raw.key || variant(was.raw, raw))) { this.seg.conf = was.conf; if (was.conf) was.conf.name ??= { title: was.raw.nm?.main || was.raw.title, sub: was.raw.nm?.sub || '', artist: was.raw.nm?.artist || was.raw.artist }; /* 카드에 적힌 이름이 갑자기 바뀌지 않게 */ this.seg.played = was.played; if (was.raw.fresh) raw.fresh = true; } /* 같은 곡의 다른 버전으로 바꾼 것뿐이면 다시 묻지 않는다 */
    else if (!p.ok && this.settings.askMode !== 'never' && !this._heardIt(raw)) { raw.fresh = true; this._confirm(); }
  }
  // ── 처음 듣는 곡은 카드로 물어본다. 그동안에도 위치는 계속 찾고, 대답이 없으면 잠시 뒤 시작한다 ──
  _confirm() { const r = this.seg.raw; this.seg.conf = { t: 0, done: false, c: { title: r.title, artist: r.artist, duration: r.ldur, art: r.art || null, vid: this.vid.id, pic: null } }; this.emit('confirm', this.seg.conf.c); }
  get asking() { const c = this.seg?.conf; return c && !c.done && !this.ask ? c : null; }
  /** 들어 본 곡인지: 전에 골랐거나, 1분 넘게 들으면서 아니라고 하지 않은 곡 */
  _heardIt(r) {
    const D = this.store.data, ti = tiKey(r); if (D.known[r.key] || D.known[ti] || D.known[ti.slice(3)]) return true;
    return Object.values(D.videos).some((v) => v.segments.some((s) => s !== r && !s.fresh && (s.key === r.key || (s.lyricId === r.lyricId && !noDb(r.lyricId))) && (s.seen || 0) - Math.max(s.from, s.offset) > 60));
  }
  _nos() { return new Set(this.rec.rejected.map((x) => x.key)); }
  /** 지금 곡을 물린다. 잘못 눌렀을 수 있으니 되돌릴 것을 남겨 둔다. hate: 아니라고 한 곡이라 다시 권하지 않는다 */
  _drop(r, hate) {
    const D = this.store.data, t = this.pos(), ti = tiKey(r), K = hate ? [...new Set([r.key, ti, ti.slice(3)])] : [], known = {}; for (const k of K) { if (D.known[k]) known[k] = D.known[k]; this.rec.rejected.push({ key: k, t }); delete D.known[k]; }
    this.undo = { vid: this.vid.id, r, t, K, known, at: this.now() }; this.rec.segments = this.rec.segments.filter((x) => x !== r);
  }
  get canUndo() { const u = this.undo; return !!u && u.vid === this.vid?.id && this.seg?.raw !== u.r && this.now() - u.at < 90000 && (!this.vid.medley || Math.abs(this.pos() - u.t) < 120); }
  /** 방금 물린 노래를 다시 띄운다 */
  bring() {
    if (!this.canUndo) return false; const u = this.undo, r = u.r, D = this.store.data, t = this.pos(); this.undo = null; this.epoch++; this.busy = false; this.ask = null; this.lost = null; this.note = null; this.eager = 0; this.misses = 0;
    this.rec.rejected = this.rec.rejected.filter((x) => !u.K.includes(x.key)); Object.assign(D.known, u.known); delete r.fresh; this._closeSeg(); if (this.vid.medley) r.to = Math.max(r.to, t + 0.5); this._remember(r); this.told = true; this._activate(r); this.nextRec = this.now() + 4000; this.store.save(); this.last = ''; this._say('되돌렸어요', 2000); return true;
  }
  /** 이 영상(모음이면 지금 챕터)의 제목으로 찾은, 지금 나오는 것과 다른 노래들 */
  async _rest(r, lrc, t = this.pos()) {
    const m = this.vid.medley, ch = m ? this.vid.chapters.findLast((x) => x.start <= t + 0.5) : null, q = m ? ch?.title : this.vid.title, c = m ? [] : this.cands || [], ti = tiKey(r); let l = []; try { if (q) l = await this.lyrics.lookup(q, m ? { music: this.vid.songs } : { upper: this.vid.duration, channel: this.vid.channel, desc: this.vid.desc }); } catch {}
    const ids = new Set(); return { ch, list: [...l, ...c].filter((x) => (x.lrc || x.plain) && !ids.has(x.id) && ids.add(x.id) && tiKey(x) !== ti && !(lrc && x.lrc && alike(x.lrc, lrc))) };
  }
  /** "다른 노래 찾기"를 열었을 때 먼저 보여 줄 후보. 지금 노래는 그대로 나온다 */
  async others() { const r = this.seg?.raw; if (!r) return []; const v = this.vid, { list } = await this._rest(r, this.seg.lrc); if (this.vid !== v) return []; this.found = list; return list; }
  /** "이 노래 아니에요": 지금 곡을 물리고, 다른 후보를 카드로 보여 준다. 후보가 없으면 제목을 묻는다. 소리로도 계속 찾는다 */
  async notThis() {
    const r = this.seg?.raw; if (!r || !this.vid) return; const lrc = this.seg.lrc, t = this.pos();
    this.epoch++; this.busy = false; const ep = this.epoch; this._drop(r, true); this._closeSeg(); this.ask = null; this.lost = null; this.store.save(); this.last = ''; this.wrong = null; this.blank = null; this.misses = 0; this.nextRec = this.now() + 1500; this._say('다른 노래를 찾고 있어요…', 8000);
    const { ch, list } = await this._rest(r, lrc, t); if (ep !== this.epoch || this.seg || this.ask) return; this.note = null; this.looked = true; this.guess = list;
    if (this._cards(this.guess, true, ch ? { offset: ch.start, ch: `ch|${Math.round(ch.start)}` } : {})) return; this.spent = LATE; this._lose(ch?.title || ''); this.lost.soft = false; this.lost.q ||= mains(tokens(this.vid.title, this.vid.channel)).slice(0, 2).map((p) => p.t).join(' ').slice(0, 60);
  }
  /** 들리는 말이 지금 가사와 전혀 다르면 맞는 가사를 찾아 바꾼다. 확실히 더 맞는 것이 있을 때만 바꾼다 */
  async _vet(raw) {
    if (!this.seg?.lrc || noDb(raw.lyricId) || raw.mine || this.store.data.customLrc[raw.lyricId]) return false; const heard = this._heard(raw), src = (lrc) => parseLrc(lrc).filter((l) => l.text).map((l) => ({ kana: this.reader.kana(l.text) })), a = overlap(src(this.seg.lrc), heard);
    if (a.n < 30 || a.r >= 0.12 || a.n < (raw.vet || 0)) return false; raw.vet = Math.round(a.n * 1.6); const ep = this.epoch, lrc = this.seg.lrc, m = this.vid.medley, head = (s) => (s || '').replace(/\s*[(\[【].*$/, '').trim() || s, ch = m ? this.vid.chapters.findLast((x) => x.start <= this.pos() + 0.5)?.title : this.vid.title;
    const got = await Promise.all([this.lyrics.find([{ title: head(raw.st || raw.title), artist: raw.sa || raw.artist, w: 1 }], {}).catch(() => []), ch ? this.lyrics.lookup(ch, m ? { music: this.vid.songs } : { upper: this.vid.duration, channel: this.vid.channel, desc: this.vid.desc }).catch(() => []) : []]); if (ep !== this.epoch || this.seg?.raw !== raw) return false;
    const pool = []; for (const x of [...got.flat(), ...(this.cands || [])]) if (x.lrc && !alike(x.lrc, lrc) && !pool.some((y) => alike(y.lrc, x.lrc))) pool.push(x); const best = pool.slice(0, 12).map((x) => [overlap(src(x.lrc), heard).r, x]).sort((x, y) => y[0] - x[0])[0];
    this.emit('log', `가사 확인: 들린 말과 ${Math.round(a.r * 100)}% 겹침, 다른 가사 ${best ? Math.round(best[0] * 100) + '% ' + best[1].title : '없음'}`);
    if (!best || best[0] < 0.3 || best[0] < a.r + 0.25) { if (!raw.odd) { raw.odd = true; this._say('가사가 노래와 다른 것 같아요' + this._hot('. 다른 노래면 ', 'no'), 8000); } this.store.save(); return false; }
    const x = best[1]; Object.assign(raw, { lyricId: x.id, ldur: x.duration, title: x.title, artist: x.artist, key: raw.st ? songKey(raw.st, raw.sa) : songKey(x.title, x.artist) }); for (const k of ['noFit', 'checks', 'sure', 'deaf', 'vet', 'odd', 'adj', 'pin', 'ko']) delete raw[k]; if (x.ko) raw.ko = x.ko; delete this.seg.deaf; this.seg.exact = 0;
    if (!raw.ear && this.autoOn && Math.abs((x.duration || 0) - this._dur(raw)) > 3) { const h = this.store.data.heard[this._hk(raw)]; raw.mis = true; this._byEar(raw); if (h) this.store.data.heard[raw.ear] = structuredClone(h); } /* 이 버전에 맞는 가사가 아니면 들은 것을 이어받아 노랫소리로 맞춘다 */
    this._name(raw); this._lines(x.lrc); this.store.save(); this.last = ''; this._say('들리는 말에 맞는 가사로 바꿨어요', 3500); return true;
  }
  _remember(raw) {
    const r = this.rec; r.at = this.now(); r.title = this.vid.title;
    r.segments = r.segments.filter((x) => x !== raw && !(x.from >= raw.from - 1 && x.to <= raw.to + 1));
    for (const x of r.segments) { if (x.from < raw.from && x.to > raw.from) x.to = raw.from; else if (x.from >= raw.from && x.from < raw.to) x.from = raw.to; }
    r.segments = r.segments.filter((x) => x.to - x.from > 1); r.segments.push(raw); r.segments.sort((a, b) => a.from - b.from);
    this.store.save();
  }
  _closeSeg() { if (this.seg) { this.seg = null; this.store.save(); } this.drift = null; }
  // 같은 음원이면 가사 버전이 달라도 '들은 기록'을 함께 쓴다. 커버·라이브(ear)는 영상마다 따로
  _hk(r) { return r.ear ? r.ear : r.shz ? 'shz-' + r.shz : String(r.lyricId); }
  _heard(r) { return spoken(this.store.data.heard[this._hk(r)]?.c || [], this.reader); }
  _dur(r) { return r.ear ? r.edur : r.adur || r.ldur || 240; }
  _lines(lrc) {
    const r = this.seg.raw, D = this.store.data, id = r.lyricId; this.seg.lrc = lrc;
    if (id && !noDb(id) && lrc && !D.customLrc[id]) D.lrc[id] = lrc; // 다음엔 바로 뜨도록 보관
    const ls = parseLrc(lrc).map((l) => ({ ...l, kana: l.text ? this.reader.kana(l.text) : '' })); const f = refine(ls, this._heard(r), this._dur(r), !!r.ear, r.pin ? -this.adj() : null, this.seg.fit0);
    if (r.ear && this.seg.exact && this.seg.fitLrc === lrc && !f.lines.some((y) => y.ok)) return; /* 이번에는 못 맞췄어도, 나오던 가사는 거두지 않고 그대로 이어 간다 */ this.seg.fit0 = { b: f.b || 1 }; this.seg.fitLrc = lrc;
    const D0 = f.lines.map((y, i) => (y.ok ? y.t - ls[i].t * (f.b || 1) : null)).filter((y) => y != null).sort((a, b) => a - b), md = D0[D0.length >> 1]; this.seg.fitq = { n: D0.length, mad: D0.length ? D0.map((y) => Math.abs(y - md)).sort((a, b) => a - b)[Math.floor(D0.length * 0.7)] : 9 }; /* 소리로 확인한 줄 수와 그 줄들의 들쭉날쭉한 정도 */ const on = (_, i) => !f.lines[i].skip; this._show(ls.filter(on), { ...f, lines: f.lines.filter(on) });
  }
  _show(ls, f) {
    const fix = this.store.data.lineFix[this.seg.raw.lyricId] || {}, ja = ls.some((l) => isJapanese(l.text)) || ls.some((l) => /[\u3400-\u9fff]/.test(l.text));
    const rate = []; f.lines.forEach((x, i) => { if (x.end) rate.push((x.end - x.t) / Math.max(2, morae(ls[i].kana).length)); }); rate.sort((a, b) => a - b);
    this.seg.pace = Math.max(0.1, Math.min(0.4, rate.length > 2 ? rate[rate.length >> 1] : 0.2)); this.seg.exact = f.lines.filter((x) => x.ok).length; this.seg.sung = ls.filter((l) => l.text).length;
    this.seg.lines = ls.map((l, i) => ({ t: Math.round(f.lines[i].t * 100) / 100, ok: !!f.lines[i].ok, end: f.lines[i].end, kf: f.lines[i].kf, n: morae(l.kana || '').length, orig: l.text, ko: l.text && ja ? fix[l.text] || this.reader.read(l.text) : l.text, fixed: !!fix[l.text] }));
    this.seg.wides = widths(this.seg.lines.map((l) => (l.orig ? l.ko : '')));
    this.seg.dual = this.seg.lines.some((l) => l.orig && l.orig !== l.ko); this.last = ''; this._hold();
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
  /** 이미 잘 맞은 곡은 계속 받아쓰지 않는다(게임할 때 CPU를 아낀다). 음원은 그만 듣고, 구성이 바뀔 수 있는 커버·라이브는 가끔 확인만 한다 */
  _fine(r, x) {
    const q = this.seg.fitq; if (noDb(r.lyricId) || !q || q.n < 6 || q.mad > 0.22) return false; const S = this.store.data.heard[this._hk(r)]?.s || []; if (S.reduce((a, y) => a + y[1] - y[0], 0) < 35) return false;
    if (!r.ear) return true; if (this._after(x)) return false; if (this.buf?.raw === r && this.buf.part && Math.abs(x - this.buf.x1) < 3) return false; /* 모으던 소리는 마저 모은다 */ const last = Math.max(-1e9, ...S.filter((y) => y[0] <= x).map((y) => y[1])); return x - last < 20;
  }
  /** 커버·라이브의 간주가 끝나고 다시 부를 때. 구성이 바뀌는 곳이 대개 여기라서 빨리 다시 듣는다 */
  _after(x) { const L = (this.seg?.lines || []).filter((l) => l.orig); for (let i = 1; i < L.length; i++) if (L[i].t - (L[i - 1].end ?? L[i - 1].t + 3) > 6 && x > L[i].t - 2 && x < L[i].t + 12) return true; return false; }
  _wantAsr() {
    const r = this.seg?.raw; if (!r || !this.autoOn || !(r.ear || (r.source === 'audio' && r.verified)) || r.noFit || this.seg.deaf || this.asr.busy || (this.st.rate || 1) !== 1) return false;
    const x = this.pos() - r.offset; if (x < 0 || x > this._dur(r) - 4 || this.store.data.customLrc[r.lyricId] || this._spanned(r, x) || this._fine(r, x)) return false;
    return noDb(r.lyricId) || (r.ear && !this.seg.exact) || this._sings(x, x + LONG_SEC);
  }
  _sings(a, b) { return !!this.seg?.lines?.some((l, i, L) => l.orig && l.t < b && (L[i + 1]?.t ?? l.t + 6) > a); }
  // ── 자리를 찾는 동안의 빠른 받아쓰기: 카드로 묻는 중에도 뒤에서 미리 해 두어서, 고르자마자 가사가 나오게 한다 ──
  /** 음악 인식으로는 알 수 없는 영상인지(음원이 아님). 공식 영상은 앞에 장면이 길게 붙어 있기도 해서 24초어치는 들어 본다 */
  get _deaf() { return this.vid.cover || this.vid.live ? this.no > 0 : this.no > 3 && this.noSec >= 24; }
  _earKey(offset) { return 'vid-' + this.vid.id + (this.vid.medley ? '@' + Math.round(offset) : ''); }
  _lang(lrc, t) { const L = parseLrc(lrc || '').filter((l) => l.text), ja = L.some((l) => isJapanese(l.text)); return ja || (!L.length && !/[가-힣]/.test(t)) ? 'japanese' : L.length ? (L.some((l) => /[가-힣]/.test(l.text)) ? 'korean' : 'english') : 'korean'; }
  /** 노랫소리로 자리를 찾아야 하는 노래가 있으면 {key: 들은 말을 모을 곳, off: 노래가 시작하는 자리, lang} */
  _ahead() {
    const v = this.vid; if (this.halted || !v || !this.autoOn || (this.st?.rate || 1) !== 1) return null; const r = this.seg?.raw, c = this.ask?.c; if (!v.cover && !v.live && !r?.ear && !this._deaf) return null; /* 음원이면 곡 인식만으로 금방 안다 */
    let q; if (r) { if (r.source !== 'title' || this._placed(r) || this.seg.deaf || noDb(r.lyricId)) return null; q = { key: r.ear || this._earKey(r.offset), off: r.offset, lang: this._lang(this.seg.lrc, r.title + r.artist) }; }
    else if (c && c.source !== 'audio') q = { key: this._earKey(c.offset || 0), off: c.offset || 0, lang: this._lang(c.list[0]?.lrc, c.title + c.artist) }; else return null;
    return this.wrote?.key === q.key && this.wrote.lang === q.lang && this.wrote.n >= 15 ? null : q; /* 이만큼(75초) 해도 안 되면 느긋하게 듣는다 */
  }
  /** 들은 소리를 끊김 없이 이어 둔다(뒤쪽 20초) */
  _tape(cap) {
    const x1 = cap.t + cap.pcm.length / P, b = this.tape, gap = b ? cap.t - b.x1 : 9; let pcm = cap.pcm, x0 = cap.t; if (b && gap > -0.3 && gap < 2.5) { pcm = Buffer.concat([b.pcm, Buffer.alloc(Math.max(0, Math.round(gap * 16000)) * 2), cap.pcm]); x0 = x1 - pcm.length / P; }
    const cut = Math.max(0, pcm.length - 20 * P) & ~1; this.tape = { pcm: cut ? Buffer.from(pcm.subarray(cut)) : pcm, x0: x0 + cut / P, x1 };
  }
  async _write() {
    const q = this._ahead(), T = this.tape, v = this.vid; if (!q || !T || this.writing || this.asr.busy) return; let w = this.wrote; if (w?.key !== q.key || w.lang !== q.lang) { if (w?.key === q.key) delete this.store.data.heard[q.key]; w = this.wrote = { key: q.key, lang: q.lang, x1: -1e9, n: 0 }; } /* 다른 나라 말로 받아쓴 것은 못 쓴다 */
    if (T.x1 - Math.max(T.x0, w.x1) < 4) return; const x0 = Math.max(T.x0, Math.min(T.x1 - LONG_SEC, w.x1 - 3)), a = Math.round((x0 - T.x0) * 16000) * 2; this.writing = true; w.x1 = T.x1; w.n++; let ok = false;
    try { const ch = await this.asr.run(T.pcm.subarray(a), q.lang); if (ch && this.vid === v && this.wrote === w) { this._note(q.key, this._tidy(ch, T.x1 - x0, q.lang), x0 - q.off, T.x1 - q.off); ok = true; } } catch (e) { this.emit('log', String(e?.message || e)); } finally { this.writing = false; }
    const r = this.seg?.raw; if (ok && r?.ear === q.key && this.vid === v) await this._heed(r).catch((e) => this.emit('log', String(e))); if (this.vid === v) this._write(); /* 그사이 모인 소리가 있으면 이어서 */
  }
  _tidy(l, sec, lang) { l = l.filter((y) => y.a < sec && y.text.trim() && y.text.length < 60 && !/視聴|字幕|ご覧|チャンネル登録|시청|구독|자막|감사합니다/.test(y.text) && y.b > y.a); return lang === 'korean' && l.length >= 4 && new Set(l.map((y) => y.text.trim())).size < l.length * 0.45 ? [] : l; } /* 같은 말만 되풀이하는 결과는 헛것을 받아쓴 것이라 버린다 */
  /** 받아쓴 말을 적어 둔다. 겹친 부분은 가운데를 경계로 잇되, 이번에 거의 못 알아들었으면 먼저 들은 쪽을 남긴다 */
  _note(k, ch, x0, x1) {
    const c = ch.map((y) => ({ t0: +(x0 + y.a).toFixed(2), t1: +(x0 + y.b).toFixed(2), text: y.text.trim() })), h = (this.store.data.heard[k] ??= { c: [], s: [] }), o = h.s.find((y) => y[0] <= x0 && y[1] > x0), cnt = (l) => l.filter((y) => y.t0 >= x0 && y.t0 < (o ? Math.min(o[1], x1) : x0)).reduce((a, y) => a + y.text.length, 0);
    const m = !o ? x0 : cnt(c) < cnt(h.c) * 0.6 ? Math.min(o[1], x1) : x0 + (Math.min(o[1], x1) - x0) / 2;
    h.c = h.c.filter((y) => y.t0 < m || y.t0 >= x1).concat(c.filter((y) => y.t0 >= m)).sort((a, z) => a.t0 - z.t0);
    h.s.push([x0, x1]); h.s.sort((a, z) => a[0] - z[0]); h.s = h.s.reduce((a, y) => { const l = a[a.length - 1]; if (l && y[0] <= l[1] + 1.5) l[1] = Math.max(l[1], y[1]); else a.push([...y]); return a; }, []);
    this.store.save(); return h;
  }
  /** 새로 받아쓴 말로 지금 노래의 싱크를 다시 맞춘다 */
  async _heed(raw) {
    const h = this.store.data.heard[this._hk(raw)]; if (!h || this.seg?.raw !== raw) return; if (noDb(raw.lyricId)) return this._build();
    const had = this.seg.exact; this._lines(this.seg.lrc); if (!raw.ear) await this._check(raw); else if (!had && this.seg.exact) this._say('노랫소리에 싱크를 맞췄어요', 2500);
    if (!this.seg?.exact && this.seg?.raw === raw && (await this._vet(raw))) return; if (this.seg?.raw !== raw) return;
    const got = h.s.reduce((a, y) => a + y[1] - y[0], 0); if (raw.ear && got > Math.min(300, Math.max(120, this._dur(raw) * 0.75)) && !this.seg?.exact && this.seg) { this.seg.deaf = raw.deaf = true; this._say('노랫소리로는 싱크를 맞추지 못했어요' + this._hot('. 밀리면 ', 'slower', 'faster'), 7000); }
    else if (!raw.ear && got > 70 && !this.seg?.exact) { raw.noFit = true; this.emit('log', '이 곡은 소리로 줄을 맞추지 못함'); }
  }
  async _listen(raw, pcm, x0) {
    const x1 = x0 + pcm.length / P, free = noDb(raw.lyricId), quick = free || (raw.ear && (!this.seg.exact || this._after(x1 - 4))); let b = this.buf;
    if (b?.raw === raw && x0 - b.x1 > -0.2 && x0 - b.x1 < 3) b = { raw, pcm: Buffer.concat([b.pcm, Buffer.alloc(Math.max(0, Math.round((x0 - b.x1) * 16000)) * 2), pcm]), x0: b.x0, x1 }; else b = { raw, pcm, x0, x1 };
    // 가사가 있는 곡은 20초씩 모아서 한 번에(계산 절반), 없는 곡은 10초마다 바로
    if (!quick && x1 - b.x0 < 19 && x1 < this._dur(raw) - 12 && this._sings(x1, x1 + LONG_SEC)) { b.part = true; this.buf = b; return; }
    const cut = Math.max(0, b.pcm.length - (free ? 10 : quick ? 2 : 5) * P) & ~1; this.buf = { raw, pcm: Buffer.from(b.pcm.subarray(cut)), x0: b.x0 + cut / P, x1 };
    const L = this.seg.lines || [], t = raw.title + raw.artist, lang = /[가-힣]/.test(t) && !L.some((l) => isJapanese(l.orig)) ? 'korean' : L.length && !L.some((l) => isJapanese(l.orig)) ? (L.some((l) => /[가-힣]/.test(l.orig)) ? 'korean' : 'english') : 'japanese';
    const tidy = (l, sec) => this._tidy(l, sec, lang), size = (l) => l.reduce((a, y) => a + y.text.trim().length, 0);
    let ch = await this.asr.run(b.pcm, lang); if (!ch) return; x0 = b.x0; ch = tidy(ch, b.pcm.length / P);
    if (raw.ear && quick && !this.seg?.exact) { // 아직 위치를 모르는 커버: 거의 못 알아들었으면 앞 10초와 이어서 한 번 더 들어본다
      const p = this.prev, near = p?.raw === raw && Math.abs(x1 - pcm.length / P - p.x1) < 1; this.prev = { raw, pcm, x1 };
      if (size(ch) < 14) { // 앞부분이 없으면 시작점을 조금 옮겨서
        const j = near ? Buffer.concat([p.pcm, pcm]) : b.pcm.subarray(Math.round(1.6 * 16000) * 2), y0 = x1 - j.length / P, r = tidy((await this.asr.run(j, lang)) || [], j.length / P);
        if (size(r.filter((y) => y.a + y0 >= x0)) > size(ch)) { ch = r; x0 = y0; }
      }
    }
    this._note(this._hk(raw), ch, x0, x1); return this._heed(raw);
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
    if (!r) { this._setSeg({ from: this.vid.medley ? this.pos() : 0, to: this.vid.medley ? this.pos() + 0.5 : this.vid.duration || 1e9, offset: 0, source: 'title', verified: 0, ok: true }, { id: 'shz-v' + this.vid.id, title: this.vid.title, artist: this.vid.channel, lrc: '', duration: this.vid.duration }); r = this.seg.raw; }
    if (!noDb(r.lyricId)) { r.lyricId = 'shz-' + (r.shz || r.key); }
    const D = this.store.data; delete D.customLrc[r.lyricId]; D.plain[r.lyricId] = got.lines.join('\n'); if (got.read) D.lineFix[r.lyricId] = { ...D.lineFix[r.lyricId], ...got.fix };
    const k = D.known[r.key]; if (k) k.lyricId = r.lyricId;
    this.store.save(); this._build(); this.nextRec = this.now(); this._say(`가사 ${got.lines.length}줄을 가져왔어요. 노래를 들으면서 싱크를 맞춥니다.`, 5000); return got.lines.length;
  }
  // 등록된 가사가 여러 벌이면 줄마다 가운데 값을 써서 한 사람의 실수를 줄인다
  _merge(list) { if (list[0]) list[0] = { ...list[0], lrc: mergeLrc(list) }; }
  _name(raw) {
    if (raw.work == null && this.vid.songs && this.vid.medley) { const c = this.vid.chapters.findLast((x) => x.start <= raw.offset + 20); raw.work = c && Math.abs(c.start - raw.offset) < 30 ? workOf(c.title) : ''; } if (!this.names) return; const t = raw.st || raw.title, a = raw.sa || raw.artist; raw.nm ??= null; const q = this.names.quick(t, a); if (!raw.nm || q.anime) raw.nm = called(pickName(q), raw.ko, raw.work);
    this.names.get(t, a, raw.apple).then((n) => { raw.nm = called(pickName(n), raw.ko, raw.work); this.last = ''; this.store.save(); }, () => {});
  }
  reloadLines() { if (this.seg) this._activate(this.seg.raw); }

  _seeked() {
    this.epoch++; this.busy = false; this.drift = null; this.tape = null; this.looking = null;
    if (this._useLearned()) return;
    if (this.ask && (this.vid.medley || this.ask.c.source === 'audio')) this.ask = null; /* 한 곡 영상에서 제목으로 찾은 카드는 어디로 건너뛰어도 그대로 맞다 */ if (!this.lost || this.lost.at > 0) { this.lost = null; this.spent = 0; } /* 다른 곳으로 옮겼으니 처음부터 다시 들어 본다 */
    const r = this.seg?.raw, t = this.pos();
    if (r && !(t >= r.offset && t < r.offset + (r.ldur || 240))) this._closeSeg();
    this.misses = 0; this.nextRec = this.now() + 600;
    if (!this.seg && !this.ask && !this.vid.medley && !this.cands?.length) this._begin(); // 제목으로 찾던 중에 건너뛰었으면 다시 찾는다(받아 둔 답이 있어 금방 끝난다)
  }

  // 메들리에서 곡이 바뀌었는지 다시 들어보는 간격. 챕터가 있으면 챕터가 알려주므로 느슨하게
  get checkGap() { return this.vid.medley ? (this.vid.chapters.length ? 25 : 8) : 20; }

  // ── 주기 처리 (main에서 50ms마다 호출) ──
  tick() {
    const s = this.st; if (this.halted || !s || !this.vid) return this._emit();
    const playing = !s.paused && !s.ad && !s.buffering;
    const stale = this.now() - s.at > 6000 && !s.paused;
    const dt = Math.min(1, Math.max(0, (this.now() - (this.ticked || 0)) / 1000)); this.ticked = this.now(); if (!playing && dt) this._wait(dt * 1000);
    this.stuck = this.busy ? (this.stuck || 0) + dt : 0; if (this.stuck > 60) { this.emit('log', '듣기가 1분 넘게 끝나지 않아 다시 시작함'); this.epoch++; this.busy = false; this.stuck = 0; this.nextRec = this.now() + 500; } // 어떤 이유로든 멈춰 있지 않게
    if (playing && !stale) {
      if (this.ask?.auto != null && (this.ask.auto += dt) >= ASK_SEC) { this._accept(this.ask.c, false); if (this.seg?.conf) this.seg.conf.done = true; } /* 대답이 없으면 소리로 찾은 곡으로 시작한다 */
      const t = this.pos(); const r = this.seg?.raw; if (!r && !this.ask) { this.spent += dt; this._late(); }
      if (r) {
        r.seen = t; if (this.asking) { this.seg.conf.t += dt; if (this.seg.conf.t >= ASK_SEC) this.seg.conf.done = true; } this.seg.played = (this.seg.played || 0) + dt; if (r.fresh && this.seg.played > 60) { delete r.fresh; this.store.save(); } /* 1분 넘게 들었으면 들어 본 곡이다 */
        if (this._finding()) this.seg.waited = (this.seg.waited || 0) + dt;
        if (t >= r.to) {
          if (!this._useLearned() || this.seg?.raw === r) {
            const end = r.offset + Math.max(r.ear ? r.edur : 0, (r.ldur || 240) - Math.min(0, this.adj()));
            const chap = this.vid.chapters.find((c) => c.start > r.from + 5 && c.start <= t && c.start > r.to - 3);
            if (t < end && !chap && this.vid.medley) r.to = t + 0.5; // 들은 만큼 구간을 늘려 간다
            else if (this.vid.medley) { this._closeSeg(); this.misses = 0; this.nextRec = this.now() + 500; }
          }
        }
      } else {
        const ci = this.vid.chapters.findLastIndex((c) => c.start <= t); if (ci !== this.ci) { this.ci = ci; if (this.vid.medley) { this.spent = 0; this.lost = null; if (this.ask && this.ask.c.t < (this.vid.chapters[ci]?.start ?? 0) - 1) { this.ask = null; this.guess = []; } /* 앞 곡에 답하지 않았어도 다음 곡은 찾는다 */ if (this.vid.songs && !this.vid.cover) this._fromChapter(true).catch(() => {}); } if (!this.ask) { this.misses = 0; this.nextRec = Math.min(this.nextRec, this.now() + 1500); } } // 다음 노래로 넘어갔으면 쉬지 않고 바로 듣는다
        if (this.rec.segments.length) this._useLearned();
      }
      if (this._wantRec() && this.now() >= this.nextRec && !this.busy) this._recognize();
    }
    if (this.ask && (t_expired(this.ask, this.pos()) || (this.ask.c.guess && this.now() - this.ask.at > 45000))) { if (this.ask.c.guess) this.guess = []; this.ask = null; if (!this.vid.medley) this.spent = Math.max(this.spent, LATE); }
    this._emit();
  }
  /** 영상이 멈춰 있던 만큼 물음의 시계도 멈춘다. 카드를 띄워 둔 채 자리를 비워도 그대로 있게 */
  _wait(ms) { for (const o of [this.ask, this.lost, this.undo]) if (o?.at > 0) o.at += ms; }
  _wantRec() {
    if (this._ahead()) return true; if (this.ask) return this.ask.c.source !== 'audio' || this.now() - this.ask.at > 12000; /* 제목만 보고 묻는 중이면 그사이 소리로도 확인한다 */
    const r = this.seg?.raw; if (!r) return true;
    if (this._wantAsr()) return true;
    if (r.source === 'manual' && r.verified >= 1) return false;
    if (!this.vid.medley) return r.verified < 2;
    const t = this.pos(); if (this.rec.segments.some((x) => x !== r && x.from <= r.to + 1 && x.to > t + 3)) return false;
    return r.to - t < 3; // 이미 배운 구간 안에서는 다시 인식하지 않는다
  }

  async _recognize() {
    const ep = this.epoch; this.busy = true; let wait = 4, got = false;
    try {
      const fast = !!this._ahead(), long = !fast && this._wantAsr(), was = this.seg?.raw; const cap = await this.capture(fast ? HOP : long ? LONG_SEC : this.misses % 3 === 2 ? SAMPLE_SEC : FIRST_SEC);
      if (ep !== this.epoch) return;
      if (!cap || cap.videoId !== this.vid.id) { wait = this.eager ? 1 : 5; return; } got = true; this._tape(cap);
      if (!fast) { wait = await this._identify(cap, ep, was, long); return; }
      /* 자리를 찾는 동안에는 끊김 없이 이어 듣고, 곡 확인은 그 옆에서 가끔만 한다 */ wait = 0.05; this._write(); const r = this.seg?.raw; if (this.iding || this.now() < (this.mute || 0) || this.no >= (this.vid.cover || this.vid.live ? 6 : 14) || (r?.ear && this.vid.cover && !this.vid.live)) return;
      this.iding = true; this.mute = this.now() + (this.vid.cover || this.vid.live ? 7500 : 4000); this._identify(cap, ep, was, false).then((w) => { if (w >= 60) this.mute = this.now() + w * 1000; }, (e) => this.emit('log', String(e?.message || e))).finally(() => { this.iding = false; if (ep === this.epoch) this._write(); });
    } catch (e) { if (ep === this.epoch) { this.misses++; wait = Math.min(40, 5 + this.misses * 5); this.emit('log', String(e?.message || e)); } }
    finally { if (ep === this.epoch) { this.busy = false; if (got && wait < 60 && (this._ahead() || this._wantAsr())) wait = 0.05; this.nextRec = this.now() + wait * 1000; } }
  }
  /** 들은 소리로 무슨 곡의 몇 초인지 알아본다. 반환: 다음에 들을 때까지 쉴 시간(초) */
  async _identify(cap, ep, was, long) {
    const full = cap.pcm, x0 = cap.t; cap = { ...cap }; if (long) { const cut = Math.max(0, full.length - SAMPLE_SEC * 32000) & ~1; cap.pcm = full.subarray(cut); cap.t += cut / 32000; }
    /* 라이브는 첫 몇 초가 함성일 때가 많아서, 위치를 찾을 때까지 몇 번 더 인식해 본다 */ const sure = long && was && !!was.ear && ((this.vid.cover && !this.vid.live) || this.seg?.exact > 0 || this.no >= 6) || long && was && !was.ear && was.verified >= 2 && was.to - this.pos() > 2 && Math.abs(was.to - (was.seen || 0)) > 3; // 이미 배운 구간이면 곡 확인은 건너뛴다
    const hit = sure ? { status: 'known' } : await this.recognize(cap.pcm); if (this.looking) await this.looking; /* 제목으로 찾던 결과가 먼저다 */
    const keep = () => { if (long && was && this.seg?.raw === was) this._listen(was, full, x0 - was.offset).catch((e) => this.emit('log', String(e))); };
    if (ep !== this.epoch) return 1; if (sure) { keep(); return 0.1; } was ??= this.vid.medley ? null : this.seg?.raw; let wait = 2;
    this.emit('log', `인식 ${cap.t.toFixed(1)}초: ${hit.status} ${hit.title || ''} ${hit.status === 'match' ? (cap.t - hit.offset).toFixed(2) : hit.code || ''}`);
    if (hit.status === 'match' && this.seg?.raw.mine && this._nos().has(songKey(hit.title, hit.artist))) hit.status = 'nomatch'; /* 사람이 물리고 다른 곡을 고른 뒤에는, 물린 곡이 또 들려도 따르지 않는다 */
    if (hit.status === 'match') {
      hit.videoOffset = cap.t - hit.offset * 1; hit.at = cap.t; hit.sec = cap.pcm.length / P; const o = was?.offset; wait = await this._onHit(hit, ep); if (was && this.seg?.raw === was && Math.abs(was.offset - o) < 0.5) { keep(); if (this._wantAsr()) wait = 0.1; }
    } else if (hit.status === 'limited') { this._say('음악 인식 요청이 많아 잠시 쉬었다가 다시 시도해요.'); wait = 90; }
    else if (hit.status === 'silent') wait = 2;
    else {
      this.misses++; if (hit.status === 'nomatch') { this.no++; this.noSec = (this.noSec || 0) + cap.pcm.length / P; } wait = Math.min(30, 2 + this.misses * 3);
      const q = this.seg?.raw; if (q && q.source === 'title' && !q.ear && q.verified < 2) { if (this.autoOn) { if (this._deaf || this.misses - this.no >= 6 || this.misses >= 9) this._byEar(q); } else if (this.no >= 3 || this.misses >= 6) q.blind = true; }
      if (this.seg) { keep(); wait = this._wantAsr() ? 0.1 : hit.status === 'nomatch' && !this._placed() ? 0.5 : this.vid.medley ? (this.misses < 3 ? 1 : this.checkGap) : this.seg.raw.verified ? this.checkGap : Math.min(20, this.misses * 3); if (!this.vid.medley && this.no >= 3 && this._deaf) { this.seg.raw.verified = 2; if (this.seg.raw.source === 'title' && !this.seg.raw.ear) this._say(this.autoOn ? '소리로는 싱크 확인이 안 되는 영상이에요' + this._hot('. 밀리면 ', 'slower', 'faster') : '음원이 아니라 싱크 확인이 안 돼요. 설정에서 정밀 싱크를 켜면 노랫소리로 맞춰요', 7000); } }
      else if (!this._fromTitle() && this.misses >= (this.vid.cover ? 1 : 2)) await this._fromChapter();
      if (!this.seg && !this.ask && ep === this.epoch) wait = this._eager() ? 0.5 : Math.min(wait, this.misses > 6 ? 30 : 15);
    }
    return wait;
  }

  async _onHit(hit, ep) {
    this.misses = 0; this.no = this.noSec = 0;
    const r = this.seg?.raw;
    const same = r && (r.key === songKey(hit.title, hit.artist) || r.shz === hit.key || (sim(r.title, hit.title) > 0.8 && sim(r.artist, hit.artist) > 0.4)
      || (!this.vid.medley && sim(this.vid.title, hit.title) >= 0.72));
    if (same) { const wait = await this._calibrate(hit, ep); this._hold(); return wait; }
    if (r && !this.vid.medley && r.source === 'title' && (variant(r, hit) || await this._alike(hit))) { if (ep !== this.epoch) return 1; const pin = r.pin, w = await this._propose(hit, ep, true); if (this.seg && this.seg.raw !== r) this.rec.segments = this.rec.segments.filter((x) => x !== r); if (pin && this.seg && this.seg.raw !== r) { this.seg.raw.pin = { ...pin, hit: false }; this._hold(); } return w; } // 라이브나 다른 표기: 묻지 않고 그 버전으로 바꾼다
    if (ep !== this.epoch) return 1; if (r && !this.vid.medley) { // 제목으로 찾은 곡과 소리가 다르다 → 두 번 연속이면 물어본다
      if (this.wrong !== hit.key && !this.asking) { this.wrong = hit.key; return 2; }
      if (!r.fresh || r.mine) this.vid.medley = true; r.heard ??= hit.at - 8; // 한 곡인 줄 알았는데 다른 곡이 이어지는 영상
    }
    return this._propose(hit, ep);
  }

  async _calibrate(hit, ep) {
    const r = this.seg.raw; if (r.ear) { if (this.seg.exact || r.mis) return 20; delete r.ear; } /* 이미 노랫소리로 맞췄으면 그대로 둔다 */
    r.shz = hit.key; if (!r.st) { Object.assign(r, { st: hit.title, sa: hit.artist, apple: hit.appleId, art: hit.art }); this._name(r); } if (Math.abs(hit.videoOffset - r.offset) < 1) r.heard = hit.at + (hit.sec || SAMPLE_SEC);
    if (r.source === 'manual') { r.verified = 2; return 20; }
    if (!r.adur) {
      r.adur = await this.trackDuration(hit); if (ep !== this.epoch || this.seg?.raw !== r) return 2;
      if (r.adur && Math.abs((r.ldur || 0) - r.adur) > 3) { // 가사가 다른 버전(MV용 등) 기준이면 음원 기준 가사로 교체
        const alt = (await this.lyrics.find([{ title: hit.title, artist: hit.artist, w: 1 }, { title: r.title, artist: r.artist, w: 1 }], { duration: r.adur }))
          .find((x) => Math.abs(x.duration - r.adur) <= 3 && x.conf > 0.6 && (!this.seg?.lrc ? variant(r, x) : alike(x.lrc, this.seg.lrc))); /* 길이만 맞는 다른 곡으로 바꾸지 않는다 */
        if (ep !== this.epoch || this.seg?.raw !== r) return 2;
        if (!alt) { r.verified = 2; if (this.autoOn && !this.vid.medley && Math.abs((r.ldur || 0) - this.vid.duration) > 3) { r.mis = true; this._byEar(r); } else r.sure = true; this.store.save(); return 20; } // 바꿀 가사가 없다: 가사가 이 영상 길이에 맞으면 그대로 쓰고, 아니면 노랫소리로 맞춘다
        Object.assign(r, { lyricId: alt.id, ldur: alt.duration, title: alt.title, artist: alt.artist });
        this._lines(this.store.data.customLrc[alt.id] || alt.lrc);
      }
    }
    const d = hit.videoOffset - r.offset;
    if (Math.abs(d) <= 1) { r.offset = r.verified ? r.offset + d / 2 : hit.videoOffset; r.verified++; r.source = 'audio'; this.drift = null; this.store.save(); return this.vid.medley ? this.checkGap : 12; }
    if (r.source === 'title' && (!r.verified || !this._placed(r))) { r.offset = hit.videoOffset; r.source = 'audio'; r.verified = 1; this.store.save(); return 8; }
    if (this.drift != null && Math.abs(this.drift - hit.videoOffset) < 1) { // 두 번 연속 같은 값 → 반복 재생이거나 편집된 지점
      this.drift = null;
      if (this.vid.medley) {
        const cut = this._boundary(r, hit);
        r.to = cut; const n = { ...r, from: cut, to: hit.at + 1, offset: hit.videoOffset, verified: 1, heard: hit.at + (hit.sec || SAMPLE_SEC) }; delete n.pin; if (Math.abs(n.adj || 0) > 5) delete n.adj; if (this.bare.has(r)) this.bare.add(n);
        this._remember(n); this.seg = { ...this.seg, raw: n }; /* 줄·폭·싱크는 그대로 두고 곡이 놓인 자리만 바꾼다 */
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

  /** 소리로 찾은 곡이 지금 띄운 곡과 가사가 같은지(제목이나 가수 표기만 다른 경우) */
  async _alike(hit) { const a = this.seg?.lrc; if (!a) return false; const l = await this.lyrics.find([{ title: hit.title, artist: hit.artist, w: 1 }], {}).catch(() => []); return l.slice(0, 4).some((x) => x.conf >= 0.6 && x.lrc && alike(x.lrc, a)); }
  async _propose(hit, ep, sure = false) {
    const key = songKey(hit.title, hit.artist); const t = hit.at;
    const old = this.seg && this.vid.medley ? this._pending() : null; if (this.seg && this.vid.medley) { const r = this.seg.raw; hit.from = this._boundary(r, hit); r.to = hit.from; this._closeSeg(); if (old.length) { this.rec.segments = this.rec.segments.filter((x) => x !== r); hit.from = r.from; } }
    const no = this.rec.rejected.filter((x) => x.key === key && Math.abs(x.t - t) < 240); let again = false;
    if (no.length) { // 아니라고 한 곡이 또 들린다: 두 번 더 들어도 같으면 한 번만 더 물어본다
      this.same = this.same?.key === key ? { key, n: this.same.n + 1 } : { key, n: 1 };
      if (no.length > 1 || !this.eager || this.same.n < 2) { await this._fromChapter(); return this.seg || this.ask ? 15 : this._eager() ? 0.5 : 15; }
      again = true;
    }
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
    if (sure && !good.length) { const r = this.seg?.raw; if (!r) return 2; r.verified = 2; r.art ??= hit.art; if (this.autoOn) { r.mis = true; this._byEar(r); } else r.sure = true; this.store.save(); return 15; } // 이 버전의 가사는 없다 → 찾아 둔 가사를 노랫소리에 맞춘다
    if (!good.length) { // 라이브 메들리 음원 등으로 잘못 잡힌 경우가 많아서, 바로 단정하지 않고 몇 번 더 들어본다
      const live = /メドレー|medley/i.test(hit.title); this.blank = this.blank?.key === key ? { key, n: this.blank.n + 1 } : { key, n: 1 };
      if (live) return 4;
      if (this.blank.n < 2 && !this.store.data.plain['shz-' + hit.key] && !(await this.lyrics.findPlain(hyps).catch(() => null))) return ep === this.epoch ? 0.5 : 1;
      if (ep !== this.epoch) return 1;
    }
    this._merge(good);
    const cand = { st: { st: hit.title, sa: hit.artist, apple: hit.appleId, art: hit.art }, key, from: hit.from, heard: t + (hit.sec || SAMPLE_SEC), shz: hit.key, title: hit.title, artist: hit.artist, offset: hit.videoOffset, t, list: good, adur, source: 'audio', again, sure };
    return this._offer(cand, old);
  }
  /** 아직 맞다는 대답을 듣지 못한 곡들. 묻고 있는 카드, 또는 대답 없이 시작한 곡 */
  _pending() {
    const t = this.pos(); if (this.ask) return (this.ask.picks || [this.ask.c]).filter((c) => !t_expired({ c }, t)); const r = this.seg?.raw; if (!r?.fresh || r.mine) return [];
    const lrc = this.seg.lrc || this.store.data.lrc[r.lyricId]; if (!lrc && !noDb(r.lyricId)) return [];
    return [{ key: r.key, shz: r.shz, title: r.title, artist: r.artist, offset: r.offset, t, source: r.source === 'audio' ? 'audio' : 'title', heard: r.source === 'audio' ? r.heard : undefined, adur: r.adur, nm: r.nm, pic: this.seg.conf?.c.pic, list: noDb(r.lyricId) ? [] : [{ id: r.lyricId, title: r.title, artist: r.artist, duration: r.ldur, lrc }], st: { st: r.st, sa: r.sa, apple: r.apple, art: r.art, ko: r.ko, ch: r.ch } }];
  }
  /** 적힌 이름이 달라도 같은 노래인지 */
  _like(p, c) { const a = p.list[0]?.lrc, b = c.list[0]?.lrc; return p.key === c.key || !!(c.shz && p.shz === c.shz) || variant(p, c) || !!(a && b && alike(a, b)); }
  /** 묻는 중에 다른 노래가 들리면 카드를 바꿔치기하지 않고 오른쪽에 한 장 더 놓는다. 세 장이 차 있으면 가장 덜 그럴듯한 카드를 뺀다 */
  _join(P, c, auto) {
    const L = [...P]; if (L.length > 2) { const g = L.findLastIndex((p) => !p.heard); L.splice(g < 0 ? 0 : g, 1); } const n = { ...c, heard: c.heard || true, nm: c.nm || (this.names ? pickName(this.names.quick(c.st?.st || c.title, c.st?.sa || c.artist)) : undefined) }; L.push(n);
    if (this.seg) { const r = this.seg.raw; this.rec.segments = this.rec.segments.filter((x) => x !== r); this._closeSeg(); }
    this.ask = { c: n, at: this.now(), picks: L, auto }; this.last = ''; this.emit('ask', n); return this.checkGap;
  }
  _offer(c, old = null) {
    const inTitle = !c.guess && !this.vid.medley && sim(this.vid.title, c.title) >= 0.7;
    const auto = this.settings.askMode === 'never' || c.sure || this.store.data.known[c.key] || (inTitle && !this.seg);
    this.eager = 0; this.same = null; if (this.note?.text.startsWith('다시 듣고')) this.note = null;
    if (this.ask?.picks && !c.guess) return this._mark(c);
    if (auto && !c.again) { this._accept(c, false); return this.checkGap; }
    if (this.ask && !c.guess && this._like(this.ask.c, c)) { const { title, artist, nm, pic } = this.ask.c; this.ask.c = { ...c, title, artist, nm, pic }; return this.checkGap; } /* 같은 노래의 다른 표기면 카드에 적힌 이름은 그대로 둔다 */
    if (!c.guess) { const P = (old || this._pending()).filter((p) => !this._like(p, c)); if (P.length) return this._join(P, c, this.ask ? null : 0); }
    if (this.names && c.st) { c.nm = pickName(this.names.quick(c.st.st, c.st.sa)); this.names.get(c.st.st, c.st.sa, c.st.apple).then((n) => { c.nm = pickName(n); }, () => {}); }
    this.ask = { c, at: this.now() }; this.emit('ask', c); return this.checkGap;
  }
  // 커버·라이브: 음원이 아니라 곡 인식으로는 위치를 알 수 없다 → 이 영상의 노랫소리를 받아써서 가사와 맞춘다
  _byEar(r) {
    const m = this.vid.medley, next = this.vid.chapters.find((c) => c.start > r.offset + 5)?.start ?? this.vid.duration ?? 1e9;
    r.ear = this._earKey(r.offset); if (this.wrote?.key === r.ear && this.wrote.lang !== this._lang(this.seg?.raw === r ? this.seg.lrc : '', r.title + r.artist)) { delete this.store.data.heard[r.ear]; this.wrote = null; } r.edur = m ? Math.min(next - r.offset, (r.ldur || 240) * 1.15 + 30) : this.vid.duration || r.ldur || 240; r.verified = 2; this.store.save(); this.buf = null; if (noDb(r.lyricId)) this._build(); else if (this.seg?.raw === r && this.seg.lrc && this.store.data.heard[r.ear]) this._lines(this.seg.lrc); if (!r.art) this._art(r).catch(() => {});
  }
  // 음악 인식을 거치지 않은 곡은 앨범 그림이 없다 → 원곡의 그림을 찾아 쓴다
  async _art(r) { const u = await this.artOf(r).catch(() => null); if (r.art) return; if (u) { r.art = u; this.store.save(); } else this.bare.add(r); this.last = ''; }
  /** 노래 그림: 앨범 그림이 없으면(찾아봐도 없을 때) 이 영상의 썸네일 */
  _cover(r) { return r.art || (this.bare.has(r) ? thumbOf(this.vid.id) : null); }
  async artOf(r) {
    const has = (a, b) => { const x = names(a), y = names(b); return x.some((n) => y.includes(n)); }, first = (s) => s.replace(/[(\[].*$/, '').trim() || s, l = (await this.lyrics.itunes?.(`${first(r.title)} ${first(r.artist)}`)) || [], d = r.ldur || r.duration;
    return (l.find((y) => y.art && has(y.title, r.title) && has(y.artist, r.artist)) || l.find((y) => y.art && has(y.artist, r.artist) && Math.abs(y.duration - d) < 3) || l.slice(0, 3).find((y) => y.art && Math.abs(y.duration - d) < 1.6))?.art || null;
  }
  /** 사용자가 다시 들어 달라고 한 직후에는 쉬지 않고 몇 번 더 듣고, 결과를 꼭 알려준다 */
  _eager() {
    if (!this.eager) return false; if (--this.eager) { this._say('다시 듣고 있어요…', 20000); return true; }
    this._say('이 부분은 소리로 못 찾았어요. 계속 듣고 있을게요. 설정 창에서 곡 이름으로 찾을 수도 있어요', 7000); return false;
  }
  _again() { this.eager = 5; this.misses = 0; this.wrong = null; this.blank = null; this.nextRec = this.now() + 300; this._say('다시 듣고 있어요…', 20000); }
  /**
   * 제목만으로는 확실하지 않은 곡: 비슷한 노래를 세 곡까지 한꺼번에 보여 주고 고르게 한다
   * all이면 곡명이 비슷하기만 한 약한 후보까지. 반환: 물어보고 있는지
   */
  _fromTitle(all = false) {
    if (this.ask || this.seg || this.vid.medley) return !!this.ask; if (this.settings.askMode === 'never' && !this.vid.cover) return false; // '묻지 않기'면 커버가 아닌 영상은 짐작하지 않는다
    return this._cards(this.guess || [], all, {});
  }
  /** 후보들을 카드 세 장까지로. o: 챕터면 {offset, ch} */
  _cards(guess, all, o) {
    const no = new Set(this.rec.rejected.map((x) => x.key)), key = (x) => 'ti|' + songKey(x.title, x.artist), left = guess.filter((x) => !no.has(key(x))), firm = left.filter((x) => !x.weak), list = all || firm.length ? [...firm, ...left.filter((x) => x.weak)] : []; if (!list.length) return false; // 물어볼 거면 세 곡을 채운다
    const cs = this.lyrics.songs(list, 3).map((l) => { if (!l[0].plain) this._merge(l); const x = l[0]; return { key: key(x), guess: true, title: x.title, artist: x.artist, offset: o.offset || 0, t: this.pos(), list: l, source: o.ch ? 'chapter' : 'title', st: { st: x.title, sa: x.artist, ko: x.ko, ...(o.ch ? { ch: o.ch } : {}) } }; });
    cs.sort((a, b) => (this.store.data.known[b.key]?.n || 0) - (this.store.data.known[a.key]?.n || 0)); // 전에 고른 적 있는 곡을 먼저
    this.shown = true; if (this.settings.askMode === 'never' && !list[0].weak) { this._offer(cs[0]); return true; }
    for (const c of cs) if (this.names) c.nm = called(pickName(this.names.quick(c.title, c.artist)), c.st.ko); this.eager = 0; this.ask = { c: cs[0], at: this.now(), picks: cs }; this.emit('ask', cs[0]); return true;
  }
  /** 한참 들어도 모르겠으면: 약한 후보라도 보여 주고, 그것도 없으면 제목을 적어 달라고 한다 */
  _late() {
    if (this.vid.medley) { const c = this.vid.chapters[this.ci]; if (!this.lost && this.vid.songs && !this.vid.cover && c?.title && this.spent > LATE + 10 && !this.busy) this._lose(c.title); return; } // 곡 목록이 적힌 모음 영상. 노래 방송은 이야기하는 시간이 있어서 묻지 않는다
    if (this.lost) return; if (this.looked && this.vid.cover && !this.shown && this.spent > 8 && this.guess?.length && this._fromTitle(true)) return; // 커버는 소리로 알아내기 어려우니 오래 기다리지 않는다
    if (this.spent < LATE || ((!this.looked || this.busy) && this.spent < LATE * 1.6)) return;
    if (this._fromTitle(true)) return; this._lose();
  }
  _lose(chapter = '') { const P = mains(tokens(chapter || this.vid.title, chapter ? '' : this.vid.channel)), soft = !chapter && !this.vid.music; this.lost = { at: this.now(), soft, q: soft ? '' : P.slice(0, 2).map((p) => p.t).join(' ').slice(0, 60) }; this.emit('log', '못 찾음: 제목을 물어봄'); }
  dismiss() { if (this.lost) this.lost.at = -1e12; }
  /** 사람이 적은 제목으로 찾기 */
  async find(q) { const l = await this.lyrics.typed(q, { upper: this.vid && !this.vid.medley ? this.vid.duration : null }); this.found = l; return l; }
  /** 찾은 것 가운데 하나를 지금 노래로 */
  async take(id, other = false) {
    const l = this.found?.find((x) => x.id === id) || this.cands?.find((x) => x.id === id) || null; let x = l; if (!x) { const r = await this.lyrics.byId(id); if (!r) return false; x = { id: r.id, title: r.trackName, artist: r.artistName, duration: r.duration, lrc: r.syncedLyrics || '', ...(r.syncedLyrics ? {} : { plain: r.plainLyrics }) }; }
    if (!this.vid) return false; if (x.plain && !x.lrc) { if (!this.autoOn) { this._say('시각이 없는 가사예요. 설정에서 정밀 싱크를 켜면 노래에 맞춰 드려요', 6000); return false; } x = this._plain(x); }
    this.choose(x, other); return true;
  }
  /** 가사를 못 찾은 노래: 들리는 대로 받아쓴다 */
  scribe() { if (!this.vid || !this.autoOn) return false; const m = this.vid.medley, t = this.pos(); this._setSeg({ from: m ? t : 0, to: m ? t + 0.5 : this.vid.duration || 1e9, offset: m ? t : 0, source: 'title', verified: 1, ok: true }, { id: 'shz-v' + this.vid.id, title: this.vid.title, artist: this.vid.channel, lrc: '', duration: this.vid.duration }); this._byEar(this.seg.raw); return true; }
  // 소리로 못 찾을 때: 챕터·설명란의 곡 이름을 후보로
  async _fromChapter(early = false) {
    const t = this.pos(), C = this.vid.chapters, i = C.findLastIndex((c) => c.start <= t + 0.5), c = C[i]; if (!c?.title || this.ask || this.seg) return;
    const ep = this.epoch, key = `ch|${Math.round(c.start)}`, end = C[i + 1]?.start ?? this.vid.duration;
    if (this.rec.rejected.some((x) => x.key === key)) return;
    const had = this.rec.segments.find((x) => x.from < end - 5 && x.to > c.start + 20); // 이 챕터에서 이미 찾은 노래. 아직 부를 시간이면 이어서 쓰고, 끝났으면 묻지 않는다
    if (had) { if (t >= had.from && t < had.offset + (had.ear ? had.edur : had.ldur || 240)) { had.to = Math.max(had.to, t + 0.5); this._useLearned(); } return; }
    try {
      if (!this.looks.has(key)) { const p = this.lyrics.lookup(c.title, { upper: end - c.start, music: this.vid.songs }); p.catch(() => this.looks.delete(key)); this.looks.set(key, p); }
      const no = this._nos(), all = (await this.looks.get(key)).filter((x) => !no.has(tiKey(x))), list = all.filter((x) => x.conf >= 0.75 && !x.guess), l = list[0];
      if (ep !== this.epoch || this.seg || this.ask || C.findLastIndex((x) => x.start <= this.pos() + 0.5) !== i || t > c.start + (l?.duration || 200) * 1.1 + 15) return; // 노래가 끝나고 이야기하는 중이면 묻지 않는다
      if (!l) { // 확실하지 않은 곡은 소리부터 들어 보고, 그래도 모르면 후보를 보여 준다
        if (!early && this.vid.songs && this.settings.askMode !== 'never' && this.askedCh !== key && mains(tokens(c.title, '')).length > 1 && this._cards(all.filter((x) => x.guess), false, { offset: c.start, ch: key })) this.askedCh = key; return; }
      if (early && !(l.conf >= 0.9)) return; if (l.plain) { if (!this.autoOn) return; Object.assign(l, this._plain(l, c.start)); } else this._merge(list);
      this._offer({ key, title: l.title, artist: l.artist, offset: c.start, t: this.pos(), list, source: 'chapter', sure: l.conf >= 0.9 && this.doubt !== key, st: { st: l.title, sa: l.artist, ko: l.ko, ch: key } });
    } catch (e) { this.emit('log', 'chapter: ' + e.message); }
  }

  // ── 사용자 응답 ──
  accept(i = null) { const C = this.asking; if (C) { const r = this.seg.raw; C.done = true; delete r.fresh; this.store.data.known[r.key] = { n: 1, title: r.title, artist: r.artist, lyricId: r.lyricId }; this.store.save(); this.last = ''; return; } if (this.ask) { const c = i == null ? this.ask.c : this.ask.picks?.[i] || (i ? null : this.ask.c); if (!c) return; this.ask = null; this._accept(c, true); } }
  reject() {
    if (!this.ask) return this.seg ? void this.notThis().catch((e) => this.emit('log', String(e))) : this.dismiss(); const c = this.ask.c, P = this.ask.picks; this.ask = null;
    if (P) { // 세 곡 다 아니라고 하면 다음 후보를 보여 주고, 더 없으면 바로 제목을 묻는다
      if (c.st?.ch) this.rec.rejected.push({ key: c.st.ch, t: c.t }); for (const x of P) { this.rec.rejected.push({ key: x.key, t: x.t }); this.guess = this.guess.filter((y) => !x.list.includes(y)); } this.store.save(); if (this.vid.medley || !this._fromTitle()) { this.spent = LATE; this._lose(this.vid.medley ? this.vid.chapters[this.ci]?.title : ''); this.nextRec = this.now() + 500; this.misses = 0; } return;
    }
    if (c.guess) this.guess = this.guess.filter((x) => !sameText(x.lrc, c.list[0].lrc)); // 표기만 다른 같은 노래를 또 묻지 않는다
    this.rec.rejected.push({ key: c.key, t: c.t }); this.store.save(); if (this.store.data.known[c.key]) delete this.store.data.known[c.key];
    this._again();
  }
  /** 카드가 떠 있는 동안 소리로 곡을 찾았다. 물어봐 놓고 혼자 시작하지 않고, 그 곡을 카드에 표시해서 고르게 한다 */
  _mark(c) {
    const A = this.ask, P = A.picks, i = P.findIndex((p) => this._like(p, c)); if (i < 0) return this._join(P.filter((p) => p.guess || !t_expired({ c: p }, this.pos())), c, A.auto == null ? null : 0);
    if (P[i].heard) { P[i].offset = c.offset; P[i].t = c.t; return this.checkGap; }
    const n = { ...c, heard: true, nm: P[i].nm, pic: P[i].pic, title: P[i].title, artist: P[i].artist };
    A.picks = P.map((p, j) => (j === i ? n : p)); A.c = n; if (A.auto != null) A.auto = 0; A.at = this.now(); this.last = ''; this.emit('ask', n); return this.checkGap;
  }
  _accept(c, byUser) {
    this.ask = null; // 소리로 찾아서 바로 띄울 때도 묻던 카드는 치운다
    // 곡보다 훨씬 긴 영상이면 뒤에 다른 곡이 더 있다고 보고 계속 듣는다
    if (!this.vid.medley && c.adur && this.vid.duration > c.adur * 1.6) this.vid.medley = true;
    const prev = this.rec.segments.filter((x) => x.from < c.t && x.to <= c.t + 1).pop();
    const chap = this.vid.chapters.filter((x) => x.start <= c.t).pop();
    const now = this.pos(), m = this.vid.medley;
    const from = m ? c.from ?? Math.max(0, c.offset - 1, prev?.to ?? 0, chap && chap.start < c.t - 3 ? chap.start - 1 : 0) : 0;
    const p = { from, to: m ? now + 0.5 : this.vid.duration || 1e9, offset: c.offset, source: c.source === 'audio' ? 'audio' : 'title', verified: 1, key: c.key, ok: byUser, same: !!c.sure && c.source === 'audio', st: { ...c.st, adur: c.adur, shz: c.shz, heard: c.heard } };
    const l = c.list[0];
    if (!l) {
      const id = 'shz-' + (c.shz || c.key); this._setSeg(p, { id, title: c.title, artist: c.artist, lrc: '', duration: c.adur || 240 }); const raw = this.seg.raw, D = this.store.data;
      if (!D.plain[id] && !D.customLrc[id]) this.lyrics.findPlain([{ title: c.title, artist: c.artist }]).catch(() => null).then((t) => {
        if (t && !D.plain[id]) { D.plain[id] = t.split('\n').map((x) => x.trim()).filter((x) => x && !/^[\[【][^\]】]*[\]】]$/.test(x)).join('\n'); this.store.save(); if (this.seg?.raw === raw) this._build(); }
        else if (!t && this.seg?.raw === raw) this._say(this.autoOn ? '등록된 가사가 없어서 들리는 대로 받아쓰고 있어요' : '등록된 가사가 없어요. 설정 창에서 찾아올 수 있어요', 6000);
      });
    }
    else { this._setSeg(p, l.plain && !l.lrc ? this._plain(l) : l); this.cands = c.list; }
    this.seg.raw.shz = c.shz; this.seg.raw.heard = c.heard; this.seg.raw.adur = c.adur;
    if (byUser || this.store.data.known[c.key]) { const k = (this.store.data.known[c.key] ??= { n: 0 }); Object.assign(k, { title: c.title, artist: c.artist, lyricId: l?.id ?? 'shz-' + c.shz }); k.n++; }
    this.store.save();
  }
  // 이 곡만의 보정(초). +면 가사가 빨라진다
  // 이 영상에서 맞춘 값(r.adj)이 먼저고, 없으면 같은 음원에 맞춰 둔 값을 쓴다. 15초는 1.4.1까지의 한계에 걸려 잘못 저장된 값이다
  adj() { const r = this.seg?.raw; if (!r) return 0; if (r.adj != null) return r.adj; const v = this.store.data.adj[this._hk(r)] || 0; return Math.abs(v) < 15 ? v : 0; }
  setAdj(v, line = null) {
    const r = this.seg?.raw, D = this.store.data; if (!r) return; v = Math.round(v * 100) / 100;
    if (!v && !line) { delete r.adj; delete r.pin; delete D.adj[this._hk(r)]; }
    else { const L = this.seg.lines || [], x = this.pos() - r.offset + v, l = line || L.findLast((y) => y.orig && y.t <= x) || L.find((y) => y.orig);
      r.adj = v; if (l) r.pin = { o: l.orig, i: L.indexOf(l), at: Math.round((r.offset + l.t - v) * 100) / 100, hit: this._firm(r), ok: !!l.ok }; this._share(r); }
    this.store.save(); this.last = ''; this._say(v ? `이 곡 ${Math.abs(v).toFixed(1)}초 ${v > 0 ? '빠르게' : '느리게'}` : '이 곡 싱크 기본값', 1500);
  }
  /** 곡은 찾았는데 아직 가사를 못 띄우는 동안 보여 줄 것: how = where(위치 확인) ear(노랫소리에 맞추기) write(가사 시각 만들기), p = 게이지. 끝이 언제인지는 모르니 들은 만큼 차되 다 차지는 않는다 */
  _finding() {
    const s = this.seg, r = s?.raw; if (!r) return null; const write = noDb(r.lyricId) && !s.lines?.length && !this.store.data.customLrc[r.lyricId] && (this.autoOn || !!this.store.data.plain[r.lyricId]); if (this._placed(r) && !write) return null;
    const how = write ? 'write' : r.ear ? 'ear' : 'where', w = s.waited || 0; s.gauge = Math.max(s.gauge || 0, Math.min(0.92, 1 - Math.exp(-w / (how === 'where' ? 7 : 20)))); return { how, p: Math.round(s.gauge * 50) / 50, long: w > 24 };
  }
  /** 지금 노래의 몇 초 지점인지 확인했는지. 제목만 보고 찾은 곡은 전주나 멘트 길이를 모르니, 소리로 확인하거나 사람이 맞추기 전에는 가사를 흘리지 않는다 */
  _placed(r = this.seg?.raw) {
    if (!r) return false; if (r.source !== 'title' || r.pin || r.adj != null || r.sure || r.deaf || noDb(r.lyricId) || this.store.data.customLrc[r.lyricId]) return true;
    return !!(r.ear && this.seg.exact) || (!!r.blind && !this.autoOn); // blind: 소리로 확인할 길이 없는 영상(정밀 싱크를 꺼 둠). 그때는 처음부터 부른다고 보고 띄운다
  }
  _firm(r) { return !r.ear && r.source === 'audio' && r.verified > 0; } // 음악 인식으로 위치를 확인한 음원
  /** 음원 위치가 확실한데도 밀린 만큼은 가사 탓이니, 같은 음원을 쓰는 다른 영상에도 쓴다 */
  _share(r) { if (!this._firm(r) || Math.abs(r.adj) > 5) return; const k = this._hk(r), D = this.store.data; if (r.adj) D.adj[k] = r.adj; else delete D.adj[k]; }
  /**
   * 사람이 맞춘 기준점(pin: 이 줄은 영상의 at초에 시작한다)을 지킨다. 곡 위치나 줄 시각을 다시 계산할 때마다 부른다.
   * 보정값을 그대로 두면 앱이 스스로 찾은 만큼과 사람이 맞춘 만큼이 두 번 더해진다
   */
  _hold() {
    const r = this.seg?.raw, p = r?.pin, L = this.seg?.lines; if (!p || !L?.length) return;
    let l = null; L.forEach((y, i) => { if (y.orig === p.o && (!l || Math.abs(i - p.i) < Math.abs(l[1] - p.i))) l = [y, i]; }); if (!l) { delete r.pin; return; } // 다른 가사로 바꿔서 그 줄이 없다
    const v = Math.round((l[0].t - (p.at - r.offset)) * 100) / 100, now = this._firm(r), better = (now && !p.hit) || (l[0].ok && !p.ok); // 누른 뒤에 소리로 더 정확히 알게 됐으면
    if (better && (Math.abs(v) < 0.8 || (now && r.verified > 1 && Math.abs(v) > 5))) { delete r.adj; delete r.pin; } else { r.adj = v; this._share(r); } // 누르는 데 걸린 시간만큼의 차이는 소리 쪽이 맞다
    this.last = '';
  }
  nudge(sec) { this.setAdj(this.adj() + sec); }
  nextLyrics() { // 같은 곡의 다른 가사로 바꾸기
    const r = this.seg?.raw, L = (this.cands || []).filter((x) => x.lrc || x.id === r?.lyricId); /* 시각 없는 글만 있는 후보는 바로 띄울 수 없다 */ if (!r || !L.some((x) => x.id !== r.lyricId)) return this._say('다른 가사 후보가 없어요', 2500);
    this.choose(L[(L.findIndex((x) => x.id === r.lyricId) + 1) % L.length]);
  }
  choose(l, other = false) { /* other: 같은 곡의 다른 가사가 아니라 아예 다른 노래로 바꾼다 */
    const r = this.seg?.raw;
    const keep = r && (sim(r.title, l.title) > (other ? 0.72 : 0.6) || (!other && sim(r.artist, l.artist) > 0.6));
    const t = this.pos(), m = this.vid?.medley; if (!this.vid) return;
    this.epoch++; this.busy = false; this.ask = null; this.lost = null; this.nextRec = this.now() + 4000;
    if (keep) { Object.assign(r, { lyricId: l.id, title: l.title, artist: l.artist, ldur: l.duration }); if (noDb(l.id) && !this.store.data.customLrc[l.id]) this._build(); else this._lines(this.store.data.customLrc[l.id] || l.lrc); const k = this.store.data.known[r.key]; if (k) k.lyricId = l.id; }
    else { const c = m && !this.vid.cover ? this.vid.chapters.findLast((x) => x.start <= t) : null, o = c ? c.start : m ? (other && r ? r.from : t) : 0; if (r && other) this._drop(r, true); this._setSeg({ from: m ? o : 0, to: m ? t + 0.5 : this.vid.duration || 1e9, offset: o, source: 'title', verified: 0, ok: true }, l); } if (this.seg) { const r = this.seg.raw; r.mine = true; delete r.fresh; if (this.seg.conf) this.seg.conf.done = true; } // 곡 목록이 있으면 그 곡이 시작한 때부터
    this.store.save(); this._say(`가사 변경: ${l.title} — ${l.artist}`, 2500);
  }
  pasteLrc(text) {
    if (!this.vid || !parseLrc(text).length) return false;
    const r = this.seg?.raw; const id = r?.lyricId ?? 'my-' + this.vid.id;
    this.store.data.customLrc[id] = text;
    if (r) { r.lyricId = id; this._lines(text); } else this._setSeg({ from: 0, to: this.vid.duration || 1e9, offset: 0, source: 'title', verified: 0, ok: true }, { id, title: this.vid.title, artist: this.vid.channel, lrc: text, duration: this.vid.duration });
    this.store.save(); return true;
  }
  syncHere(i) { // "지금 이 줄이야" — 누르는 데 걸리는 시간 0.2초를 뺀다
    const r = this.seg?.raw, l = this.seg?.lines?.[i]; if (!l) return; this.setAdj(l.t - (this.pos() - r.offset) + 0.2, l); this._say('이 줄에 싱크를 맞췄어요', 2000);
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
    if (!this.vid) return; this.epoch++; this.busy = false; const r = this.seg?.raw; this.doubt = r?.ch || null; // 챕터 이름만 믿고 띄운 곡이면 이번에는 물어본다
    if (r) this._drop(r, false);
    const t = this.pos(); this.rec.rejected = this.rec.rejected.filter((x) => Math.abs(x.t - t) > 300); // 다시 들어 달라고 했으니 아까 거절한 곡도 다시 물어볼 수 있다
    this._closeSeg(); this.ask = null; this.lost = null; this.spent = 0; this.buf = null; this._again(); this.store.save(); if (!this.vid.medley && !this.guess?.length) { this.looked = false; this.cands = []; this._begin().then(() => { if (!this.seg) this.nextRec = Math.min(this.nextRec, this.now() + 300); }); } // 제목으로도 다시 찾아본다
  }

  /** 화면을 만들다 탈이 났을 때: 지금 곡을 처음부터 다시 띄운다. 기록은 남아 있어서 곧 이어진다 */
  heal() { this.epoch++; this.busy = false; this.seg = null; this.ask = null; this.lost = null; this.note = null; this.drift = null; this.last = ''; this.nextRec = this.now() + 1000; }
  /** 일시정지: 소리를 듣지도, 제목으로 찾지도, 가사를 띄우지도 않는다. 다시 시작하면 그때 나오고 있는 영상부터 이어 간다. 반환: 지금 멈춰 있는지 */
  pause(on = !this.halted) {
    on = !!on; if (on === !!this.halted) return on; this.halted = on; this.epoch++; this.busy = false; this.tape = this.buf = null; this.looking = null; this.note = null; this.last = ''; if (on) { this.held = null; this.rested = this.now(); this.store.save(); return on; } this._wait(this.now() - this.rested);
    const s = this.held; this.held = null; this.ticked = this.now(); if (s && this.vid?.id !== s.videoId) this.onState(s); else if (this.vid) { if (s) { const x = this._settle(s); this.st = { ...x, at: s.ts || this.now() }; } this._seeked(); } return on;
  }
  stop() { this.held = null; this.epoch++; this.undo = null; this.busy = false; this._closeSeg(); this.ask = null; this.lost = null; this.st = null; this.vid = null; this.cands = []; }

  // ── 화면 ──
  /** 안내에 적는 단축키. 사람이 바꿔 둔 키를 적고, 비워 두었으면 아무 말도 붙이지 않는다 */
  _hot(head, ...ids) { const K = ids.map((k) => (this.settings.keys?.[k] || '').replace('Control', 'Ctrl').replace('Left', '←').replace('Right', '→').replace('Up', '↑').replace('Down', '↓')); if (K.some((k) => !k)) return ''; const cut = K[0].lastIndexOf('+') + 1; return head + (K[1]?.startsWith(K[0].slice(0, cut)) ? K[0] + '/' + K[1].slice(cut) : K.join(' / ')); }
  _say(text, ms = 5000) { this.note = { text, until: this.now() + ms }; }
  view() {
    const v = { ask: null, note: null, lines: null, idle: !this.st };
    if (this.note) { if (this.now() < this.note.until) v.note = this.note.text; else this.note = null; } if (this.halted) return { ...v, off: true, idle: false };
    if (this.ask) v.ask = { title: this.ask.c.nm?.main || this.ask.c.title, sub: this.ask.c.nm?.sub || '', artist: this.ask.c.nm?.artist || this.ask.c.artist, art: this.ask.c.st?.art || null, hasLyrics: this.ask.c.list.length > 0, small: this.now() - this.ask.at > 15000, again: !!this.ask.c.again, ...(this.ask.picks?.length > 1 ? { small: this.now() - this.ask.at > 25000, ...(this.ask.auto != null ? { left: Math.max(1, Math.ceil(ASK_SEC - this.ask.auto)) } : {}), picks: this.ask.picks.map((c) => ({ title: c.nm?.main || c.title, sub: c.nm?.sub || '', artist: c.nm?.artist || c.artist, pic: c.pic || null, heard: !!c.heard && c === this.ask.c })) } : { one: true, picks: [{ title: this.ask.c.nm?.main || this.ask.c.title, sub: this.ask.c.nm?.sub || '', artist: this.ask.c.nm?.artist || this.ask.c.artist, pic: this.ask.c.pic || null, heard: false }] }) };
    else if (this.lost && !this.seg && !(this.st?.paused)) { const a = this.now() - this.lost.at; if (!this.lost.soft && a < 60000) v.lost = { small: a > 15000 }; }
    const s = this.st; v.paused = !!(s?.paused || s?.ad);
    const C = this.asking, q = this.seg?.raw; if (q) { v.song = { main: q.nm?.main || q.title, sub: q.nm?.sub || '', artist: q.nm?.artist || q.artist, art: this._cover(q) }; v.card = this.now() - this.seg.at < 7000; }
    if (C) { const o = C.name || { title: v.song.main, sub: v.song.sub, artist: v.song.artist }; v.ask = { ...o, art: v.song.art, hasLyrics: true, small: false, again: false, one: true, left: Math.max(1, Math.ceil(ASK_SEC - C.t)), picks: [{ ...o, pic: C.c.pic || null, heard: false }] }; v.card = false; return v; }
    const L = this.seg?.lines;
    const F = this._finding(); if (F) { if (!s?.ad) v.finding = F; v.card = false; } if (q && !this._placed(q)) {} else if (L?.length && !s.ad) {
      const x = this.pos() - this.seg.raw.offset + this.adj(), now = x + this.settings.lead; // x: 노래의 지금 위치
      let i = L.findLastIndex((l) => l.t <= now); const next = (k) => { while (L[k] && !L[k].orig) k++; return k; };
      const dur = (k) => { const l = L[k], nt = L[next(k + 1)]?.t ?? l.t + 9; return Math.round(Math.max(0.4, l.end ? Math.min(l.end - l.t, nt - l.t + 0.2) : Math.min(nt - l.t - 0.1, l.n * this.seg.pace + 0.25)) * 100) / 100; };
      // 앞줄을 아직 부르는 중이면 다 부를 때까지(늦어도 다음 줄 0.4초 전까지) 기다렸다 넘긴다. 쉬는 구간으로는 다 부른 뒤에 넘어간다
      const soon = this.settings.lead > 0.8 ? this.settings.lead - 0.4 : Math.min(0.4, this.settings.lead); // 미리 보기를 늘려 둔 사람에게는 그만큼 일찍
      const early = (k) => { if (!L[k - 1].orig) return false; const e = L[k - 1].t + dur(k - 1); return L[k].orig ? x < Math.min(e, L[k].t - soon) : x < Math.max(L[k].t, e + 0.4); };
      while (i > 0 && early(i)) i--;
      if (i === L.length - 1 && x - (L[i].end ?? L[i].t) > 10) return v;
      const at = (k, sing) => (L[k] ? { k, ko: L[k].ko, orig: L[k].orig === L[k].ko ? '' : L[k].orig, ...(sing ? { dur: dur(k), kf: L[k].kf } : {}) } : null);
      const blank = i < 0 || !L[i].orig, n = next(i + 1); let p = i - 1; while (L[p] && !L[p].orig) p--;
      v.lines = { i, prev: blank ? null : at(p, true), cur: blank ? null : at(i, true), next: at(n), next2: at(next(n + 1)) }; v.jump = this.epoch; v.wide = this.seg.wides?.[i]; v.dual = this.seg.dual;
      if (blank && L[n]) v.lines.count = Math.ceil(L[n].t - x);
    } else if (!this.seg && !this.ask && s && !s.paused && !s.ad) v.listening = true;
    return v;
  }
  _emit() { const v = this.view(), k = JSON.stringify(v); if (k !== this.last) { this.last = k; if (v.lines?.cur) { const L = this.seg.lines, x = this.pos() - this.seg.raw.offset + this.adj(); let p = v.lines.i - 1; while (L[p] && !L[p].orig) p--; v.lines.el = x - L[v.lines.i].t; v.lines.pel = L[p] ? x - L[p].t : 0; v.lines.rate = this.st.rate || 1; } this.emit('view', v); } }
  detail() {
    const r = this.halted ? null : this.seg?.raw; if (this.halted) return { off: true, video: null, song: null, ask: null, lost: null, undo: null, lines: [], cur: -1, cands: [], stats: this.store.stats() };
    return { video: this.vid && { title: this.vid.title, channel: this.vid.channel, medley: this.vid.medley, chapters: this.vid.chapters.length, list: this.vid.chapters.slice(0, 300).map((c) => ({ start: c.start, title: c.title || '' })), ci: this.vid.chapters.findLastIndex((c) => c.start <= this.pos() + 0.5), paused: !!(this.st?.paused || this.st?.ad), listening: !!this.view().listening, finding: this._finding() },
      song: r && { title: r.title, artist: r.artist, nm: r.nm, art: this._cover(r), auto: noDb(r.lyricId) ? { text: !!this.store.data.plain[r.lyricId], fit: this.seg.fit || 0, heard: (this.store.data.heard[this._hk(r)]?.s || []).reduce((a, x) => a + x[1] - x[0], 0) / (r.adur || r.ldur || 240), custom: !!this.store.data.customLrc[r.lyricId] } : null, exact: this.seg.exact || 0, sung: this.seg.sung || 0, source: r.source, verified: r.verified, offset: r.offset, adj: this.adj(), lead: this.settings.lead, lyricId: r.lyricId },
      ask: this.view().ask, lost: this.lost && !this.seg && !this.ask ? { q: this.lost.q, soft: this.lost.soft } : null, undo: this.canUndo ? this.undo.r.nm?.main || this.undo.r.title : null, lines: this.seg?.lines || [], cur: this.view().lines?.i ?? -1,
      cands: (this.cands || []).slice(0, 8).map(({ id, title, artist, album, duration }) => ({ id, title, artist, album, duration })), stats: this.store.stats() };
  }
}
/** 같은 가수의 같은 노래인데 라이브·리믹스처럼 버전만 다른지 */
const bare = (s) => (s || '').normalize('NFKC').replace(/\s*[(\[【~〜～].*$/, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const tiKey = (x) => 'ti|' + songKey(x.title, x.artist);
const variant = (r, hit) => !!bare(r.title) && bare(r.title) === bare(hit.title) && (sim(r.artist, hit.artist) > 0.6 || artNames(r.artist).some((a) => artNames(hit.artist).includes(a)));
/** 작품명(OP/ED)이 없으면 영상에 적힌 한국어 제목으로 부른다 */
const called = (n, ko, work) => (work ? { ...n, main: work, sub: n.anime ? n.sub : ko || n.main, anime: true } : !ko || n.anime ? n : { ...n, main: ko, sub: n.main === ko ? n.sub : n.sub && n.sub !== n.main ? `${n.main} (${n.sub})` : n.main });
const pickName = (n) => ({ main: n.main, sub: n.sub, artist: n.artist, anime: n.anime });
/**
 * 줄마다 가사 창 폭의 기준이 될 [글자, 배율]. 길이가 비슷한 줄끼리 묶어서 같은 폭을 쓰므로
 * 줄마다 들쭉날쭉하지 않고, 긴 줄 하나 때문에 곡 내내 길지도 않다.
 * 빈 공간이 적을수록, 폭이 덜 바뀔수록 좋은 나누기를 고른다(짧은 묶음에는 벌점).
 */
function widths(all) {
  const len = (x) => [...x].reduce((a, c) => a + (c === ' ' ? 0.3 : c < '\u0250' ? 0.56 : 1), 0), at = all.map((t, i) => (t ? i : -1)).filter((i) => i >= 0), tx = at.map((i) => all[i]), n = tx.length; if (!n) return all.map(() => null);
  const L = tx.map(len), p = [...L].sort((a, b) => a - b)[Math.floor(n * 0.75)] || 0; /* 평소보다 긴 줄은 글자를 살짝(많아야 20%) 줄여 넣는다 */
  const k = L.map((l) => (l > p ? Math.max(p / l, l > p * 1.25 ? 0.8 : 0.9) : 1)), need = L.map((l, i) => [[i, k[i]], [i - 1, k[i - 1] * 0.66], [i + 1, k[i + 1] * 0.66]].filter(([j]) => j >= 0 && j < n).map(([j, f]) => [Math.max(7, L[j] * f), tx[j], f]).sort((x, y) => y[0] - x[0])[0]);
  const cost = Array(n + 1).fill(Infinity), from = Array(n + 1).fill(0), top = Array(n + 1).fill(null); cost[0] = 0;
  for (let j = 1; j <= n; j++) for (let i = j, m = null, sum = 0; i >= 1; i--) {
    const d = need[i - 1]; if (!m || d[0] > m[0]) m = d; sum += d[0]; const c = cost[i - 1] + m[0] * (j - i + 1) - sum + (i > 1 ? 6 + 0.3 * Math.abs(m[0] - top[i - 1][0]) : 0) + (j - i < 2 && j < n ? 5 : 0);
    if (c < cost[j]) { cost[j] = c; from[j] = i - 1; top[j] = m; }
  }
  const w = Array(n); for (let j = n; j > 0; j = from[j]) for (let i = from[j]; i < j; i++) w[i] = [top[j][1], Math.round(top[j][2] * 1000) / 1000];
  let q = n - 1; const out = Array(all.length); for (let i = all.length - 1; i >= 0; i--) { if (at[q - 1] >= i) q--; out[i] = w[q]; } return out; /* 쉬는 구간은 다음에 나올 줄의 폭을 미리 쓴다 */
}
// 받아쓴 조각을 부르기 좋은 길이의 줄로 묶는다
function heardLines(h) {
  const o = []; for (const c of h) { const p = o[o.length - 1]; if (p && c.t0 - p.end < 0.7 && p.text.length + c.text.length <= 22) { p.text += c.text; p.end = c.t1; } else o.push({ t: c.t0, end: c.t1, text: c.text }); } return o;
}
const t_expired = (a, t) => { const d = a.c.adur || (a.c.source === 'chapter' && a.c.list[0]?.duration); return d && t > a.c.offset + d + 2; };
const sameText = (a, b) => { const f = (x) => new Set(parseLrc(x).map((l) => l.text.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()).filter((x) => x.length > 2)), x = f(a), y = f(b); let n = 0; for (const k of x) if (y.has(k)) n++; return n >= Math.min(x.size, y.size) * 0.5 && n > 2; };
module.exports = { Engine, SAMPLE_SEC, widths };
