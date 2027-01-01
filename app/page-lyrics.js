// 웹 페이지·붙여넣은 글에서 가사만 골라낸다. 블로그에 흔한 [원문 / 독음 / 번역] 묶음도 알아본다.
const { isJapanese } = require('./reading'); const { sim } = require('./title');
const HAN = /[가-힣]/, KANJI = /[\u3400-\u9fff]/;
const JUNK = /copyright|©|저작권|댓글|공감|이웃|구독|카테고리|로그인|작사|작곡|편곡|作詞|作曲|編曲|歌詞|가사\s*(출처|번역)|출처|http|www\.|앨범|발매|재생|다운로드|\d{4}[.\-/]\s?\d{1,2}[.\-/]/i;

function pickLyrics(text, reader) {
  const raw = (text || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim());
  const ja = (l) => isJapanese(l) || (KANJI.test(l) && !HAN.test(l));
  const good = raw.map((l) => l && l.length <= 90 && !JUNK.test(l));
  const jaMode = raw.filter((l, i) => good[i] && isJapanese(l)).length >= 4;
  const is = (i) => good[i] && (jaMode ? ja(raw[i]) && !(HAN.test(raw[i]) && raw[i].replace(/[^가-힣]/g, '').length > raw[i].length * 0.3) : raw[i].length > 1);
  // 가사 줄이 가장 촘촘하게 모인 덩어리
  const idx = raw.map((_, i) => i).filter(is); if (idx.length < 4) return null;
  let best = null, s = 0;
  for (let k = 1; k <= idx.length; k++) if (k === idx.length || idx[k] - idx[k - 1] > 9) { if (!best || k - s > best[1] - best[0]) best = [s, k]; s = k; }
  const part = idx.slice(...best); if (part.length < 4) return null;
  const lines = [], fix = {};
  part.forEach((i, k) => {
    const m = raw[i].match(/^(.*?)\s*[(（]([가-힣 ,.!?~-]+)[)）]$/); const t = m ? m[1] : raw[i]; lines.push(t);
    if (!jaMode || !reader) return;
    // 바로 아래 한글 줄이 우리 독음과 비슷하면 사람이 적은 독음으로 보고 그쪽을 쓴다
    const cands = m ? [m[2]] : []; for (let j = i + 1; j < Math.min(i + 5, part[k + 1] ?? i + 5); j++) if (HAN.test(raw[j]) && !ja(raw[j])) cands.push(raw[j]);
    const mine = reader.read(t); const c = cands.map((x) => [near(x, mine), x]).sort((a, b) => b[0] - a[0])[0]; if (c && c[0] >= 0.5) fix[t] = c[1];
  });
  return { lines, fix, read: Object.keys(fix).length };
}
// 한글 독음끼리 비교: 받침·장음 표기 차이는 무시하고 초성·중성만
function near(a, b) {
  const f = (s) => [...s].filter((c) => HAN.test(c)).map((c) => { const x = c.charCodeAt(0) - 0xac00; const cho = Math.floor(x / 588), j = Math.floor((x % 588) / 28); return cho === 11 ? '' + j : ({ 1: 0, 15: 0, 4: 3, 16: 3, 8: 7, 17: 7, 13: 12, 14: 12 }[cho] ?? cho) + '.' + j; });
  const x = f(a), y = f(b); if (!x.length || !y.length) return 0; const d = Array.from({ length: y.length + 1 }, () => 0);
  for (let i = 1; i <= x.length; i++) { let p = 0; for (let j = 1; j <= y.length; j++) { const t = d[j]; d[j] = x[i - 1] === y[j - 1] ? p + 1 : Math.max(d[j], d[j - 1]); p = t; } }
  return (2 * d[y.length]) / (x.length + y.length);
}
module.exports = { pickLyrics, near };
