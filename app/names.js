// 일본곡을 한국 팬이 부르는 이름으로: "코바야시네 메이드래곤 OP". 애니곡이 아니면 제목의 한글 독음.
const { kataToHangul, isJapanese } = require('./reading');
const { sim } = require('./title');
const UA = { 'User-Agent': 'Heungeol/1.1 (personal desktop lyrics overlay)' };
const R = { キャ: 'kya', キュ: 'kyu', キョ: 'kyo', シャ: 'sha', シュ: 'shu', ショ: 'sho', チャ: 'cha', チュ: 'chu', チョ: 'cho', ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo', ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo', ミャ: 'mya', ミュ: 'myu', ミョ: 'myo', リャ: 'rya', リュ: 'ryu', リョ: 'ryo', ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo', ジャ: 'ja', ジュ: 'ju', ジョ: 'jo', ビャ: 'bya', ビュ: 'byu', ビョ: 'byo', ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo', ティ: 'ti', ディ: 'di', ファ: 'fa', フィ: 'fi', フェ: 'fe', フォ: 'fo', シェ: 'she', ジェ: 'je', チェ: 'che', ウィ: 'wi', ウェ: 'we', ヴァ: 'va', ヴィ: 'vi', ヴェ: 've', トゥ: 'tu', デュ: 'dyu', シ: 'shi', チ: 'chi', ツ: 'tsu', フ: 'fu', ジ: 'ji', ヂ: 'ji', ヅ: 'zu', ヴ: 'vu', ッ: '', ー: '' };
const B = {}; ['アイウエオ:', 'カキクケコ:k', 'ガギグゲゴ:g', 'サ_スセソ:s', 'ザ_ズゼゾ:z', 'タ__テト:t', 'ダ__デド:d', 'ナニヌネノ:n', 'ハヒ_ヘホ:h', 'バビブベボ:b', 'パピプペポ:p', 'マミムメモ:m', 'ヤ_ユ_ヨ:y', 'ラリルレロ:r', 'ワ___ヲ:w'].forEach((s) => { const [k, c] = s.split(':'); [...k].forEach((x, i) => { if (x !== '_') B[x] = c + 'aiueo'[i]; }); }); B['ヲ'] = 'o'; B['ン'] = 'n';
const romaji = (k) => { let o = ''; for (let i = 0; i < k.length; i++) { const t = k.slice(i, i + 2); if (R[t]) { o += R[t]; i++; } else o += R[k[i]] ?? B[k[i]] ?? k[i]; } return o; };
// 장음·표기 차이를 없앤 비교용 글자
const key = (s) => (s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff]/g, '').replace(/wo/g, 'o').replace(/ou|oo/g, 'o').replace(/uu/g, 'u').replace(/([bcdfghjklmpqrstvwxyz])\1+/g, '$1');

// 외래어 비교용 자음 뼈대: コネクト(konekuto)와 Connect → knkt
const bones = (s) => (s || '').normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '').replace(/tsu/g, 't').replace(/ch|sh|ti(?=[aeo])/g, 's').replace(/ph/g, 'f').replace(/th/g, 's').replace(/ck/g, 'k').replace(/x/g, 'ks').replace(/q/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/l/g, 'r').replace(/v/g, 'b').replace(/z|j/g, 's').replace(/[aeiouyhw]/g, '').replace(/r(?![a-z])/g, '').replace(/m(?=[bp])/g, 'n').replace(/(.)\1+/g, '$1');

