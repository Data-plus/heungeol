// 앨범 커버를 받아 대표색을 뽑는다
const { nativeImage } = require('electron');
const hsl = (r, g, b) => { r /= 255; g /= 255; b /= 255; const x = Math.max(r, g, b), n = Math.min(r, g, b), l = (x + n) / 2, d = x - n; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)); const h = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l]; };
const hex = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };
function palette(h, s) {
  const c = (S, L, A) => `hsl(${Math.round(h)} ${Math.round(S * 100)}% ${Math.round(L * 100)}%${A ? ' / ' + A : ''})`; const q = Math.max(0.55, Math.min(0.95, s)), y = h > 45 && h < 190; // 노랑~청록은 눈에 더 밝게 보인다
  return { a: c(q, y ? 0.5 : 0.62), al: c(Math.min(1, q + 0.05), y ? 0.7 : 0.8), ad: c(q * 0.8, y ? 0.2 : 0.28), ad2: c(q, y ? 0.33 : 0.46), dk: c(q * 0.55, 0.16, 0.92), bg1: c(q * 0.6, 0.24), bg2: c(q * 0.55, 0.11), ink: hex(h, q * (y ? 0.17 : 0.34), 0.074) }; /* ink: 설정 창 바탕. 창 틀 버튼 색으로도 쓰여서 #rrggbb로 준다 */
}
function fromHex(hex) { const n = parseInt(hex.slice(1), 16); const [h, s] = hsl(n >> 16, (n >> 8) & 255, n & 255); return palette(h, s); }
function mainColor(img) {
  const b = img.resize({ width: 28, height: 28 }).toBitmap(), bin = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < b.length; i += 4) { const [h, s, l] = hsl(b[i + 2], b[i + 1], b[i]); const w = s * s * (l > 0.12 && l < 0.92 ? 1 : 0.05); const k = bin[Math.floor(h / 15) % 24]; k[0] += w; k[1] += Math.cos((h * Math.PI) / 180) * w; k[2] += Math.sin((h * Math.PI) / 180) * w; k[3] += s * w; }
  const m = bin.sort((x, y) => y[0] - x[0])[0]; if (m[0] < 6) return palette(255, 0.55);
  return palette(((Math.atan2(m[2], m[1]) * 180) / Math.PI + 360) % 360, m[3] / m[0]);
}
const cache = new Map();
/* 유튜브 썸네일은 큰 것부터. 큰 것이 없는 영상도 있다 */
const TUBE = /^(https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/)\w+\.jpg$/, get = async (url, ms) => { const m = url.match(TUBE); for (const u of m ? [m[1] + 'maxresdefault.jpg', m[1] + 'mqdefault.jpg'] : [url]) { const r = await fetch(u, { signal: AbortSignal.timeout(ms) }); if (!r.ok) continue; const img = nativeImage.createFromBuffer(Buffer.from(await r.arrayBuffer())); if (!img.isEmpty()) return img; } return null; };
/* 가로로 긴 그림은 가운데를 정사각형으로 */
const square = (img) => { const { width: w, height: h } = img.getSize(), s = Math.min(w, h); return w === h ? img : img.crop({ x: (w - s) >> 1, y: (h - s) >> 1, width: s, height: s }); };
async function loadArt(url) {
  if (cache.has(url)) return cache.get(url);
  if (!TUBE.test(url) && !/(^|\.)(mzstatic\.com|shazam\.com)$/.test(new URL(url).hostname)) return null;
  let img = await get(url.replace(/\/\d+x\d+(bb|cc)/, '/500x500$1'), 10000); if (!img) return null; img = square(img).resize({ width: 500, height: 500, quality: 'best' });
  const o = { url, data: 'data:image/jpeg;base64,' + img.toJPEG(86).toString('base64'), colors: mainColor(img) }; cache.set(url, o); if (cache.size > 40) cache.delete(cache.keys().next().value); return o;
}
// 후보 카드에 쓸 작은 정사각형 그림. 앨범 그림이 없으면 유튜브 썸네일 가운데를 잘라 쓴다
const thumbs = new Map();
async function loadThumb(url) {
  if (thumbs.has(url)) return thumbs.get(url); if (!/(^|\.)(mzstatic\.com|shazam\.com|ytimg\.com)$/.test(new URL(url).hostname)) return null;
  const img = await get(url.replace(/\/\d+x\d+(bb|cc)/, '/300x300$1'), 6000); if (!img) return null;
  const d = 'data:image/jpeg;base64,' + square(img).resize({ width: 264, height: 264, quality: 'best' }).toJPEG(84).toString('base64'); thumbs.set(url, d); if (thumbs.size > 60) thumbs.delete(thumbs.keys().next().value); return d;
}
module.exports = { loadArt, loadThumb, fromHex, palette };
