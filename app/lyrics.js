// LRCLIB(무료 공개 가사 DB)에서 싱크 가사를 찾고 고른다
const { clean } = require('./kanji');
const { sim, parseTitle, tokens, mains, korean, tidy, hasArtist, artNames, trackNames, evidence, queries, names, word } = require('./title');
const { Crowd } = require('./crowd');
const { isJapanese } = require('./reading');
const BASE = 'https://lrclib.net/api';
const UA = { 'User-Agent': 'Heungeol/1.0 (personal karaoke overlay)' };

function parseLrc(txt) { txt = clean(txt || '');
  const out = []; let shift = 0;
  for (const raw of (txt || '').split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i); if (off) { shift = -off[1] / 1000; continue; }
    const ts = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)]; if (!ts.length) continue;
    const text = raw.replace(/\[[\d:.]+\]/g, '').replace(/<[\d:.]+>/g, '').replace(/\s+/g, ' ').trim();
    if (/^[\[【][^\]】]*[\]】]$/.test(text)) continue; // [Verse 1], [가수 "곡명" 가사] 같은 안내 문구는 부르는 말이 아니다
    if (/^(作[词詞]|作曲|[编編]曲|制作人?|製作人?|监制|混音|母带|录音|演唱|词|詞|曲|lyrics? by|composed by|arranged by|produced by|lyricist|composer|arranger|producer)\s*[:：]/i.test(text)) continue; // 만든 사람 이름
    for (const m of ts) out.push({ t: +m[1] * 60 + parseFloat(m[2].replace(':', '.')), text });
  }
  out.sort((a, b) => a.t - b.t);
  const res = [];
  for (const l of out) { // 같은 시각에 원문·번역이 겹쳐 있으면 원문만
    const p = res[res.length - 1]; l.t = Math.max(0, l.t + shift);
    if (p && Math.abs(p.t - l.t) < 0.05) { if (!p.text || (isJapanese(l.text) && !isJapanese(p.text))) p.text = l.text; continue; }
    if (p && !p.text && !l.text) continue;
    res.push(l);
  }
  return res;
}

// 같은 곡의 여러 가사를 줄 단위로 합친다. 글자는 첫 번째 것, 시각은 (전체 밀림을 뺀 뒤) 가운데 값
function mergeLrc(list) {
  const own = parseLrc(list[0].lrc), key = (s) => s.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase(), mid = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
  const vs = [], seen = new Set();
  for (const r of list.slice(0, 14)) {
    if (Math.abs(r.duration - list[0].duration) > 2.5 || r.conf < 0.6) continue; const ls = parseLrc(r.lrc), sig = ls.slice(0, 10).map((l) => l.t.toFixed(1)).join(); if (seen.has(sig)) continue; seen.add(sig);
    let j = 0, hit = 0; const d = own.map((l) => { if (!l.text) return null; for (let x = j; x < Math.min(ls.length, j + 7); x++) if (ls[x].text && key(ls[x].text) === key(l.text)) { j = x + 1; hit++; return ls[x].t - l.t; } return null; });
    if (hit < own.filter((l) => l.text).length * 0.6) continue; const m = mid(d.filter((x) => x != null)); if (Math.abs(m) < 1.5) vs.push({ m, d: d.map((x) => (x == null ? null : x - m)) });
  }
  if (vs.length < 3) return list[0].lrc; const g = mid(vs.map((v) => v.m));
  return own.map((l, i) => { const d = vs.map((v) => v.d[i]).filter((x) => x != null && Math.abs(x) < 2), t = Math.max(0, l.t + g + (d.length >= 3 ? mid(d) : 0)); return `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]${l.text}`; }).join('\n');
}

