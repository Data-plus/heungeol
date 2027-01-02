// 뒤로 갔다 돌아오기, 광고, 잘못 누른 노래 되돌리기. 유튜브가 잠깐 보내는 어긋난 길이·시각을 그대로 흉내 낸다
const test = require('node:test'), assert = require('node:assert'); const { Engine, Store, Lyrics, reader, fake } = require('./rig'), { songKey } = require('../app/title');
const S = [{ t0: 0, len: 170, key: 'k2', title: '모래 기차', artist: '다온' }, { t0: 170, len: 200, key: 'k3', title: '가로등', artist: '가온밴드' }, { t0: 370, len: 170, key: 'k1', title: '낡은 우산', artist: '나래' }];
async function stage(title, dur, songs = S) {
  await reader.init(); let now = 1e9; const store = new Store(null), pend = [], c = { id: 'aaaaaaaaaa1', title, t: 0, dur, on: true }, seen = []; for (const x of songs) store.data.known[songKey(x.title, x.artist)] = { n: 1, title: x.title, artist: x.artist };
  const hear = (t) => { const s = c.id === 'aaaaaaaaaa1' && songs.find((x) => t >= x.t0 && t < x.t0 + x.len); return s ? { status: 'match', key: s.key, title: s.title, artist: s.artist, offset: t - s.t0 } : { status: 'nomatch' }; }; let at = 0;
  const e = new Engine({ store, reader, asr: { downloaded: true, busy: false, run: async () => [] }, settings: { lead: 0.8, askMode: 'new', precise: false }, lyrics: new Lyrics(fake), trackDuration: async () => 170, now: () => now, recognize: async () => hear(at), capture: (sec) => new Promise((ok) => pend.push({ now, sec, ok, t: c.t, id: c.id })) });
  const say = (o = {}) => e.onState({ videoId: c.id, title: c.title, channel: '도윤', description: '', chapters: [], duration: c.dur, t: c.t, ts: now, rate: 1, paused: !c.on, ...o });
  const go = async (sec, o = {}) => { for (let i = 0; i < sec * 20; i++) { if (i % 20 === 0) say(o); now += 50; if (c.on) c.t += 0.05; for (const p of pend.splice(0)) { if (now < p.now + p.sec * 1000) { pend.push(p); continue; } at = p.t; p.ok(p.id === c.id && c.on && !o.ad ? { videoId: p.id, pcm: Buffer.alloc(p.sec * 32000, 1), t: p.t } : null); } e.tick(); if (e.seg) seen.push(e.seg.raw.title); for (let k = 0; k < 4; k++) await new Promise((r) => setImmediate(r)); } };
  return { e, c, go, say, store, name: () => e.seg?.raw.title || null, seen };
}
for (const [name, ad] of [['뒤로 갔다가 앞 영상을 거쳐 돌아와도', 0], ['돌아올 때 광고가 먼저 나와도', 15]]) test(`${name} 모음 영상의 노래를 이어 간다`, async () => {
  const { e, c, go, say, name: cur } = await stage('비 오는 날 듣기 좋은 노래', 3600); c.t = 300; await go(45); assert.equal(cur(), '가로등');
  Object.assign(c, { id: 'bbbbbbbbbb2', title: '누리 - 어떤 노래', t: 345, dur: 3600 }); say(); Object.assign(c, { t: 0, dur: 210 }); await go(6);
  Object.assign(c, { id: 'aaaaaaaaaa1', title: '비 오는 날 듣기 좋은 노래' }); say(); /* 아직 앞 영상의 길이와 시각 */ if (ad) { Object.assign(c, { t: 0, dur: ad }); await go(ad, { ad: true }); say(); } Object.assign(c, { t: 349, dur: 3600 });
  await go(3); assert.equal(cur(), '가로등'); assert.equal(e.vid.duration, 3600); assert.ok(e.vid.medley); await go(50); assert.equal(cur(), '낡은 우산 (Old Umbrella)', '다음 곡도 찾는다'); assert.equal(e.lost, null);
});
test('광고가 도는 동안에는 나오던 곡의 자리를 잃지 않는다', async () => {
  const { e, c, go, seen } = await stage('다온 - 모래 기차 [Official MV]', 190, [{ ...S[0], t0: 10 }]); await go(40); const raw = e.seg.raw, t = c.t; seen.length = 0; Object.assign(c, { t: 0, dur: 15 }); await go(15, { ad: true }); assert.ok(Math.abs(e.pos() - t) < 1); Object.assign(c, { t, dur: 190 }); await go(3); assert.equal(e.seg.raw, raw); assert.equal(raw.to, 190); assert.equal(e.vid.duration, 190); assert.deepEqual([...new Set(seen)], [raw.title]);
});
test('잘못 안 영상 길이는 진짜 길이가 오면 바로잡는다. 생방송처럼 길이가 늘어나는 영상은 그대로 둔다', async () => {
  const { e, c, go } = await stage('다온 - 모래 기차 [Official MV]', 15, [{ ...S[0], t0: 10 }]); await go(2); c.dur = 190; await go(4); assert.equal(e.vid.duration, 190); await go(20); assert.equal(e.seg.raw.to, 190);
  const v = e.vid; for (let i = 0; i < 8; i++) { c.dur += 1; await go(1); } assert.equal(e.vid, v);
});
test('다른 노래를 찾아보는 동안 지금 노래는 그대로이고, 바꾼 뒤에도 되돌릴 수 있다', async () => {
  const { e, go, store, name: cur } = await stage('다온 - 모래 기차 [Official MV]', 190, [{ ...S[0], t0: 10 }]); await go(30); const raw = e.seg.raw, known = { ...store.data.known }; await e.others(); const l = await e.find('가로등 누리'); assert.equal(e.seg.raw, raw);
  assert.ok(await e.take(l.find((x) => x.artist === '누리').id, true)); assert.equal(cur(), '가로등'); assert.ok(e.canUndo); await go(20); assert.equal(cur(), '가로등', '물린 곡이 되돌아오지 않는다');
  assert.ok(e.bring()); await go(2); assert.equal(e.seg.raw, raw); assert.deepEqual(store.data.known, known); assert.deepEqual(e.rec.rejected, []); assert.ok(!e.canUndo && e.view().lines);
});
test('지우고 다시 듣기를 잘못 눌러도 되돌릴 수 있다', async () => {
  const { e, go } = await stage('다온 - 모래 기차 [Official MV]', 190, [{ ...S[0], t0: 10 }]); await go(30); const raw = e.seg.raw; await e.notThis(); assert.equal(e.seg, null); await go(4); assert.ok(e.bring()); await go(10); assert.equal(e.seg.raw, raw); assert.equal(e.ask, null); assert.equal(e.lost, null); await go(95); assert.equal(e.seg.raw, raw);
});
test('앨범 그림을 찾아봐도 없으면 그 영상의 썸네일을 쓴다', async () => {
  const { e, go } = await stage('다온 - 모래 기차 [Official MV]', 190, [{ ...S[0], t0: 10 }]); await go(5); assert.equal(e.view().song.art, 'https://i.ytimg.com/vi/aaaaaaaaaa1/maxresdefault.jpg'); assert.equal(e.seg.raw.art ?? null, null); e.seg.raw.art = 'https://is1-ssl.mzstatic.com/a/500x500bb.jpg'; assert.match(e.view().song.art, /mzstatic/);
});
test('모음 영상에서 같은 곡의 위치가 도중에 달라져도 멈추지 않고 그 자리부터 이어 간다', async () => {
  const cutAt = 330, { e, go, c } = await stage('비 오는 날 듣기 좋은 노래', 3600, [{ ...S[0], t0: 290, len: cutAt - 290 }, { ...S[0], t0: 310, len: 400 }]); c.t = 300; await go(90); const v = e.view();
  assert.equal(e.rec.segments.length, 2); assert.ok(Math.abs(e.seg.raw.offset - 310) < 1); assert.ok(v.lines && v.wide, '줄과 가사 폭이 그대로 남아 있다'); assert.ok(e.seg.lrc);
});
test('화면을 만들다 탈이 나도 곡을 다시 띄워 이어 간다', async () => {
  const { e, go, name: cur } = await stage('다온 - 모래 기차 [Official MV]', 190, [{ ...S[0], t0: 10 }]); await go(30); const was = cur(); e.seg.lines = [null]; assert.throws(() => e.tick()); e.heal(); await go(2); assert.equal(cur(), was); assert.ok(e.view().lines);
});
