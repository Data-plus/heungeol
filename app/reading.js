// 일본어 가사 → 한글 독음. 형태소 분석(ipadic)으로 한자 읽기를 얻고, 노래 박자(모라)에 맞춰 적는다.
const { clean, plain, fill } = require('./kanji');
const path = require('path');
const kuromoji = require('@sglkc/kuromoji');

const KANA = /[\u3041-\u3096\u30a1-\u30fa]/, KANJI = /[\u3400-\u9fff々〆ヶ]/;
const isJapanese = (s) => KANA.test(s);
const toKata = (s) => s.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

const ROWS = {
  ア: '아', イ: '이', ウ: '우', エ: '에', オ: '오', カ: '카', キ: '키', ク: '쿠', ケ: '케', コ: '코',
  ガ: '가', ギ: '기', グ: '구', ゲ: '게', ゴ: '고', サ: '사', シ: '시', ス: '스', セ: '세', ソ: '소',
  ザ: '자', ジ: '지', ズ: '즈', ゼ: '제', ゾ: '조', タ: '타', チ: '치', ツ: '츠', テ: '테', ト: '토',
  ダ: '다', ヂ: '지', ヅ: '즈', デ: '데', ド: '도', ナ: '나', ニ: '니', ヌ: '누', ネ: '네', ノ: '노',
  ハ: '하', ヒ: '히', フ: '후', ヘ: '헤', ホ: '호', バ: '바', ビ: '비', ブ: '부', ベ: '베', ボ: '보',
  パ: '파', ピ: '피', プ: '푸', ペ: '페', ポ: '포', マ: '마', ミ: '미', ム: '무', メ: '메', モ: '모',
  ヤ: '야', ユ: '유', ヨ: '요', ラ: '라', リ: '리', ル: '루', レ: '레', ロ: '로', ワ: '와', ヲ: '오',
  ヴ: '부', ヰ: '이', ヱ: '에', ヮ: '와', ヵ: '카', ヶ: '케',
  ァ: '아', ィ: '이', ゥ: '우', ェ: '에', ォ: '오', ャ: '야', ュ: '유', ョ: '요',
};
const PAIRS = {
  シェ: '셰', ジェ: '제', チェ: '체', ティ: '티', ディ: '디', トゥ: '투', ドゥ: '두', テュ: '튜', デュ: '듀',
  ファ: '파', フィ: '피', フェ: '페', フォ: '포', フュ: '퓨', ウィ: '위', ウェ: '웨', ウォ: '워', イェ: '예',
  ヴァ: '바', ヴィ: '비', ヴェ: '베', ヴォ: '보', ツァ: '차', ツィ: '치', ツェ: '체', ツォ: '초', スィ: '시',
};
const J_BASE = { キ: 'ㅋ', ギ: 'ㄱ', シ: 'ㅅ', ジ: 'ㅈ', チ: 'ㅊ', ヂ: 'ㅈ', ニ: 'ㄴ', ヒ: 'ㅎ', ビ: 'ㅂ', ピ: 'ㅍ', ミ: 'ㅁ', リ: 'ㄹ' };
const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
const JUNG = { ャ: 2, ュ: 17, ョ: 12 };
for (const [k, c] of Object.entries(J_BASE)) for (const [y, v] of Object.entries(JUNG)) {
  // 자/주/조, 차/추/초 는 한국어에서 쟈/쥬/죠와 소리가 같아 읽기 쉬운 쪽을 쓴다
  const plain = 'ㅈㅊ'.includes(c) ? { 2: 0, 17: 13, 12: 8 }[v] : v;
  PAIRS[k + y] = String.fromCharCode(0xac00 + CHO.indexOf(c) * 588 + plain * 28);
}
const JONG = { ㄴ: 4, ㅁ: 16, ㅅ: 19, ㅇ: 21 };
const isSyl = (c) => c && c >= '가' && c <= '힣';
const addJong = (c, j) => String.fromCharCode(c.charCodeAt(0) + JONG[j]);
const hasJong = (c) => (c.charCodeAt(0) - 0xac00) % 28 !== 0;
// 중성 → 길게 끌 때 이어 적을 모음
const STRETCH = ['아', '에', '아', '에', '오', '에', '오', '에', '오', '아', '에', '에', '오', '우', '오', '에', '이', '우', '으', '이', '이'];
const stretch = (c) => STRETCH[Math.floor(((c.charCodeAt(0) - 0xac00) % 588) / 28)];

