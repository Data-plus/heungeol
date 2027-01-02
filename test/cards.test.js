// 카드가 떠 있는 동안에는 고르기 전까지 가사가 혼자 시작하지 않는다
const test = require('node:test'), assert = require('node:assert'); const { Store } = require('../app/store'), { rig, lrc, text, DB, A, B } = require('./rig');
const C = text(30, 7); DB.push({ id: 11, trackName: '등대 편지', artistName: '다온', duration: 170, syncedLyrics: lrc(C) }); // 카드에 없는, 가사도 다른 곡
const hit = (o) => ({ status: 'match', key: 'k2', title: '등대 편지', artist: '다온', ...o }), ASK = '가로등 (해솔) 커버';
/** 카드와 가사가 같이 나온 적이 있는지, 카드 내용이 어떻게 바뀌었는지 */
async function run(o) { const both = [], decks = []; const r = await rig({ duration: 200, ...o, on: { ...o.on, tick: (e, t, s) => { const v = e.view(); if (v.ask && v.lines) both.push(t.toFixed(1)); const k = JSON.stringify(v.ask?.picks?.map((x) => x.title + (x.heard ? '*' : ''))); if (k && k !== decks.at(-1)) decks.push(k); o.on?.tick?.(e, t, s); } } }); return { ...r, both, decks }; }
const known = () => { const s = new Store(null); s.data.known['등대편지|다온'] = { n: 1, title: '등대 편지', artist: '다온', lyricId: 11 }; return s; };

