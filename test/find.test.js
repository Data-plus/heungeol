// 제목으로 원곡 찾기. 노래·가수·영상 제목은 모두 시험용으로 지어낸 것이다
const test = require('node:test'), assert = require('node:assert'); const { Lyrics } = require('../app/lyrics'), { tokens, tidy, korean } = require('../app/title');
const ja = (n) => Array.from({ length: 12 }, (_, i) => `[00:${String(10 + i * 4).padStart(2, '0')}.00]${'あいうえおかきくけこさしすせそ'.slice(i % 8, (i % 8) + 5)}${n}の歌`).join('\n'), ko = (n) => Array.from({ length: 12 }, (_, i) => `[00:${String(10 + i * 4).padStart(2, '0')}.00]${n} 노래 ${'가나다라마바사아자차카타'[i]}줄`).join('\n');
const DB = [{ id: 1, trackName: 'ゆめのはし - Yume no Hashi', artistName: 'Minato', duration: 240, syncedLyrics: ja('夢') }, { id: 2, trackName: 'あさがた', artistName: 'Minato', duration: 200, syncedLyrics: ja('朝') }, { id: 3, trackName: '밤 산책', artistName: '가온밴드', duration: 210, syncedLyrics: ko('밤') }, { id: 4, trackName: '밤 산책', artistName: '누리', duration: 190, syncedLyrics: ko('별') }, { id: 5, trackName: 'あさがた (朝方) / 하늘 cover', artistName: '하늘 HANEUL', duration: 200, syncedLyrics: ja('朝') }];
const TUBE = [...Array.from({ length: 6 }, (_, i) => ['Minato - ゆめのはし (꿈의 다리) [가사/해석]', '채널' + i]), ['ゆめのはし', 'Minato'], ['Minato - あさがた', 'Minato'], ...Array.from({ length: 3 }, (_, i) => ['가온밴드 - 밤 산책', 'a' + i]), ...Array.from({ length: 3 }, (_, i) => ['누리 - 밤 산책 [가사]', 'b' + i])];
const rig = (down) => new Lyrics(async (url, opt) => { const u = new URL(url), has = (t, q) => q.toLowerCase().split(/\s+/).every((w) => t.toLowerCase().includes(w));
  if (u.hostname.includes('youtube')) { if (down) throw new Error('끊김'); const q = JSON.parse(opt.body).query, l = TUBE.filter(([t, c]) => q.toLowerCase().split(/\s+/).some((w) => w.length > 1 && `${t} ${c}`.toLowerCase().includes(w))); return { ok: true, json: async () => ({ contents: l.map(([t, c], i) => ({ videoRenderer: { videoId: t + c + i, title: { runs: [{ text: t }] }, ownerText: { runs: [{ text: c }] }, lengthText: { simpleText: '4:00' } } })) }) }; }
  return { ok: true, status: 200, json: async () => (u.hostname.includes('itunes') ? { results: [] } : DB.filter((r) => has(`${r.trackName} ${r.artistName}`, u.searchParams.get('q') || `${u.searchParams.get('track_name')} ${u.searchParams.get('artist_name')}`))) }; });
const look = (t, c, down) => rig(down).lookup(t, { upper: 245, channel: c });

