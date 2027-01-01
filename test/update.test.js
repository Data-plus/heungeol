const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { Updater, sha, newer, baseOf } = require('../app/update');
const DEPS = { ws: '1' };
async function rig(files, version = '1.3.0', base = baseOf('45', DEPS)) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-')); for (const x of ['app', 'extension']) fs.mkdirSync(path.join(d, x));
  fs.writeFileSync(path.join(d, 'app/a.js'), 'old'); fs.writeFileSync(path.join(d, 'app/b.js'), 'same'); fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ version: '1.2.1', dependencies: DEPS }));
  const hits = [], m = { version, base, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.sha || sha(Buffer.from(v.body))])) };
  const s = http.createServer((q, r) => { const p = decodeURIComponent(q.url.slice(1)); hits.push(p); if (p === 'update.json') return r.end(JSON.stringify(m)); if (!files[p]) { r.statusCode = 404; return r.end(); } r.end(files[p].body); }); await new Promise((k) => s.listen(0, '127.0.0.1', k));
  const u = new Updater({ dirs: { app: path.join(d, 'app'), extension: path.join(d, 'extension') }, pkg: path.join(d, 'package.json'), tmp: path.join(d, 'tmp'), electron: '45', raw: `http://127.0.0.1:${s.address().port}/` });
  return { u, hits, read: (p) => (fs.existsSync(path.join(d, p)) ? fs.readFileSync(path.join(d, p), 'utf8') : null), end: () => s.close() };
}
test('버전 비교', () => { assert.ok(newer('1.10.0', '1.9.9')); assert.ok(!newer('1.2.1', '1.2.1')); assert.ok(!newer('1.2.0', '1.2.1')); });
test('바뀐 파일만 받아서 바꾼다', async () => {
  const r = await rig({ 'app/a.js': { body: 'new' }, 'app/b.js': { body: 'same' }, 'extension/c.js': { body: 'added' } }); await r.u.check(); assert.equal(r.u.state, 'ready'); assert.equal(await r.u.apply(), true); assert.equal(r.u.state, 'applying'); assert.equal(r.u.pct, 100); assert.deepEqual(r.u.touched.sort(), ['app/a.js', 'extension/c.js']);
  assert.deepEqual([r.read('app/a.js'), r.read('extension/c.js'), r.u.version], ['new', 'added', '1.3.0']); assert.ok(!r.hits.includes('app/b.js')); r.end();
});
test('지문이 다르면 아무것도 바꾸지 않는다', async () => {
  const r = await rig({ 'app/a.js': { body: 'new' }, 'extension/c.js': { body: 'x', sha: '0'.repeat(64) } }); await r.u.check(); assert.equal(await r.u.apply(), false); assert.deepEqual([r.read('app/a.js'), r.read('extension/c.js'), r.u.version, r.u.state], ['old', null, '1.2.1', 'failed']); r.end();
});
test('정해진 폴더 밖으로는 쓰지 않는다', async () => { const r = await rig({ 'app/../evil.js': { body: 'x' } }); await r.u.check(); assert.equal(await r.u.apply(), false); assert.equal(r.read('evil.js'), null); r.end(); });
test('실행 엔진이 바뀐 버전은 설치 파일로 안내한다', async () => { const r = await rig({}, '1.3.0', 'other'); await r.u.check(); assert.equal(r.u.state, 'installer'); r.end(); });
test('이미 최신이면 그대로', async () => { const r = await rig({}, '1.2.1'); await r.u.check(); assert.equal(r.u.state, 'latest'); r.end(); });
test('update.json이 지금 파일들과 일치한다 (npm run manifest)', () => { assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname, '../update.json'), 'utf8')), require('../scripts/manifest').make()); });
test('갈아 끼운 뒤에도 통째로 되돌릴 수 있다', async () => { const r = await rig({ 'app/a.js': { body: 'new' }, 'extension/c.js': { body: 'added' } }); await r.u.check(); await r.u.apply(); r.u.fail(new Error('새 버전이 켜지지 않음')); assert.deepEqual([r.read('app/a.js'), r.read('extension/c.js'), r.u.version, r.u.state], ['old', null, '1.2.1', 'failed']); r.end(); });
test('받는 만큼 게이지가 찬다', async () => {
  const big = 'x'.repeat(300000), files = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`app/f${i}.js`, { body: big + i }])); const r = await rig(files); await r.u.check(); r.u.info.size = Object.fromEntries(Object.keys(files).map((k) => [k, big.length + 1])); const seen = []; const t = setInterval(() => seen.push(r.u.pct), 2); await r.u.apply(); clearInterval(t); r.end();
  assert.ok(seen.every((x, i) => !i || x >= seen[i - 1]), '뒤로 가지 않는다'); assert.ok(new Set(seen).size >= 3, [...new Set(seen)].join());
});
