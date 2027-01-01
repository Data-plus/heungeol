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
const songKey = (title, artist) => `${norm(title) || normLoose(title)}|${norm(artist) || normLoose(artist)}`;
module.exports = { parseTitle, parseTimestamps, isMedley, sim, norm, songKey, cleanChannel };
