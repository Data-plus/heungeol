// 줄 가운데에 // 주석을 넣으면 뒤의 코드가 조용히 꺼진다. 주석 안에 코드로 보이는 것이 있으면 알려 준다
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
test('주석에 묻혀 꺼진 코드가 없다', () => {
  const bad = []; for (const d of ['app', 'extension', 'scripts']) for (const f of fs.readdirSync(path.join(__dirname, '..', d)).filter((x) => x.endsWith('.js'))) fs.readFileSync(path.join(__dirname, '..', d, f), 'utf8').split('\n').forEach((l, i) => {
    const m = l.match(/(?:^|[\s;{}])\/\/ (.*)$/); if (m && /\b(if|for|while) \(|\b(const|let|return|await) |=> |\);|\?\.|\]\(/.test(m[1])) bad.push(`${d}/${f}:${i + 1} ${m[1].slice(0, 80)}`);
  });
  assert.deepEqual(bad, []);
});

test("'항상 위에' 창을 작업 표시줄 뒤에 놓는 방식은 쓰지 않는다", () => { // 전체 화면 게임이 있으면 작업 표시줄과 함께 게임 밑으로 들어간다
  const s = fs.readFileSync(path.join(__dirname, '..', 'app', 'core.js'), 'utf8'), L = [...s.matchAll(/setAlwaysOnTop\(([^;]*?)\);/g)].map((m) => m[1]); assert.ok(L.length >= 3); for (const x of L) assert.match(x, /'(pop-up-menu|screen-saver)'/, x); assert.ok(!/alwaysOnTop:/.test(s));
});
