// 일시정지: 멈춘 동안에는 듣지도 찾지도 띄우지도 않고, 다시 시작하면 바로 이어진다
const test = require('node:test'), assert = require('node:assert'); const { rig, fake, A, B } = require('./rig');
const MV = '다온 - 모래 기차 [Official MV]', hear = (t) => ({ status: 'match', key: 'k2', title: '모래 기차', artist: '다온', offset: t - 6 });
/** off~on초 동안 멈춘다. jump: 멈춘 사이에 영상을 이만큼 건너뛴다 */
async function rest(off, on, { jump = 0, ...o }) {
  const busy = { cap: 0, net: 0, asr: 0 }, seen = []; let back = null, done = 0, still = null; const all = { ...busy }, net = (...a) => { all.net++; return fake(...a); };
  const r = await rig({ sung: [{ t0: 10, lines: B }], to: on + 30 + jump, hear, net, ...o, on: { tick: (e, t, go) => {
    if (!e.wrapped) { e.wrapped = 1; const c = e.capture, a = e.asr.run; e.capture = (s) => { all.cap++; return c(s); }; e.asr.run = (...x) => { all.asr++; return a(...x); }; }
    if (!done && t >= off) { done = 1; assert.equal(e.pause(), true); still = { ...all }; if (jump) go(jump); return; }
    if (done === 1) { const v = e.view(); if (v.lines || v.ask || v.finding || v.song || v.lost) seen.push(t); if (t >= on + jump) { done = 2; for (const k in busy) busy[k] = all[k] - still[k]; assert.equal(e.detail().off, true); assert.equal(e.detail().song, null); assert.equal(e.pause(), false); } return; }
    if (done === 2 && back == null && e.view().lines) back = t - on - jump; } } }); return { ...r, busy, seen, back };
}
const none = { cap: 0, net: 0, asr: 0 };
test('나오던 노래를 멈추면 아무것도 하지 않고, 다시 시작하면 바로 이어진다', async () => {
  const r = await rest(30, 60, { title: MV }); assert.deepEqual(r.busy, none); assert.deepEqual(r.seen, []); assert.ok(r.back < 0.2, String(r.back)); const k = Math.floor((r.e.pos() - 10) / 5); assert.ok(k > 10);
});
test('멈춘 사이에 영상을 건너뛰어도 그 자리부터 나온다', async () => { const r = await rest(30, 40, { title: MV, jump: 60 }); assert.deepEqual(r.busy, none); assert.ok(r.back < 0.5, String(r.back)); });
test('노래를 찾던 중에 멈춰도, 다시 시작하면 처음부터 찾는다', async () => {
  for (const off of [0.05, 2, 5]) { const r = await rest(off, off + 20, { title: MV }); assert.deepEqual(r.busy, none, String(off)); assert.deepEqual(r.seen, []); assert.ok(r.back != null && r.back < 20, `${off}초에 멈춤: ${r.back}`); }
});
test('커버곡을 받아쓰던 중에도 바로 멈춘다', async () => {
  const r = await rest(14, 40, { title: '도윤 - 낡은 우산 (나래) Live cover. [가사]', sung: [{ t0: 10, lines: A }], hear: () => ({ status: 'nomatch' }) }); assert.deepEqual(r.busy, none); assert.deepEqual(r.seen, []); assert.ok(r.back != null && r.back < 20, String(r.back));
});
test('멈춘 사이에 다른 영상으로 넘어가면, 그 영상은 다시 시작할 때 처음 들여다본다', async () => {
  let n = 0, was = null; const seen = []; await rig({ title: MV, sung: [{ t0: 10, lines: B }], to: 60, hear, net: (...a) => { n++; return fake(...a); }, on: { tick: (e, t) => {
    if (!e.did && t > 25) { e.did = 1; e.pause(true); was = n; } if (e.did === 1) { e.onState({ videoId: 'w', title: '가로등 (해솔) 커버', channel: '해솔', duration: 200, chapters: [], t: t - 25, ts: e.now(), rate: 1 }); if (t > 45) { e.did = 2; assert.equal(n, was); assert.equal(e.vid.id, 'v'); e.pause(false); seen.push(e.vid.id, e.seg); } } } } }); assert.deepEqual(seen, ['w', null]); assert.ok(n > was);
});
test('카드를 띄워 둔 채 영상이나 흥얼을 오래 멈춰도 카드는 그대로 있다', async () => {
  for (const how of ['영상', '흥얼']) { let step = 0, at = 0, kept = null; await rig({ title: '가로등 (해솔) 커버', sung: [{ t0: 300, lines: A }], duration: 190, to: 110, on: { tick: (e) => { const s = e.st;
    if (!step && e.view().ask) { step = 1; at = e.now(); if (how === '흥얼') e.pause(true); } if (step !== 1) return; if (how === '영상') e.onState({ ...s, paused: true, t: 1, ts: e.now() }); if (e.now() - at > 90000) { step = 2; if (how === '흥얼') e.pause(false); kept = e.view().ask?.picks?.length; } } } }); assert.equal(step, 2); assert.equal(kept, 2, how); }
});
test('안내에 적는 단축키는 바꿔 둔 키를 따른다', () => {
  const { Engine, Store } = require('./rig'), e = (keys) => new Engine({ store: new Store(null), settings: { keys } });
  assert.equal(e({ slower: 'Control+Alt+Left', faster: 'Control+Alt+Right' })._hot('. 밀리면 ', 'slower', 'faster'), '. 밀리면 Ctrl+Alt+←/→'); assert.equal(e({ slower: 'F7', faster: 'F8' })._hot('. 밀리면 ', 'slower', 'faster'), '. 밀리면 F7/F8'); assert.equal(e({ no: null })._hot('. 다른 노래면 ', 'no'), '');
});
