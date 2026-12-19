/**
 * 标签中文翻译与中文搜索
 * 数据：tagdb.data.js（由 tools/build_tagdb.py 从原版 EhViewer 的 zh-rCN 标签翻译库生成，按需懒加载）
 * 能力：
 *  - tagZh(ns, tag) / groupZh(ns)：详情页标签/分组的中文译文
 *  - translateQuery(str)：把搜索框里的中文标签词贪心转换为 e-hentai 的英文查询（如 巨乳 → female:"big breasts"）
 *  - suggestZh(text)：输入中文时的标签候选（用于搜索框下拉联想）
 */

let DB = null;
let readyPromise = null;
let lowerIdx = null;
let byZh = null;
let suggestions = [];
let maxKeyLen = 0;

/** 常见口语化中文别名（数据库里可能是“汉语/日语/英语…”，这里补充更常用的写法） */
const ALIASES = {
  '中文': ['language:chinese'],
  '汉语': ['language:chinese'],
  '国语': ['language:chinese'],
  '简中': ['language:chinese'],
  '繁中': ['language:chinese'],
  '日文': ['language:japanese'],
  '日语': ['language:japanese'],
  '英文': ['language:english'],
  '英语': ['language:english'],
  '韩文': ['language:korean'],
  '韩语': ['language:korean'],
  '无码': ['other:uncensored'],
  '无修': ['other:uncensored'],
  '丝袜': ['female:stockings'],
  '黑丝': ['female:stockings'],
  '白丝': ['female:stockings'],
  '女同': ['female:yuri'],
  'ntr': ['female:netorare'],
  'NTR': ['female:netorare'],
  '姊妹': ['female:sister'],
  '姊姊': ['female:sister'],
  '姐姐': ['female:sister'],
  '妹妹': ['female:sister'],
  '汉化': ['language:chinese'],
  '漢化': ['language:chinese'],
};

/** 简繁 / 异体字折叠表（仅用于匹配，不改变显示；覆盖标签里常见写法，如 姊→姐） */
const FOLD_PAIRS = '姊姐 妳你 祕秘 裡里 裏里 臺台 檯台 髮发 麵面 係系 喫吃 麼么 為为 與与 個个 這这 說说 時时 會会 來来 對对 開开 關关 學学 國国 愛爱 戀恋 體体 雙双 單单 處处 兒儿 樣样 點点 電电 車车 門门 問问 間间 聞闻 見见 現现 實实 寶宝 貝贝 買买 賣卖 頭头 臉脸 腳脚 襪袜 絲丝 線线 網网 織织 結结 緣缘 紅红 綠绿 藍蓝 黃黄 銀银 鐵铁 鎖锁 鏡镜 鐘钟 長长 陽阳 陰阴 雲云 風风 靈灵 龍龙 鳳凤 鳥鸟 魚鱼 貓猫 豬猪 雞鸡 鴨鸭 龜龟 獸兽 觸触 齒齿 腦脑 膚肤 無无 碼码 漢汉 語语 韓韩 蘭兰 義义 東东 馬马 島岛 灣湾 邊边 遠远 進进 運运 過过 達达 還还 著着 於于 從从 眾众 傘伞 乾干 嗎吗';
const FOLD = (() => {
  const m = new Map();
  for (const part of FOLD_PAIRS.split(/\s+/)) {
    if (part.length === 2 && part[0] !== part[1]) m.set(part[0], part[1]);
  }
  return m;
})();

function foldText(s) {
  let out = '';
  for (const ch of String(s == null ? '' : s)) out += FOLD.get(ch) || ch;
  return out;
}

const CJK_SINGLE_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
function isCjk(ch) { return CJK_SINGLE_RE.test(ch); }

const NS_ORDER = ['language', 'female', 'male', 'other', 'mixed', 'reclass', 'parody', 'character', 'artist', 'group', 'cosplayer'];
const TAG_NAMESPACES = new Set(NS_ORDER);

