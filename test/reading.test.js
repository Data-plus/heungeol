const test = require('node:test'), assert = require('node:assert'); const { Reader, kataToHangul } = require('../app/reading');
const r = new Reader();
// 전부 테스트용으로 지은 문장
const cases = [
  ['こんにちは', '콘니치와'], ['私は東京へ行く', '와타시와 토오쿄오에 이쿠'], ['君を待っている', '키미오 맛테이루'],
  ['ずっと一緒にいよう', '즛토 잇쇼니 이요오'], ['学校で先生と勉強した', null], ['今日は天気がいいから散歩しよう', null], ['新しい本を買った', null],
  ['運命(さだめ)の人', '사다메노 히토'], ['ラーメンとコーヒー', null], ['明日の朝、会いたいんだ', null], ['切手を三枚ください', null],
  ['ジャンプしてキャッチ！', null], ['Hello 世界', null], ['一人で歩いた夜の道', '히토리데 아루이타 요루노 미치'], ['電車が遅れて困った', null], ['何があっても大丈夫だよ', null],['二人で食べよう',null],['そう言ってたじゃん',null],['お母さんは優しい',null],['んー、どうしよう',null],
];
test('문장', async () => { await r.init(); for (const [a, b] of cases) { const o = r.read(a); console.log(a, '→', o); if (b) assert.equal(o, b); } });
test('사용자 사전', async () => { r.setWords({ 宇宙: '소라' }); assert.match(r.read('宇宙を見る'), /^소라/); });
test('장음 표기', () => assert.equal(kataToHangul('トーキョー', 'dash'), '토-쿄-'));
