// 인터넷 없이 도는 시험. 가사 문장은 모두 시험용으로 지은 것이다.
const test = require('node:test'), assert = require('node:assert');
const { Reader } = require('../app/reading'), { refine, EARLY } = require('../app/align'), { parseLrc, mergeLrc } = require('../app/lyrics'), { parseTitle, parseTimestamps, isMedley } = require('../app/title'), { pickLyrics } = require('../app/page-lyrics');
const reader = new Reader();
const SONG = ['君と歌うこの夜は', '星が道を照らしてる', '窓を開けて風の中', '明日のことは忘れよう', 'ハンドルを握る手が', '少しだけ震えてる', '大丈夫と笑う声', 'ラジオから流れ出す'];

test('사람이 찍은 줄 시각을 실제로 들린 시각으로 고친다', async () => {
  await reader.init(); const real = SONG.map((_, i) => 10 + i * 5), slip = [0.3, -0.4, 0.1, 0.5, -0.2, 0.4, -0.5, 0.2];
  const lines = SONG.map((text, i) => ({ text, kana: reader.kana(text), t: real[i] - EARLY + slip[i] })), heard = SONG.map((text, i) => ({ t0: real[i], t1: real[i] + 3, kana: reader.kana(text) }));
  const r = refine(lines, heard, 60); assert.equal(r.n, 8); r.lines.forEach((l, i) => assert.ok(Math.abs(l.t - real[i]) < 0.1, `${i}번 줄 ${l.t} ≠ ${real[i]}`));
  assert.equal(refine(lines, [], 60).n, 0);
});
test('여러 벌의 가사를 합치면 한 벌의 실수가 사라진다', () => {
  const lrc = (off, bad) => SONG.map((t, i) => `[00:${(10 + i * 5 + off + (i === bad ? 1 : 0)).toFixed(2)}]${t}`).join('\n'), c = { duration: 60, conf: 1 };
  const m = parseLrc(mergeLrc([{ ...c, lrc: lrc(0, 3) }, { ...c, lrc: lrc(0.2, 5) }, { ...c, lrc: lrc(-0.2, 1) }, { ...c, lrc: lrc(0.1, 7) }])); const gap = m[3].t - m[2].t; assert.ok(Math.abs(gap - 5) < 0.15, String(gap));
});
test('영상 제목에서 곡과 가수를 나눈다', () => {
  assert.deepEqual((({ title, artist }) => [title, artist])(parseTitle('데모밴드「夜のうた」Official Music Video', '데모밴드')[0]), ['夜のうた', '데모밴드']);
  assert.ok(isMedley({ title: '[𝙿𝙻𝙰𝚈𝙻𝙸𝚂𝚃] 드라이브', duration: 3600, chapters: [] })); assert.ok(!isMedley({ title: '夜のうた', duration: 240, chapters: [] }));
  assert.equal(parseTimestamps('0:00 가 - 나\n3:05 다 - 라\n7:20 마 - 바').length, 3);
});
test('블로그 글에서 원문과 사람이 적은 독음을 골라낸다', async () => {
  await reader.init(); const g = pickLyrics('블로그 홈\n\n' + ['君と歌うこの夜は\n키미토 우타우 코노 요루와\n너와 노래하는 이 밤은', '宇宙を見上げてる\n소라오 미아게테루\n하늘을 올려다봐', '窓を開けて風の中\n마도오 아케테 카제노 나카\n창을 열고 바람 속', '明日のことは忘れよう\n아시타노 코토와 와스레요우\n내일 일은 잊자'].join('\n\n') + '\n\n댓글 3', reader);
  assert.equal(g.lines.length, 4); assert.equal(g.fix['宇宙を見上げてる'], '소라오 미아게테루'); assert.equal(pickLyrics('아무 글', reader), null);
});
