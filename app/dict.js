// 일본어 사전. 쓸 때만 메모리에 올리고, 1분 동안 안 쓰면 내려놓는다 (올리는 데 0.2초쯤)
const fs = require('fs'), zlib = require('zlib'), path = require('path'), root = path.dirname(require.resolve('@sglkc/kuromoji/package.json'));
const FILES = ['base', 'check', 'tid', 'tid_pos', 'tid_map', 'cc', 'unk', 'unk_pos', 'unk_map', 'unk_char', 'unk_compat', 'unk_invoke'], file = (n) => path.join(root, 'dict', n + '.dat.gz');
let gc = null; const sweep = () => { try { if (!gc) { require('v8').setFlagsFromString('--expose-gc'); gc = require('vm').runInNewContext('gc'); } gc(); } catch {} }; /* 수십 MB짜리 찌꺼기는 저절로는 한참 뒤에야 치워진다 */
/** 사전 파일은 뒤쪽이 빈 칸(0)으로 차 있다. 쓰는 만큼만 남긴다. 끝 숫자가 잘리지 않게 몇 칸은 둔다 */
const size = (b) => ({ chunkSize: Math.max(65536, b.readUInt32LE(b.length - 4) + 16) }); /* gzip 끝에 적힌 원래 크기만큼 한 번에 잡는다. 그러지 않으면 16KB 조각 수천 개를 만들고 이어 붙이느라 메모리를 몇 배로 쓴다 */
const trim = (b) => { let n = b.length; while (n && !b[n - 1]) n--; n = Math.min(b.length, (n + 19) & ~3); return n === b.length ? b : new Uint8Array(b.subarray(0, n)); };
const as = (T, b) => (b.byteOffset % T.BYTES_PER_ELEMENT ? new T(new Uint8Array(b).buffer) : new T(b.buffer, b.byteOffset, Math.floor(b.length / T.BYTES_PER_ELEMENT)));
/** [개수, (열쇠, n, 값 × n) …]로 늘어놓은 표를 그대로 두고 찾는다. 원래 방식대로 객체로 풀면 30MB가 더 든다 */
function table(b) {
  const a = as(Int32Array, trim(b)); let hi = 0; for (let i = 1; i + 1 < a.length; i += 2 + a[i + 1]) if (a[i + 1] && a[i] > hi) hi = a[i];
  const at = new Int32Array(hi + 1); for (let i = 1; i + 1 < a.length; i += 2 + a[i + 1]) if (a[i + 1]) at[a[i]] = i;
  return new Proxy({}, { get: (_, k) => { const i = at[k]; return i ? a.subarray(i + 2, i + 2 + a[i + 1]) : undefined; } });
}
function build(B) {
  const Dic = require('@sglkc/kuromoji/src/dict/DynamicDictionaries'), Tokenizer = require('@sglkc/kuromoji/src/Tokenizer'), d = new Dic(), T = d.token_info_dictionary;
  d.loadTrie(as(Int32Array, B.base), as(Int32Array, B.check)); T.loadDictionary(trim(B.tid)); T.loadPosVector(trim(B.tid_pos)); T.target_map = table(B.tid_map); d.loadConnectionCosts(as(Int16Array, B.cc));
  d.loadUnknownDictionaries(trim(B.unk), trim(B.unk_pos), trim(B.unk_map), new Uint8Array(B.unk_char), as(Uint32Array, B.unk_compat), trim(B.unk_invoke)); return new Tokenizer(d);
}
class Dict {
  constructor(idle = 60000) { this.idle = idle; this.tk = null; this.coming = null; this.timer = null; }
  /** 지금 바로 쓸 때. 안 올라와 있으면 그 자리에서 올린다 */
  get() { if (!this.tk) { this.tk = build(Object.fromEntries(FILES.map((n) => [n, ((z) => zlib.gunzipSync(z, size(z)))(fs.readFileSync(file(n)))]))); setImmediate(sweep); } this._keep(); return this.tk; }
  /** 곧 쓸 것 같을 때 미리, 다른 일을 막지 않고 올려 둔다 */
  async wake() {
    if (this.tk) return this._keep(); return (this.coming ??= (async () => {
      try { const un = (n) => new Promise((ok, no) => fs.readFile(file(n), (e, b) => (e ? no(e) : zlib.gunzip(b, size(b), (x, r) => (x ? no(x) : ok(r)))))), got = await Promise.all(FILES.map(un)); if (!this.tk) this.tk = build(Object.fromEntries(FILES.map((n, i) => [n, got[i]]))); this._keep(); } finally { this.coming = null; setImmediate(sweep); }
    })());
  }
  _keep() { const t = Date.now(); this.used = t; if (this.timer) return; const look = () => { const left = this.used + this.idle - Date.now(); this.timer = left > 0 ? setTimeout(look, left + 50) : null; if (this.timer) this.timer.unref?.(); else this.drop(); }; this.timer = setTimeout(look, this.idle); this.timer.unref?.(); }
  drop() { clearTimeout(this.timer); this.timer = null; if (!this.tk) return; this.tk = null; setImmediate(sweep); }
}
module.exports = { Dict };
