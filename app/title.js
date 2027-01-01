// 유튜브 제목 → (곡명, 가수) 후보들과 "여러 곡 모음인지" 판단
const norm = (s) => (s || '').normalize('NFKC').toLowerCase().replace(/\(.*?\)|\[.*?\]|【.*?】/g, '').replace(/[^\p{L}\p{N}]/gu, '');
const normLoose = (s) => (s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const NOISE = /official|music\s*video|\bm\/?v\b|lyrics?|visuali[sz]er|audio|video|live|ver\.?|version|hd|4k|color\s*coded|sub|feat|ft\.|cover|歌ってみた|歌詞|字幕|公式|フル|full|prod|op\b|ed\b|opening|ending|主題歌|オープニング|エンディング|テーマ|가사|자막|번역|해석|발음|독음|노래방|뮤비|커버|공식|음원|고음질|first take|teaser|remaster/i;
const MEDLEY = /메들리|모음|플레이\s?리스트|연속\s?(듣기|재생)|노래\s?추천|\d+\s?곡|\d+\s?시간|매장\s?음악|メドレー|作業用|まとめ|名曲集|ヒット曲|曲集|\d+\s?曲|\d+\s?時間|プレイリスト|play\s?list|medley|megamix|nonstop|non-stop|compilation|collection|\bmix\b|\btop\s?\d+|best\s?(songs|of|\d+)|\d+\s?(hours?|songs)/i;

const clean = (s) => (s || '').replace(/^[\s\-–—|/:·,~"'“”]+|[\s\-–—|/:·,~"'“”]+$/g, '').replace(/\s{2,}/g, ' ');
function stripNoise(t) {
  return clean(t.normalize('NFKC')
    .replace(/[\[(【〔<《]([^\])】〕>》]*)[\])】〕>》]/g, (m, x) => (NOISE.test(x) || /^\s*\d{4}|^#/.test(x) ? ' ' : m))
    .replace(/#\S+/g, ' ')
    .replace(/\b(official\s*)?(music\s*video|music\s*clip|lyric(s)?\s*video|m\/v|mv|audio)\b(?!.*[「『]).*$/i, ' ')
    .replace(/\b(official\s*)?(music\s*video|m\/v|mv)\b/gi, ' ').replace(/covered\s+by.*$|\bcover\b.*$/i, ' ')
    .replace(/\s(feat\.?|ft\.?)\s.*$/i, ' '));
}
const cleanChannel = (c) => clean((c || '').replace(/\s*-\s*Topic$/i, '').replace(/\b(official|youtube|channel|vevo)\b|オフィシャル|公式|チャンネル|ちゃんねる|공식|채널/gi, ' ').replace(/VEVO$/, '').replace(/[【\[(]\s*[\])】]/g, ' '));

function parseTitle(raw, channel) {
  const hyps = []; const ch = cleanChannel(channel);
  const add = (title, artist, w) => {
    title = clean(title); artist = clean(artist);
    if (!title || title.length > 80 || hyps.some((h) => h.title === title && h.artist === artist)) return;
    hyps.push({ title, artist, w });
  };
  const t = stripNoise(raw || '');
  const q = t.match(/[「『"“]([^」』"”]{1,60})[」』"”]/);
  if (q) { const rest = clean(stripNoise(t.replace(q[0], ' '))); add(q[1], rest, 1); add(q[1], ch, 0.95); }
  const parts = t.split(/\s+[-–—|_]\s+|\s*[\/／|｜]\s*|\s[:：]\s/).map(clean).filter((p) => p && !(NOISE.test(p) && p.length < 24 && !/[\u3040-\u9fff가-힣]/.test(p)));
  if (parts.length >= 2) { add(parts[1], parts[0], 1); add(parts[0], parts[1], 1); add(parts[0], ch, 0.9); add(parts[1], ch, 0.9); }
  const noParen = clean(t.replace(/[\[(【].*?[\])】]/g, ' '));
  add(noParen, ch, 0.9); add(t, ch, 0.85);
  for (const m of t.matchAll(/[(\[]([^)\]]{2,40})[)\]]/g)) if (!NOISE.test(m[1])) add(m[1], parts.length >= 2 ? parts[0] : ch, 0.8);
  return hyps.slice(0, 8);
}

// "0:00 가수 - 곡명" 꼴의 설명란·챕터
function parseTimestamps(desc) {
  const out = [];
  for (const line of (desc || '').split('\n')) {
    const m = line.match(/(?:^|[\s(\[])((?:\d{1,2}:)?\d{1,2}:\d{2})(?=[\s)\]~\-–—]|$)/);
    if (!m) continue;
    const sec = m[1].split(':').reduce((a, b) => a * 60 + +b, 0);
    const label = clean(line.replace(/(?:\d{1,2}:)?\d{1,2}:\d{2}/g, ' ').replace(/[(\[]\s*[~\-–—]?\s*[)\]]/g, ' ').replace(/^\s*(?:\d{1,3}\s*[.)．]|[#♪♫▶►・●■])\s*/, ''))
      .replace(/^\d{1,3}\s*[.)．]\s*/, '');
    out.push({ start: sec, title: clean(label) });
  }
  out.sort((a, b) => a.start - b.start);
  return out.length >= 3 ? out.filter((c, i) => !i || c.start > out[i - 1].start) : [];
}

function isMedley({ title, duration, chapters }) {
  title = (title || '').normalize('NFKC');
  if (duration && duration < 100) return false;
  if (duration > 900) return true;
  if (/메들리|노래\s?모음|모음집|플레이\s?리스트|メドレー|medley/i.test(title || '')) return true;
  if (MEDLEY.test(title || '') && (duration > 330 || (chapters || []).length >= 3)) return true;
  return (chapters || []).length >= 3 && duration > 480;
}

function sim(a, b) {
  let best = 0;
  for (const f of [norm, normLoose]) {
    const x = f(a), y = f(b);
    if (!x || !y) continue;
    if (x === y) return 1;
    const [s, l] = x.length < y.length ? [x, y] : [y, x];
    if (l.includes(s) && (s.length >= 3 || (s.length === 2 && /[^\x00-\x7f]/.test(s)))) best = Math.max(best, 0.7 + 0.25 * (s.length / l.length));
    else if (s.length > 2) {
      const g = new Map(); for (let i = 0; i < l.length - 1; i++) { const k = l.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1); }
      let hit = 0; for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); if (g.get(k) > 0) { hit++; g.set(k, g.get(k) - 1); } }
      best = Math.max(best, (2 * hit) / (s.length + l.length - 2));
    }
  }
  return best;
}
// ── 제목 문장을 낱말로 쪼개서, 등록된 곡의 제목·가수가 그 안에 그대로 들어 있는지 본다 ──
// "부른 사람 - 곡명 (원곡 가수) Live cover. [가사]"처럼 순서가 제각각인 제목에서도 원곡을 찾기 위한 것
const COVER = /커버|노래\s?방송|노방|부르는|歌枠|불러\s?(보았|봤|드)|라이브|歌ってみた|歌いました|弾き語り|\bcover(ed|s)?\b|\blive\b/i;
const MUSIC = /가사|노래|싱어|발라드|뮤비|음원|직캠|노래방|원곡|독음|歌|曲|\blyrics?\b|\bm\/?v\b|\bfeat\b|\bost\b|\bsong\b|\bsing/i;
const JUNK = new RegExp('^(' + ['가사', '가사집', '가사해석', '독음', '발음', '번역', '해석', '한글자막', '자막', '커버곡?', '라이브', '라이브클립', '노래방', '원곡', '원곡자', '뮤비', '뮤직비디오', '공식', '고음질', '음원', '직캠', '무대', '안무', '안무영상', '커버댄스', '댄스커버', '퍼포먼스', '풀버전', '불러보았다', '불러봤다', '불러봤습니다', '신곡', '듣기', '엔딩', '오프닝', '주제가',
  'official', 'music', 'video', 'mv', 'm', 'v', 'lyrics?', 'synced', 'audio', 'visuali[sz]er', 'live', 'clip', 'ver', 'version', 'full', 'hd', 'hq', '4k', 'cover(ed)?', 'mr', 'inst', 'performance', 'choreography', 'dance', 'practice', 'special', 'color', 'coded', 'eng', 'sub', 'kor', 'rom', 'han', 'tj', 'ky', 'karaoke', 'teaser', 'remaster(ed)?', 'feat', 'ft', 'prod', 'by', 'l', 'i', 'op', 'ed', 'ost', 'of', 'the',
  '歌詞', '歌詞付き', '歌ってみた', '公式', '字幕', 'フル'].join('|') + ')$', 'i');
const word = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** 제목 → [{w 낱말, g 덩어리 번호, j 군더더기인지}] */
function tokens(raw, channel) {
  const out = []; let g = 0;
  const t = (raw || '').normalize('NFKC').replace(/#\S+/g, ' ');
  const by = t.match(/(?:\bcover(?:ed)?|커버)\s*(?:by|:)\s*(.*)$/i), head = by ? t.slice(0, by.index) : t; // "커버 by 아무개" 뒤는 부른 사람
  for (const part of head.split(/\s[-–—_lIㅣ]\s|[-–—_]\s|\s[-–—_]|[\/|｜~:：;()\[\]{}【】〔〕〈〉《》<>「」『』"“”‘’♪♬♡♥・,]|(?<=^|\s)'|'(?=\s|$)/)) { let n = 0; for (const x of part.split(/\s+/)) { const w = word(x); if (w) { out.push({ w, g, j: JUNK.test(w) }); n++; } } if (n) g++; }
  const ch = (cleanChannel(channel) || '').split(/[\s()\[\]\/|,]+/).map(word).filter(Boolean);
  return { list: out, ch, chAll: ch.join(''), cover: COVER.test(t), music: COVER.test(t) || MUSIC.test(t), by: by ? word(by[1]) : '' };
}
const names = (s) => { s = (s || '').normalize('NFKC').replace(/^\d{1,3}\s*\.\s+/, ''); const o = [s, s.replace(/[(\[].*?[)\]]/g, ' ')]; for (const m of s.matchAll(/[(\[]([^)\]]+)[)\]]/g)) o.push(m[1]); for (const x of s.split(/\s+[-–—/|]\s+|[,&]|\s+x\s+/i)) o.push(x);
  const ko = s.match(/[가-힣][가-힣\s\d!?,.~]*[가-힣]/g); if (ko && /[a-z]{2}/i.test(s)) o.push(...ko, s.replace(/[가-힣]+/g, ' ')); return [...new Set(o.map(word))].filter(Boolean); };
// 곡명 쪽: (feat. 아무개)·(앨범 X 가수) 같은 괄호는 곡명이 아니다
const trackNames = (s) => names((s || '').normalize('NFKC').replace(/[(\[][^()\[\]]*(\b(feat|ft|prod|with|x|by|ost|from|inst)\b|×)[^\])]*([(\[][^)\]]*[)\]][^)\]]*)?([)\]]|$)/gi, ' '));
// 낱말 경계를 지키며 이어 붙인 글자가 name과 똑같은 자리
function spanOf(list, name, used) {
  for (let i = 0; i < list.length; i++) { let s = ''; for (let j = i; j < list.length && s.length < name.length; j++) { if (used?.has(j)) break; s += list[j].w; if (s === name) return [i, j]; if (!name.startsWith(s)) break; } } return null;
}
/** 등록된 곡이 이 영상 제목에 얼마나 들어맞는지. title: 0~1, artist: 0~1 */
function evidence(tk, trackName, artistName) {
  let best = { title: 0, artist: 0, len: 0, left: 0 }; const an = names(artistName);
  for (const n of trackNames(trackName)) {
    if (an.includes(n)) continue;
    const sp = spanOf(tk.list, n); if (!sp || (n.length < 2 && !/[\u3400-\u9fff가-힣]/.test(n))) continue; if (tk.list.slice(sp[0], sp[1] + 1).every((x) => x.j)) continue;
    const used = new Set(); for (let i = sp[0]; i <= sp[1]; i++) used.add(i);
    let artist = 0; for (const a of an) { const q = spanOf(tk.list, a, used); if (q) { artist = 1; for (let i = q[0]; i <= q[1]; i++) used.add(i); } else if (a.length > 1 && (tk.ch.includes(a) || tk.chAll === a)) artist = Math.max(artist, 0.9); }
    // 같은 덩어리에 설명되지 않는 낱말이 남아 있으면 그만큼 깎는다 ("혜화동 거리에서"의 '거리에서')
    const gs = new Set(tk.list.slice(sp[0], sp[1] + 1).map((x) => x.g)); let rest = 0; tk.list.forEach((x, i) => { if (gs.has(x.g) && !used.has(i) && !x.j && !tk.ch.includes(x.w) && x.w !== tk.chAll) rest += x.w.length; });
    const title = rest ? (0.8 * n.length) / (n.length + rest) : 1; let left = 0; tk.list.forEach((x, i) => { if (!used.has(i) && !x.j && !tk.ch.includes(x.w) && x.w !== tk.chAll) left += x.w.length; });
    if (title + artist * 0.5 > best.title + best.artist * 0.5) best = { title, artist, len: n.length, left };
  }
  return best;
}
/** 가사 서버에 물어볼 말들 */
function queries(tk) {
  const gs = []; for (const x of tk.list) if (!x.j) (gs[x.g] ??= []).push(x); const seg = gs.filter(Boolean), q = [], add = (s) => { s = s.trim(); if (s.length > 1 && !q.includes(s)) q.push(s); };
  const str = (g) => g.map((x) => x.w).join(' '), isCh = (g) => { const a = g.map((x) => x.w).join(''); return a === tk.chAll || (a.length > 1 && (tk.chAll.startsWith(a) || tk.ch.includes(a))); };
  const own = seg.filter((g) => !isCh(g)).sort((a, b) => str(b).length - str(a).length), use = (own.length ? own : seg).slice(0, 4);
  if (use.length > 1) add(`${str(use[0])} ${str(use[1])}`); for (const g of use) add(str(g)); if (own.length && own.length < seg.length) add(`${str(own[0])} ${str(seg.find(isCh))}`); return q.slice(0, 6);
}
const songKey = (title, artist) => `${norm(title) || normLoose(title)}|${norm(artist) || normLoose(artist)}`;
module.exports = { tokens, evidence, queries, names, parseTitle, parseTimestamps, isMedley, sim, norm, songKey, cleanChannel };
