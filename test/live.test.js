// 빠르기가 음원과 다른 라이브, 한 번 나온 가사는 거두지 않기
const test = require('node:test'), assert = require('node:assert'); const { refine, tempo, overlap } = require('../app/align'), { rig, text, B } = require('./rig');
const L = text(30, 3), lines = L.map((t, i) => ({ t: 10 + i * 5, text: t, kana: t })), sing = (at) => L.flatMap((t, i) => t.split(' ').map((w, k, a) => { const s = at(10 + i * 5), e = at(10 + (i + 1) * 5), d = ((e - s) * 0.8) / a.length; return { t0: s + k * d, t1: s + (k + 1) * d * 0.9, kana: w, text: w }; }));
for (const [name, k] of [['25% 느린 어쿠스틱', 1.25], ['15% 빠른 공연', 0.85], ['같은 빠르기', 1]]) test(`${name}: 1분만 들어도 나머지 줄을 1초 안으로 맞힌다`, () => {
  const at = (t) => 18 + t * k, H = sing(at).filter((h) => h.t1 < 18 + 70 * k), r = refine(lines, H, 400, true); assert.ok(Math.abs(r.b - k) < 0.02, '빠르기 ' + r.b); const bad = lines.filter((l, i) => Math.abs(r.lines[i].t - at(l.t)) > 1); assert.deepEqual(bad.map((l) => l.t), []);
});
test('중간에 빠르기가 바뀌면 방금 부른 쪽을 따른다', () => {
  const at = (t) => (t < 80 ? t * 1.25 : 100 + (t - 80) * 1), H = sing(at).filter((h) => h.t1 < 150), r = refine(lines, H, 300, true); const near = lines.map((l, i) => [l.t, Math.abs(r.lines[i].t - at(l.t))]).filter(([t]) => at(t) > 150 && at(t) < 172); assert.ok(near.length > 2); assert.ok(near.every(([, d]) => d < 1.3), JSON.stringify(near));
});
test('들은 말과 가사가 겹치는 정도', () => { const H = sing((t) => t).slice(0, 40); assert.ok(overlap(lines, H).r > 0.9); assert.ok(overlap(B.map((t) => ({ kana: t })).slice(0, 2), H).r < 0.3); assert.equal(tempo(lines, sing((t) => t)), 1); });
test('나오던 가사는 알아듣지 못하는 구간이 길어도 거두지 않는다', async () => {
  const seen = []; let hid = 0; await rig({ title: '다온 - 모래 기차 LIVE', channel: '다온', duration: 190, to: 185, ask: 'never', sung: [{ t0: 20, lines: B.slice(0, 14) }], on: { tick: (e, t) => { const v = e.view(); if (e.seg?.exact && v.lines) seen.push(t); if (seen.length && t < 160 && v.finding) hid++; } } }); assert.ok(seen.length, '가사가 나온다'); assert.equal(hid, 0, '"따라가고 있어요"로 되돌아가지 않는다');
});
