// 시계·소리·서버를 모두 가짜로 바꿔서 판단 흐름만 확인한다. 가사는 시험용으로 지어낸 것이다
const { Engine } = require('../app/engine'), { Store } = require('../app/store'), { Reader } = require('../app/reading'), { Lyrics } = require('../app/lyrics'); const reader = new Reader();
const WORDS = '바람 구름 노을 우산 기차 편지 창문 골목 커피 라디오 계단 신발 달력 안경 모자 화분 시계 지도 연필 거울 양말 접시 수첩 단추 리본 등대 파도 모래 조개 갈매기'.split(' ');
const text = (n, seed) => Array.from({ length: n }, (_, i) => `${WORDS[(i * 7 + seed) % 30]} 위에 ${WORDS[(i * 11 + seed * 3) % 30]} 하나 ${WORDS[(i * 13 + seed * 5 + 4) % 30]}`);
const lrc = (ls, t0 = 10, gap = 5) => ls.map((l, i) => `[${String(Math.floor((t0 + i * gap) / 60)).padStart(2, '0')}:${((t0 + i * gap) % 60).toFixed(2).padStart(5, '0')}]${l}`).join('\n');
const A = text(30, 1), B = text(30, 2);
const DB = [{ id: 1, trackName: '낡은 우산 (Old Umbrella)', artistName: 'NARAE (나래)', duration: 170, syncedLyrics: lrc(A) }, { id: 2, trackName: '모래 기차', artistName: '다온', duration: 170, syncedLyrics: lrc(B) }, { id: 3, trackName: '가로등', artistName: '가온밴드', duration: 200, syncedLyrics: lrc(A) }, { id: 4, trackName: '가로등', artistName: '누리', duration: 210, syncedLyrics: lrc(B) }, { id: 5, trackName: '노래하는 도윤 모음', artistName: '도윤', duration: 200, syncedLyrics: lrc(B) }];
const fake = async (url) => { const u = new URL(url), q = (u.searchParams.get('q') || `${u.searchParams.get('track_name')} ${u.searchParams.get('artist_name')}`).toLowerCase().replace(/[()~.]/g, ' ').trim().split(/\s+/); const body = u.hostname.includes('itunes') ? { results: [] } : DB.filter((r) => q.every((w) => `${r.trackName} ${r.artistName}`.toLowerCase().replace(/[()~.]/g, ' ').split(/\s+/).includes(w))); return { ok: true, status: 200, json: async () => body }; };
/** 시험용 소리에는 0.1초마다 시각을 적어 둔다. 잘라 낸 소리에서도 그 시각을 읽는다 */
const clock = (b) => { for (let o = 0; o + 1 < b.length; o += 2) { const v = b.readUInt16LE(o); if (v) return (v - 1) / 50 - o / 32000; } return 0; };
/** sung: [{t0, lines}] = 영상의 그 시각부터 부르는 줄들(5초 간격). hear(t) = 그때 음악 인식 결과 */
async function rig({ title, channel = '도윤', duration = 190, chapters = [], from = 0, to, sung = [], hear = () => ({ status: 'nomatch' }), on = {}, net = fake, ask = 'new', store = new Store(null), precise = true, id = 'v', late = 0, adur = 170 }) { // late: 영상 길이가 늦게 알려지는 초
  await reader.init(); let now = 1e9; let jump = 0; const t = () => from + jump + (now - 1e9) / 1000, L = [], pend = []; let heard = 0;
  const asr = { downloaded: true, busy: false, run: async (pcm) => { const a = clock(pcm), n = pcm.length / 32000, out = []; for (const s of sung) s.lines.forEach((l, i) => l.split(' ').forEach((w, k) => { const x = s.t0 + i * 5 + k * 0.8; if (x >= a && x < a + n) out.push({ a: x - a, b: x - a + 0.7, text: w }); })); return out; } };
  const e = new Engine({ store, reader, asr, settings: { lead: 0.8, askMode: ask, precise }, lyrics: new Lyrics(net), trackDuration: async () => adur, now: () => now, recognize: async (pcm) => { heard++; return { ...hear(clock(pcm) + 6) }; } /* 시험들은 6초를 들은 끝 시각으로 적혀 있다 */, capture: (sec) => new Promise((ok) => pend.push({ t: t(), sec, ok })) });
  e.on('ask', (c) => { L.push({ t: t(), ask: c.title, again: !!c.again }); on.ask?.(e, c, L); });
  for (let i = 0; t() < to; i++) { if (i % 20 === 0) e.onState({ videoId: id, title, channel, duration: now - 1e9 < late * 1000 ? 0 : duration, chapters, t: t(), ts: now, rate: 1 }); now += 50;
    for (const p of pend.splice(0)) { if (t() < p.t + p.sec) { pend.push(p); continue; } const pcm = Buffer.alloc(p.sec * 32000); for (let k = 0; k < p.sec * 10; k++) pcm.writeUInt16LE(Math.round((p.t + k / 10) * 50) + 1, k * 3200); p.ok({ videoId: id, pcm, t: p.t }); }
    e.tick(); const n = e.view().note; if (n && n !== L.at(-1)?.note) L.push({ t: t(), note: n }); on.tick?.(e, t(), (d) => { jump += d; e.onState({ videoId: id, title, channel, duration: now - 1e9 < late * 1000 ? 0 : duration, chapters, t: t(), ts: now, rate: 1 }); }); for (let k = 0; k < 6; k++) await new Promise((r) => setImmediate(r)); }
  return { e, L, heard: () => heard };
}
module.exports = { rig, reader, text, lrc, fake, DB, A, B, Engine, Store, Reader, Lyrics };