function kataToHangul(k, longStyle = 'vowel') {
  const out = [];
  const put = (jong) => {
    const last = out[out.length - 1];
    if (isSyl(last) && !hasJong(last)) out[out.length - 1] = addJong(last, jong);
    else if (jong !== 'ㅅ') out.push('응');
  };
  for (let i = 0; i < k.length; i++) {
    const two = k.slice(i, i + 2), c = k[i], n = k[i + 1];
    if (PAIRS[two]) { out.push(PAIRS[two]); i++; continue; }
    if (c === 'ッ') { put('ㅅ'); continue; }
    if (c === 'ン') { put(/[マミムメモバビブベボパピプペポ]/.test(n || '') ? 'ㅁ' : /[カキクケコガギグゲゴ]/.test(n || '') ? 'ㅇ' : 'ㄴ'); continue; }
    if (c === 'ー' || c === '〜' || c === '～') {
      const last = out[out.length - 1];
      if (longStyle !== 'none') out.push(longStyle === 'dash' || !isSyl(last) ? '-' : stretch(last)); continue;
    }
    out.push(ROWS[c] || c);
  }
  return out.join('');
}

// 사전의 발음(は→ワ, へ→エ)을 쓰되, 장음으로 뭉친 부분은 원래 모음으로 되돌린다
function mergeReading(tk) {
  const r = tk.reading, p = tk.pronunciation;
  if (!r || r === '*') return toKata(tk.surface_form);
  if (!p || p === '*' || p.length !== r.length) return r;
  let s = '';
  for (let i = 0; i < p.length; i++) s += p[i] === 'ー' && r[i] === 'イ' ? 'イ' : p[i];
  return s;
}

const NUM = { '0': 'ゼロ', '1': 'イチ', '2': 'ニ', '3': 'サン', '4': 'ヨン', '5': 'ゴ', '6': 'ロク', '7': 'ナナ', '8': 'ハチ', '9': 'キュウ' };
// 사전 기본값이 노래에서 거의 안 쓰는 읽기일 때만 바로잡는다
const LYRIC_FIX = { 紅蓮華: 'グレンゲ', 揺蕩: 'タユタ', 鬱雑: 'ウザ', 屹度: 'キット', 苛立: 'イラダ', 其方: 'ソッチ', 此方: 'コッチ', 枯草: 'カレクサ', 乃: 'ノ', 閃: 'セン', 煌: 'キラ', 刹那: 'セツナ', 聖: 'セイ', 創聖: 'ソウセイ', 晴レ: 'ハレ', 前世: 'ゼンセ', 経て: 'ヘテ', 後: 'アト', 昏: 'クラ', 一人: 'ヒトリ', 二人: 'フタリ', 独り: 'ヒトリ', 大人: 'オトナ', 二十歳: 'ハタチ', 今日: 'キョー',  明日: 'アシタ', 私: 'ワタシ', 昨日: 'キノウ', 何処: 'ドコ', 何時: 'イツ', 何故: 'ナゼ', 貴方: 'アナタ', 貴女: 'アナタ', 此処: 'ココ', 其処: 'ソコ', 未だ: 'マダ', 永遠: 'エイエン', 瞬間: 'シュンカン', 理由: 'リユウ', 身体: 'カラダ', 躰: 'カラダ', 微笑み: 'ホホエミ', 想い: 'オモイ', 想: 'オモ', 逢: 'ア', 哀しみ: 'カナシミ', 唄: 'ウタ', 詩: 'ウタ', 煌めき: 'キラメキ', 煌めく: 'キラメク' };

class Reader {
  constructor() { this.tk = null; this.longStyle = 'vowel'; this.words = {}; }
  init() {
    const dicPath = path.join(path.dirname(require.resolve('@sglkc/kuromoji/package.json')), 'dict');
    this.ready ??= new Promise((ok, no) => kuromoji.builder({ dicPath }).build((e, t) => (e ? no(e) : ok((this.tk = t)))));
    return this.ready;
  }
  // 사용자 사전: { '運命': '사다메' } — 한글 또는 가나
  setWords(w) { this.words = w || {}; }

