// 별도 프로세스: 노래 소리를 받아써서 [시각, 글자]를 돌려준다 (이 PC 안에서만 처리)
const port = process.parentPort; const MODEL = 'onnx-community/whisper-small_timestamped'; let pipe = null, loading = null, lang = 'japanese', make = null;
/* 게임과 같이 켜 두는 프로그램이라 가볍게 돈다: 코어 두 개만 쓰고, 계산 사이에 헛돌지 않고, 메모리를 미리 크게 잡아 두지 않는다 */
const LIGHT = { intraOpNumThreads: 2, interOpNumThreads: 1, enableCpuMemArena: false, extra: { session: { disable_prepacking: '1', intra_op: { allow_spinning: '0' }, inter_op: { allow_spinning: '0' } } } };
let gc = () => {}; try { require('v8').setFlagsFromString('--expose-gc'); gc = require('vm').runInNewContext('gc'); } catch {}
const { slim, folder } = require('./asr-model'), fs = require('fs'), path = require('path');
/** 낱말 시각을 재는 데는 몇 층만 쓰는데 라이브러리는 모든 층의 결과를 끝까지 쌓아 둔다. 안 쓰는 층은 나오는 대로 버린다 */
function diet(model, Tensor) {
  const need = new Set((model.generation_config.alignment_heads || []).map((x) => x[0])), run = model.forward.bind(model); if (!need.size) return;
  model.forward = async (x) => { const o = await run(x); for (const k of Object.keys(o)) { const m = k.match(/^cross_attentions\.(\d+)$/); if (!m || need.has(+m[1])) continue; const d = [...o[k].dims]; d[3] = 1; o[k] = new Tensor('float32', new Float32Array(d.reduce((a, b) => a * b, 1)), d); } return o; };
}
async function load(dir) {
  const at = folder(dir, MODEL), plain = path.join(at, '.plain'); let thin = false; if (fs.existsSync(path.join(dir, '.ok')) && fs.existsSync(at) && !fs.existsSync(plain)) try { slim(at); thin = true; gc(); } catch {} /* 처음 내려받은 날은 그대로 쓰고 다음에 켤 때 나눈다 */
  const { pipeline, env, Tensor, LogitsProcessor, LogitsProcessorList } = await import('@huggingface/transformers');
  env.cacheDir = dir; env.allowLocalModels = false;
  const files = {}; let last = 0;
  const progress_callback = (p) => { if (p.status !== 'progress' || !p.total) return; files[p.file] = [p.loaded, p.total]; if (Date.now() - last < 400) return; last = Date.now(); const v = Object.values(files); port.postMessage({ type: 'progress', loaded: v.reduce((a, b) => a + b[0], 0) }); };
  try { pipe = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8', device: 'cpu', progress_callback, session_options: LIGHT }); }
  catch (e) { if (thin && /\.bin|\.onnx|external|protobuf|load model/i.test(e?.message || '')) try { fs.rmSync(at, { recursive: true, force: true }); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(plain, ''); fs.rmSync(path.join(dir, '.ok'), { force: true }); } catch {} throw e; } /* 나눈 파일을 못 읽는 PC면 새로 받아서 원래대로 쓴다 */
  diet(pipe.model, Tensor);
  // 이 라이브러리는 낱말 시각을 만들 때 언어를 넘기지 않아 일본어가 한 덩어리로 뭉친다 → 지금 언어를 직접 넘긴다
  const t = pipe.tokenizer, split = t.combineTokensIntoWords.bind(t); t.combineTokensIntoWords = (a, l, ...r) => split(a, l ?? lang, ...r);
  const end = pipe.model.generation_config.eos_token_id, eos = Number(Array.isArray(end) ? end[0] : end);
  // 간주처럼 부르는 말이 없으면 같은 말을 끝없이 지어낼 때가 있다. 같은 토막이 다섯 번 넘게 이어지면 거기서 끝낸다
  class Stop extends LogitsProcessor { _call(ids, logits) { if (ids[0].length % 8 === 0) gc({ type: 'minor' }); ids.forEach((a, b) => { const n = a.length; for (let k = 1; k <= 10; k++) { const need = Math.max(5 * k, 20); let m = 0; while (m < need && n - 1 - m - k >= 0 && a[n - 1 - m] === a[n - 1 - m - k]) m++; if (m < need) continue; const d = logits[b].data; d.fill(-Infinity); d[eos] = 0; break; } }); return logits; } }
  make = () => { const l = new LogitsProcessorList(); l.push(new Stop()); return l; };
  port.postMessage({ type: 'ready' });
}
port.on('message', async ({ data: m }) => {
  try {
    loading ??= load(m.dir).catch((e) => { loading = null; throw e; }); await loading;
    if (m.type !== 'run') return;
    const b = Buffer.from(m.pcm), f = new Float32Array(b.length >> 1); for (let i = 0; i < f.length; i++) f[i] = b.readInt16LE(i * 2) / 32768;
    // max_new_tokens를 주지 않으면 라이브러리가 소리를 30초로 늘려 뒤쪽 빈 소리까지 몇 번씩 다시 받아쓴다
    lang = m.lang; const r = await pipe(f, { language: m.lang, task: 'transcribe', return_timestamps: 'word', max_new_tokens: Math.min(440, 24 + Math.ceil((f.length / 16000) * 11)), logits_processor: make() });
    port.postMessage({ type: 'done', id: m.id, chunks: (r.chunks || []).map((c) => ({ a: c.timestamp[0], b: c.timestamp[1] ?? c.timestamp[0] + 1.5, text: c.text })) }); setTimeout(gc, 50);
  } catch (e) { port.postMessage({ type: 'fail', id: m.id, error: String(e?.message || e) }); }
});
