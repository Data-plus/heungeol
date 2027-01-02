// 메모리를 줄이느라 바꾼 것들이 원래와 똑같이 도는지
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs'), os = require('os');
const { Dict } = require('../app/dict'), { split, slim } = require('../app/asr-model');
test('필요할 때만 올리는 사전이 원래 사전과 똑같이 나눈다', async () => {
  const kuromoji = require('@sglkc/kuromoji'), old = await new Promise((ok, no) => kuromoji.builder({ dicPath: path.join(path.dirname(require.resolve('@sglkc/kuromoji/package.json')), 'dict') }).build((e, t) => (e ? no(e) : ok(t))));
  const L = ['夢ならばどれほどよかったでしょう', '沈むように溶けてゆくように', '君が代は千代に八千代に', 'すもももももももものうち', 'ABC123 東京タワー、行こう。', '躊躇う嗤う𠮷野家 ~!?', '', 'ｶﾀｶﾅ ヴァイオリン', '一人二人三人'];
  const d = new Dict(40); for (const s of L) assert.deepEqual(d.get().tokenize(s), old.tokenize(s), s);
  await new Promise((r) => setTimeout(r, 200)); assert.equal(d.tk, null, '안 쓰면 내려놓는다'); await d.wake(); assert.ok(d.tk, '미리 올려 둘 수 있다'); assert.deepEqual(d.tk.tokenize(L[0]), old.tokenize(L[0])); d.drop(); assert.equal(d.tk, null); assert.deepEqual(d.get().tokenize(L[1]), old.tokenize(L[1]), '내려놓은 뒤에도 바로 쓸 수 있다'); d.drop();
});
/* 작은 protobuf를 직접 만든다 */
const vi = (v) => { const o = []; while (v > 127) { o.push((v % 128) | 128); v = Math.floor(v / 128); } o.push(v); return Buffer.from(o); }, F = (n, x) => Buffer.concat([vi(n * 8 + 2), vi(x.length), x]), V = (n, v) => Buffer.concat([vi(n * 8), vi(v)]);
const tensor = (name, raw) => Buffer.concat([V(1, raw.length), V(2, 2), F(8, Buffer.from(name)), F(9, raw)]), blob = (n, k) => Buffer.from(Array.from({ length: n }, (_, i) => (i * k) & 255));
const fields = (b) => { const out = []; let i = 0; const rd = () => { let v = 0, k = 1, c; do { c = b[i++]; v += (c & 127) * k; k *= 128; } while (c & 128); return v; }; while (i < b.length) { const t = rd(); if ((t & 7) === 2) { const n = rd(); out.push([t >> 3, b.subarray(i, i + n)]); i += n; } else out.push([t >> 3, rd()]); } return out; };
test('모델의 큰 숫자판만 옆 파일로 빠지고 안쪽 그래프까지 내용이 그대로다', () => {
  const A = blob(100000, 7), B = blob(70000, 3), S = blob(50, 5), inner = F(5, tensor('안쪽', B)), node = Buffer.concat([F(1, Buffer.from('x')), F(5, Buffer.concat([F(1, Buffer.from('then')), F(6, inner)]))]);
  const model = Buffer.concat([V(1, 8), F(7, Buffer.concat([F(1, node), F(5, tensor('큰것', A)), F(5, tensor('작은것', S))]))]), bin = []; let at = 0;
  const m = split(model, (raw) => { const o = at; bin.push([o, Buffer.from(raw)]); at = Math.ceil((o + raw.length) / 65536) * 65536; return o; }, 'm.bin'); assert.ok(m.length < 1000, '큰 덩어리가 빠졌다 ' + m.length); assert.equal(bin.length, 2); assert.ok(bin.every(([o]) => o % 65536 === 0));
  const read = (t) => { const f = fields(t), ext = Object.fromEntries(f.filter((x) => x[0] === 13).map(([, p]) => fields(p).map((y) => y[1].toString()))), raw = f.find((x) => x[0] === 9); return { name: f.find((x) => x[0] === 8)[1].toString(), out: f.find((x) => x[0] === 14)?.[1], raw: raw ? raw[1] : bin.find(([o]) => o === +ext.offset)[1].subarray(0, +ext.length), ext }; };
  const g = fields(fields(m).find((x) => x[0] === 7)[1]), big = read(g.filter((x) => x[0] === 5)[0][1]), small = read(g.filter((x) => x[0] === 5)[1][1]), then = fields(fields(g.find((x) => x[0] === 1)[1]).find((x) => x[0] === 5)[1]), deep = read(fields(then.find((x) => x[0] === 6)[1])[0][1]);
  assert.deepEqual([big.name, big.out, big.ext.location, big.raw.equals(A)], ['큰것', 1, 'm.bin', true]); assert.deepEqual([small.out, small.raw.equals(S)], [undefined, true]); assert.deepEqual([deep.name, deep.raw.equals(B)], ['안쪽', true]);
  assert.throws(() => split(model.subarray(0, model.length - 9), () => 0, 'x'), '잘린 파일은 건드리지 않는다');
});
test('망가진 모델 파일은 나누다 실패해도 원래 파일이 남는다', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hm-')), p = path.join(d, 'a.onnx'); const bad = Buffer.alloc(2.1e7, 255); fs.writeFileSync(p, bad); assert.throws(() => slim(d)); assert.ok(fs.readFileSync(p).equals(bad)); fs.rmSync(d, { recursive: true });
});