  read(line) {
    if (!isJapanese(line) && !KANJI.test(line)) return line;
    // 運命(さだめ) 처럼 가사에 읽기가 적혀 있으면 그걸 따른다
    const fixed = []; const mark = (txt) => { fixed.push(txt); return ` \ue000${String.fromCharCode(0xe100 + fixed.length - 1)} `; };
    let s = plain(clean(line)).normalize('NFKC').replace(/([\u3400-\u9fff々]+)[(（]([\u3041-\u3096\u30a1-\u30faー]+)[)）]/g,
      (m, kj, kn) => (kn.length <= kj.length * 4 ? mark(kataToHangul(toKata(kn), this.longStyle)) : m));
    for (const w of Object.keys(this.words).sort((a, b) => b.length - a.length)) {
      if (w && s.includes(w)) { const v = this.words[w]; s = s.split(w).join(mark(KANA.test(v) ? kataToHangul(toKata(v), this.longStyle) : v)); }
    }
    const marked = fixed.length > 0;
    return s.split(/(\ue000[\ue100-\uf8ff]|\s+)/).map((part) => {
      if (!part) return '';
      if (part[0] === '\ue000') return fixed[part.charCodeAt(1) - 0xe100];
      if (/^\s+$/.test(part)) return ' ';
      const t0 = this._tok(part)[0];
      return (/助詞|助動詞|記号/.test(t0?.pos || '') ? '\ue001' : '') + this._segment(part);
    }).join('').replace(/ *\ue001/g, (m, at, all) => (marked ? '' : m.replace('\ue001', ''))).replace(/ {2,}/g, ' ').replace(/ ([,.!?、。」』)])/g, '$1').replace(/"\s*([^"]*?)\s*"/g, '"$1"').trim();
  }

  /** [{s: 표기, k: 가나}] — 받아쓴 글자와 시각을 낱말 단위로 잇는 데 쓴다 */
  parts(text) { const T = this._tok(text); return T.map((t, i) => ({ s: t.surface_form, k: t.surface_form === '君' ? 'キミ' : LYRIC_FIX[t.surface_form] || this._yomi(T, i) })); }
  _tok(text) { const s = plain(clean(text)); try { return this.tk.tokenize(s); } catch { return [{ surface_form: s, reading: '*', pos: '', pos_detail_1: '', word_type: 'UNKNOWN' }]; } } // 한 줄을 못 읽어도 노래 전체가 멈추지 않게
  /** i번째 낱말의 가나 읽기. 사전에 없는 글자는 보충표로 채운다 */
  _yomi(T, i) { const k = mergeReading(T[i]); return /[\u3400-\u9fff々]/.test(k) ? fill(k, T.slice(i + 1, i + 4).map((t) => t.surface_form).join(''), T.slice(Math.max(0, i - 2), i).map((t) => t.surface_form).join(''), (c) => { const r = this.tk.tokenize(c)[0]; const y = mergeReading(r); return KANJI.test(y) ? '' : y; }) : k; }
  // 소리 비교용: 가나 발음만 이어 붙인다
  kana(line) {
    const s = line.normalize('NFKC').replace(/([\u3400-\u9fff々]+)[(（]([\u3041-\u3096\u30a1-\u30faー]+)[)）]/g, '$2');
    const T = this._tok(s); return T.map((t, i) => (t.surface_form === '君' ? 'キミ' : null) || LYRIC_FIX[t.surface_form] || this._yomi(T, i)).join('');
  }

  _segment(text) {
    const toks = this._tok(text);
    const chunks = []; let prev = null;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i]; let k;
      const nx = toks[i + 1];
      if (LYRIC_FIX[t.surface_form + (nx?.surface_form || '')] && nx) {
        k = LYRIC_FIX[t.surface_form + nx.surface_form]; i++;
      } else if (LYRIC_FIX[t.surface_form]) k = LYRIC_FIX[t.surface_form];
      else if (/^\d$/.test(t.surface_form)) k = NUM[t.surface_form];
      else if (t.pos === '助動詞' && t.surface_form === 'う') k = 'ー';
      else if (t.surface_form === '君' && prev?.pos_detail_1 !== '固有名詞') k = 'キミ';
      else k = this._yomi(toks, i);
      const sym = t.pos === '記号' && !KANA.test(t.surface_form) && !/[ー〜～]/.test(t.surface_form);
      const glue = !prev || t.pos === '助詞' || t.pos === '助動詞' || sym ||
        (t.pos === '名詞' ? (t.pos_detail_1 === '接尾' && prev.pos === '名詞') || (t.pos_detail_1 === '非自立' && /^[のん]$/.test(t.surface_form)) : /接尾|非自立/.test(t.pos_detail_1)) ||
        prev.pos === '接頭詞' || (prev.pos_detail_1 === 'サ変接続' && t.basic_form === 'する') ||
        (/^[ぁ-んァ-ンー]$/.test(t.surface_form)) || /[「『（(]$/.test(prev.surface_form) ||
        (/^\d+$/.test(t.surface_form) && /^\d+$/.test(prev.surface_form)) ||
        (prev.word_type === 'UNKNOWN' && t.word_type === 'UNKNOWN' && !/[a-z]/i.test(t.surface_form + prev.surface_form));
      if (glue && chunks.length) chunks[chunks.length - 1] += k; else chunks.push(k);
      prev = t;
    }
    return chunks.map((c) => kataToHangul(c, this.longStyle)).join(' ')
      .replace(/、/g, ',').replace(/。/g, '.').replace(/[「」『』]/g, '"').replace(/・/g, ' ');
  }
}
module.exports = { Reader, kataToHangul, isJapanese, toKata };
