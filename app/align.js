// 시각이 없는 가사를 노래 소리에 맞춘다.
// 음성 인식이 받아쓴 [시각, 글자]와 가사를 둘 다 발음(모음·자음 단위)으로 바꿔 순서를 지키며 짝지은 뒤 줄마다 시작 시각을 얻는다.
const A = { ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o', カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko', ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go', サ: 'sa', シ: 'si', ス: 'su', セ: 'se', ソ: 'so', ザ: 'za', ジ: 'zi', ズ: 'zu', ゼ: 'ze', ゾ: 'zo', タ: 'ta', チ: 'ti', ツ: 'tu', テ: 'te', ト: 'to', ダ: 'da', ヂ: 'zi', ヅ: 'zu', デ: 'de', ド: 'do', ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no', ハ: 'ha', ヒ: 'hi', フ: 'hu', ヘ: 'he', ホ: 'ho', バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo', パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po', マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo', ヤ: 'ya', ユ: 'yu', ヨ: 'yo', ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro', ワ: 'wa', ヲ: 'o', ン: 'n', ヴ: 'bu', ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo', ッ: '', ー: '' };
function morae(kana) {
  const out = [];
  for (const c of kana.toLowerCase()) {
    if (c in A) { if (!A[c]) continue; if ('ァィゥェォャュョ'.includes(c) && out.length) { const p = out[out.length - 1]; out[out.length - 1] = p.slice(0, -1) + A[c].slice(-1); } else out.push(A[c]); }
    else if (/[a-z가-힣]/.test(c)) { if (/[aeiou가-힣]/.test(c) || !out.length) out.push(c); else if (/[aeiou]$/.test(out[out.length - 1]) || out[out.length - 1].length > 1) out.push(c); }
  }
  return out;
}
const sub = (a, b) => (a === b ? 2 : a.slice(-1) === b.slice(-1) ? 0.3 : a[0] === b[0] && a.length > 1 && b.length > 1 ? 0 : -1.2);

/** lines: [{text, kana}], heard: [{t0, t1, kana}] (곡 기준 초), dur: 곡 길이 */
function align(lines, heard, dur, near = null) {
  const L = [], own = []; lines.forEach((l, i) => morae(l.kana).forEach((m, k) => { L.push(m); own.push([i, k]); }));
  const H = [], ht = [];
  for (const h of heard) { const m = morae(h.kana); m.forEach((x, k) => { H.push(x); ht.push(h.t0 + ((h.t1 - h.t0) * (k + 0.1)) / m.length); }); }
  const n = L.length, m = H.length; if (!n || !m) return lines.map(() => ({ t: null, conf: 0 }));
  // 가사 전체에서 대략 어디쯤인지 (후렴 반복 구분용)
  const prior = (i, j) => -Math.min(1.2, Math.max(0, Math.abs((i / n) * 0.84 + 0.07 - ht[j] / dur) - 0.1) * 5);
  // 줄 시각을 이미 아는 경우: 각 글자가 불릴 법한 때에서 멀어지면 감점
  const guess = near && own.map(([i, k]) => near[i] + k * 0.17);
  const W = m + 1, S = new Float32Array((n + 1) * W), B = new Uint8Array((n + 1) * W);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const d = S[(i - 1) * W + j - 1] + sub(L[i - 1], H[j - 1]) + (guess ? -Math.min(4, Math.max(0, Math.abs(guess[i - 1] - ht[j - 1]) - 1.3) * 1.6) : prior(i, j - 1)), u = S[(i - 1) * W + j] - 0.12, l = S[i * W + j - 1] - 0.35;
      let b = d, k = 1; if (u > b) { b = u; k = 2; } if (l > b) { b = l; k = 3; }
      S[i * W + j] = b; B[i * W + j] = k;
    }
  }
  let bi = n, bj = m; for (let i = 0; i <= n; i++) if (S[i * W + m] > S[bi * W + bj]) bi = i;
  const hit = new Map();
  for (let i = bi, j = bj; i > 0 && j > 0;) { const k = B[i * W + j]; if (k === 1) { if (L[i - 1] === H[j - 1]) hit.set(i - 1, ht[j - 1]); i--; j--; } else if (k === 2) i--; else j--; }
  const res = lines.map(() => ({ pts: [], n: 0 }));
  own.forEach(([i, k], x) => { res[i].n++; if (hit.has(x)) res[i].pts.push([k, hit.get(x)]); });
  return res.map((r) => {
    const conf = r.n ? r.pts.length / r.n : 0; if (r.pts.length < 2 || conf < 0.3) return { t: null, conf };
    const [k0, t0] = r.pts[0], [k1, t1] = r.pts[r.pts.length - 1]; const rate = k1 > k0 ? Math.max(0.07, Math.min(0.5, (t1 - t0) / (k1 - k0))) : 0.18;
    return { t: t0 - k0 * rate, end: t1 + (r.n - k1) * rate, conf, k0, n: r.n, pts: r.pts };
  });
}

