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

/** 챕터가 노래 목록인지. 길거나 챕터가 나뉜 영상이라고 다 노래 모음은 아니다(게임 공략, 리뷰, 강의) */
const SONGS = /노래|음악|가요|팝송|명곡|[가-힣\d]\s?곡(?:\s|$)|메들리|플레이\s?리스트|주제가|플리|보컬로이드|발라드|애니송|play\s?list|medley|songs?\b|music|\b[jk]-?pop|\bost\b|\bbgm\b|歌|曲|メドレー|プレイリスト|アニソン|ボカロ/i;
function isSongList({ title, chapters, music }) {
  const C = (chapters || []).filter((c) => c.title); if (!C.length) return false; if (music || SONGS.test((title || '').normalize('NFKC'))) return true;
  return C.length >= 4 && C.filter((c) => /\S\s+[-–—|/]\s+\S/.test(c.title)).length >= C.length * 0.7; // "가수 - 곡명"으로 적힌 목록
}

const tail = (s) => { const m = (s || '').normalize('NFKC').match(/^(.*\S)\s*[(\[]([^()\[\]]{3,})[)\]]\s*$/); return m ? [m[1], normLoose(m[2])] : null; };
function sim(a, b) {
  const x = tail(a), y = tail(b); if (x && y && x[1] && x[1] === y[1]) return sim(x[0], y[0]); /* 뒤에 똑같이 붙은 "(○○ TOUR 2026)"은 곡이 같다는 증거가 아니다. 앞의 곡명만 견준다 */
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
const SUNG = /커버|노래\s?방송|노방|부르는|歌枠|불러\s?(보았|봤|드)|歌ってみた|歌いました|弾き語り|\bcover(ed|s)?\b/i; /* 남의 노래를 부른 영상. '라이브'만으로는 자기 노래일 수 있어서 채널 이름을 부른 사람으로 보지 않는다 */
const COVER = /커버|노래\s?방송|노방|부르는|歌枠|불러\s?(보았|봤|드)|라이브|歌ってみた|歌いました|弾き語り|\bcover(ed|s)?\b|\blive\b/i;
const MUSIC = /가사|노래|싱어|발라드|뮤비|음원|직캠|노래방|원곡|독음|歌|曲|\blyrics?\b|\bm\/?v\b|\bfeat\b|\bost\b|\bsong\b|\bsing/i;
const JUNK = new RegExp('^(' + ['가사', '가사집', '가사해석', '독음', '발음', '번역', '해석', '한글자막', '자막', '커버곡?', '라이브', '라이브클립', '노래방', '원곡', '원곡자', '뮤비', '뮤직비디오', '공식', '고음질', '음원', '직캠', '무대', '안무', '안무영상', '커버댄스', '댄스커버', '퍼포먼스', '풀버전', '불러보았다', '불러봤다', '불러봤습니다', '신곡', '듣기', '주제가',
  'official', 'music', 'video', 'mv', 'm', 'v', 'lyrics?', 'synced', 'audio', 'visuali[sz]er', 'live', 'clip', 'ver', 'version', 'full', 'hd', 'hq', '4k', 'cover(ed)?', 'mr', 'inst', 'performance', 'choreography', 'female', 'male', '여자', '남자', '단체', '축가', '원키', '키', '라이브버전', '한국어', '한국어판', '우리말', '한글', '어쿠스틱', '무반주', '클립', '풀영상', '반응', '선공개', '셀프커버', '(op|ed|ost|오프닝|엔딩)\\d+', '\\d(기|쿨|화)', '삽입곡', '테마곡', '극장판', '(korean|japanese|english|live|full|short|tv|acoustic|한국어|일본어)(ver|version|버전)', '쇼츠', '3d', 'acoustic', 'korean', 'kor', 'english', 'japanese', 'coverd', 'ver\\d', 'shorts?', 'self', 'busking', '歌いました', '新人vtuber', 'vtuber', '버튜버', '\\d{6,8}', 'dance', 'practice', 'special', 'color', 'coded', 'eng', 'sub', 'kor', 'rom', 'han', 'tj', 'ky', 'karaoke', 'teaser', 'remaster(ed)?', 'feat', 'ft', 'prod', 'by', 'l', 'i', 'op', 'ed', 'ost', 'of', 'the',
  '歌詞', '歌詞付き', '歌ってみた', '公式', '字幕', 'フル'].join('|') + ')$', 'i');
const SOFT = /^(i|l|of|the|by|dance|special|color|performance|practice|m|v|op|ed|eng|han|kor|sub|self|full|live|special)$/i, FEAT = /^(feat|ft|featuring|prod)$/i;
const word = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const BAR = /[ㅣ│┃︱┋┊∣❘❙❚丨]/g, CV = /^(cover(ed|s)?|커버곡?)$/i; // 세로줄로 쓰는 글자들(NFKC를 거치면 다른 글자가 되므로 먼저 바꾼다)
const SPLIT = /(\s[-–—_l]\s|(?<![a-z]\s*)\sI\s|\sI\s(?!\s*[a-z])|[-–—_]\s|\s[-–—_]|[\/|｜~:：;()\[\]{}【】〔〕〈〉《》<>「」『』"“”‘’♪♬♡♥・,]|\s[★☆✦]|[★☆✦]\s|(?<=^|\s)'|'(?=\s|$))/;
const WORK = /\S[\s\d](?:(?:op|ed|ost|삽입곡|주제가|테마곡)\s?\d*|(?:오프닝|엔딩)\s?\d+)\s*$|^극장판\s|\S\s극장판(?:\s|$)/i; /* '벚꽃 엔딩', 'Ed Sheeran'은 작품명이 아니다 */
/** "에로망가 선생 OP1 - 혼잣말" → "에로망가 선생 OP1". 영상에 한국어로 적힌 작품명이 있으면 그대로 화면에 쓴다 */
function workOf(title) { const b = (title || '').normalize('NFKC').split(SPLIT).map((x) => x?.trim()).filter((x) => x && /[\p{L}\p{N}]/u.test(x)); if (b.length < 2) return ''; const w = b.find((x) => WORK.test(x) && /[가-힣]/.test(x)); return w && w.length <= 40 && b.some((x) => x !== w && !WORK.test(x)) ? w : ''; }
/** 제목 → {list: [{w 낱말, g 덩어리 번호, j 군더더기인지, s 부른 사람인지}], parts: [{t 덩어리 글자, w 붙여 쓴 것, s}]} */
function tokens(raw, channel) {
  const out = [], parts = [], raws = new Map(); let g = 0; const say = (l) => l.map((x) => raws.get(x)).join(' ');
  const t = (raw || '').replace(BAR, '|').normalize('NFKC').replace(/#\S+/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, ' ').replace(/(?<=[\u30a0-\u30ff])[・･](?=[\u30a0-\u30ff])/g, ''), cover = COVER.test(t), sung = SUNG.test(t);
  const ch = (cleanChannel(channel) || '').split(/[\s()\[\]\/|,]+/).map(word).filter(Boolean), chAll = ch.join('');
const isCh = (w) => w.length > 1 && !!chAll && (w === chAll || ch.includes(w) || (chAll.includes(w) && (w.length > 3 || (w.length > 2 && /[^\x00-\x7f]/.test(w)))));
  // "커버 by 아무개" 뒤는 부른 사람. 괄호 안이면 괄호까지만
  const by = t.match(/(?:\bcover(?:ed)?|커버)\s*(?:by|:|-)\s*([^|\/\])】」]*)/i); let head = t;
  if (by) { const rest = t.slice(by.index + by[0].length); head = t.slice(0, by.index); if (/[\[(【「][^\])】」]*$/.test(head) || !head.split(/[^\p{L}\p{N}]+/u).some((x) => x && !JUNK.test(x))) head += ' ' + rest; }
  const bits = head.split(SPLIT); let sep = '', mark = '';
  for (let i = 0; i < bits.length; i += 2) {
    if (i) { sep = (sep + bits[i - 1]).trim(); mark = bits[i - 1].trim(); } const runs = []; let kind = ''; // "만찬가 晩餐歌"처럼 한글과 일본어를 나란히 쓴 것은 따로 본다
    for (const y of bits[i].split(/\s+/)) { const x = word(y); if (!x) continue; raws.set(x, y.replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase()); const k = /[가-힣]/.test(x) ? 'k' : /[\u3040-\u30ff\u3400-\u9fff]/.test(x) ? 'j' : ''; if (!runs.length || (k && kind && k !== kind && !CV.test(x) && !JUNK.test(x))) runs.push([]); runs[runs.length - 1].push(x); if (k) kind = k; }
    for (const ws of runs) {
      const fe = ws.findIndex((w, k) => k && FEAT.test(w) || /^(feat|ft)[\u3040-\u9fff가-힣]/i.test(w)); if (fe > 0 || (fe === 0 && ws.length === 1)) { const tail = ws.splice(fe); tail.forEach((x) => out.push({ w: x, g, j: FEAT.test(x), s: false })); g++; const f = tail.filter((x) => !FEAT.test(x)); if (f.length) parts.push({ t: say(f), w: f.join(''), g, s: false, f: true }); if (!ws.length) continue; } // (feat. 아무개)는 곡명이 아니다
      const js = ws.map((w) => JUNK.test(w)), c = ws.findIndex((w) => CV.test(w)), own = ws.filter((_, k) => !js[k]), w = own.join('');
      // "… cover 아무개"면 뒤가 부른 사람, "… / 아무개 cover"면 앞이 부른 사람(줄표로 나뉜 것은 곡명일 수도 있어 단정하지 않는다)
      let s = ws.map(() => false); if (c >= 0 && ws.slice(c + 1).some((_, k) => !js[c + 1 + k]) && (parts.length || c > 0 || i + 2 < bits.length)) s = ws.map((_, k) => k > c && !js[k]); else if (c > 0 && own.length && parts.length && /[\/|\])】」』]$/.test(sep)) s = js.map((j) => !j);
      if (sung && isCh(w)) s = js.map((j) => !j);
      const pv = parts[parts.length - 1]; if (pv?.s && own.length && (/^[(（]$/.test(sep) || /^x$/i.test(ws[0]))) s = js.map((j) => !j); // 부른 사람 (영어 이름), 부른 사람 x 부른 사람
      ws.forEach((x, k) => out.push({ w: x, g, j: js[k], s: s[k] }));
      const hard = (k) => js[k] && !SOFT.test(ws[k]); let i0 = 0, i1 = ws.length; // 앞뒤에 붙은 군더더기("… Live cover")부터 떼고, 영어 곡명 안의 흔한 낱말("Dance Hall")은 살린다
      for (let k = ws.length, h = false; k-- > 0 && js[k]; ) { h ||= hard(k); if (h) i1 = k; } for (let k = 0, h = false; k < i1 && js[k]; k++) { h ||= hard(k); if (h) i0 = k + 1; }
      const mid = ws.slice(i0, i1), latin = mid.length > 1 && mid.every((w, k) => /^[\x00-\u024f]+$/.test(w) && !hard(i0 + k)) && !js.slice(i0, i1).every(Boolean); const keep = ws.filter((_, k) => (!js[k] || (latin && k >= i0 && k < i1)) && !s[k]), who = ws.filter((_, k) => s[k]); const ob = /[(\[（【『「]$/.test(sep); if (keep.length) parts.push({ work: WORK.test(bits[i]), ob, t: say(keep), w: keep.join(''), g, s: false, q: /[「『“"'〈《<]$/.test(mark) }); if (who.length) parts.push({ t: say(who), w: who.join(''), g, s: true }); g++; sep = '';
    }
  }
  return { list: out, parts, ch, chAll, cover, sung, music: cover || MUSIC.test(t), by: by ? word(by[1]) : '' };
}
const names = (s) => { s = (s || '').normalize('NFKC').replace(/^\d{1,3}\s*\.\s+/, ''); const o = [s, s.replace(/[(\[].*?[)\]]/g, ' ')]; for (const m of s.matchAll(/[(\[]([^)\]]+)[)\]]/g)) o.push(m[1]); for (const x of s.split(/\s+[-–—/|]\s+|[,&]|\s+x\s+/i)) o.push(x); if (/[〜～~]/.test(s)) o.push(...s.split(/[〜～~]/));
  const ko = s.match(/[가-힣][가-힣\s\d!?,.~]*[가-힣]/g); if (ko && /[a-z]{2}/i.test(s)) o.push(...ko, s.replace(/[가-힣]+/g, ' ')); return [...new Set(o.map(word))].filter(Boolean); };
// 가수 쪽: "Kenshi Yonezu 米津玄師"처럼 두 글자로 나란히 적은 이름은 각각도 이름이다
const artNames = (s) => { const o = names(s), t = (s || '').normalize('NFKC'); if (/[\u3040-\u30ff\u3400-\u9fff가-힣]/.test(t) && /[a-z]{2}/i.test(t)) for (const m of t.matchAll(/[\u3040-\u30ff\u3400-\u9fff가-힣][\u3040-\u30ff\u3400-\u9fff가-힣・·\s]*|[a-z][a-z\d\s.&'’-]+/gi)) { const w = word(m[0]); if (w.length > 1) o.push(w); } return [...new Set(o)]; };
// 곡명 쪽: (feat. 아무개)·(앨범 X 가수)·(○○ DOME TOUR 2026) 같은 괄호는 곡명이 아니다
const trackNames = (s, an = []) => { let t = (s || '').normalize('NFKC').replace(/[(\[][^()\[\]]*(\b(feat|ft|prod|with|x|by|ost|from|inst|live|tour|concert|festival|fes|dome|arena|stadium|budokan)\b|×|ツアー|ライブ|ライヴ|公演|武道館|콘서트|투어|라이브)[^\])]*([(\[][^)\]]*[)\]][^)\]]*)?([)\]]|$)/gi, ' '); if (an.length) t = t.replace(/^([^()\[\]]*?)\s*[(\[]([^()\[\]]*)[)\]]/, (m, a) => (an.includes(word(a)) ? ' ' : m)); t = t.replace(/[\[(【][^\])】]*[\])】]\s*(cover|커버)\b.*$/i, ' '); const all = t.split(/\s+[-–—/|]\s+/), seg = all.length > 1 ? all.filter((x) => !/\bcover(ed)?\b|커버/i.test(x)) : all; if (seg.length && seg.length < all.length) t = seg.join(' - '); if (seg.length > 1 && an.length) { const keep = seg.filter((x) => !names(x).some((n) => an.includes(n))); if (keep.length && keep.length < seg.length) t = keep.join(' - '); } return names(t); }; // "가수 - 곡명"으로 등록된 것은 곡명만
// 낱말 경계를 지키며 이어 붙인 글자가 name과 똑같은 자리
function spanOf(list, name, used) {
  for (let i = 0; i < list.length; i++) { let s = ''; for (let j = i; j < list.length && s.length < name.length; j++) { if (used?.has(j)) break; s += list[j].w; if (s === name) return [i, j]; if (!name.startsWith(s)) break; } } return null;
}
/** 등록된 곡이 이 영상 제목에 얼마나 들어맞는지. title: 0~1, artist: 0~1 */
function evidence(tk, trackName, artistName) {
  let best = { title: 0, artist: 0, len: 0, left: 0 }; const an = artNames(artistName), bits = (trackName || '').normalize('NFKC').split(/\s+[-–—|\/]\s+/);
  for (const n of trackNames(trackName, an)) {
    if (an.includes(n) || n === tk.by || tk.parts.some((p) => p.s && p.w === n)) continue;
    const sp = spanOf(tk.list, n); if (!sp || (n.length < 2 && !/[\u3400-\u9fff가-힣]/.test(n))) continue; if (tk.list.slice(sp[0], sp[1] + 1).every((x) => x.j)) continue;
    const used = new Set(); for (let i = sp[0]; i <= sp[1]; i++) used.add(i);
    let artist = 0; for (const a of an) { const q = spanOf(tk.list, a, used); if (q) { artist = 1; for (let i = q[0]; i <= q[1]; i++) used.add(i); } else if (a.length > 1 && (tk.ch.includes(a) || tk.chAll === a)) artist = Math.max(artist, 0.9); }
    // 같은 덩어리에 설명되지 않는 낱말이 남아 있으면 그만큼 깎는다 ("혜화동 거리에서"의 '거리에서')
    const gs = new Set(tk.list.slice(sp[0], sp[1] + 1).map((x) => x.g)); let rest = 0; tk.list.forEach((x, i) => { if (gs.has(x.g) && !used.has(i) && !x.j && !tk.ch.includes(x.w) && x.w !== tk.chAll) rest += x.w.length; });
    // "가 - 나"로 등록된 곡인데 한쪽만 내 제목에 있으면 그쪽이 가수의 다른 이름일 수도 있다("방탄소년단 - 곡명") → 조금 덜 믿는다
    const half = bits.length > 1 && bits.some((b) => word(b) === n || word(b.replace(/[(\[].*?[)\]]/g, '')) === n) && bits.some((b) => !an.includes(word(b)) && word(b) !== n && !names(b).some((x) => x === n || an.includes(x) || spanOf(tk.list, x)));
    const title = rest ? (0.8 * n.length) / (n.length + rest) : half ? 0.9 : 1; let left = 0; tk.list.forEach((x, i) => { if (!used.has(i) && !x.j && !tk.ch.includes(x.w) && x.w !== tk.chAll) left += x.w.length; });
    if (title + artist * 0.5 > best.title + best.artist * 0.5) best = { title, artist, len: n.length, left };
  }
  return best;
}
/** 가사 서버에 물어볼 말들. 부른 사람은 빼고, 문장처럼 긴 덩어리는 뒤로 */
function queries(tk) {
  const q = [], add = (s) => { s = s.trim(); if (s.length > 1 && !q.includes(s)) q.push(s); }, P = mains(tk), use = [...P].sort((a, b) => b.t.length - a.t.length).slice(0, 4);
  if (P.length > 1) add(`${P[0].t} ${P[1].t}`); if (use.length > 2) add(`${use[0].t} ${use[1].t}`); for (const p of use) add(p.t); const me = tk.parts.find((p) => p.s) || P.find((p) => p.w === tk.chAll); if (me && P[0]) for (const p of P.filter((x) => x !== me).slice(0, 3)) add(`${p.t} ${me.t}`); else if (P.length === 1 && tk.ch.length) add(`${P[0].t} ${tk.ch.slice(0, 3).join(' ')}`); return q.slice(0, 9);
}
/** 곡명이나 가수일 만한 덩어리들(부른 사람 제외) */
function mains(tk) { const ok = (p) => p.w.length > 1 || /[\u3400-\u9fff가-힣]/.test(p.w), long = (p) => p.t.length > 22 && p.t.split(' ').length > 4; let P = tk.parts.filter((p) => !p.s && !p.f && ok(p)); if (!P.length) P = tk.parts.filter((p) => ok(p) && !p.f); const q = (p) => !!p.q && !long(p); return [...P.filter(q), ...P.filter((p) => !q(p) && !long(p)), ...P.filter(long)]; }
/** 이 가수가 영상 제목이나 채널에 나오는지 */
const hasArtist = (tk, artist) => artNames(artist).some((a) => a.length > 1 && (spanOf(tk.list, a) || tk.ch.includes(a) || tk.chAll === a));
/** 영상 제목에 원제와 나란히 적힌 한국어 제목: "만찬가(晩餐歌)", "踊り子(무희)" */
function korean(tk, trackName, artistName) {
  const an = artNames(artistName), tn = trackNames(trackName, an), H = (p) => p && !p.s && /^[가-힣\d\s!?,.~]+$/.test(p.t) && /[가-힣]/.test(p.t) && !an.includes(p.w), i = tk.parts.findIndex((p) => !p.s && tn.includes(p.w) && /[\u3040-\u9fff]/.test(p.w)); if (i < 0) return '';
  const a = tk.parts[i - 1], b = tk.parts[i + 1]; return tk.parts[i].ob && H(a) ? a.t : b?.ob && H(b) ? b.t : '';
}
/** 등록된 곡명에서 군더더기를 뺀 이름: "怪獣の花唄 - Kaiju No Hanauta" → 怪獣の花唄, "Through the Night (밤편지)" → 밤편지 */
function tidy(trackName, artistName, lyric = '', tk = null) {
  const trim = (x) => x.replace(/\s{2,}/g, ' ').replace(/^(\s|[,·|\/]|[-–—]\s)+|(\s|[,·|\/]|\s[-–—])+$/g, ''), raw = trim((trackName || '').replace(BAR, ' | ').normalize('NFKC').replace(/\uFEFF/g, '')), an = artNames(artistName), B = /[(\[【]([^()\[\]【】]*)[)\]】]/g;
  const want = /[\u3040-\u30ff]/.test(lyric) ? /[\u3040-\u30ff\u3400-\u9fff]/ : /[가-힣]/.test(lyric) ? /[가-힣]/ : null, mine = (x) => names(x).some((n) => an.includes(n)) || an.some((n) => n.length > 2 && word(x).includes(n) && word(x).length < n.length * 2.6);
  let t = raw.replace(/[(\[【][^()\[\]【】]*\b(feat|ft|prod|with|cv|ver|version|official|mv|ost|inst|from|music video|lyrics?)\b[^()\[\]【】]*([(\[][^)\]]*[)\]][^()\[\]【】]*)?[)\]】]/gi, ' ').replace(/\s(feat|ft)\.?\s.*$/i, ' ').replace(B, (m) => m.replace(/\s[-–—|\/]\s/g, ', '));
  const all = t.split(/\s+[-–—|\/]\s+/), seg = all.filter((x) => word(x) && !/\bcover(ed)?\b|커버/i.test(x) && !mine(x)), hit = seg.filter((x) => tk?.parts.some((p) => !p.s && p.w === word(x.replace(B, ' ')))), fit = hit.length === 1 ? hit : want ? seg.filter((x) => want.test(x.replace(B, ' '))) : []; t = fit.length === 1 ? fit[0] : seg.length && seg.length < all.length ? seg.join(' - ') : t;
  const out = trim(t.replace(B, ' ')), ins = [...t.matchAll(B)].map((m) => trim(m[1])).filter((x) => word(x) && !/アニメ|TV|\bO(P|ST)\b|\bED\b|主題|テーマ|映画|片|드라마|애니|[「『《]/i.test(x)), here = [out, ...ins].filter((x) => word(x) && tk?.parts.some((p) => p.w === word(x))), L = here.length ? here : [out, ...ins]; t = (want && L.find((x) => want.test(x))) || (here[0] ?? out) || t; t = trim(t.replace(/^[「『]([^」』]+)[」』]$/, '$1').replace(/\b(official|music|lyrics?)\s*(music\s*)?(video|mv)\b.*$/i, ''));
  return word(t) ? t : raw;
}
const songKey = (title, artist) => `${norm(title) || normLoose(title)}|${norm(artist) || normLoose(artist)}`;
module.exports = { tokens, workOf, tidy, korean, mains, hasArtist, artNames, trackNames, spanOf, word, evidence, queries, names, parseTitle, parseTimestamps, isMedley, isSongList, sim, norm, songKey, cleanChannel };
