// 시계·소리·서버를 모두 가짜로 바꿔서 판단 흐름만 확인한다. 가사는 시험용으로 지어낸 것이다
const test = require('node:test'), assert = require('node:assert');
const { Engine } = require('../app/engine'), { Store } = require('../app/store'), { Reader } = require('../app/reading'), { Lyrics } = require('../app/lyrics'); const reader = new Reader();
const WORDS = '바람 구름 노을 우산 기차 편지 창문 골목 커피 라디오 계단 신발 달력 안경 모자 화분 시계 지도 연필 거울 양말 접시 수첩 단추 리본 등대 파도 모래 조개 갈매기'.split(' ');
const text = (n, seed) => Array.from({ length: n }, (_, i) => `${WORDS[(i * 7 + seed) % 30]} 위에 ${WORDS[(i * 11 + seed * 3) % 30]} 하나 ${WORDS[(i * 13 + seed * 5 + 4) % 30]}`);
const lrc = (ls, t0 = 10, gap = 5) => ls.map((l, i) => `[${String(Math.floor((t0 + i * gap) / 60)).padStart(2, '0')}:${((t0 + i * gap) % 60).toFixed(2).padStart(5, '0')}]${l}`).join('\n');
const A = text(30, 1), B = text(30, 2);
const DB = [{ id: 1, trackName: '낡은 우산 (Old Umbrella)', artistName: 'NARAE (나래)', duration: 170, syncedLyrics: lrc(A) }, { id: 2, trackName: '모래 기차', artistName: '다온', duration: 170, syncedLyrics: lrc(B) }, { id: 3, trackName: '가로등', artistName: '가온밴드', duration: 200, syncedLyrics: lrc(A) }, { id: 4, trackName: '가로등', artistName: '누리', duration: 210, syncedLyrics: lrc(B) }, { id: 5, trackName: '노래하는 도윤 모음', artistName: '도윤', duration: 200, syncedLyrics: lrc(B) }];
const fake = async (url) => { const u = new URL(url), q = (u.searchParams.get('q') || `${u.searchParams.get('track_name')} ${u.searchParams.get('artist_name')}`).toLowerCase().split(/\s+/); const body = u.hostname.includes('itunes') ? { results: [] } : DB.filter((r) => q.every((w) => `${r.trackName} ${r.artistName}`.toLowerCase().replace(/[()]/g, ' ').split(/\s+/).includes(w))); return { ok: true, status: 200, json: async () => body }; };
/** sung: [{t0, lines}] = 영상의 그 시각부터 부르는 줄들(5초 간격). hear(t) = 그때 음악 인식 결과 */
async function rig({ title, channel = '도윤', duration = 190, chapters = [], from = 0, to, sung = [], hear = () => ({ status: 'nomatch' }), on = {}, net = fake, ask = 'new', store = new Store(null) }) {
  await reader.init(); let now = 1e9; let jump = 0; const t = () => from + jump + (now - 1e9) / 1000, L = [], pend = []; let heard = 0;
  const asr = { downloaded: true, busy: false, run: async (pcm) => { const a = pcm.readInt32LE(0) / 100, n = pcm.length / 32000, out = []; for (const s of sung) s.lines.forEach((l, i) => l.split(' ').forEach((w, k) => { const x = s.t0 + i * 5 + k * 0.8; if (x >= a && x < a + n) out.push({ a: x - a, b: x - a + 0.7, text: w }); })); return out; } };
  const e = new Engine({ store, reader, asr, settings: { lead: 0.8, askMode: ask, precise: true }, lyrics: new Lyrics(net), trackDuration: async () => 170, now: () => now, recognize: async () => { heard++; return { ...hear(t()) }; }, capture: (sec) => new Promise((ok) => pend.push({ t: t(), sec, ok })) });
  e.on('ask', (c) => { L.push({ t: t(), ask: c.title, again: !!c.again }); on.ask?.(e, c, L); });
  for (let i = 0; t() < to; i++) { if (i % 20 === 0) e.onState({ videoId: 'v', title, channel, duration, chapters, t: t(), ts: now, rate: 1 }); now += 50;
    for (const p of pend.splice(0)) { if (t() < p.t + p.sec) { pend.push(p); continue; } const pcm = Buffer.alloc(p.sec * 32000); for (let k = 0; k < p.sec; k++) pcm.writeInt32LE(Math.round((p.t + k) * 100), k * 32000); p.ok({ videoId: 'v', pcm, t: p.t }); }
    e.tick(); const n = e.view().note; if (n && n !== L.at(-1)?.note) L.push({ t: t(), note: n }); on.tick?.(e, t(), (d) => { jump += d; e.onState({ videoId: 'v', title, channel, duration, chapters, t: t(), ts: now, rate: 1 }); }); for (let k = 0; k < 6; k++) await new Promise((r) => setImmediate(r)); }
  return { e, L, heard: () => heard };
}
const at = (e, line) => e.seg.lines.find((l) => l.orig === line)?.t + e.seg.raw.offset;