test('번역된 제목의 커버: 다른 영상들의 제목으로 원곡을 찾고, 화면에는 한국어 제목을 쓴다', async () => {
  const l = await look('🎵 【꿈의 다리 - Minato】Live cover 하늘', '음색창고'); assert.equal(l[0].id, 1); assert.ok(l[0].conf >= 0.82 && !l[0].guess); assert.equal(l[0].title, 'ゆめのはし'); assert.equal(l[0].ko, '꿈의 다리');
});
test('부른 사람이 전에 올린 다른 커버를 이 노래로 착각하지 않는다', async () => {
  const l = await look('꿈의 다리 / 하늘(HANEUL) cover', '하늘 HANEUL'); assert.equal(l[0].id, 1);
});
test('이름이 같은 다른 노래가 있으면 단정하지 않고 둘 다 후보로 준다', async () => {
  const L = rig(), l = await L.lookup('밤 산책 cover 하늘', { upper: 245, channel: 'x' }); assert.ok(l[0].guess); const s = L.songs(l.filter((x) => x.guess), 3); assert.deepEqual(s.map((g) => g[0].id).sort(), [3, 4]);
});
test('유튜브 검색이 안 돼도 멈추지 않는다', async () => { const l = await look('꿈의 다리 - Minato cover', 'x', true); assert.ok(!l.some((x) => x.conf >= 0.82 && !x.guess)); });
test('제목을 덩어리로 나누고 부른 사람을 가린다', () => {
  const p = (t, c) => tokens(t, c).parts.map((x) => (x.s ? `<${x.t}>` : x.t)).join('|');
  assert.equal(p('🎵 【나라는 것 - Mrs. GREEN APPLE】Live cover 토키노 메리', '음색창고'), '나라는 것|mrs green apple|<토키노 메리>');
  assert.equal(p('만찬가(晩餐歌 / tuki.) | 아무개(AMU) Live Cover', '아무개 AMU'), '만찬가|晩餐歌|tuki|<아무개>|<amu>'); assert.equal(p('아무개 - Dance Hall Live cover. [가사]', '노래 저장소'), '아무개|dance hall');
});
test('등록된 이름을 화면에 쓸 만하게 다듬는다', () => {
  const J = 'かな', K = '가나'; for (const [a, b, c, d] of [['怪獣の花唄 - Kaiju No Hanauta', 'Vaundy', J, '怪獣の花唄'], ['Through the Night (밤편지)', 'IU', K, '밤편지'], ['Mrs. GREEN APPLE - 僕のこと', 'Mrs. GREEN APPLE', J, '僕のこと'], ['W / X / Y', 'Tani Yuuki', J, 'W / X / Y'], ['LEVEL5 -judgelight-', 'fripSide', J, 'LEVEL5 -judgelight-']]) assert.equal(tidy(a, b, c), d);
  assert.equal(korean(tokens('만찬가(晩餐歌) cover', 'x'), '晩餐歌', 'tuki.'), '만찬가');
});
test('작품명은 영상에 적힌 그대로 쓰고, 노래 제목은 작품명으로 착각하지 않는다', () => {
  const { workOf, tokens } = require('../app/title');
  assert.equal(workOf('스즈미야 하루히의 우울 삽입곡 - God knows...'), '스즈미야 하루히의 우울 삽입곡'); assert.equal(workOf('혼잣말 (에로망가 선생 OP)'), '에로망가 선생 OP');
  for (const t of ['버스커 버스커 - 벚꽃 엔딩', 'Ed Sheeran - Perfect', '아이유 - 밤편지', '도깨비 OST', '']) assert.equal(workOf(t), '', t);
  for (const t of ['버스커 버스커 - 벚꽃 엔딩', 'Ed Sheeran - Perfect']) assert.ok(tokens(t, '').parts.every((p) => !p.work), t); assert.ok(tokens('버스커 버스커 - 벚꽃 엔딩', '').parts.some((p) => p.t === '벚꽃 엔딩'));
});
test('공식 채널의 라이브: 채널 이름은 부른 사람이자 원곡 가수라 검색어에서 빼지 않는다', () => {
  const { tokens, queries } = require('../app/title'), q = (t, c) => queries(tokens(t, c)); assert.ok(q('Mrs. GREEN APPLE – GOOD DAY(第76回NHK紅白歌合戦 歌唱曲)【LIVE “BABEL no TOH” 2025 December Edit】', 'Mrs. GREEN APPLE').some((x) => /good day/.test(x) && /mrs green apple/.test(x)));
  assert.ok(tokens('토키노 메리 - 나라는 것 Live cover', '토키노 메리').parts.some((p) => p.s), '남의 노래를 부른 영상에서는 지금처럼 뺀다');
});
