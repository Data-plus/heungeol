// 처음 듣는 곡은 카드로 묻고, 틀린 곡은 물리거나 스스로 고친다
const test = require('node:test'), assert = require('node:assert'); const { Store } = require('../app/store'), { Lyrics } = require('../app/lyrics'), { sim } = require('../app/title'), { rig, lrc, text, DB, A, B } = require('./rig');
const MV = '다온 - 모래 기차 MV', hit = (o) => ({ status: 'match', key: 'k2', title: '모래 기차', artist: '다온', ...o }), song = (t) => hit({ offset: t - 6 });
/** 초마다 카드·가사가 나왔는지 적는다 */
async function run(o) { const at = []; const r = await rig({ title: MV, duration: 175, sung: [{ t0: 10, lines: B }], hear: song, ...o, on: { ...o.on, tick: (e, t, s) => { const v = e.view(); at.push({ t, ask: v.ask?.one ? v.ask.title : v.ask ? v.ask.picks.map((x) => x.title) : null, left: v.ask?.left, lines: v.lines?.cur?.orig || v.lines?.cur?.ko || (v.lines ? '' : null), finding: v.finding?.how, lost: v.lost }); o.on?.tick?.(e, t, s); } } }); return { ...r, at }; }
test('처음 듣는 곡은 카드 한 장으로 묻고, 대답이 없으면 8초 뒤에 시작한다', async () => {
  const { at } = await run({ to: 40 }); const q = at.filter((x) => x.ask); assert.equal(q[0].ask, '모래 기차'); assert.equal(q[0].left, 8); assert.ok(!q.some((x) => x.lines != null), '묻는 동안에는 가사가 나오지 않는다'); assert.ok(q.at(-1).t - q[0].t > 7.5 && q.at(-1).t - q[0].t < 8.6, `${q[0].t}~${q.at(-1).t}`);
  const first = at.find((x) => x.lines != null); assert.ok(first && first.t < 20, '그사이 위치도 찾아 두어서 바로 시작한다 ' + first?.t);
});
test('"맞아요"를 누르면 기다리지 않고, 다음부터는 묻지 않는다', async () => {
  const store = new Store(null); let did = 0; const a = await run({ to: 30, store, on: { tick: (e, t) => { if (!did && e.view().ask) { did = t; e.accept(); } } } }); assert.ok(a.at.filter((x) => x.ask).length <= 2); assert.ok(a.at.find((x) => x.lines != null));
  const b = await run({ to: 20, store, id: 'v2', title: '다온 - 모래 기차 라이브 클립' }); assert.ok(!b.at.some((x) => x.ask), '다른 영상이라도 들어 본 곡이면 묻지 않는다');
});
test('대답하지 않았어도 1분 넘게 들은 곡은 들어 본 곡이다. 잠깐 듣고 넘긴 곡은 다시 묻는다', async () => {
  const s1 = new Store(null), s2 = new Store(null); await run({ to: 90, store: s1 }); await run({ to: 30, store: s2 }); assert.ok(!(await run({ to: 15, store: s1, id: 'v2' })).at.some((x) => x.ask)); assert.ok((await run({ to: 15, store: s2, id: 'v2' })).at.some((x) => x.ask)); assert.ok((await run({ to: 15, store: s2 })).at.some((x) => x.ask), '같은 영상을 다시 열어도');
});
test('"묻지 않기"로 해 둔 사람에게는 묻지 않는다', async () => { assert.ok(!(await run({ to: 30, ask: 'never' })).at.some((x) => x.ask)); });
test('나오는 중에 "이 노래 아니에요"를 누르면 물리고, 다른 후보를 카드로 보여 준다. 같은 곡이 되돌아오지 않는다', async () => {
  DB.push({ id: 21, trackName: '초록 대문', artistName: '하람', duration: 170, syncedLyrics: lrc(A) }, { id: 22, trackName: '초록 대문', artistName: '도담', duration: 172, syncedLyrics: lrc(text(30, 9)) }); let did = 0, after = [];
  const { e, at } = await run({ title: '하람 - 초록 대문', channel: '하람', to: 90, sung: [], hear: () => ({ status: 'nomatch' }), on: { tick: (e, t) => { if (!did && t > 30) { did = t; assert.equal(e.seg.raw.artist, '하람'); e.reject(); } if (did) after.push(e.seg?.raw.lyricId); } } });
  const c = at.find((x) => x.t > did && Array.isArray(x.ask) ? true : x.t > did && x.ask); assert.ok(c, '카드가 나온다'); assert.ok(c.t - did < 2); assert.ok(!after.includes(21)); assert.ok(e.rec.rejected.length);
});
test('다른 후보가 없으면 바로 제목을 묻는다', async () => {
  let did = 0; const { at } = await run({ to: 60, hear: () => ({ status: 'nomatch' }), sung: [], on: { tick: (e, t) => { if (!did && t > 20) { did = t; e.reject(); } } } }); const l = at.find((x) => x.t > did && x.lost); assert.ok(l && l.t - did < 2, '제목 칸 ' + l?.t); assert.ok(!at.some((x) => x.t > did && x.lines != null));
});
test('들리는 말이 가사와 전혀 다르면 맞는 가사로 스스로 바꾼다', async () => {
  let z = 7; const rnd = (n) => (z = (z * 1103515245 + 12345) % 2147483648) % n, syl = () => String.fromCharCode(0xac00 + rnd(19) * 588 + rnd(21) * 28), C = text(30, 11), D = Array.from({ length: 30 }, () => Array.from({ length: 5 }, () => syl() + syl() + syl()).join(' ')); /* 말이 전혀 겹치지 않는 노래 */ DB.push({ id: 31, trackName: '은하 우체국', artistName: '이든', duration: 170, syncedLyrics: lrc(C) }, { id: 32, trackName: '파란 지붕', artistName: '이든', duration: 170, syncedLyrics: lrc(D) });
  const store = new Store(null); store.data.videos.v = { segments: [{ from: 0, to: 175, offset: 0, source: 'audio', verified: 2, title: '은하 우체국', artist: '이든', key: '은하우체국|이든', lyricId: 31, ldur: 170, st: '파란 지붕 (DOME TOUR 2030)', sa: '이든', shz: 'z1', adur: 170, seen: 5 }], rejected: [] }; store.data.lrc[31] = lrc(C);
  const { e, at } = await run({ title: '이든 - 파란 지붕 LIVE', channel: '이든', store, to: 80, sung: [{ t0: 10, lines: D }], hear: () => ({ status: 'nomatch' }) }); assert.equal(e.seg.raw.lyricId, 32); assert.ok(e.seg.exact > 3); assert.ok(!at.some((x) => x.t > 60 && x.lines == null));
});
test('길이만 맞는 다른 곡으로 바꾸지 않는다: 뒤에 똑같이 붙은 공연 이름은 증거가 아니다', async () => {
  assert.ok(sim('은하 우체국 (DOME TOUR 2030 "별")', '파란 지붕 (DOME TOUR 2030 ”별”)') < 0.5); assert.ok(sim('파란 지붕 (DOME TOUR 2030)', '파란 지붕') > 0.9);
  const l = new Lyrics(async () => ({ ok: true, status: 200, json: async () => [{ id: 1, trackName: 'The Pilot &lt;/3', artistName: 'A &amp; B', duration: 200, syncedLyrics: lrc(A) }] })); const r = await l.find([{ title: 'The Pilot </3', artist: 'A & B', w: 1 }], {}); assert.equal(r[0].title, 'The Pilot </3'); assert.equal(r[0].artist, 'A & B');
});
