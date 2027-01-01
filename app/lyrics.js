// LRCLIB(무료 공개 가사 DB)에서 싱크 가사를 찾고 고른다
const { sim } = require('./title');
const { isJapanese } = require('./reading');
const BASE = 'https://lrclib.net/api';
const UA = { 'User-Agent': 'Heungeol/1.0 (personal karaoke overlay)' };

function parseLrc(txt) {
  const out = []; let shift = 0;
  for (const raw of (txt || '').split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i); if (off) { shift = -off[1] / 1000; continue; }
    const ts = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)]; if (!ts.length) continue;
    const text = raw.replace(/\[[\d:.]+\]/g, '').replace(/<[\d:.]+>/g, '').replace(/\s+/g, ' ').trim();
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

class Lyrics {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; this.cache = new Map(); }
  async _get(p, params) {
    const url = `${BASE}${p}${params ? '?' + new URLSearchParams(params) : ''}`;
    if (this.cache.has(url)) return this.cache.get(url);
    for (let i = 0; i < 3; i++) {
      try {
        const r = await this.fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
        if (r.status === 404) return null;
        if (r.ok) { const j = await r.json(); this.cache.set(url, j); if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value); return j; }
      } catch (e) { if (i === 2) throw e; }
      await new Promise((s) => setTimeout(s, 600 * (i + 1)));
    }
    throw new Error('가사 서버 응답 없음');
  }
  byId(id) { return this._get('/get/' + id); }
  async search(q) { return ((await this._get('/search', { q })) || []).filter((r) => r.syncedLyrics); }

  // hyps: [{title, artist, w}], duration: 음원 길이(모르면 null), upper: 영상 길이(음원은 이보다 길 수 없음)
  async find(hyps, { duration = null, upper = null, channel = '' } = {}) {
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
    return best;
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
module.exports = { Lyrics, mergeLrc, parseLrc, appleDuration };
