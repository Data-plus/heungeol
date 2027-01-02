// 시각이 없는 가사를 노래 소리에 맞춘다.
// 음성 인식이 받아쓴 [시각, 글자]와 가사를 둘 다 발음(모음·자음 단위)으로 바꿔 순서를 지키며 짝지은 뒤 줄마다 시작 시각을 얻는다.
const A = { ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o', カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko', ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go', サ: 'sa', シ: 'si', ス: 'su', セ: 'se', ソ: 'so', ザ: 'za', ジ: 'zi', ズ: 'zu', ゼ: 'ze', ゾ: 'zo', タ: 'ta', チ: 'ti', ツ: 'tu', テ: 'te', ト: 'to', ダ: 'da', ヂ: 'zi', ヅ: 'zu', デ: 'de', ド: 'do', ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no', ハ: 'ha', ヒ: 'hi', フ: 'hu', ヘ: 'he', ホ: 'ho', バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo', パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po', マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo', ヤ: 'ya', ユ: 'yu', ヨ: 'yo', ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro', ワ: 'wa', ヲ: 'o', ン: 'n', ヴ: 'bu', ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo', ッ: '', ー: '' };
// 한글은 첫소리+가운뎃소리로. 받침과 된소리, ㅐ·ㅔ 같은 차이는 노래에서 잘 안 들려서 같게 본다
const CHO = 'ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅔㅑㅖㅓㅔㅕㅖㅗㅘㅚㅚㅛㅜㅝㅚㅟㅠㅡㅣㅣ';
function morae(kana) {
  const out = [];
  for (const c of kana.toLowerCase()) {
    if (c >= '가' && c <= '힣') { const x = c.charCodeAt(0) - 0xac00; out.push(CHO[Math.floor(x / 588)] + JUNG[Math.floor((x % 588) / 28)]); continue; }
    if (c in A) { if (!A[c]) continue; if ('ァィゥェォャュョ'.includes(c) && out.length) { const p = out[out.length - 1]; out[out.length - 1] = p.slice(0, -1) + A[c].slice(-1); } else out.push(A[c]); }
    else if (/[a-z]/.test(c)) { if (/[aeiou]/.test(c) || !out.length) out.push(c); else if (/[aeiou]$/.test(out[out.length - 1]) || out[out.length - 1].length > 1) out.push(c); }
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
  for (const y of c) { if (/[가-힣]/.test(y.text)) { flush(); out.push({ t0: y.t0, t1: Math.min(Math.max(y.t1, y.t0 + 0.05), y.t0 + 1 + y.text.length * 1.2), kana: y.text, text: y.text }); continue; } // 한국어는 낱말마다 이미 시각이 있다
    if (g.length && y.t0 - g[g.length - 1].t1 > 0.6) flush(); g.push(y); } flush(); return out;
}

/**
 * 커버·라이브가 원곡보다 몇 초 밀렸는지 투표로 찾는다. 들린 두 글자가 가사의 같은 두 글자를 가리킬 때마다
 * (들린 시각 - 가사 시각)에 한 표씩. 몇 낱말을 잘못 들어도 맞는 값에 표가 몰린다.
 * 후렴처럼 똑같은 가사가 반복되면 표가 비슷하게 갈리므로 near에 가까운 쪽을 고른다.
 */
function vote(src, heard, near = 0) {
  const at = new Map(); src.forEach((l, i) => { const m = morae(l.kana), r = Math.min(0.45, Math.max(0.08, (((src[i + 1]?.t ?? l.t + 6) - l.t) * 0.85) / Math.max(1, m.length))); for (let k = 0; k + 1 < m.length; k++) { const g = m[k] + m[k + 1]; if (!at.has(g)) at.set(g, []); at.get(g).push([l.t + k * r, i, 1 / (1 + k * 0.06)]); } });
  const H = []; for (const h of heard) { const m = morae(h.kana); m.forEach((x, k) => H.push([x, h.t0 + ((h.t1 - h.t0) * (k + 0.1)) / m.length])); }
  const v = []; for (let j = 0; j + 1 < H.length; j++) { if (H[j + 1][1] - H[j][1] > 1.6) continue; const p = at.get(H[j][0] + H[j + 1][0]); if (p) for (const [t, i, w] of p) v.push([H[j][1] - t, w / Math.sqrt(p.length), H[j][1], i]); }
  if (!v.length) return null; v.sort((a, b) => a[0] - b[0]);
  const W = 1.4, win = []; for (let a = 0, b = 0, w = 0; b < v.length; b++) { w += v[b][1]; while (v[b][0] - v[a][0] > W) w -= v[a++][1]; win.push([w, a, b]); }
  const best = Math.max(...win.map((x) => x[0])), pick = win.filter((x) => x[0] >= best * 0.82).sort((x, y) => Math.abs((v[x[1]][0] + v[x[2]][0]) / 2 - near) - Math.abs((v[y[1]][0] + v[y[2]][0]) / 2 - near))[0];
  const c = (v[pick[1]][0] + v[pick[2]][0]) / 2, peak = win.filter((x) => Math.abs((v[x[1]][0] + v[x[2]][0]) / 2 - c) < 1.5).sort((x, y) => y[0] - x[0])[0], on = v.slice(peak[1], peak[2] + 1);
  let acc = 0, g = on[0][0]; for (const x of on) { acc += x[1]; if (acc >= peak[0] / 2) { g = x[0]; break; } }
  return { g, q: peak[0], heard: H.length, n: new Set(on.map((x) => x[2])).size, lines: new Set(on.map((x) => x[3])), times: on.map((x) => x[2]) };
}
/** 밀린 정도가 서로 다른 토막들. 1절만 부르고 건너뛰는 식으로 구성이 바뀌면 그 뒤는 남은 소리로 다시 투표한다 */
function pieces(src, heard, early = false) {
  const found = []; let rest = heard; // 점수가 충분하거나, 들은 게 적어도 그중 많은 부분이 한곳을 가리키면 믿는다
  while (found.length < 4 && rest.length >= 4) { const v = vote(src, rest, found[0]?.g ?? 0); /* early: 막 부르기 시작해 들은 게 한두 줄뿐이어도, 그 대부분이 한곳만 가리키면 그 자리로 본다 */ const one = early && !found.length && v && v.heard <= 60 && v.n >= 8 && v.q >= 4 && v.q >= v.heard * 0.25; if (!one && (!v || v.n < 8 || v.lines.size < 2 || !(v.q >= 6 || (!found.length && v.q >= 4 && v.q >= v.heard * 0.16)))) break; found.push(v); rest = rest.filter((h) => !v.times.some((t) => Math.abs(t - h.t0) < 5)); }
  return found;
}
/** 줄마다 밀린 정도 */
function shifts(src, heard) {
  const found = pieces(src, heard, true); if (!found.length) return null;
  return src.map((_, i) => { let b = null; for (const v of found) for (const k of v.lines) { const d = Math.abs(k - i); if (!b || d < b[0]) b = [d, v.g]; } return b[1]; });
}

const warp = (L, b) => (b === 1 ? L : L.map((l) => ({ ...l, t: l.t * b })));
/**
 * 라이브·어쿠스틱처럼 빠르기가 음원과 다른 경우, 몇 배로 늘려 부르는지 찾는다(1.25면 25% 느리게).
 * 빠르기가 맞으면 들린 글자들이 한 토막으로 모이고, 틀리면 여러 토막으로 흩어진다. 지금까지의 빠르기(prev)보다 뚜렷하게 나을 때만 바꾼다
 */
function tempo(src, heard, prev = 1) {
  const pow = (b) => pieces(warp(src, b), heard, true).reduce((a, v, i) => a + v.q * 0.35 ** i, 0), at = new Map(), ask = (b) => { b = Math.round(b * 1000) / 1000; if (!at.has(b)) at.set(b, pow(b)); return at.get(b); }, one = ask(1), was = ask(prev);
  for (let b = 0.7; b < 1.5; b += 0.025) ask(b); const top = () => [...at].sort((x, y) => y[1] - x[1])[0]; for (const d of [0.012, 0.006]) { const [b] = top(); ask(b - d); ask(b + d); }
  const [b, q] = top(); return q > Math.max(one, was) * 1.2 + 2 ? b : one >= was * 0.95 ? 1 : prev;
}
const mid = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
const EARLY = 0.4; // 사람이 찍은 싱크 가사는 실제 노래보다 평균 0.4초쯤 이르다

/**
 * 사람이 찍은 줄 시각을 실제로 들린 시각으로 고친다.
 * lines: [{t, text, kana}] → [{t(노래가 시작되는 때), end, ok, kf}]  ok=소리로 확인한 줄, kf=글자별 진행
 * hint: 사람이 "지금 이 줄"로 알려 준 밀린 정도(초)
 * loose: 커버·라이브처럼 전주 길이나 구성이 원곡과 다른 경우. 밀린 정도를 구간마다 따로 보고, 부르지 않은 줄은 skip으로 표시한다
 * prev: 바로 앞에 맞춘 결과(loose일 때). 빠르기(b)를 이어받는다
 */
function refine(lines, heard, dur, loose = false, hint = null, prev = null) {
  if (!loose) return fit(lines, heard, dur, false, hint); const src = lines.filter((l) => l.text); if (src.length < 3 || heard.length < 4) return { ...fit(lines, heard, dur, true, hint), b: 1 };
  let b = tempo(src, heard, prev?.b || 1), f = fit(warp(lines, b), heard, dur, true, hint);
  /* 줄 단위로 맞춘 결과에서 남은 빠르기 차이를 마저 잰다. 앞으로 부를 줄을 멀리까지 맞히려면 1%도 중요하다 */
  for (let k = 0; k < 2; k++) { const P = f.lines.map((y, i) => (y.ok ? [lines[i].t, y.t] : null)).filter(Boolean), s = []; if (P.length < 6) break; for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1]; if (dx > 12 && Math.abs(dy - b * dx) < 1 + 0.05 * dx) s.push(dy / dx); } /* 사이에 멘트나 간주가 끼어 벌어진 줄끼리는 견주지 않는다 */ if (s.length < 8) break; const m = mid(s); if (Math.abs(m / b - 1) < 0.004 || Math.abs(m / b - 1) > 0.08) break; const g = fit(warp(lines, m), heard, dur, true, hint); if (g.n < f.n) break; b = m; f = g; }
  /* 중간에 빠르기가 바뀌는 라이브: 방금 부른 50초만 따로 재서 더 잘 맞으면, 그 뒤에 부를 줄은 그쪽을 따른다 */
  const end = heard[heard.length - 1].t1, near = heard.filter((h) => h.t0 > end - 50), rest = near.some((h, i) => i && h.t0 - near[i - 1].t1 > 9); /* 멘트나 간주가 끼어 있으면 느린 노래처럼 보인다 */ if (near.length >= 8 && near.length < heard.length * 0.8 && !rest) {
    const c = tempo(src, near, b), from = end - 50, cnt = (x) => x.lines.filter((y) => y.ok && y.t > from).length; if (Math.abs(c / b - 1) > 0.03) { const g = fit(warp(lines, c), near, dur, true, null), i0 = g.lines.findIndex((y) => y.ok); if (i0 >= 0 && cnt(g) > cnt(f) + 1) { f = { ...f, n: f.n + 1, lines: f.lines.map((y, i) => (i < i0 ? y : g.lines[i])) }; for (let i = i0 - 1; i >= 0; i--) if (!f.lines[i].skip && f.lines[i].t > f.lines[i0].t - 0.25) f.lines[i] = { ...f.lines[i], t: Math.max(0, f.lines[i0].t - 0.25), ok: false, skip: !!lines[i].text }; b = c; } }
  }
  return { ...f, b };
}
function fit(lines, heard, dur, loose, hint) {
  const plain = lines.map((l) => ({ t: l.t + EARLY, ok: false })); const idx = lines.map((l, i) => (l.text ? i : -1)).filter((i) => i >= 0);
  const src = idx.map((i) => lines[i]); if (!heard.length || src.length < 3) return { lines: plain, shift: EARLY, n: 0 };
  const a = heard[0].t0 - 1, b = heard[heard.length - 1].t1 + 1;
  // 1) 가사 전체가 크게 밀려 있는지
  const all0 = align(src, heard, dur).map((x, i) => (x.t != null && x.conf > 0.6 ? x.t - src[i].t : null)), free = all0.filter((x) => x != null);
  const at0 = loose && shifts(src, heard), gs = loose ? at0 || (hint != null ? src.map(() => hint) : null) : null; if (loose && !gs) return { lines: plain, shift: EARLY, n: 0 };
  let g = 0; if (!loose && free.length >= 3) { const m = mid(free); if (mid(free.map((x) => Math.abs(x - m))) < 0.5 && Math.abs(m) > 1) g = m; } if (!loose && !g && Math.abs(hint || 0) > 1) g = hint;
  // 2) 제 위치 근처에서 줄별로 다시 짝짓기
  const base = (i) => (gs ? gs[i] : g || EARLY), al = align(src, heard, dur, src.map((l, i) => l.t + base(i)));
  const cand = al.map((x, i) => (x.t != null && x.conf >= 0.5 && x.k0 <= 3 ? x.t - src[i].t : null)); const ds = cand.filter((x) => x != null); if (ds.length < (at0 ? 1 : 2)) return { lines: plain, shift: EARLY, n: 0 };
  const all = mid(ds);
  const ok = cand.map((d, i) => { // 앞뒤 줄들과 동떨어진 값은 버린다
    if (d == null) return null; const nb = []; for (let k = Math.max(0, i - 3); k <= Math.min(cand.length - 1, i + 3); k++) if (k !== i && cand[k] != null && (!gs || Math.abs(gs[k] - gs[i]) < 0.9)) nb.push(cand[k]);
    return nb.length >= 2 ? (Math.abs(d - mid(nb)) <= 0.85 ? d : null) : al[i].conf >= 0.65 && Math.abs(d - base(i)) <= 0.8 ? d : null;
  });
  const out = plain; let last = -9;
  const skip = new Set(); if (gs) { // 소리로 확인한 줄 사이에 들어갈 자리가 없는 줄 = 건너뛴 가사
    const at = src.map((l, i) => l.t + (ok[i] ?? gs[i])), sure = ok.map((d, i) => (d != null ? i : -1)).filter((i) => i >= 0);
    src.forEach((l, i) => { if (ok[i] != null) return; const p = sure.filter((k) => k < i).pop(), n = sure.find((k) => k > i); if ((n != null && at[i] > at[n] - 0.6) || (p != null && at[i] < at[p] + 0.6)) skip.add(i); });
  }
  src.forEach((l, i) => {
    if (skip.has(i)) { out[idx[i]] = { t: Math.max(0, last), ok: false, skip: true }; return; }
    const near = []; for (let w = 1; w < 7 && near.length < 3; w++) for (const k of [i - w, i + w]) if (ok[k] != null) near.push(ok[k]);
    const d = ok[i] ?? (gs ? (near.length && Math.abs(mid(near) - gs[i]) < 1.3 ? mid(near) : gs[i]) : near.length ? mid(near) : all); let t = Math.max(0, l.t + d); if (t < last + 0.25) t = last + 0.25; last = t;
    const o = (out[idx[i]] = { t, ok: ok[i] != null });
    if (o.ok) { const x = al[i]; o.end = x.end; const kf = []; for (const [k, pt] of x.pts) { const f = k / x.n; if (pt > t && (!kf.length || (f > kf[kf.length - 1][0] + 0.08 && pt > kf[kf.length - 1][1] + 0.05))) kf.push([+f.toFixed(3), +(pt - t).toFixed(2)]); } o.kf = kf; }
  });
  lines.forEach((l, i) => { if (!l.text) { const p = out[i - 1], n = out[i + 1]; out[i] = { t: Math.min(Math.max(l.t + (p ? p.t - lines[i - 1].t : all), (p?.end ?? p?.t ?? 0) + 0.3), (n?.t ?? 1e9) - 0.2), ok: false }; } });
  return { lines: out, shift: all, n: ok.filter((x) => x != null).length, span: [a, b] };
}

/** 들린 말이 이 가사에서 나온 것인지: 이어진 글자 세 개 토막 가운데 가사에도 있는 비율(r)과 토막 수(n). 시각은 보지 않는다. 맞는 가사는 보통 0.6, 엉뚱한 가사는 0.05 안팎이다 */
function overlap(lines, heard) {
  const tri = (m) => m.slice(2).map((_, i) => m[i] + m[i + 1] + m[i + 2]), S = new Set(tri(lines.flatMap((l) => morae(l.kana)))); let run = [], end = -9, n = 0, k = 0; const flush = () => { for (const g of tri(run)) { n++; if (S.has(g)) k++; } run = []; };
  for (const h of heard) { if (h.t0 - end > 1.6) flush(); run.push(...morae(h.kana)); end = h.t1; } flush(); return { r: n ? k / n : 0, n };
}
const toLrc = (lines, ts) => lines.map((l, i) => { const t = Math.max(0, ts[i]); return `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]${l.text}`; }).join('\n');
module.exports = { spoken, refine, overlap, vote, shifts, tempo, EARLY, align, fill, morae, toLrc };
