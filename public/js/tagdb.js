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
};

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
    suggestions.push({ zh, query: q, display, pr: rankQuery(q) });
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
export function suggestZh(text, limit = 8) {
  if (!byZh) return [];
  const q = String(text == null ? '' : text).trim();
  if (!q) return [];
  const out = [];
  for (const e of suggestions) {
    if (!e.zh.includes(q)) continue;
    const rank = e.zh === q ? 0 : (e.zh.startsWith(q) ? 1 : 2);
    out.push({ zh: e.zh, query: e.query, display: e.display, rank, len: e.zh.length, pr: e.pr });
  }
  out.sort((a, b) => a.rank - b.rank || a.len - b.len || a.pr - b.pr);
  return out.slice(0, limit).map(({ zh, query, display }) => ({ zh, query, display }));
}

/**
 * 把搜索框文本里的中文标签词转换成 e-hentai 能识别的英文查询。
 * - 贪心最长匹配（“巨乳 中文” → `female:"big breasts" language:chinese`）
 * - 纯 ASCII 的键要求词边界，避免误伤普通英文词
 * - 未识别的中文原样保留并在 unresolved 中返回（e站只索引英文标签）
 * @param {string} input
 * @returns {{out:string, changes:{from:string,to:string}[], unresolved:string[]}}
 */
export function translateQuery(input) {
  const s = String(input == null ? '' : input);
  if (!byZh) return { out: s.replace(/[ \t]+/g, ' ').trim(), changes: [], unresolved: [] };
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
  out = out.replace(/[ \t]+/g, ' ').trim();
  // 手写的 `female:"big breasts"` 自动补齐精确标签结束符 `$`（E-Hentai 语法要求）
  out = out.replace(/([A-Za-z][A-Za-z0-9_-]*):"([^"$]+)"/g, (m, ns, tag) => `${ns}:"${tag}$"`);
  const unresolved = [];
  const re = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;
  let m;
  while ((m = re.exec(out))) {
    if (!unresolved.includes(m[0])) unresolved.push(m[0]);
  }
  return { out, changes, unresolved };
}