function rankQuery(q) {
  const idx = q.indexOf(':');
  const ns = idx > 0 ? q.slice(0, idx).toLowerCase() : '';
  const i = NS_ORDER.indexOf(ns);
  return i < 0 ? 50 : i;
}

/**
 * 构造 E-Hentai 能识别的标签查询：
 * - 单词标签：`female:glasses`
 * - 多词标签：`female:"big breasts$"`（引号内的 `$` 是 E-Hentai 的精确标签结束符，缺了它站点会把整段当标题短语→0 结果）
 */
export function tagQuery(ns, tag) {
  const t = String(tag == null ? '' : tag).trim().replace(/\s+/g, ' ');
  return /[\s"]/.test(t) ? `${ns}:"${t}$"` : `${ns}:${t}`;
}

/**
 * 判断查询是否恰好是「一个标签」（如 `female:"oppai loli$"`、`language:chinese`）。
 * 是的话可走站点规范的 /tag/<ns>:<tag> 标签页（和画廊页标签链接一致）；
 * 多标签、关键词、排除项（-yaoi）返回 null。
 * @returns {{ns:string, tag:string}|null}
 */
export function parseSingleTag(q) {
  const s = String(q == null ? '' : q).trim();
  const m = s.match(/^([A-Za-z]+):(?:"([^"]+)"|([^\s"]+))$/);
  if (!m) return null;
  const ns = m[1].toLowerCase();
  if (!TAG_NAMESPACES.has(ns)) return null;
  const tag = (m[2] != null ? m[2] : m[3]).replace(/\$+$/, '').trim().replace(/\s+/g, ' ');
  if (!tag) return null;
  return { ns, tag };
}

function makeQuery(ns, tag) {
  return tagQuery(ns, tag);
}

function buildIndex() {
  byZh = new Map();
  suggestions = [];
  maxKeyLen = 0;
  const add = (zh, query) => {
    zh = String(zh || '').trim();
    if (!zh) return;
    let arr = byZh.get(zh);
    if (!arr) { arr = []; byZh.set(zh, arr); }
    if (!arr.includes(query)) arr.push(query);
  };
  for (const [zh, queries] of Object.entries(ALIASES)) {
    for (const q of queries) add(zh, q);
  }
  if (DB && DB.t) {
    for (const ns of Object.keys(DB.t)) {
      const map = DB.t[ns] || {};
      for (const tag of Object.keys(map)) {
        const zh = map[tag];
        if (zh) add(zh, makeQuery(ns, tag));
      }
    }
  }
  byZh.forEach((arr) => arr.sort((a, b) => rankQuery(a) - rankQuery(b) || a.length - b.length));
  byZh.forEach((arr, zh) => {
    if (!zh) return;
    const q = arr[0];
    // 下拉里显示不带 $ 的友好写法，实际插入用带 $ 的精确查询
    const display = q.replace(/\$"$/, '"');
    const fold = foldText(zh);
    const seen = new Set();
    for (const ch of fold) if (isCjk(ch)) seen.add(ch);
    suggestions.push({ zh, query: q, display, pr: rankQuery(q), fold, flen: seen.size });
  });
  for (const k of byZh.keys()) if (k.length > maxKeyLen) maxKeyLen = k.length;
}

/** 按需加载标签库（失败时返回 null，界面退化为纯英文） */
export function loadTagDB() {
  if (DB) return Promise.resolve(DB);
  if (!readyPromise) {
    readyPromise = import('./tagdb.data.js').then((m) => {
      DB = (m && m.DB) || null;
      lowerIdx = null;
      buildIndex();
      return DB;
    }).catch(() => { readyPromise = null; return null; });
  }
  return readyPromise;
}

export function isTagDBReady() {
  return !!DB;
}

function ensureLowerIndex() {
  if (lowerIdx) return lowerIdx;
  lowerIdx = {};
  if (DB && DB.t) {
    for (const ns of Object.keys(DB.t)) {
      const map = DB.t[ns] || {};
      const low = {};
      for (const tag of Object.keys(map)) low[tag.toLowerCase()] = map[tag];
      lowerIdx[ns] = low;
    }
  }
  return lowerIdx;
}

function normTag(tag) {
  return String(tag == null ? '' : tag).trim().replace(/\s+/g, ' ');
}

/** 分组名中文（如 female → 女性） */
export function groupZh(ns) {
  if (!DB || !DB.g) return '';
  return DB.g[ns] || '';
}

/** 单个标签的中文译文；没有则返回空串 */
export function tagZh(ns, tag) {
  if (!DB || !DB.t) return '';
  const table = DB.t[ns];
  if (!table) return '';
  const key = normTag(tag);
  if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
  const lowKey = key.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(table, lowKey)) return table[lowKey];
  const low = ensureLowerIndex()[ns];
  if (low && Object.prototype.hasOwnProperty.call(low, lowKey)) return low[lowKey];
  return '';
}

