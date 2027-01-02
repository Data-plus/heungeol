// 받아 둔 모델(.onnx)에서 큰 숫자 덩어리를 옆 파일(.bin)로 뺀다. 그러면 메모리에 복사하지 않고 파일을 그대로 비춰 읽어서 250MB쯤 덜 쓴다
const fs = require('fs'), path = require('path');
const BIG = 32768, STEP = 65536; /* 이보다 큰 것만 빼고, 윈도우가 파일을 비추는 단위에 맞춰 놓는다 */
const num = (b, p) => { let v = 0, k = 1, c; do { c = b[p.i++]; v += (c & 127) * k; k *= 128; } while (c & 128); return v; };
const put = (v) => { const o = []; while (v > 127) { o.push((v % 128) | 128); v = Math.floor(v / 128); } o.push(v); return Buffer.from(o); };
const field = (n, x) => [put(n * 8 + 2), put(x.length), x], sum = (L) => L.reduce((a, x) => a + x.length, 0);
/** protobuf 한 덩어리를 [번호, 통째, 알맹이]로 훑는다 */
function* walk(b) { const p = { i: 0 }; while (p.i < b.length) { const s = p.i, t = num(b, p), w = t & 7; let v = null; if (w === 2) { const n = num(b, p); v = b.subarray(p.i, (p.i += n)); } else if (w === 0) num(b, p); else if (w === 1) p.i += 8; else if (w === 5) p.i += 4; else throw Error('모르는 형식 ' + w); if (p.i > b.length) throw Error('파일이 잘렸습니다'); yield [Math.floor(t / 8), b.subarray(s, p.i), v]; } }
const pair = (k, v) => Buffer.concat([...field(1, Buffer.from(k)), ...field(2, Buffer.from(String(v)))]);
/** sub: {번호: 바꾸는 함수}. 바뀐 칸만 새로 쓰고 나머지는 그대로 잇는다 */
const remake = (b, sub) => { const out = []; for (const [n, all, v] of walk(b)) if (v && sub[n]) out.push(...field(n, sub[n](v))); else out.push(all); return Buffer.concat(out, sum(out)); };
function split(src, save, name) {
  const tensor = (b) => { /* TensorProto: 9 숫자들, 13 어디에 있는지, 14 밖에 있음 */
    let raw = null; for (const [n, , v] of walk(b)) { if (n === 9) raw = v; if (n === 14) return b; } if (!raw || raw.length < BIG) return b;
    const at = save(raw), out = []; for (const [n, all] of walk(b)) if (n !== 9) out.push(all); for (const [k, v] of [['location', name], ['offset', at], ['length', raw.length]]) out.push(...field(13, pair(k, v))); out.push(Buffer.from([14 * 8, 1])); return Buffer.concat(out); };
  const graph = (b) => remake(b, { 1: (n) => remake(n, { 5: (a) => remake(a, { 6: graph }) }), 5: tensor }); /* GraphProto: 1 노드(→ 5 속성 → 6 안쪽 그래프), 5 숫자판 */
  return remake(src, { 7: graph });
}
/** 아직 안 나눈 모델이 있으면 나눈다. 다 쓴 다음에 이름을 바꾸므로 도중에 꺼져도 원래 파일이 남는다 */
function slim(dir) {
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.onnx'))) {
    const p = path.join(dir, f), name = f.replace(/\.onnx$/, '.bin'); if (fs.statSync(p).size < 2e7) continue;
    const fd = fs.openSync(path.join(dir, name), 'w'); let at = 0; try { const m = split(fs.readFileSync(p), (raw) => { const o = at; fs.writeSync(fd, raw, 0, raw.length, o); at = Math.ceil((o + raw.length) / STEP) * STEP; return o; }, name); fs.ftruncateSync(fd, at); fs.fsyncSync(fd); fs.writeFileSync(p + '.tmp', m); } finally { fs.closeSync(fd); } fs.renameSync(p + '.tmp', p);
  }
}
const folder = (dir, model) => path.join(dir, ...model.split('/'), 'onnx');
module.exports = { slim, split, folder };
