// 별도 프로세스: 노래 소리를 받아써서 [시각, 글자]를 돌려준다 (이 PC 안에서만 처리)
const port = process.parentPort; const MODEL = 'onnx-community/whisper-small_timestamped'; let pipe = null, loading = null, lang = 'japanese';
async function load(dir) {
  const { pipeline, env } = await import('@huggingface/transformers');
  env.cacheDir = dir; env.allowLocalModels = false;
  const files = {}; let last = 0;
  const progress_callback = (p) => { if (p.status !== 'progress' || !p.total) return; files[p.file] = [p.loaded, p.total]; if (Date.now() - last < 400) return; last = Date.now(); const v = Object.values(files); port.postMessage({ type: 'progress', loaded: v.reduce((a, b) => a + b[0], 0) }); };
  pipe = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8', device: 'cpu', progress_callback, session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 } });
  // 이 라이브러리는 낱말 시각을 만들 때 언어를 넘기지 않아 일본어가 한 덩어리로 뭉친다 → 지금 언어를 직접 넘긴다
  const t = pipe.tokenizer, split = t.combineTokensIntoWords.bind(t); t.combineTokensIntoWords = (a, l, ...r) => split(a, l ?? lang, ...r);
  port.postMessage({ type: 'ready' });
}
port.on('message', async ({ data: m }) => {
  try {
    loading ??= load(m.dir).catch((e) => { loading = null; throw e; }); await loading;
    if (m.type !== 'run') return;
    const b = Buffer.from(m.pcm), f = new Float32Array(b.length >> 1); for (let i = 0; i < f.length; i++) f[i] = b.readInt16LE(i * 2) / 32768;
    lang = m.lang; const r = await pipe(f, { language: m.lang, task: 'transcribe', return_timestamps: 'word' });
    port.postMessage({ type: 'done', id: m.id, chunks: (r.chunks || []).map((c) => ({ a: c.timestamp[0], b: c.timestamp[1] ?? c.timestamp[0] + 1.5, text: c.text })) });
  } catch (e) { port.postMessage({ type: 'fail', id: m.id, error: String(e?.message || e) }); }
});