/** 输入中文时的标签候选（按“完全匹配 > 前缀 > 包含”排序） */
/**
 * 近似匹配：按「折叠后的中文字形重合度」给标签中文译文打分（不依赖语义模型，纯本地）。
 * 用于「姊妹→姐妹→female:sister」「姐崎→…」这类写法/异体/近义差异。
 */
function fuzzyZh(text, limit = 6) {
  const fq = foldText(text);
  const qchars = [];
  for (const ch of new Set(fq)) if (isCjk(ch)) qchars.push(ch);
  if (!qchars.length) return [];
  const scored = [];
  for (const e of suggestions) {
    let overlap = 0;
    for (const c of qchars) if (e.fold.includes(c)) overlap++;
    if (!overlap) continue;
    const maxLen = Math.max(qchars.length, e.flen || 1);
    let score = overlap / maxLen;
    if (e.fold === fq) score = Math.max(score + 0.15, 1.15);
    else if (e.fold.includes(fq) || fq.includes(e.fold)) score = Math.max(score, 0.85);
    if (overlap >= 2) score += 0.1;
    if (score < 0.5) continue;
    scored.push({ e, score });
  }
  scored.sort((a, b) => b.score - a.score
    || Math.abs(a.e.zh.length - text.length) - Math.abs(b.e.zh.length - text.length)
    || a.e.pr - b.e.pr
    || a.e.zh.localeCompare(b.e.zh));
  return scored.slice(0, limit).map(({ e, score }) => ({ zh: e.zh, query: e.query, display: e.display, score }));
}

/** 输入中文时的标签候选（完全匹配 > 折叠/异体同义 > 前缀 > 包含 > 近似字形/语义） */
export function suggestZh(text, limit = 8) {
  if (!byZh) return [];
  const q = String(text == null ? '' : text).trim();
  if (!q) return [];
  const fq = foldText(q);
  const out = [];
  const seen = new Set();
  for (const e of suggestions) {
    let rank = -1;
    if (e.zh === q) rank = 0;
    else if (e.fold === fq) rank = 1;            // 折叠后一致：姊妹 → 姐妹
    else if (e.zh.startsWith(q)) rank = 2;
    else if (e.fold.startsWith(fq)) rank = 3;
    else if (e.zh.includes(q)) rank = 4;
    else if (e.fold.includes(fq)) rank = 5;
    if (rank < 0) continue;
    seen.add(e.zh);
    out.push({ zh: e.zh, query: e.query, display: e.display, rank, len: e.zh.length, pr: e.pr });
  }
  out.sort((a, b) => a.rank - b.rank || a.len - b.len || a.pr - b.pr);
  if (!out.length) {
    for (const c of fuzzyZh(q, limit)) {
      if (seen.has(c.zh)) continue;
      seen.add(c.zh);
      out.push({ zh: c.zh, query: c.query, display: c.display, rank: 6, len: c.zh.length, pr: rankQuery(c.query) + (1 - c.score) });
    }
  }
  // 同一英文查询只保留最优的一条（别名/异体可能多条指向同一个标签，如 姊妹/姊姊/姐姐 → female:sister）
  const res = [];
  const seenQ = new Set();
  for (const it of out) {
    if (seenQ.has(it.query)) continue;
    seenQ.add(it.query);
    res.push({ zh: it.zh, query: it.query, display: it.display });
    if (res.length >= limit) break;
  }
  return res;
}

