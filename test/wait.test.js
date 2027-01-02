// 노래의 몇 초 지점인지 확인하기 전에는 가사를 흘리지 않는다
const test = require('node:test'), assert = require('node:assert'); const { Store } = require('../app/store'), { rig, lrc, DB, A, B } = require('./rig');
const LIVE = '도윤 - 낡은 우산 (나래) Live cover. [가사]', MV = '다온 - 모래 기차 [Official MV]';
/** 화면에 처음 줄이 나온 때, 부르는 줄과 다른 줄이 떠 있던 초들, 물어본 횟수 */
async function see({ t0, lines = A, when = (i) => t0 + i * 5, ...o }) { let first = null; const wrong = [], seen = new Set();
  const r = await rig({ sung: [{ t0, lines }], duration: 300, ...o, on: { tick: (e, t, s) => { const c = e.view().lines?.cur?.ko; if (c) first ??= t; const sec = Math.floor(t); if (c && !seen.has(sec)) { const k = lines.findLastIndex((_, i) => when(i) <= t), d = t - when(Math.max(0, k)); if (k < 0 ? t < when(0) - 1 : d > 1 && d < 4 && c !== lines[k]) { seen.add(sec); wrong.push(`${sec}초 ${c}`); } } o.tick?.(e, t, s); } } }); return { ...r, first, wrong, asks: r.L.filter((x) => x.ask).length }; }
const hit = (o) => ({ status: 'match', key: 'k2', title: '모래 기차', artist: '다온', ...o });

