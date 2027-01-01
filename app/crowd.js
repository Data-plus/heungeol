// 같은 노래를 올린 다른 유튜브 영상들의 제목을 모아 원곡을 알아낸다.
// "나라는 것 - Mrs. GREEN APPLE"처럼 번역된 제목은 가사 서버에 없지만, 다른 영상들은 "나라는 것(僕のこと)"처럼 원제를 같이 적어 둔다.
const { tokens, mains, evidence, spanOf, artNames, trackNames, word } = require('./title');
const CTX = { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'ko', gl: 'KR' } };
const secs = (s) => (s || '').split(':').reduce((a, b) => a * 60 + (+b || 0), 0);

class Crowd {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; this.cache = new Map(); }
  /** 유튜브 검색 → [{id, title, ch, sec}] 안 되면 빈 목록 */
  async search(q) {
    if (this.cache.has(q)) return this.cache.get(q);
    const r = await this.fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: CTX, query: q, params: 'EgIQAQ%3D%3D' }), signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error('유튜브 검색 ' + r.status);
    const out = [], walk = (o) => { if (!o || typeof o !== 'object') return; const v = o.videoRenderer; if (v) { out.push({ id: v.videoId, title: (v.title?.runs || []).map((x) => x.text).join(''), ch: v.ownerText?.runs?.[0]?.text || '', sec: secs(v.lengthText?.simpleText) }); return; } for (const k in o) walk(o[k]); };
    walk(await r.json()); this.cache.set(q, out); if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value); return out;
  }
  /** 영상 주소 → {title, ch} (설명란에 적힌 원곡 링크용) */
  async video(id) { const r = await this.fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { signal: AbortSignal.timeout(5000) }); if (!r.ok) return null; const j = await r.json(); return { id, title: j.title, ch: j.author_name, sec: 0 }; }

  /** 이 제목과 같은 노래로 보이는 영상들. 반환: {sib: [{tk, sec, on: 겹치는 덩어리}], words: 자주 나온 덩어리들, mine: 내 덩어리들} */
  async gather(tk, own = '', extra = [], loose = true, raw = '') {
    const mine = mains(tk).slice(0, 6), sib = [...extra.map((v) => ({ tk: tokens(v.title, v.ch), sec: v.sec, on: mine, title: v.title, sure: true }))]; if (!mine.length) return null;
    if (raw) { // 사람이 직접 적은 말(가수만, 작품명만, 틀린 맞춤법…): 유튜브가 찾아 준 것을 모두 관련 있다고 본다
      for (const v of (await this.search(raw)).slice(0, 24)) if (v.sec < 1200) sib.push({ id: v.id, tk: tokens(v.title, v.ch), sec: v.sec, on: mine, title: v.title }); return { sib, words: [], mine, raw: true };
    }
    const qs = [...new Set([mine.slice(0, 4).map((p) => p.t).join(' ').slice(0, 90), ...mine.slice(0, 4).map((p) => p.t.slice(0, 60))])];
    const lists = await Promise.all(qs.map((q) => this.search(q).catch(() => null))); if (lists.every((l) => !l) && !extra.length) throw new Error('유튜브 검색 실패');
    const seen = new Set(), self = word(own), part = (p, k) => { const ws = p.t.split(' ').filter((w) => w.length > 2 || (w.length > 1 && /[^\x00-\x7f]/.test(w))); return ws.length > 1 && ws.filter((w) => k.list.some((x) => x.w === w)).join('').length > p.w.length * 0.34; };
    for (const near of [false, true]) { // 덩어리가 그대로 들어 있는 영상부터. 거의 없으면 낱말 일부가 겹치는 것도 본다
      if (near && (sib.length > 4 || !loose)) break;
      for (const l of lists) for (const v of (l || []).slice(0, 20)) {
        if (seen.has(v.id) || word(v.title) === self || v.sec > 1200) continue; const k = tokens(v.title, v.ch), all = k.list.map((x) => x.w).join('');
        const on = mine.filter((p) => spanOf(k.list, p.w) || (p.w.length > 2 && all.includes(p.w)) || (near && part(p, k))); if (on.length) { seen.add(v.id); sib.push({ id: v.id, tk: k, sec: v.sec, on, title: v.title }); }
      }
    }
    // 부른 사람과 곡명이 띄어쓰기만으로 붙어 있는 제목("아무개 너에게 닿기를"): 다른 영상들에 자주 나오는 부분만 떼어 낸다
    for (const p of loose ? [...mine] : []) { if (!p.t.includes(' ')) continue; const c = new Map(); for (const s of sib) for (const y of new Set(s.tk.parts.filter((y) => !y.s && y.w.length > 1 && y.w.length < p.w.length && p.w.includes(y.w)).map((y) => y.t))) c.set(y, (c.get(y) || 0) + 1);
      const [t, n] = [...c].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0] || []; if (n >= 3 && !mine.some((y) => y.t === t)) { const q = { t, w: t.replace(/\s/g, ''), g: p.g, s: false }; mine.unshift(q); for (const s of sib) if (s.tk.list.map((x) => x.w).join('').includes(q.w)) s.on.push(q); } }
    const cnt = new Map(); // 겹치는 영상들에 자주 나오는 덩어리 = 원제나 가수 이름
    for (const s of sib) { const once = new Set(); for (const p of s.tk.parts) if (!p.s && p.w.length < 40 && !once.has(p.w)) { once.add(p.w); const c = cnt.get(p.w) || { t: p.t, w: p.w, n: 0 }; c.n += s.sure ? 3 : 1; cnt.set(p.w, c); } }
    const words = [...cnt.values()].filter((c) => c.n > 1 && !tk.parts.some((p) => p.s && p.w === c.w)).sort((a, b) => b.n - a.n).slice(0, 10);
    return { sib, words, mine };
  }
  /** 모은 제목들로 가사 서버에 물어볼 말. 등록된 이름은 대개 원어라서 일본어·영어 덩어리를 앞세운다 */
  queries({ words, mine }) {
    const W = words.length ? words : mine, out = [], add = (...x) => { const q = [...new Set(x.filter(Boolean).map((y) => y.t))].join(' '); if (q.length > 1 && !out.includes(q)) out.push(q); };
    const J = W.filter((w) => /[\u3040-\u30ff\u3400-\u9fff]/.test(w.w)), K = W.filter((w) => /[가-힣]/.test(w.w) && !J.includes(w)), E = W.filter((w) => !J.includes(w) && !K.includes(w));
    add(W[0], W[1]); if (J[0]) { add(J[0]); add(J[0], J[1]); add(J[0], E[0]); if (J[1]) { add(J[1]); add(J[1], E[0]); } } if (E[0]) { add(E[0], E[1]); add(E[0], K[0]); } if (K[0]) { add(K[0], K[1]); add(K[0]); } add(W[0], W[2]); add(W[1], W[2]); return out.slice(0, 9);
  }
  /**
   * 등록된 곡마다 몇 개의 영상이 같은 곡이라고 말하는지. 많은 순서로 [{x, by, n, r}]
   * by: 곡명과 가수가 다 맞는 영상들, n: 표 수, s: 곡명이 같은 영상들 중 가수까지 같은 비율, r: 내 제목의 어느 덩어리가 들어간 영상들 중 이 곡의 비율(가수 이름만 겹친 것을 걸러낸다)
   */
  vote({ sib, mine, raw }, rows, tk) {
    const on = mine.map((p) => sib.filter((s) => s.on.includes(p))), me = tk.parts.filter((p) => p.s).map((p) => p.w), work = mine.filter((p) => p.work), song = mine.some((p) => !p.work); // work: "작품명 OP1 - 곡명"의 작품명. 곡명이 아니라 가수처럼 쓴다
    return rows.map((x) => {
      const art = x.art || x.artist, an = artNames(art), by = new Set(), all = new Set(); let n = 0; const mineHas = evidence(tk, x.title, art).title >= 0.85; if (!mineHas && an.some((a) => me.includes(a))) return { n: 0 }; if (song && work.length && trackNames(x.title, an).some((n) => work.some((p) => p.w === n))) return { n: 0 }; let w = 0, wa = 0;
      sib.forEach((s, i) => { if (!raw && !s.on.some((p) => !an.includes(p.w) && !(song && p.work))) return; const e = evidence(s.tk, x.title, art); if (e.title < 0.85) return; all.add(i); const o = s.on.some((p) => work.includes(p)); if (o) w++; if (e.artist) { if (o) wa++; by.add(i); n += s.sure ? 4 : 1; } });
      if (n && !mineHas && e_long(x, an)) n += Math.min(6, (all.size - by.size) * 0.5); // 번역된 제목: 가수를 다른 글자로 적은 영상도 반 표
      const r = Math.max(0, ...mine.map((p, k) => (an.includes(p.w) || !on[k].length || p.w.length < 2 ? 0 : on[k].filter((s) => all.has(sib.indexOf(s))).length / on[k].length))); const ko = !mineHas && mine.find((p) => !p.work && /^[가-힣\d\s!?,.~]+$/.test(p.t) && /[가-힣]/.test(p.t) && !an.includes(p.w) && p.w.length > 1 && (() => { const l = sib.filter((s) => s.on.includes(p)); return l.length > 2 && l.filter((s) => all.has(sib.indexOf(s))).length / l.length >= 0.2; })()); const S = [...by].map((i) => sib[i]).filter((v) => v.id), vid = (S.find((v) => an.some((a) => a.length > 1 && v.tk.chAll.includes(a))) || S[0])?.id; return { x, by, n, w, wa, r, s: by.size / (all.size || 1), // w: 곡명과 작품명이 같이 적힌 영상 수, wa: 가수까지 같이 적힌 영상 수
        ko: ko ? ko.t : '', vid }; // ko: 영상에 적힌 한국어 제목
    }).filter((v) => v.n).sort((a, b) => b.n - a.n);
  }
}
const e_long = (x, an) => trackNames(x.title, an).some((n) => n.length > 3 || /[\u3040-\u9fff]{2}/.test(n));
module.exports = { Crowd };