test('소리로 다른 곡을 찾으면 그 곡이 표시된 카드로 들어오고, 고르기 전에는 가사가 나오지 않는다', async () => {
  const { e, both, decks } = await run({ title: ASK, to: 40, store: known(), hear: (t) => hit({ offset: t - 6 }) }); assert.deepEqual(both, []); assert.equal(e.seg, null); assert.ok(e.ask); assert.equal(JSON.parse(decks.at(-1)).at(-1), '등대 편지*', '새 카드는 오른쪽에 놓인다'); assert.ok(JSON.parse(decks.at(-1)).slice(0, -1).every((x, i) => x === JSON.parse(decks[0])[i]), '있던 카드의 번호는 그대로다'); assert.ok(JSON.parse(decks.at(-1)).length <= 3);
});
test('표시된 카드를 고르면 그 자리에 맞춰 바로 시작한다', async () => {
  let did = 0, first = null; const { e, both } = await run({ title: ASK, to: 60, sung: [{ t0: 10, lines: C }], hear: (t) => hit({ offset: t - 6 }), on: { tick: (e, t) => { if (!did && e.ask?.picks?.at(-1).heard) { did = t; e.accept(e.ask.picks.length - 1); } if (did && e.view().lines) first ??= t; } } });
  assert.deepEqual(both, []); assert.ok(did); assert.equal(e.seg.raw.lyricId, 11); assert.equal(e.seg.raw.source, 'audio'); assert.ok(first - did < 0.3, `${did} → ${first}`);
});
test('카드에 이미 있는 곡이 들리면 자리는 그대로 두고 표시만 한다. "맞아요" 키는 그 곡을 고른다', async () => {
  let before; const { e, decks } = await run({ title: ASK, to: 30, hear: (t) => (t < 8 ? { status: 'nomatch' } : hit({ key: 'k4', title: '가로등', artist: '누리', offset: t - 6 })), on: { tick: (e, t) => { if (e.ask?.picks && t < 8) before = e.ask.picks.map((x) => x.artist); } } });
  const P = e.ask.picks; assert.deepEqual(P.map((x) => x.artist), before); assert.equal(P.filter((x) => x.heard).length, 1); assert.equal(P.find((x) => x.heard).artist, '누리'); assert.equal(decks.length, 2); e.accept(); assert.equal(e.seg.raw.artist, '누리');
});
test('카드를 무시하고 "없어요"를 누르면 표시된 곡도 다시 권하지 않는다', async () => {
  let did = 0; const { e, both } = await run({ title: ASK, to: 30, hear: (t) => hit({ offset: t - 6 }), on: { tick: (e) => { if (!did && e.ask?.picks?.at(-1).heard) { did = 1; e.reject(); } } } }); assert.equal(did, 1); assert.deepEqual(both, []); assert.ok(!e.seg);
});
test('본인 라이브 영상: 카드를 서둘러 띄우지 않고 소리부터 들어 본다', async () => {
  const { e, L, both } = await run({ title: '가로등 【LIVE 2025 December Edit】', channel: '다른이름', to: 40, duration: 230, hear: (t) => hit({ key: 'k4', title: '가로등', artist: '누리', offset: t - 6 }) }); assert.deepEqual(both, []); assert.ok(!L.some((x) => x.ask) || e.ask, JSON.stringify(L)); assert.ok(!(L.find((x) => x.ask)?.t < 5), JSON.stringify(L));
});
const ONE = { title: '다온 - 모래 기차 MV', channel: '다온', duration: 175, adur: 170, sung: [{ t0: 10, lines: A }] }, other = (t) => hit({ key: 'k9', title: '가로등', artist: '가온밴드', offset: t - 6 }), names = (e) => e.view().ask?.picks?.map((x) => x.title + (x.heard ? '*' : ''));
test('"이 노래 맞나요"에 답하기 전에 다른 노래가 들리면, 있던 카드 옆에 놓는다. 대답이 없으면 들린 쪽으로 시작한다', async () => {
  const seen = []; let start = null; const { e, both } = await run({ ...ONE, to: 45, hear: other, on: { tick: (e, t) => { const k = JSON.stringify(names(e)); if (k && k !== seen.at(-1)) seen.push(k); if (e.ask?.auto != null) assert.ok(e.view().ask.left <= 8 && e.view().ask.left >= 1); if (e.seg?.raw.title === '가로등') start ??= t; } } });
  assert.deepEqual(seen, ['["모래 기차"]', '["모래 기차","가로등*"]']); assert.deepEqual(both, []); assert.ok(start > 12 && start < 26, String(start)); assert.equal(e.seg.raw.artist, '가온밴드'); assert.equal(e.ask, null); assert.ok(!e.vid.medley);
});
test('옆에 놓인 뒤에도 처음 카드를 고를 수 있다', async () => {
  let did = 0; const { e } = await run({ ...ONE, to: 30, hear: other, on: { tick: (e) => { if (!did && names(e)?.length === 2) { did = 1; e.accept(0); } } } }); assert.equal(did, 1); assert.equal(e.seg.raw.title, '모래 기차'); assert.equal(e.seg.raw.lyricId, 2); assert.equal(e.ask, null);
});
test('세 장이 차 있으면 소리로 확인하지 못한 카드부터 빠진다. 같은 노래의 다른 표기로는 카드가 늘거나 이름이 바뀌지 않는다', async () => {
  const N = ['하나', '두리', '세나', '네모'], seen = []; N.forEach((a, i) => DB.push({ id: 50 + i, trackName: '처음 보는 골목 ' + a, artistName: a, duration: 170, syncedLyrics: lrc(text(30, 12 + i * 3)) }));
  try { await run({ ...ONE, to: 110, hear: (t) => { const i = Math.min(3, Math.floor(t / 24)); return hit({ key: 'h' + i, title: '처음 보는 골목 ' + N[i], artist: N[i], offset: t - 6 }); }, on: { tick: (e) => { const k = e.view().ask?.picks?.map((x) => x.artist).join(); if (k && k !== seen.at(-1)) seen.push(k); if (e.ask?.auto != null) e.ask.auto = 0; } } }); } finally { DB.splice(-4); }
  assert.deepEqual(seen, ['다온', '다온,하나', '다온,하나,두리', '하나,두리,세나', '두리,세나,네모']);
  DB.push({ id: 41, trackName: 'Sand Train', artistName: 'DAON', duration: 170, syncedLyrics: lrc(B) }); try { const k = new Set(); await run({ ...ONE, to: 20, hear: (t) => hit({ key: 'k2', title: 'Sand Train', artist: 'DAON', offset: t - 6 }), on: { tick: (e) => { const n = names(e); if (n) k.add(JSON.stringify(n)); } } }); assert.deepEqual([...k], ['["모래 기차"]']); } finally { DB.pop(); }
});
