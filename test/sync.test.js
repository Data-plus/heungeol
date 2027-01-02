// "지금 이 줄"과 싱크 조절: 한 번 맞추면 그 뒤로 계속 맞아야 한다
const test = require('node:test'), assert = require('node:assert'); const { Store } = require('../app/store'), { rig, lrc, DB, A, B } = require('./rig');
const LIVE = '도윤 - 낡은 우산 (나래) Live cover. [가사]', MV = '다온 - 모래 기차 [Official MV]';
/** t0부터 5초마다 한 줄씩 부를 때, from초 뒤로 화면의 줄이 부르는 줄과 다른 초 */
const watch = (t0, lines, from) => { const bad = [], seen = new Set(); return { bad, tick: (e, t) => { const k = Math.floor((t - t0) / 5), s = Math.floor(t); if (t < from || seen.has(s) || k < 0 || k >= lines.length || (t - t0) % 5 < 1 || (t - t0) % 5 > 4) return; seen.add(s); const v = e.view().lines; if (v?.cur?.ko !== lines[k]) bad.push(`${s}초 ${v?.cur?.ko || '-'}`); } }; };
/** 그 줄이 시작되고 0.2초 뒤에 "지금 이 줄"을 누른다 */
const press = (times) => { const l = [...times]; return (e, t) => { while (l.length && t >= l[0][0] + 0.2) { const [, line] = l.shift(); e.syncHere(e.seg.lines.findIndex((x) => x.orig === line)); } }; };
async function play({ t0, lines = A, press: p, from, ...o }) { const w = watch(t0, lines, from), q = press(p); const r = await rig({ sung: [{ t0, lines }], duration: 300, ...o, on: { tick: (e, t, s) => { q(e, t); w.tick(e, t); o.tick?.(e, t, s); } } }); return { ...r, bad: w.bad }; }

test('앞부분 멘트가 15초보다 길어도 한 번 누르면 바로, 끝까지 맞는다', async () => {
  const { bad, e } = await play({ title: LIVE, t0: 70, press: [[75, A[1]]], from: 76, to: 215 }); assert.deepEqual(bad, []); assert.ok(e.seg.exact >= 3);
});
test('노래가 시작하자마자 눌러도 앱이 소리로 맞추는 동안 풀리지 않는다', async () => {
  for (const [t0, at] of [[14, 0], [22, 1], [40, 0], [130, 2]]) { const { bad } = await play({ title: LIVE, t0, press: [[t0 + at * 5, A[at]]], from: t0 + at * 5 + 1, to: t0 + 145 }); assert.deepEqual(bad, [], `${t0}초에 시작`); }
});
test('잘못 눌렀으면 다시 누른 쪽으로 바로 맞는다', async () => {
  const { bad } = await play({ title: LIVE, t0: 70, press: [[75, A[9]], [85, A[3]]], from: 86, to: 215 }); assert.deepEqual(bad, []);
});
test('정밀 싱크를 끈 사람도 한 번 누르면 끝까지 맞는다', async () => {
  const { bad } = await play({ title: LIVE, t0: 70, press: [[75, A[1]]], from: 76, to: 215, precise: false }); assert.deepEqual(bad, []);
});
test('누른 뒤에 음악 인식이 위치를 찾아내도 이중으로 밀리지 않는다', async () => {
  const hear = (t) => (t > 55 ? { status: 'match', key: 'k2', title: '모래 기차', artist: '다온', offset: t - 6 - 30 } : { status: 'error', code: 503 }); // 30초짜리 앞부분이 붙은 뮤직비디오
  const { bad, e } = await play({ title: MV, lines: B, t0: 40, press: [[45, B[1]]], from: 46, to: 180, hear }); assert.deepEqual(bad, []); assert.equal(e.seg.raw.source, 'audio'); assert.ok(Math.abs(e.seg.raw.offset - 30) < 0.3); assert.ok(Math.abs(e.adj()) < 1, String(e.adj()));
});
test('0.5초씩 미세 조절한 값도 앱이 소리로 맞춘 뒤에 또 더해지지 않는다', async () => {
  let n = 0; const { bad } = await play({ title: LIVE, t0: 13, press: [], from: 24, to: 155, tick: (e, t) => { if (t > 20 && n < 6) { n++; e.nudge(-0.5); } } }); assert.deepEqual(bad, []);
});
test('맞춰 둔 싱크는 다시 봐도 그대로고, 같은 노래의 다른 영상은 건드리지 않는다', async () => {
  const store = new Store(null); await play({ title: LIVE, t0: 70, press: [[75, A[1]]], from: 76, to: 100, precise: false, store }); const again = await play({ title: LIVE, t0: 70, press: [], from: 71, to: 215, precise: false, store }); assert.deepEqual(again.bad, []);
  const other = await play({ title: LIVE, id: 'w', t0: 10, press: [], from: 45, to: 150, precise: false, store }); assert.deepEqual(other.bad, []);
});
test('원곡 음원의 가사가 밀려 있어 고쳐 준 값은 같은 노래의 다른 영상에도 쓴다', async () => {
  const store = new Store(null), hear = (t) => ({ status: 'match', key: 'k2', title: '모래 기차', artist: '다온', offset: t - 6 }), o = { title: MV, lines: B, t0: 12, to: 60, hear, precise: false, store };
  await play({ ...o, press: [[32, B[4]]], from: 33 }); const { bad, e } = await play({ ...o, id: 'w', press: [], from: 30 }); assert.ok(Math.abs(e.adj() + 2) < 0.4, String(e.adj())); assert.deepEqual(bad, []);
});
test('1.4.1까지 15초에서 막혀 잘못 저장된 값은 쓰지 않는다', async () => {
  const store = new Store(null); store.data.adj['1'] = -15; const { bad, e } = await play({ title: LIVE, t0: 10, press: [], from: 45, to: 80, precise: false, store }); assert.equal(e.adj(), 0); assert.deepEqual(bad, []);
});
test('영상 길이를 모르는 채로 시작해도 배운 내용이 다음에 그대로 쓰인다', async () => {
  const store = new Store(null); const a = await play({ title: LIVE, t0: 70, press: [[75, A[1]]], from: 76, to: 120, late: 2, store }); assert.ok(a.e.seg.raw.to >= 299, String(a.e.seg.raw.to)); assert.deepEqual(a.bad, []);
  const s = store.video('v').segments[0]; s.to = 0; const b = await play({ title: LIVE, t0: 70, press: [], from: 71, to: 215, store }); assert.deepEqual(b.bad, [], '1.4.1에서 길이가 0으로 저장된 영상');
});
test('노래 방송: 멘트가 길어 늦게 부른 곡도 누르면 맞고, 노래가 끝날 때까지 가사가 나온다', async () => {
  const chapters = [{ start: 0, title: '인사' }, { start: 20, title: '나래 - 낡은 우산' }, { start: 400, title: '다온 - 모래 기차' }]; for (const precise of [false, true]) {
    const { bad } = await play({ title: '[노래 방송] 금요일 밤', duration: 1000, chapters, t0: 95, press: [[105, A[2]]], from: 106, to: 240, precise }); assert.deepEqual(bad, [], precise ? '정밀 싱크 켬' : '정밀 싱크 끔'); }
});
