// 카드로 묻는 동안에도 뒤에서 미리 듣고 맞춰 둔다: 고르고 나서 기다리지 않게
const test = require('node:test'), assert = require('node:assert'); const { refine } = require('../app/align'), { rig, reader, A, B } = require('./rig');
/** 카드가 뜬 뒤 yes초에 대답한다. 반환: 물어본 때, 대답한 때, 가사가 나온 때, 틀린 줄이 떠 있던 초 */
async function wait({ t0, lines = A, yes = 1, pick = 0, ...o }) {
  let ask = null, ans = null, show = null; const wrong = [], secs = [];
  const r = await rig({ sung: [{ t0, lines }], duration: 190, ...o, on: { tick: (e, t) => {
    if (!secs.length) { const f = e.capture; e.capture = (s) => { secs.push(s); return f(s); }; secs.push(0); }
    const v = e.view(); if (v.ask) { ask ??= t; if (ans == null && t >= ask + yes) { ans = t; e.accept(pick); } } const c = v.lines?.cur?.ko; if (!c) return; show ??= t;
    const k = lines.findLastIndex((_, i) => t0 + i * 5 <= t), d = t - t0 - k * 5; if (k >= 0 && d > 1 && d < 4 && c !== lines[k]) wrong.push(`${Math.floor(t)}초 ${c}`); } } });
  return { ...r, ask, ans, show, wrong, secs };
}
test('커버 카드에 늦게 대답해도, 그사이 맞춰 둔 가사가 바로 나온다', async () => {
  const { ask, ans, show, wrong } = await wait({ title: '가로등 (해솔) 커버', t0: 12, yes: 20, to: 70 }); assert.ok(ask < 2, String(ask)); assert.ok(ans > 20 && show - ans < 2, `누르고 ${show - ans}초`); assert.deepEqual(wrong, []);
});
test('커버는 부르기 시작하고 15초 안에 가사가 나온다', async () => {
  for (const t0 of [5, 9, 14, 30]) { const { show, wrong } = await wait({ title: '도윤 - 낡은 우산 (나래) Live cover. [가사]', t0, to: t0 + 60 }); assert.ok(show - t0 < 15, `${t0}초에 시작해 ${show}초에 나옴`); assert.deepEqual(wrong, [], String(t0)); }
});
test('앞에 장면이 길게 붙은 공식 영상: 노래가 들리면 그 자리부터 나온다', async () => {
  for (const at of [22, 30]) { const { show, wrong } = await wait({ title: '다온 - 모래 기차 [Official MV]', lines: B, t0: at + 10, duration: 180 + at, to: at + 60, hear: (t) => (t < at + 6 ? { status: 'nomatch' } : { status: 'match', key: 'k2', title: '모래 기차', artist: '다온', offset: t - 6 - at }) }); assert.ok(show && show < at + 16, `${at}초부터 노래, ${show}초에 나옴`); assert.deepEqual(wrong, [], String(at)); }
});
test('제목에 곡 이름이 없으면 4초만 듣고 물어본다', async () => {
  const { ask, secs } = await wait({ title: '오늘의 영상', lines: B, t0: 10, to: 20, hear: (t) => ({ status: 'match', key: 'k2', title: '모래 기차', artist: '다온', offset: t - 6 }) }); assert.equal(secs[1], 4); assert.ok(ask < 6, String(ask));
});
test('카드에 대답하지 않고 둔 커버는 1분 남짓까지만 미리 받아쓴다', async () => {
  let n = 0; await rig({ title: '가로등 (해솔) 커버', sung: [{ t0: 12, lines: A }], duration: 290, to: 280, on: { tick: (e) => { if (e.cnt) return; e.cnt = 1; const f = e.asr.run; e.asr.run = (...a) => { n++; return f(...a); }; } } }); assert.ok(n > 3 && n <= 16, String(n));
});
test('한 줄만 들어도 가사에서 한곳만 가리키면 자리를 안다. 다른 노래의 가사로는 맞았다고 하지 않는다', async () => {
  await reader.init(); const mk = (W) => W.map((text, i) => ({ t: 10 + i * 5, text, kana: reader.kana(text) })), a = mk(A), b = mk(B), heard = [6, 7].flatMap((i) => A[i].split(' ').map((w, k) => ({ t0: a[i].t + 33 + k * 0.8, t1: a[i].t + 33.7 + k * 0.8, kana: reader.kana(w) })));
  const one = refine(a, heard.slice(0, 5), 200, true); assert.ok(one.lines.some((l) => l.ok)); assert.ok(Math.abs(one.lines[6].t - a[6].t - 33) < 0.6, String(one.lines[6].t - a[6].t)); assert.ok(!refine(b, heard, 200, true).lines.some((l) => l.ok));
});
test('카드가 떠 있을 때 영상을 건너뛰어도 카드는 그대로 있다', async () => {
  for (const title of ['가로등 (해솔) 커버', '도윤 - 낡은 우산 (나래) Live cover. [가사]']) { let did = 0, gone = 0, left = 0; await rig({ title, sung: [{ t0: 40, lines: A }], duration: 190, to: 40, on: { tick: (e, t, jump) => { if (!did && t > 3 && e.view().ask) { did = t; jump(20); left = 80; } else if (left > 0 && left--) gone += !e.view().ask; } } }); assert.ok(did); assert.equal(gone, 0, title); }
});