class Names {
  constructor({ reader, store, fetchImpl = fetch }) { this.reader = reader; this.store = store; this.fetch = fetchImpl; this.cache = (store.data.names ??= {}); this.run = new Map(); }
  async _json(url, opt = {}) {
    const r = await this.fetch(url, { ...opt, headers: { ...UA, ...opt.headers }, signal: AbortSignal.timeout(12000) });
    if (r.status === 429 && !opt.again) { await new Promise((s) => setTimeout(s, Math.min(20, +r.headers.get('retry-after') || 5) * 1000)); return this._json(url, { ...opt, again: true }); }
    if (!r.ok) throw new Error(new URL(url).host + ' ' + r.status); return r.json();
  }
  read(t) { const p = this.reader.longStyle; this.reader.longStyle = 'none'; try { return this.reader.read(t).replace(/"/g, '').trim(); } finally { this.reader.longStyle = p; } }
  /** → { main, sub, anime } 화면에 바로 쓸 이름. 네트워크 결과가 오기 전에는 독음 제목을 준다 */
  quick(title, artist) {
    const c = this.cache[this._k(title, artist)]; if (c?.main) return c;
    const ja = isJapanese(title) || /[\u3400-\u9fff]/.test(title);
    return { main: ja ? this.read(title) : title, sub: ja ? title : '', artist };
  }
  _k(t, a) { return key(t) + '|' + key(a); }
  async get(title, artist, appleId) {
    const k = this._k(title, artist); const c = this.cache[k]; if (c && !c.retry && (c.anime || Date.now() - c.at < 30 * 864e5)) return c;
    if (!this.run.has(k)) this.run.set(k, this._find(title, artist, appleId).then((r) => { if (this.err) { r.retry = true; this.err = null; } this.cache[k] = { ...r, at: Date.now() }; this.store.save(); return this.cache[k]; }).catch(() => this.quick(title, artist)).finally(() => this.run.delete(k)));
    return this.run.get(k);
  }
  async _find(title, artist, appleId) {
    const q = this.quick(title, artist); let koArtist = artist, en = null;
    if (appleId) for (const c of ['kr', 'us']) { const r = await this._json(`https://itunes.apple.com/lookup?id=${appleId}&country=${c}`).then((j) => j.results?.[0], () => null); if (!r) continue; if (c === 'kr' && /[가-힣]/.test(r.artistName)) koArtist = r.artistName; if (c === 'us') en = r; }
    const th = await this._theme(title, artist, en);
    if (!th) return { ...q, artist: koArtist };
    const ko = await this._koTitle(th.mal, th.jp).catch((e) => ((this.err = e), null));
    const season = ko && !/\d기|[ⅡⅢⅣ]| \d$| [A-Z]{1,2}$/.test(ko.name) && ko.stripped && /Season (\d)/.exec(th.cat || '')?.[1];
    return { main: `${ko ? ko.name : th.jp}${season > 1 ? ` ${season}기` : ''} ${th.type}`, sub: q.main + (q.sub && q.sub !== q.main ? ` (${q.sub})` : ''), artist: koArtist, anime: ko ? ko.name : th.jp };
  }
  async _theme(title, artist, en) {
    const rt = key(romaji(this.reader.kana(title))), raw = key(title), want = [...new Set([rt, raw, key(en?.trackName)].filter((x) => x.length > 1))];
    const skel = /[\u30a1-\u30fa]{2}/.test(title) ? bones(romaji(this.reader.kana(title))) : '';
    const score = (s) => Math.max(skel.length > 2 ? lev(skel, bones(s.songName)) * 0.96 : 0, ...want.map((w) => { const x = key(s.songName); return x === w ? 1 : x.length > 4 && w.length > 4 && (x.startsWith(w) || w.startsWith(x)) ? 0.85 : bi(x, w); }));
    const post = (b) => this._json('https://anisongdb.com/api/search_request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ and_logic: true, ignore_duplicate: false, opening_filter: true, ending_filter: true, insert_filter: true, ...b }) });
    const arts = [...new Set([artist.split(/\s*(?:feat\.?|ft\.?|[&×,、\/(（])\s*/i)[0], en?.artistName, ...this._artistRomaji(artist)].filter(Boolean))];
    const pick = (rows, min) => { const ok = rows.map((r) => ({ r, s: score(r) })).filter((x) => x.s >= min); if (!ok.length) return null;
      const ty = (r) => (/^Op/.test(r.songType) ? 0 : /^End/.test(r.songType) ? 1 : 2);
      ok.sort((a, b) => b.s - a.s || ty(a.r) - ty(b.r) || (a.r.animeType === 'TV' ? 0 : 1) - (b.r.animeType === 'TV' ? 0 : 1) || a.r.annId - b.r.annId); const r = ok[0].r;
      const n = /\d+/.exec(r.songType)?.[0]; return { mal: r.linked_ids?.myanimelist, jp: r.animeJPName, cat: r.animeCategory, type: ['OP', 'ED', '삽입곡'][ty(r)] + (n && n !== '1' ? ' ' + n : '') }; };
    for (const a of arts) { const rows = await post({ artist_search_filter: { search: a, partial_match: true, group_granularity: 0, max_other_artist: 99 } }); const p = pick(rows || [], 0.8); if (p) return p; }
    for (const w of [...new Set([title, en?.trackName, this.reader.kana(title) && romaji(this.reader.kana(title))])].filter(Boolean)) {
      if (key(w).length < 7) continue; // 짧은 제목은 동명이곡이 많아 가수 확인 없이는 쓰지 않는다
      const rows = await post({ song_name_search_filter: { search: w, partial_match: false } });
      const p = pick((rows || []).filter((r) => arts.some((a) => bi(key(a), key(r.songArtist)) > 0.5)), 0.9); if (p) return p;
    }
    return null;
  }
  _artistRomaji(a) { // 高橋洋子 → Yoko Takahashi
    if (!/[\u3040-\u9fff]/.test(a)) return [];
    const t = this.reader.tk.tokenize(a).map((x) => romaji(x.reading || this.reader.kana(x.surface_form))).filter((x) => /[a-z]/.test(x)); const sh = (x) => x.replace(/ou|oo/g, 'o').replace(/uu/g, 'u'); const cap = (x) => x[0].toUpperCase() + x.slice(1);
    return t.length === 2 ? [sh(cap(t[1]) + ' ' + cap(t[0])), cap(t[1]) + ' ' + cap(t[0])] : [sh(cap(t.join('')))];
  }
  async _koTitle(mal, jp) {
    let names = [];
    if (mal) { const j = await this._json('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: `{Media(idMal:${+mal},type:ANIME){title{native english} synonyms}}` }) }); const m = j.data?.Media;
      const h = m?.synonyms?.find((s) => /[가-힣]/.test(s)); if (h) return { name: h.trim() }; if (m?.title?.native) names.push(m.title.native); }
    names = names.flatMap((n) => { const m = n.replace(/^(映画|劇場版|TVアニメ)\s*/, ''); return m !== n ? [n, m] : [n]; });
    for (const n of names.slice()) { const s = n.replace(/\s*(第?\s*[0-9０-９一二三四五]+\s*(期|シーズン|クール)|[ⅡⅢⅣⅤ]+|I{2,3}|IV|[2-9]|A['’]s|StrikerS|(2nd|3rd|\d+th|second|final|the final)\s*season|season\s*\d+|S\d*|シーズン\d+|TVアニメ)\s*$/i, '').trim(); if (s && s !== n) names.push(s); const h = n.split(/\s+|[〜～\-–—:：]/)[0]; if (h.length > 3 && !names.includes(h)) names.push(h); }
    for (const [i, t] of names.entries()) {
      const j = await this._json('https://ja.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', redirects: 1, titles: t, prop: 'langlinks', lllang: 'ko', format: 'json', formatversion: 2 }));
      const k = j.query?.pages?.[0]?.langlinks?.[0]?.title; if (k) return { name: k.replace(/\s*\((애니메이션|만화|라이트 ?노벨|비디오 게임|게임|텔레비전 ?애니메이션)\)$/, ''), stripped: i > 0 };
    }
    for (const t of names) { // 일본어 위키 문서명이 조금 다를 때: 한국어 위키에서 원제로 찾기
      const j = await this._json('https://ko.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', list: 'search', srsearch: `"${t}"`, srlimit: 1, format: 'json', formatversion: 2 }));
      const k = j.query?.search?.[0]; if (!k || !/[가-힣]/.test(k.title) || /의 (등장인물|에피소드)|목록/.test(k.title)) continue;
      const b = await this._json('https://ko.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', titles: k.title, prop: 'langlinks', lllang: 'ja', format: 'json', formatversion: 2 }));
      const jt = b.query?.pages?.[0]?.langlinks?.[0]?.title; if (jt && sim(jt, t) >= 0.7) return { name: k.title.replace(/\s*\([^)]*\)$/, ''), stripped: true };
    }
    return names[0] ? { name: this.read(names[0]) } : null;
  }
}
function lev(a, b) { if (!a || !b) return 0; const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] !== b[j - 1])); p = t; } } return 1 - d[b.length] / Math.max(a.length, b.length); }
function bi(a, b) { if (!a || !b) return 0; if (a === b) return 1; const g = (s) => { const m = []; for (let i = 0; i < s.length - 1; i++) m.push(s.slice(i, i + 2)); return m; }; const x = g(a), y = g(b); if (!x.length || !y.length) return 0; let h = 0; const z = y.slice(); for (const t of x) { const i = z.indexOf(t); if (i >= 0) { h++; z.splice(i, 1); } } return (2 * h) / (x.length + y.length); }
module.exports = { Names, romaji };
