// 짧은 소리 조각 → 곡 + "곡의 몇 초 지점인지". Shazam 비공식 공개 엔드포인트를 쓴다.
const { randomUUID } = require('crypto');
const { recognizeBytes } = require('shazamio-core');

function pcm16ToWav(pcm, rate = 16000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function isSilent(pcm) {
  let sum = 0; const n = Math.floor(pcm.length / 2);
  for (let i = 0; i < n; i += 8) { const v = pcm.readInt16LE(i * 2); sum += v * v; }
  return Math.sqrt(sum / (n / 8 || 1)) < 60;
}

async function recognize(pcm, { fetchImpl = fetch } = {}) {
  if (isSilent(pcm)) return { status: 'silent' };
  const sigs = recognizeBytes(new Uint8Array(pcm16ToWav(pcm)), 0, 12);
  if (!sigs.length) return { status: 'nomatch' };
  const sig = sigs[Math.floor(sigs.length / 2)];
  const uri = sig.uri, samplems = Math.round(sig.samplems);
  sigs.forEach((s) => s.free());
  const url = `https://amp.shazam.com/discovery/v5/ja/JP/android/-/tag/${randomUUID()}/${randomUUID()}` +
    '?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&video=v3';
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept-Language': 'ja-JP', 'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 13)' },
    body: JSON.stringify({
      timezone: 'Asia/Seoul',
      signature: { uri, samplems },
      timestamp: Date.now(), context: {}, geolocation: {},
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 429) return { status: 'limited' };
  if (!res.ok) return { status: 'error', code: res.status };
  return parse(await res.json());
}

function parse(j) {
  const m = j.matches && j.matches[0];
  if (!m || !j.track) return { status: 'nomatch' };
  const apple = (j.track.hub?.actions || []).find((a) => a.type === 'applemusicplay');
  const song = (j.track.sections || []).find((s) => s.type === 'SONG');
  return {
    status: 'match', key: String(j.track.key), title: j.track.title, artist: j.track.subtitle,
    album: song?.metadata?.[0]?.text || '', appleId: apple?.id || null, art: j.track.images?.coverart || null, isrc: j.track.isrc || null,
    offset: m.offset, timeskew: m.timeskew || 0, matches: j.matches.map((x) => x.offset),
  };
}
// 같은 곡의 한국어/영어 표기 (일본어 표기로 가사를 못 찾을 때)
async function localize(key, locale) {
  try {
    const [l, c] = locale.split('-');
    const r = await fetch(`https://www.shazam.com/discovery/v5/${locale}/${c}/web/-/track/${key}?shazamapiversion=v3`, { headers: { 'Accept-Language': l }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null; const j = await r.json(); return j.title ? { title: j.title, artist: j.subtitle } : null;
  } catch { return null; }
}
module.exports = { recognize, localize, parse, pcm16ToWav, isSilent };