test('커버 영상: 부른 사람이 앞에 있어도 괄호 속 원곡을 찾고, 늦게 시작한 노래에 싱크를 맞춘다', async () => {
  const { e, L } = await rig({ title: '도윤 - 낡은 우산 (나래) Live cover. [가사]', sung: [{ t0: 32, lines: A }], to: 75 });
  assert.equal(e.seg.raw.lyricId, 1); assert.equal(L.filter((x) => x.ask).length, 0); assert.ok(e.seg.exact >= 3); for (const i of [0, 5, 20]) assert.ok(Math.abs(at(e, A[i]) - (32 + i * 5)) < 0.7, `${i}번째 줄 ${at(e, A[i])}`);
});
test('제목은 같은데 가수를 모르면 후보를 한꺼번에 보여 주고, 고른 곡을 띄운다', async () => {
  let picks; const { e, L } = await rig({ title: '가로등 (해솔) 커버', to: 30, on: { ask: (e) => { picks = e.ask.picks.map((c) => c.title + '/' + c.artist); setTimeout(() => e.accept(1), 0); } } });
  assert.equal(L.filter((x) => x.ask).length, 1); assert.ok(picks.length >= 2 && picks.length <= 3, String(picks)); assert.ok(e.seg && picks[1].startsWith(e.seg.raw.title), String(picks)); assert.equal(e.store.video('v').rejected.length, 0);
});
test('후보가 다 아니라고 하면 바로 제목을 적어 달라고 한다', async () => {
  let at = null; const { e, L } = await rig({ title: '가로등 (해솔) 커버', to: 30, on: { ask: (e) => setTimeout(() => e.reject(), 0), tick: (e, t) => { if (e.lost) at ??= t; } } });
  assert.equal(L.filter((x) => x.ask).length, 1); assert.ok(at < 10, String(at)); assert.ok(!e.seg); assert.equal(e.detail().lost.q.includes('가로등'), true);
});
test('아무 단서도 없는 커버 영상은 1분 안에 제목을 물어보고, 적은 제목으로 찾는다', async () => {
  let at = null; const { e } = await rig({ title: '별똥별에게 커버', to: 50, on: { tick: (e, t) => { if (e.lost) at ??= t; } } }); assert.ok(at > 15 && at < 45, String(at));
  const l = await e.find('나래 낡은 우산'); assert.equal(l[0].id, 1); assert.equal(await e.take(l[0].id), true); assert.equal(e.seg.raw.lyricId, 1); assert.equal(e.view().lost, undefined);
});
test('노래라는 단서가 없는 영상에서는 게임 화면에 묻지 않는다', async () => {
  const { e } = await rig({ title: '오늘의 요리 브이로그', to: 60 }); assert.equal(e.lost.soft, true); assert.equal(e.view().lost, undefined); assert.equal(e.view().ask, null);
});
test('"아니에요" 뒤에도 계속 듣는다: 또 같은 곡으로 들리면 한 번만 더 물어본다', async () => {
  const hit = { status: 'match', key: 'k1', title: '모래 기차', artist: '다온', offset: 20 }; const { e, L } = await rig({ title: '노래 모음', duration: 3000, to: 90, hear: () => hit, on: { ask: (e) => setTimeout(() => e.reject(), 0) } });
  const asks = L.filter((x) => x.ask); assert.equal(asks.length, 2); assert.ok(asks[1].again && asks[1].t - asks[0].t < 25, JSON.stringify(asks)); assert.ok(L.some((x) => x.note?.startsWith('다시 듣고'))); assert.ok(!e.seg);
});
test('"아니에요" 뒤에 못 찾으면 못 찾았다고 알려준다', async () => {
  let n = 0; const { L, heard } = await rig({ title: '노래 모음', duration: 3000, to: 70, hear: () => (n++ ? { status: 'nomatch' } : { status: 'match', key: 'k1', title: '모래 기차', artist: '다온', offset: 20 }), on: { ask: (e) => setTimeout(() => e.reject(), 0) } });
  const end = L.find((x) => x.note?.includes('못 찾았어요')); assert.ok(end && end.t < 50, JSON.stringify(L)); assert.ok(heard() >= 6);
});
test('노래 방송: 챕터에 적힌 곡을 바로 띄우고, 이야기하는 동안에는 묻지 않는다', async () => {
  const chapters = [{ start: 0, title: '인사' }, { start: 100, title: '나래 - 낡은 우산' }, { start: 600, title: '다온 - 모래 기차' }], song = {}; const p = { title: '[노래 방송] 금요일 밤', duration: 1000, chapters, sung: [{ t0: 128, lines: A }, { t0: 615, lines: B }] };
  const { e, L } = await rig({ ...p, from: 90, to: 700, on: { tick: (e, t) => { const id = e.seg?.raw.lyricId; if (id) { song[id] ??= t; if (Math.abs(t - 180) < 0.03) song.sync = at(e, A[12]); } } } });
  assert.ok(song[1] > 100 && song[1] < 120, '첫 곡 ' + song[1]); assert.ok(Math.abs(song.sync - (128 + 60)) < 0.8, '싱크 ' + song.sync); assert.ok(song[2] > 600 && song[2] < 620, '둘째 곡 ' + song[2]); assert.ok(Math.abs(at(e, B[10]) - 665) < 0.8); assert.equal(L.filter((x) => x.ask).length, 0);
});
test('일반 음원은 지금까지처럼 음악 인식으로 맞춘다', async () => {
  const { e } = await rig({ title: '다온 - 모래 기차 [Official MV]', to: 40, hear: (t) => ({ status: 'match', key: 'k2', title: '모래 기차', artist: '다온', offset: t - 6 - 8, art: 'https://x/a.jpg', appleId: 7 }) }); assert.equal(e.seg.raw.lyricId, 2); assert.equal(e.seg.raw.source, 'audio'); assert.ok(!e.seg.raw.ear); assert.ok(Math.abs(e.seg.raw.offset - 8) < 0.2, String(e.seg.raw.offset));
  assert.equal(e.seg.raw.shz, 'k2'); assert.equal(e.seg.raw.art, 'https://x/a.jpg'); assert.equal(e.seg.raw.st, '모래 기차'); assert.equal(e._hk(e.seg.raw), 'shz-k2');
});
test('음악 인식 서버가 잠깐 고장 나도 일반 곡을 커버로 여기지 않는다', async () => {
  let n = 0; const { e } = await rig({ title: '다온 - 모래 기차 [Official MV]', to: 90, hear: (t) => (n++ < 4 ? { status: 'error', code: 503 } : { status: 'match', key: 'k2', title: '모래 기차', artist: '다온', offset: t - 6 - 8 }) }); assert.ok(!e.seg.raw.ear); assert.equal(e.seg.raw.source, 'audio'); assert.ok(Math.abs(e.seg.raw.offset - 8) < 0.2);
});
test('가사를 찾는 도중에 다른 곳으로 건너뛰어도 커버곡 가사가 나온다', async () => {
  const gate = []; let open = false; const net = async (u) => { if (!open) await new Promise((r) => gate.push(r)); return fake(u); }; let did = false;
  const { e } = await rig({ title: '도윤 - 낡은 우산 (나래) Live cover', to: 30, net, on: { tick: (e, t, seek) => { if (!did && t > 0.4) { did = true; seek(20); } if (t > 21 && !open) { open = true; gate.splice(0).forEach((r) => r()); } } } }); assert.equal(e.seg?.raw.lyricId, 1);
});
test('노래 방송을 곡 중간부터 다시 봐도 가사가 이어진다', async () => {
  const chapters = [{ start: 0, title: '인사' }, { start: 100, title: '나래 - 낡은 우산' }, { start: 600, title: '끝' }], p = { title: '[노래 방송] 금요일 밤', duration: 1000, chapters, sung: [{ t0: 110, lines: A }], store: new Store(null) };
  await rig({ ...p, from: 98, to: 150 }); const { e, L } = await rig({ ...p, from: 190, to: 215 }); assert.equal(e.seg?.raw.lyricId, 1); assert.equal(L.filter((x) => x.ask).length, 0); assert.equal(p.store.video('v').segments.length, 1);
  const late = await rig({ ...p, from: 420, to: 450 }); assert.ok(!late.e.seg && !late.e.ask, '노래가 끝난 뒤에는 묻지 않는다');
});
test('확실하지 않은 곡: 묻지 않기로 해 둔 사람에게는 커버가 아니면 짐작하지 않고, 무시한 질문은 스스로 사라진다', async () => {
  const a = await rig({ title: '가로등 가사', to: 30, ask: 'never' }); assert.ok(!a.e.seg && !a.L.some((x) => x.ask)); const b = await rig({ title: '가로등 (해솔) 커버', to: 100 }); assert.equal(b.L.filter((x) => x.ask).length, 1); assert.ok(!b.e.ask);
});
test('같은 노래가 다른 표기로 등록돼 있으면 후보에 한 번만 나온다', async () => {
  DB.push({ id: 6, trackName: '가로등', artistName: 'GAON BAND', duration: 200, syncedLyrics: lrc(A) }); try { let n = 0; await rig({ title: '가로등 (해솔) 커버', to: 20, on: { ask: (e) => { n = e.ask.picks.length; } } }); assert.equal(n, 2); } finally { DB.pop(); }
});