/** 못 맞춘 줄은 앞뒤 줄 사이를 글자 수 비율로 채운다 */
function fill(lines, al, dur) {
  const len = lines.map((l) => Math.max(2, morae(l.kana).length)); const t = al.map((a) => a.t);
  for (let i = 1, last = -1; i < t.length; i++) { for (let k = i - 1; k >= 0; k--) if (t[k] != null) { last = t[k]; break; } if (t[i] != null && t[i] <= last) t[i] = null; }
  const known = t.map((x, i) => (x == null ? -1 : i)).filter((i) => i >= 0); if (!known.length) return null;
  // 아직 못 들은 뒤쪽은 지금까지 부른 빠르기로 짐작한다
  const rs = []; for (let k = 1; k < known.length; k++) if (known[k] === known[k - 1] + 1) { const r = (t[known[k]] - t[known[k - 1]]) / len[known[k - 1]]; if (r < 0.8) rs.push(r); }
  rs.sort((a, b) => a - b); const per = rs.length >= 2 ? rs[rs.length >> 1] : 0.28, out = t.slice();
  for (let i = known[0] - 1; i >= 0; i--) out[i] = Math.max(0.1 * i, out[i + 1] - len[i] * per);
  for (let k = 0; k < known.length; k++) {
    const a = known[k], b = known[k + 1]; 
    if (b == null) { for (let i = a + 1; i < t.length; i++) out[i] = Math.min(dur - 0.1 * (t.length - i), out[i - 1] + len[i - 1] * per); break; }
    const tot = len.slice(a, b).reduce((x, y) => x + y, 0); let acc = 0; for (let i = a + 1; i < b; i++) { acc += len[i - 1]; out[i] = t[a] + ((t[b] - t[a]) * acc) / tot; }
  }
  return out;
}
/** 글자마다 시각이 붙은 받아쓰기 → 낱말(가나)마다 시각. 한자는 앞뒤 글자와 함께 읽어야 발음이 맞는다 */
function spoken(c, reader) {
  const out = []; let g = [];
  const flush = () => {
    if (!g.length) return; const at = []; for (const y of g) { for (let i = 0; i < y.text.length; i++) at.push([y.t0 + ((y.t1 - y.t0) * i) / y.text.length, y.t0 + ((y.t1 - y.t0) * (i + 1)) / y.text.length]); }
    let p = 0; for (const w of reader.parts(g.map((y) => y.text).join(''))) { const a = at[p], b = at[p + w.s.length - 1]; p += w.s.length; if (a && b && w.k) out.push({ t0: a[0], t1: Math.max(b[1], a[0] + 0.05), kana: w.k, text: w.s }); } g = [];
  };
  for (const y of c) { if (g.length && y.t0 - g[g.length - 1].t1 > 0.6) flush(); g.push(y); } flush(); return out;
}