let enIndex = null;
function ensureEnIndex() {
  if (enIndex) return enIndex;
  enIndex = [];
  if (DB && DB.t) {
    for (const ns of Object.keys(DB.t)) {
      const map = DB.t[ns] || {};
      for (const [tag, zh] of Object.entries(map)) {
        if (zh) enIndex.push({ ns, tag, tagL: tag.toLowerCase(), zh });
      }
    }
  }
  return enIndex;
}

/** 输入英文单词时的标签候选（按英文标签名包含匹配，同样返回中文译文用于展示） */
export function suggestEn(text, limit = 8) {
  if (!DB) return [];
  const q = String(text == null ? '' : text).toLowerCase().replace(/^[+-]/, '').trim();
  if (q.length < 2) return [];
  const cands = [];
  for (const e of ensureEnIndex()) {
    const idx = e.tagL.indexOf(q);
    if (idx < 0) continue;
    let rank = 2;
    if (idx === 0) rank = e.tagL.length === q.length ? 0 : 1;
    const query = makeQuery(e.ns, e.tag);
    cands.push({ zh: e.zh, query, display: query.replace(/\$"$/, '"'), rank, len: e.tagL.length, pr: rankQuery(query) });
  }
  cands.sort((a, b) => a.rank - b.rank || a.len - b.len || a.pr - b.pr);
  const seen = new Set();
  const seenDisp = new Set();
  const out = [];
  for (const it of cands) {
    if (seen.has(it.query)) continue;
    // 同一英文短语出现在不同命名空间（如 female:/male:）时，只留优先级最高的一条展示
    const dispKey = `${String(it.display || '').replace(/^[A-Za-z][A-Za-z0-9_-]*:/, '')}|${it.zh}`;
    if (seenDisp.has(dispKey)) continue;
    seen.add(it.query);
    seenDisp.add(dispKey);
    out.push({ zh: it.zh, query: it.query, display: it.display });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 把搜索框文本里的中文标签词转换成 e-hentai 能识别的英文查询，并规范化查询语法：
 * - 贪心最长匹配（“巨乳 中文” → `female:"big breasts$" language:chinese`）
 * - 纯 ASCII 的键要求词边界，避免误伤普通英文词
 * - 支持 E-Hentai 的包含/排除写法（空格分隔的 token，双引号内空格不切分）：
 *     `+巨乳 +中文` → `female:"big breasts$" language:chinese`（`+` 表示包含，输出时去掉加号）
 *     `+巨乳 -中文` → `female:"big breasts$" -language:chinese`（`-` 紧贴标签，表示排除）
 *     `+中文`       → `language:chinese`（单个标签仍会走 /tag/ 标签页）
 * - 手写 `female:"big breasts"` 自动补精确标签结束符 `$`（带不带 `-` 都可以）
 * - 未识别的中文原样保留并在 unresolved 中返回（e站只索引英文标签）
 * @param {string} input
 * @returns {{out:string, changes:{from:string,to:string}[], unresolved:string[]}}
 */
export function translateQuery(input) {
  const raw = String(input == null ? '' : input);
  if (!byZh) return { out: raw.replace(/\s+/g, ' ').trim(), changes: [], unresolved: [], approx: [] };

  const changes = [];
  const unresolved = [];
  const approx = [];
  const outTokens = [];

  for (const tok of splitQueryTokens(raw)) {
    let sign = '';
    let body = tok;
    if (body.length > 1 && (body[0] === '+' || body[0] === '-')) {
      sign = body[0];
      body = body.slice(1);
    } else if (body === '+' || body === '-') {
      // 孤立的 +/- 不当作包含/排除前缀，原样保留
      outTokens.push(body);
      continue;
    }

    const tr = translateTokenBody(body);
    // 手写的 `female:"big breasts"` 自动补齐精确标签结束符 `$`（E-Hentai 语法要求）
    let q = tr.out.replace(/([A-Za-z][A-Za-z0-9_-]*):"([^"$]+)"/g, (m, ns, tag) => `${ns}:"${tag}$"`);
    // 未识别中文（连续 2 字及以上）：按折叠字形/近义找最接近的标签近似替换（姊妹 → 姐妹 → female:sister）
    q = q.replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]{2,}/g, (run) => {
      const cand = fuzzyZh(run, 1)[0];
      if (!cand) return run;
      approx.push({ from: sign + run, to: (sign === '-' ? '-' : '') + cand.query, via: cand.zh });
      return cand.query;
    });
    // 排除项：负号必须紧贴在标签/关键词前（不能是 "- language:chinese"）；包含项：去掉显式加号
    outTokens.push(sign === '-' ? '-' + q : q);

    tr.changes.forEach((c, idx) => {
      changes.push({
        from: (idx === 0 && sign ? sign : '') + c.from,
        to: (sign === '-' ? '-' : '') + c.to,
      });
    });
  }

  const out = outTokens.join(' ').replace(/\s+/g, ' ').trim();
  // 仍剩下的中文 = 既无精确翻译、也无足够接近的近似标签
  const re = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;
  let mm;
  while ((mm = re.exec(out))) {
    if (!unresolved.includes(mm[0])) unresolved.push(mm[0]);
  }
  return { out, changes, unresolved, approx };
}

/** 按空白把查询切成 token；双引号内的空格不切分（`female:"big breasts$"`、`-"blue archive"` 保持整体） */
function splitQueryTokens(s) {
  const out = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') {
      inQuote = !inQuote;
      cur += c;
    } else if (!inQuote && /\s/.test(c)) {
      if (cur) { out.push(cur); cur = ''; }
    } else {
      cur += c;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** 对外：按空白切分查询（双引号内的空格不切分），供空结果“去掉某标签”等 UI 使用 */
export function splitQueryTerms(input) {
  return splitQueryTokens(String(input == null ? '' : input));
}

/** 把一个 token 的主体（已去掉 +/- 前缀）里的中文标签词替换为英文查询 */
function translateTokenBody(s) {
  const changes = [];
  let out = '';
  let i = 0;
  while (i < s.length) {
    let sub = '';
    let query = '';
    const maxLen = Math.min(maxKeyLen, s.length - i);
    for (let len = maxLen; len >= 1; len--) {
      const cand = s.substr(i, len);
      let arr = byZh.get(cand);
      if (!arr) {
        const low = cand.toLowerCase();
        if (low !== cand) arr = byZh.get(low);
      }
      if (!arr || !arr.length) continue;
      if (/^[\x20-\x7e]+$/.test(cand)) {
        const before = i > 0 ? s[i - 1] : '';
        const after = i + len < s.length ? s[i + len] : '';
        if (/[A-Za-z0-9_]/.test(before) || /[A-Za-z0-9_]/.test(after)) continue;
      }
      sub = cand;
      query = arr[0];
      break;
    }
    if (sub) {
      if (out && !/\s$/.test(out)) out += ' ';
      out += query;
      changes.push({ from: sub, to: query });
      i += sub.length;
    } else {
      out += s[i];
      i += 1;
    }
  }
  return { out, changes };
}
