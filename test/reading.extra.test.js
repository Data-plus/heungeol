// 사전에 없는 한자, 깨진 글자, 따옴표
const test = require('node:test'), assert = require('node:assert'); const { Reader } = require('../app/reading'), { parseLrc } = require('../app/lyrics');
test('사전에 없는 한자도 독음으로 읽고, 깨진 글자가 섞여도 멈추지 않는다', async () => {
  const R = new Reader(); await R.init(); const T = { '声を上げて嗤い': '코에오 아게테 와라이', 'もうすぐ其方に行くからね': '모오스구 솟치니 이쿠카라네', '行く先々': '유쿠사키사키', '堕とされて': '오토사레테', '既に堕落した': '스데니 다라쿠시타', '此の暮れに': '코노 쿠레니', '步いて行く': '아루이테이쿠', '揺蕩う旅': '타유타우 타비', '"私"だけの愛': '"와타시"다케노 아이' };
  for (const [a, b] of Object.entries(T)) assert.equal(R.read(a), b, a); for (const x of ['ブルー\u0000バード', '\ud83d夢', '夢\ud83d']) assert.ok(/[가-힣]/.test(R.read(x)), JSON.stringify(x)); assert.equal(R.read('Oh "my" love'), 'Oh "my" love'); assert.equal(parseLrc('[00:01.00]ブルー\u0000バード')[0].text, 'ブルーバード');
});