test('앞부분이 긴 뮤직비디오: 소리로 위치를 확인한 뒤에야 가사가 나온다', async () => {
  let n = 0; const { first, wrong, e, asks } = await see({ title: MV, lines: B, t0: 50, to: 120, hear: (t) => (t < 14 ? { status: 'nomatch' } : hit({ offset: t - 6 - 40 })) }); assert.deepEqual(wrong, []); assert.ok(first >= 48 && first < 52, String(first)); assert.equal(asks, 0); assert.ok(e._placed());
});
test('일반 음원은 첫 확인(10초 안팎)이 끝나면 바로 이어서 나온다', async () => {
  const { first, wrong } = await see({ title: MV, lines: B, t0: 10, to: 60, hear: (t) => hit({ offset: t - 6 }) }); assert.deepEqual(wrong, []); assert.ok(first < 11.5, String(first));
});
test('같은 노래의 라이브 버전이면 묻지 않고 그 버전으로 맞춘다', async () => {
  DB.push({ id: 9, trackName: '모래 기차 ~18회 공연 Ver.~(Live)', artistName: '다온', duration: 160, syncedLyrics: lrc(B, 12, 5) }); try {
    const { first, wrong, asks, e } = await see({ title: '다온 – 모래 기차【LIVE on TV “다온 18회 공연”】', lines: B, t0: 32, to: 110, adur: 160, hear: (t) => (t < 12 ? { status: 'nomatch' } : hit({ key: 'k9', title: '모래 기차 ~18회 공연 Ver.~(Live)', offset: t - 6 - 20 })) });
    assert.equal(asks, 0); assert.deepEqual(wrong, []); assert.equal(e.seg.raw.lyricId, 9); assert.ok(first > 30 && first < 34, String(first)); } finally { DB.pop(); }
});
test('제목 표기가 달라도 가사가 같은 곡이면 묻지 않는다', async () => {
  DB.push({ id: 8, trackName: 'Sand Train', artistName: 'DAON', duration: 170, syncedLyrics: lrc(B) }); try { const { asks, wrong, e } = await see({ title: MV, lines: B, t0: 30, to: 70, hear: (t) => hit({ title: 'Sand Train', artist: 'DAON', offset: t - 6 - 20 }) }); assert.equal(asks, 0); assert.deepEqual(wrong, []); assert.ok(e._placed()); } finally { DB.pop(); }
});
test('그래도 다른 노래가 들리면 지금까지처럼 물어본다', async () => {
  const { asks } = await see({ title: MV, lines: A, t0: 10, to: 40, hear: (t) => hit({ key: 'k1', title: '낡은 우산', artist: '나래', offset: t - 6 }) }); assert.equal(asks, 1);
});
test('커버: 멘트가 길어도 그동안 가사가 혼자 흘러가지 않고, 부르기 시작하면 따라잡는다', async () => {
  for (const t0 of [12, 60, 120]) { const { first, wrong } = await see({ title: LIVE, t0, to: t0 + 145 }); assert.deepEqual(wrong, [], String(t0)); assert.ok(first > t0 && first < t0 + 30, `${t0}초에 시작, 처음 나온 때 ${first}`); }
});
test('기다리는 동안 "지금 이 줄"을 누르면 바로 시작한다', async () => {
  let did = 0; const { first, wrong } = await see({ title: LIVE, t0: 60, to: 200, tick: (e, t) => { if (!did && t >= 65.2) { did = 1; e.syncHere(e.seg.lines.findIndex((l) => l.orig === A[1])); } } }); assert.deepEqual(wrong, []); assert.ok(first < 65.4, String(first));
});
test('소리로 확인할 길이 없으면 영영 기다리지 않는다. 다시 볼 때는 바로 나온다', async () => {
  const store = new Store(null), o = { title: LIVE, t0: 10, precise: false, store }; const a = await see({ ...o, to: 90 }); assert.ok(a.first > 12 && a.first < 50, String(a.first)); const b = await see({ ...o, to: 20 }); assert.ok(b.first < 11, String(b.first));
});
test('정밀 싱크를 켰는데도 끝내 못 맞추는 커버는 충분히 들어 본 뒤에 보여 준다', async () => {
  const store = new Store(null), o = { title: LIVE, t0: 10, lines: A, sung: [{ t0: 10, lines: A.map(() => '라라라 라라 라라라') }], duration: 190, store }; const a = await see({ ...o, to: 185 }); assert.ok(a.first > 120 && a.first < 175, String(a.first)); const b = await see({ ...o, to: 20 }); assert.ok(b.first < 11, String(b.first));
});
test('음악 인식 서버가 계속 안 되면 노랫소리로 맞춘다', async () => {
  const { first, wrong } = await see({ title: MV, lines: B, t0: 20, to: 165, hear: () => ({ status: 'error', code: 503 }) }); assert.deepEqual(wrong, []); assert.ok(first && first < 110, String(first));
});
test('위치를 찾는 동안에는 진행 표시가 나오고, 찾으면 가사로 바뀐다', async () => {
  const p = []; let gap = 0, both = 0; await see({ title: LIVE, t0: 20, to: 90, ask: 'never', tick: (e) => { const v = e.view(); if (v.finding) p.push(v.finding.p); if (v.finding && v.lines) both++; if (e.seg && !v.finding && !v.lines && !e._placed()) gap++; } });
  assert.ok(p.length > 100); assert.equal(both, 0); assert.equal(gap, 0); assert.ok(p.every((x, i) => !i || x >= p[i - 1]), '게이지가 뒤로 가지 않는다'); assert.ok(Math.max(...p) <= 0.92 && Math.max(...p) > 0.4);
});
test('잘 맞은 곡은 계속 받아쓰지 않는다: 음원은 그만 듣고, 커버는 가끔만 확인한다', async () => {
  const count = async (o) => { let n = 0; const r = await see({ ...o, tick: (e) => { if (!e.cnt) { e.cnt = 1; const f = e.asr.run; e.asr.run = (...a) => { n++; return f(...a); }; } } }); return { ...r, n }; };
  const a = await count({ title: MV, lines: B, t0: 10, duration: 175, to: 172, hear: (t) => hit({ offset: t - 6 }) }); assert.ok(a.n <= 3, '음원 ' + a.n); assert.deepEqual(a.wrong, []);
  const b = await count({ title: LIVE, t0: 20, duration: 190, to: 186 }); assert.ok(b.n <= 11, '커버 ' + b.n); assert.deepEqual(b.wrong, []);
});