const mid = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
const EARLY = 0.4; // 사람이 찍은 싱크 가사는 실제 노래보다 평균 0.4초쯤 이르다

/**
 * 사람이 찍은 줄 시각을 실제로 들린 시각으로 고친다.
 * lines: [{t, text, kana}] → [{t(노래가 시작되는 때), end, ok, kf}]  ok=소리로 확인한 줄, kf=글자별 진행
 */
function refine(lines, heard, dur) {
  const plain = lines.map((l) => ({ t: l.t + EARLY, ok: false })); const idx = lines.map((l, i) => (l.text ? i : -1)).filter((i) => i >= 0);
  const src = idx.map((i) => lines[i]); if (!heard.length || src.length < 3) return { lines: plain, shift: EARLY, n: 0 };
  const a = heard[0].t0 - 1, b = heard[heard.length - 1].t1 + 1;
  // 1) 가사 전체가 크게 밀려 있는지
  const free = align(src, heard, dur).map((x, i) => (x.t != null && x.conf > 0.6 ? x.t - src[i].t : null)).filter((x) => x != null);
  let g = 0; if (free.length >= 3) { const m = mid(free); if (mid(free.map((x) => Math.abs(x - m))) < 0.5 && Math.abs(m) > 1) g = m; }
  // 2) 제 위치 근처에서 줄별로 다시 짝짓기
  const al = align(src, heard, dur, src.map((l) => l.t + g + (g ? 0 : EARLY)));
  const cand = al.map((x, i) => (x.t != null && x.conf >= 0.5 && x.k0 <= 3 ? x.t - src[i].t : null)); const ds = cand.filter((x) => x != null); if (ds.length < 2) return { lines: plain, shift: EARLY, n: 0 };
  const all = mid(ds);
  const ok = cand.map((d, i) => { // 앞뒤 줄들과 동떨어진 값은 버린다
    if (d == null) return null; const nb = []; for (let k = Math.max(0, i - 3); k <= Math.min(cand.length - 1, i + 3); k++) if (k !== i && cand[k] != null) nb.push(cand[k]);
    return nb.length >= 2 ? (Math.abs(d - mid(nb)) <= 0.85 ? d : null) : al[i].conf >= 0.65 && Math.abs(d - g - (g ? 0 : EARLY)) <= 0.8 ? d : null;
  });
  const out = plain; let last = -9;
  src.forEach((l, i) => {
    const near = []; for (let w = 1; w < 7 && near.length < 3; w++) for (const k of [i - w, i + w]) if (ok[k] != null) near.push(ok[k]);
    const d = ok[i] ?? (near.length ? mid(near) : all); let t = Math.max(0, l.t + d); if (t < last + 0.25) t = last + 0.25; last = t;
    const o = (out[idx[i]] = { t, ok: ok[i] != null });
    if (o.ok) { const x = al[i]; o.end = x.end; const kf = []; for (const [k, pt] of x.pts) { const f = k / x.n; if (pt > t && (!kf.length || (f > kf[kf.length - 1][0] + 0.08 && pt > kf[kf.length - 1][1] + 0.05))) kf.push([+f.toFixed(3), +(pt - t).toFixed(2)]); } o.kf = kf; }
  });
  lines.forEach((l, i) => { if (!l.text) { const p = out[i - 1], n = out[i + 1]; out[i] = { t: Math.min(Math.max(l.t + (p ? p.t - lines[i - 1].t : all), (p?.end ?? p?.t ?? 0) + 0.3), (n?.t ?? 1e9) - 0.2), ok: false }; } });
  return { lines: out, shift: all, n: ok.filter((x) => x != null).length, span: [a, b] };
}

const toLrc = (lines, ts) => lines.map((l, i) => { const t = Math.max(0, ts[i]); return `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]${l.text}`; }).join('\n');
module.exports = { spoken, refine, EARLY, align, fill, morae, toLrc };