// 글자가 같은 노래인지(부른 사람만 다른 같은 곡, 표기만 다른 등록)
/** 곡명이 똑같을 때 같은 노래로 볼지: 짧고 흔한 제목은 길이까지 같아야 하고, 긴 일본어 제목은 그것만으로 충분하다 */
const twin = (n, d) => n.length > 2 && Math.abs(d) < (n.length > 5 ? (/^[\u3040-\u9fff]+$/.test(n) ? 60 : 4.5) : 2.5);
const ROMAN = /\b(neun|eun|reul|eul|nae|naega|neoui|neoreul|geudae|geu|sarang\w*|eopseo\w*|isseo\w*|hajiman|haneun|gateun|jima|nal|neol|uri\w*)\b/gi; // 로마자로 옮겨 적은 한국어 가사
const LINES = new Map();
function alike(a, b) {
  const f = (x) => { if (!LINES.has(x)) { if (LINES.size > 400) LINES.clear(); LINES.set(x, new Set(parseLrc(x).map((l) => l.text.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()).filter((t) => t.length > 2))); } return LINES.get(x); }, x = f(a), y = f(b); let n = 0; for (const k of x) if (y.has(k)) n++; return n > 2 && n >= Math.min(x.size, y.size) * 0.5;
}

/** 가사 서버에는 "&lt;/3"처럼 웹 기호로 바뀐 채 올라온 이름이 있다 */
const unesc = (s) => s.replace(/&(lt|gt|amp|quot|#0?39|apos|nbsp);/g, (_, k) => ({ lt: '<', gt: '>', amp: '&', quot: '"', nbsp: ' ' })[k] || "'"), plainText = (j) => { for (const r of Array.isArray(j) ? j : j ? [j] : []) for (const k of ['trackName', 'artistName', 'albumName', 'plainLyrics', 'syncedLyrics']) if (typeof r?.[k] === 'string' && r[k].includes('&')) r[k] = unesc(r[k]); return j; };
class Lyrics {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; this.cache = new Map(); this.crowd = new Crowd(fetchImpl); }
  async _get(p, params) {
    const url = `${BASE}${p}${params ? '?' + new URLSearchParams(params) : ''}`;
    if (this.cache.has(url)) return this.cache.get(url);
    for (let i = 0; i < 3; i++) {
      try {
        const r = await this.fetch(url, { headers: UA, signal: AbortSignal.timeout(i ? 12000 : 7000) });
        if (r.status === 404) return null;
        if (r.ok) { const j = plainText(await r.json()); this.cache.set(url, j); if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value); return j; }
      } catch (e) { if (i === 2) throw e; }
      await new Promise((s) => setTimeout(s, 600 * (i + 1)));
    }
    throw new Error('가사 서버 응답 없음');
  }
  byId(id) { return this._get('/get/' + id); }
  async search(q) { return ((await this._get('/search', { q })) || []).filter((r) => r.syncedLyrics); }

  // hyps: [{title, artist, w}], duration: 음원 길이(모르면 null), upper: 영상 길이(음원은 이보다 길 수 없음)
  async find(hyps, { duration = null, upper = null, channel = '', raw = false } = {}) {
    const seen = new Map(); let best = [];
    for (const h of hyps.slice(0, 6)) {
      const lists = await Promise.all([
        h.artist ? this._get('/search', { track_name: h.title, artist_name: h.artist }) : [],
        this._get('/search', { q: `${h.title} ${h.artist}`.trim() }),
      ]);
      for (const r of lists.flat()) if (r && !seen.has(r.id)) seen.set(r.id, r);
      best = this.rank([...seen.values()], hyps, { duration, upper, channel });
      if (best[0]?.conf >= 0.85) break;
    }
    return raw ? [...seen.values()] : best;
  }
  /**
   * 영상 제목(과 설명란)으로 곡 찾기. 반환: 잘 맞는 순서. guess가 붙어 있으면 확실하지 않으니 골라 달라고 해야 하고, plain이면 시각 없는 가사다
   * 1) 제목에 곡명과 가수가 그대로 있으면 바로  2) 아니면 같은 노래를 올린 다른 영상들의 제목으로 투표  3) 그래도 모르면 비슷한 것을 후보로
   */
  async lookup(title, { upper = null, channel = '', music = false, desc = '' } = {}) {
    const tk = tokens(title, channel), P = mains(tk), rows = new Map(); let err = null, ok = 0;
    const alias = () => { const bits = (r) => (r.trackName || '').normalize('NFKC').split(/\s+[-–—|\/]\s+/), m = new Map(), L = [...rows.values()].filter((r) => r.syncedLyrics && bits(r).length > 1); // 같은 가수의 다른 노래들에 똑같이 붙어 있는 말은 가수 이름이다
      for (const r of L) for (const x of bits(r)) { const k = word(r.artistName) + '|' + word(x), g = m.get(k) || []; if (!g.some((y) => alike(y, r.syncedLyrics))) g.push(r.syncedLyrics); m.set(k, g); }
      const A = new Map(), cnt = (k, v) => A.set(k, (A.get(k) || 0) + v); for (const r of rows.values()) { for (const a of artNames(r.artistName)) cnt(a, 1); if (bits(r).length < 2) cnt(word(r.trackName), -1); }
      for (const r of rows.values()) { r.art ??= r.artistName; if (bits(r).length > 1) { for (const x of bits(r)) if ((m.get(word(r.artistName) + '|' + word(x))?.length > 1 || (A.get(word(x)) || 0) > 2) && !artNames(r.art).includes(word(x))) r.art += ', ' + x; } else if ((A.get(word(r.trackName)) || 0) > 5) r.art += ', ' + r.trackName; } };
    const ask = async (qs) => { for (const l of await Promise.all(qs.map((q) => this._get('/search', { q }).catch((e) => ((err = e), null))))) if (l) { ok++; for (const r of l) if (r) rows.set(r.id, r); } alias(); };
    await ask(queries(tk));
    const inst = /\b(inst|instrumental|karaoke)\b|off ?vocal|반주|カラオケ/i, ver = /\b(live|remix|acoustic|sped ?up|slowed|nightcore|ver(sion|\.)?|cover)\b|カバー|커버/i;
    // 곡이 맞다는 전제에서 어느 가사가 나은지: 원문인지, 길이가 맞는지, 반주·라이브판은 아닌지
    const judge = () => { const jpv = /japanese|日本語|일본어|\bjp\b/i, anyKana = [...rows.values()].some((r) => isJapanese(r.syncedLyrics || '') && !jpv.test(r.trackName)), lang = new Map(), pop = new Map(), pk = (r) => word(r.trackName) + '|' + word(r.artistName); for (const r of rows.values()) pop.set(pk(r), (pop.get(pk(r)) || 0) + 1); // 여러 번 등록된 이름일수록 제대로 적힌 이름이다
      for (const r of rows.values()) if (r.syncedLyrics) for (const a of artNames(r.artistName)) { const c = lang.get(a) || { ja: 0, ko: 0 }; if (isJapanese(r.syncedLyrics)) c.ja++; else if (/[가-힣]/.test(r.syncedLyrics)) c.ko++; lang.set(a, c); }
      const hangul = /[가-힣]/.test(title) && !/[\u3040-\u30ff]/.test(title), koFirst = (r) => hangul && artNames(r.artistName).some((a) => { const c = lang.get(a); return c && c.ko > 1 && c.ko >= 0.3 * (c.ja + c.ko); }); // 일본어판도 낸 한국 가수의 노래는 한국어 가사를 먼저
      return [...rows.values()].filter((r) => r.syncedLyrics).map((r) => {
      const ev = evidence(tk, r.trackName, r.art), by = ev.artist || (hasArtist(tk, r.art) ? 0.8 : 0), near = Math.max(0, ...P.map((p) => (artNames(r.art).includes(p.w) ? 0 : Math.max(0, ...trackNames(r.trackName, artNames(r.art)).map((n) => (Math.min(n.length, p.w.length) > 2 ? sim(n, p.w) : 0))))));
      const conf = ev.title >= 0.95 && ev.artist ? 0.9 + 0.1 * ev.artist : near >= 0.9 && by ? 0.83 : Math.min(0.6, Math.max(ev.title, near) * 0.5 + by * 0.1), own = upper && Math.abs(r.duration - upper) < 2.5 && ev.title && sim(r.artistName, channel) > 0.8; // 부른 사람이 직접 맞춘 가사가 있으면 그게 가장 정확하다
      const fit = (own ? 0.3 : 0) - (koFirst(r) ? !/[가-힣]/.test(r.syncedLyrics) : anyKana && !isJapanese(r.syncedLyrics)) * 0.3 - (upper ? (r.duration > upper + 4 ? Math.min(0.25, 0.05 + (r.duration - upper) * 0.004) : Math.min(0.08, (upper - r.duration) * 0.001)) : 0) - (inst.test(r.trackName) && !inst.test(title) ? 0.2 : 0) - (ver.test(r.trackName) && !own ? 0.08 : 0) - (!/[가-힣]/.test(r.syncedLyrics) && (r.syncedLyrics.match(ROMAN) || []).length > 5 ? 0.3 : 0) - (jpv.test(r.trackName) && !jpv.test(title) ? 0.35 : 0) + (word(r.artistName) && evidence(tk, r.trackName, r.artistName).artist === 1 && tk.parts.some((p) => p.w === word(r.artistName)) ? 0.02 : 0) + Math.min(0.03, (pop.get(pk(r)) || 0) * 0.005) - (isJapanese(r.syncedLyrics) ? !/[\u3040-\u9fff]/.test(r.trackName) : /[가-힣]/.test(r.syncedLyrics) && !/[가-힣]/.test(r.trackName)) * 0.04 + (ev.title >= 0.95 ? 0.02 : 0);
      return { id: r.id, title: r.trackName, artist: r.artistName, art: r.art, album: r.albumName, duration: r.duration, lrc: r.syncedLyrics, conf, ev, by, fit, score: conf + fit - Math.min(0.1, ev.left * 0.01) };
    }).sort((x, y) => y.score - x.score); };
    const titled = (l, ko) => l.map((x) => (/[\u3040-\u9fff]/.test(x.title) || ko ? { ...x, ko: korean(tk, x.title, x.art || x.artist) || ko || '', title: tidy(x.title, x.art || x.artist, x.lrc || x.plain, tk) } : { ...x, title: tidy(x.title, x.art || x.artist, x.lrc || x.plain, tk) })); // 화면에는 영상에 적힌 한국어 제목으로 보여 준다
    let best = judge(); if (best[0]?.conf >= 0.82) return titled(best);
    const text = (r, more = {}) => ({ id: r.id, title: r.trackName, artist: r.artistName, duration: r.duration, lrc: '', plain: r.plainLyrics, conf: 0.9, ...more }), bare = () => [...rows.values()].filter((r) => r.plainLyrics && !r.syncedLyrics);
    const mine = bare().find((r) => { const e = evidence(tk, r.trackName, r.artistName); return e.title >= 0.95 && e.artist; });
    // 다른 영상들에게 물어보기
    let votes = [], tried = false;
    try { const from = await this._origin(desc), g = await this.crowd.gather(tk, title, from, tk.music || music); tried = !!g?.sib.length;
      if (tried) { await ask(this.crowd.queries(g)); best = judge(); votes = this.crowd.vote(g, [...best, ...bare().map((r) => ({ title: r.trackName, artist: r.artistName, art: r.art, duration: r.duration, row: r }))], tk); this.votes = votes; }
    } catch (e) { this.note = e.message; }
    if (err && !ok) throw err;
    if (best[0]?.conf >= 0.82) return titled(best);
    const song = (x) => ({ t: trackNames(x.title, artNames(x.art || x.artist)), a: artNames(x.art || x.artist) }), same = (x, y) => { const p = song(x), q = song(y); return p.t.some((n) => q.t.some((m) => n === m || (Math.min(n.length, m.length) > 3 && sim(n, m) > 0.9))) && p.a.some((n) => q.a.some((m) => n === m || sim(n, m) > 0.8)); };
    const near = (x, y) => song(x).t.some((n) => song(y).t.some((m) => Math.min(n.length, m.length) > 1 && (n.includes(m) || m.includes(n))));
    const groups = []; /* 같은 노래끼리 묶는다: 표기가 달라도 같은 영상들이 가리키면 같은 노래다 */
    for (const v of votes) { const w = groups.find((z) => same(z.v.x, v.x) || song(z.v.x).t.some((n) => song(v.x).t.includes(n) && twin(n, z.v.x.duration - v.x.duration)) || (!!z.v.x.lrc && !!v.x.lrc && alike(z.v.x.lrc, v.x.lrc)) || ((near(z.v.x, v.x) || song(v.x).t.some((n) => song(z.v.x).a.includes(n)) || song(z.v.x).a.some((n) => song(v.x).a.includes(n)) || Math.abs(z.v.x.duration - v.x.duration) < 3) && [...v.by].filter((i) => z.v.by.has(i)).length > v.by.size * 0.5)); if (w) { w.l.push(v); w.n = Math.max(w.n, v.n); w.r = Math.max(w.r, v.r); w.s = Math.max(w.s, v.s); } else groups.push({ v, l: [v], n: v.n, r: v.r, s: v.s }); }
    const wa = Math.max(0, ...groups.flatMap((g) => g.l.map((v) => v.wa || 0))); // 작품명 옆에 가수까지 적힌 곡이 있으면 그 곡만 앞세운다
    for (const g of groups) { g.who = g.l.some((v) => hasArtist(tk, v.x.art || v.x.artist)) || g.l.some((v) => (wa ? v.wa : v.w > 1)); if (g.who) g.n *= 1.5; else if (wa) g.n *= wa > 1 ? 0.25 : 0.5; } groups.sort((x, y) => y.n - x.n); // 내 제목에 가수까지 적힌 곡을 앞세운다
    this.groups = groups;
    const top = groups[0], out = [], clue = tk.music || music; let sure = false;
    if (top) {
      const who = top.who, what = top.l.some((v) => evidence(tk, v.x.title, v.x.artist).title >= 0.95), rival = groups[1]?.n || 0; // 내 제목에도 그 가수나 곡명이 적혀 있는지
      sure = top.r >= 0.2 && top.n >= (clue ? (who || what ? 2 : 3) : who ? 4 : 7) && top.n >= (who ? 2 : 3) * rival && (who || !what || top.s >= 0.5 || P.some((p) => /[^\x00-\u024f]/.test(p.w) && top.l.some((v) => song(v.x).t.includes(p.w)))); // 가수가 안 적힌 흔한 영어 제목은 표가 갈리면 믿지 않는다
      for (const g of groups.slice(0, 5)) { const first = g === top && sure; if (!first && !clue && !(g.n >= 5 && g.r >= 0.5)) continue; const weak = !first && (g.r < 0.1 || g.n < 2);
        const l = g.l.filter((v) => !v.x.row && (v.n * 4 >= g.n || isJapanese(v.x.lrc))).map((v) => ({ ...v.x, score: 0.9 + v.x.fit + Math.min(0.04, v.n * 0.004) - (/^[^A-Z\u0100-\uffff]+$/.test(v.x.title + v.x.artist) ? 0.01 : 0) })).sort((x, y) => y.score - x.score), p = g.l.find((v) => v.x.row)?.x.row;
        const ko = isJapanese(l[0]?.lrc || p?.plainLyrics || '') ? g.l.find((v) => v.ko)?.ko || '' : '';
        for (const x of titled(l, ko)) out.push({ ...x, conf: first ? 0.92 : 0.7, via: 'crowd', vid: g.l.find((v) => v.vid)?.vid, n: g.n, ...(first ? {} : { guess: true, weak }) }); if (!l.length && p) out.push(text(p, { via: 'crowd', n: g.n, ...(first ? {} : { conf: 0.7, guess: true, weak }) })); }
    }
    const rest = (l) => l.filter((x) => !out.some((y) => y.id === x.id)); if (sure) return [...out, ...rest(titled(best))];
    if (mine) return [...titled([text(mine)]), ...out, ...rest(best)];
    if (!clue) return [...out, ...rest(titled(best))]; // 노래 영상이라는 단서가 없으면 제목만 보고 짐작하지 않는다(소리로는 계속 듣는다)
    // 제목은 똑같은데 가수를 확인할 수 없는 곡들. 가수가 영어 이름으로만 등록된 경우가 많아 iTunes에 한글로 물어본다
    const twins = []; for (const x of rest(best)) { if (x.ev.title < 0.95 || (upper && x.duration > upper + 20)) continue; const a = artNames(x.artist), g = twins.find((y) => a.some((n) => y.a.has(n))); if (g) { g.l.push(x); a.forEach((n) => g.a.add(n)); } else twins.push({ a: new Set(a), l: [x] }); }
    twins.sort((a, b) => b.l.length - a.l.length);
    const qs = [P.slice(0, 2).map((p) => p.t).join(' '), ...P.slice(0, 2).map((p) => p.t)], two = P.length > 1, it = /[가-힣]/.test(title) && qs[0] ? (await this.itunes(qs[0], 1800))[0] : null, named = it && artNames(it.artist);
    const hit = named && twins.find((g) => named.some((n) => g.a.has(n))); if (hit) { twins.splice(twins.indexOf(hit), 1); twins.unshift(hit); }
    const clear = (hit && two && !top) || (!tried && twins.length === 1 && twins[0].l[0].ev.len >= 5); let extra = [];
    if (it && two && !hit && (await Promise.all(qs.slice(1).map((q) => this.itunes(q, 1800)))).every((l) => l.some((x) => x.id === it.id))) // 곡명으로 찾아도, 가수로 찾아도 같은 곡이 나올 때만: 영어 제목으로 등록된 곡
      extra = (await this.find([{ title: it.title, artist: it.artist, w: 1 }], { duration: it.duration }).catch(() => [])).filter((x) => x.conf >= 0.85 && /[가-힣]/.test(x.lrc) && Math.abs(x.duration - it.duration) < 4 && (/ver/i.test(it.title) || !/\bver(sion|\.)|inst/i.test(x.title))).slice(0, 4).map((x) => ({ ...x, conf: 0.7, guess: true }));
    const tw = twins.flatMap((g, i) => g.l.map((x) => ({ ...x, conf: clear && !i ? (hit ? 0.9 : 0.84) : 0.7, ...(clear && !i ? {} : { guess: true, weak: tried && !(i === 0 && hit) }) })));
    if (extra.length && groups.some((g) => g.l.some((v) => same(v.x, extra[0])))) extra = extra.map(({ guess, ...x }) => ({ ...x, conf: 0.9 })); // 음원 사이트와 다른 영상들이 같은 곡을 말하면 확실하다
    extra = titled(extra); const res = (clear ? [...titled(tw), ...out, ...extra] : [...extra, ...out, ...titled(tw)]).sort((x, y) => !!x.weak - !!y.weak), more = [], used = new Set(res.map((x) => x.id)); // 마지막으로, 곡명이 비슷하기라도 한 것들
    for (const x of best) if (!used.has(x.id)) more.push({ ...x, conf: Math.min(x.conf, 0.6), ...(Math.max(x.ev.title, x.conf) >= 0.4 && (x.ev.title >= 0.3 || x.by) ? { guess: true, weak: true } : {}) }); return [...res, ...titled(more).sort((x, y) => !!y.guess - !!x.guess || y.score - x.score)];
  }
  /** 후보 목록을 노래별로 묶는다. 표기만 다른 같은 노래는 하나로. 반환: [[같은 노래의 가사들], …] */
  songs(list, max = 3) {
    const out = [], k = (x) => word((x.title || '').replace(/[(\[（].*$/, '')) || word(x.title);
    for (const x of list) { const a = artNames(x.artist), tn = trackNames(x.title, a), g = out.find(([y]) => (x.lrc && y.lrc && alike(x.lrc, y.lrc)) || trackNames(y.title, artNames(y.artist)).some((n) => n.length > 5 && tn.includes(n) && twin(n, x.duration - y.duration)) || ((k(x) === k(y) || (x.vid && x.vid === y.vid) || (x.duration > 60 && Math.abs(x.duration - y.duration) < 1.2)) && artNames(y.artist).some((n) => a.includes(n)))); if (g) g.push(x); else out.push([x]); }
    return out.slice(0, max);
  }
  /** 적은 말 그대로 유튜브에 물어, 나온 영상들이 가장 많이 말하는 곡들 */
  async _wide(q) {
    const tk = tokens(q, ''), g = await this.crowd.gather(tk, '', [], true, q); if (!g) return []; const rows = new Map(), qs = new Set(g.sib.slice(0, 14).map((s) => queries(s.tk)[0]).filter(Boolean));
    for (const l of await Promise.all([...qs].slice(0, 10).map((x) => this._get('/search', { q: x }).catch(() => [])))) for (const r of l || []) if (r?.syncedLyrics) rows.set(r.id, r);
    const ja = [...rows.values()].some((r) => isJapanese(r.syncedLyrics)), V = this.crowd.vote(g, [...rows.values()].map((r) => ({ id: r.id, title: r.trackName, artist: r.artistName, album: r.albumName, duration: r.duration, lrc: r.syncedLyrics })), tk).filter((v) => v.by.size);
    V.sort((x, y) => y.n - x.n || (ja && isJapanese(y.x.lrc) - isJapanese(x.x.lrc))); return V.map((v) => ({ ...v.x, title: tidy(v.x.title, v.x.artist, v.x.lrc), vid: v.vid, conf: 0.6 }));
  }
  /** 사람이 적은 말로 찾기: 번역된 제목이어도 되고, 가수만 적어도 된다 */
  async typed(q, { upper = null } = {}) {
    const [a, w, b] = await Promise.all([this.lookup(q, { upper, music: true }).catch(() => []), this._wide(q).catch(() => []), this._get('/search', { q }).catch(() => null)]); if (!a.length && !w.length && !b) throw new Error('가사 서버 응답 없음');
    const seen = new Set(), out = []; for (const x of [...a.filter((x) => x.conf >= 0.82 || (x.guess && !x.weak)), ...w, ...a.filter((x) => x.guess || x.conf >= 0.3), ...(b || []).filter((r) => r.syncedLyrics || r.plainLyrics).map((r) => ({ id: r.id, title: r.trackName, artist: r.artistName, album: r.albumName, duration: r.duration, lrc: r.syncedLyrics || '', ...(r.syncedLyrics ? {} : { plain: r.plainLyrics }) }))]) if (!seen.has(x.id)) { seen.add(x.id); out.push(x); }
    const S = this.songs(out.filter((x) => x.lrc), 5).map((l) => l[0]), one = (x) => S.filter((y) => artNames(y.artist).some((n) => artNames(x.artist).includes(n))).length > 2; // 한 가수의 여러 곡이 나왔으면 적은 말은 가수 이름이다
    /* "감전 요네즈 켄시"에서 한국어 제목으로 고른 쪽이 가수 이름이면 남은 쪽을 쓴다. 결과들의 가수 칸에 더 많이 나오는 말이 가수다 */
    const flat = (s) => (s || '').replace(/\s/g, '').toLowerCase(), lean = (k) => out.filter((x) => flat(x.title.replace(/\s*[(\[].*$/, '')) === flat(k)).length - out.filter((x) => flat(x.artist).includes(flat(k))).length;
    const name = (k) => { const r = q.replace(k, ' ').replace(/\s+/g, ' ').trim(); return r !== q && lean(k) < 0 && (!r || (/[가-힣]/.test(r) && lean(r) > lean(k))) ? r : k; };
    return out.sort((x, y) => !!x.plain - !!y.plain).map((x) => (x.ko && mains(tokens(q, '')).length < 2 && one(x) ? { ...x, ko: '' } : x.ko ? { ...x, ko: name(x.ko) } : x));
  }
  /** 설명란에 적힌 원곡: "원곡: https://youtu.be/…", "Original: 僕のこと / Mrs. GREEN APPLE" */
  async _origin(desc) {
    const L = (desc || '').split('\n').map((x) => x.trim()), out = []; const MARK = /원곡|본가|오리지널|original|本家|원\s?작|원본|\borig\b|\bsong\b|곡\s?정보|楽曲/i;
    for (let i = 0; i < L.length && out.length < 2; i++) { if (!MARK.test(L[i])) continue;
      const near = [L[i], L[i + 1] || '', L[i + 2] || ''], id = near.map((x) => x.match(/(?:youtu\.be\/|[?&]v=|shorts\/)([\w-]{11})/)?.[1]).find(Boolean); if (id) { const v = await this.crowd.video(id).catch(() => null); if (v) { out.push(v); continue; } }
      const t = L[i].replace(/https?:\S+/g, ' ').replace(MARK, ' ').replace(/^[^\p{L}\p{N}「『【<〈《]+/u, '').trim(); if (t.length > 2 && t.length < 90 && !/작곡|편곡|믹싱|mix|illust|일러|영상|무단|저작권|문의|contact|copyright|rights/i.test(t)) out.push({ id: 'desc' + i, title: t, ch: '', sec: 0 }); }
    return out;
  }
  async itunes(term, ms = 5000) {
    const k = 'itunes|' + term; if (this.cache.has(k)) return this.cache.get(k);
    try { const l = ((await (await this.fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term, country: 'us', entity: 'song', limit: 25 }), { signal: AbortSignal.timeout(ms) })).json()).results || []).map((r) => ({ id: r.trackId, title: r.trackName, artist: r.artistName, duration: r.trackTimeMillis / 1000, art: r.artworkUrl100 })); this.cache.set(k, l); if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value); return l; } catch { return []; }
  }
  // 시각 정보 없이 글자만 등록된 가사
  async findPlain(hyps) {
    for (const h of hyps) {
      const rows = (await Promise.all([this._get('/search', { track_name: h.title, artist_name: h.artist }), this._get('/search', { q: `${h.title} ${h.artist}` })])).flat();
      const ok = rows.filter((r) => r?.plainLyrics && sim(r.trackName, h.title) > 0.8 && sim(r.artistName, h.artist) > 0.5);
      const r = ok.find((x) => isJapanese(x.plainLyrics)) || ok[0]; if (r) return r.plainLyrics;
    }
    return null;
  }
  rank(rows, hyps, { duration, upper, channel }) {
    const anyKana = rows.some((r) => isJapanese(r.syncedLyrics || ''));
    return rows.filter((r) => r.syncedLyrics).map((r) => {
      let conf = 0;
      for (const h of hyps) {
        const ts = sim(r.trackName, h.title), as = Math.max(sim(r.artistName, h.artist), channel ? sim(r.artistName, channel) : 0);
        conf = Math.max(conf, (ts < 0.6 ? ts * 0.4 : ts * 0.6 + as * 0.4) * (0.9 + 0.1 * (h.w ?? 1)));
      }
      let score = conf;
      if (duration) score -= Math.min(0.25, Math.abs(r.duration - duration) * 0.02);
      else if (upper) score -= r.duration > upper + 4 ? 0.25 : Math.min(0.08, (upper - r.duration) * 0.001);
      if (anyKana && !isJapanese(r.syncedLyrics)) score -= 0.3; // 로마자·번역판 대신 원문
      return { id: r.id, title: r.trackName, artist: r.artistName, album: r.albumName, duration: r.duration, lrc: r.syncedLyrics, conf, score };
    }).sort((a, b) => b.score - a.score);
  }
}
// 인식된 음원의 실제 길이 — 같은 곡의 MV용/음원용 가사를 구별하는 데 쓴다
async function appleDuration(hit, fetchImpl = fetch) {
  try {
    if (!hit.appleId) {
      const q = new URLSearchParams({ term: `${hit.title} ${hit.artist}`, country: 'jp', entity: 'song', limit: 5 });
      const r = ((await (await fetchImpl('https://itunes.apple.com/search?' + q, { signal: AbortSignal.timeout(5000) })).json()).results || [])
        .find((x) => sim(x.trackName, hit.title) > 0.9);
      return r ? r.trackTimeMillis / 1000 : null;
    }
    const j = await (await fetchImpl(`https://itunes.apple.com/lookup?id=${hit.appleId}&country=jp`, { signal: AbortSignal.timeout(5000) })).json();
    return j.results?.[0]?.trackTimeMillis ? j.results[0].trackTimeMillis / 1000 : null;
  } catch { return null; }
}
module.exports = { Lyrics, unesc, alike, mergeLrc, parseLrc, appleDuration };
