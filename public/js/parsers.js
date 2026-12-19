/**
 * EhViewer 网页版 - HTML 解析层
 *
 * 解析规则移植自 EhViewer_CN_SXJ (BiLi_PC_Gamer 分支, GPLv3) 的以下类，保持字段语义一致：
 *   client/parser/GalleryListParser.java
 *   client/parser/GalleryDetailParser.java
 *   client/parser/GalleryPageParser.java
 *   client/parser/GalleryPageUrlParser.java
 *   client/parser/GalleryDetailUrlParser.java
 *   client/parser/FavoritesParser.java
 *   client/EhUtils.kt, client/data/GalleryInfo.java, client/data/ListUrlBuilder.java
 *
 * 为了容忍站点小改动，DOM 选择比原实现更宽松，但优先级与回退顺序和原实现一致。
 */

export const CAT = {
  MISC: 0x1,
  DOUJINSHI: 0x2,
  MANGA: 0x4,
  ARTIST_CG: 0x8,
  GAME_CG: 0x10,
  IMAGE_SET: 0x20,
  COSPLAY: 0x40,
  ASIAN_PORN: 0x80,
  NON_H: 0x100,
  WESTERN: 0x200,
  ALL: 0x3ff,
  UNKNOWN: 0x400,
};

/** 对应 EhUtils.CATEGORY_VALUES / CATEGORY_STRINGS 与 BG_COLOR_* */
export const CATEGORY_META = {
  [CAT.MISC]: { key: 'misc', label: 'Misc', color: '#f06292', names: ['misc'] },
  [CAT.DOUJINSHI]: { key: 'doujinshi', label: 'Doujinshi', color: '#f44336', names: ['doujinshi'] },
  [CAT.MANGA]: { key: 'manga', label: 'Manga', color: '#ff9800', names: ['manga'] },
  [CAT.ARTIST_CG]: { key: 'artistcg', label: 'Artist CG', color: '#fbc02d', names: ['artistcg', 'artist cg sets', 'artist cg'] },
  [CAT.GAME_CG]: { key: 'gamecg', label: 'Game CG', color: '#4caf50', names: ['gamecg', 'game cg sets', 'game cg'] },
  [CAT.IMAGE_SET]: { key: 'imageset', label: 'Image Set', color: '#3f51b5', names: ['imageset', 'image sets', 'image set'] },
  [CAT.COSPLAY]: { key: 'cosplay', label: 'Cosplay', color: '#9c27b0', names: ['cosplay'] },
  [CAT.ASIAN_PORN]: { key: 'asianporn', label: 'Asian Porn', color: '#9575cd', names: ['asianporn', 'asian porn'] },
  [CAT.NON_H]: { key: 'non-h', label: 'Non-H', color: '#2196f3', names: ['non-h'] },
  [CAT.WESTERN]: { key: 'western', label: 'Western', color: '#8bc34a', names: ['western'] },
  [CAT.UNKNOWN]: { key: 'unknown', label: 'Unknown', color: '#78909c', names: ['unknown'] },
};

/** 搜索分类顺序（与 EhViewer 高级搜索里的顺序一致） */
export const CATEGORY_LIST = [
  CAT.MISC, CAT.DOUJINSHI, CAT.MANGA, CAT.ARTIST_CG, CAT.GAME_CG,
  CAT.IMAGE_SET, CAT.COSPLAY, CAT.ASIAN_PORN, CAT.NON_H, CAT.WESTERN,
];

export function getCategory(text) {
  const t = String(text == null ? '' : text).trim().toLowerCase();
  for (const value of CATEGORY_LIST) {
    if (CATEGORY_META[value].names.some((n) => n === t)) return value;
  }
  return CAT.UNKNOWN;
}

export function categoryMeta(cat) {
  return CATEGORY_META[cat] || CATEGORY_META[CAT.UNKNOWN];
}

/* ------------------------------------------------------------------ */
/* 语言识别（GalleryInfo.generateSLang）                                */
/* ------------------------------------------------------------------ */

const S_LANGS = ['EN', 'ZH', 'ES', 'KO', 'RU', 'FR', 'PT', 'TH', 'DE', 'IT', 'VI', 'PL', 'HU', 'NL', 'JA'];
const S_LANG_TAGS = [
  'language:english', 'language:chinese', 'language:spanish', 'language:korean',
  'language:russian', 'language:french', 'language:portuguese', 'language:thai',
  'language:german', 'language:italian', 'language:vietnamese', 'language:polish',
  'language:hungarian', 'language:dutch', 'language:japanese',
];
const S_LANG_PATTERNS = [
  /[(\[]eng(?:lish)?[)\]]|英訳/i,
  /[(\uFF08\[]ch(?:inese)?[)\uFF09\]]|[汉漢]化|中[国國][语語]|中文|中国翻訳/i,
  /[(\[]spanish[)\]]|[(\[]Español[)\]]|スペイン翻訳/i,
  /[(\[]korean?[)\]]|韓国翻訳/i,
  /[(\[]rus(?:sian)?[)\]]|ロシア翻訳/i,
  /[(\[]fr(?:ench)?[)\]]|フランス翻訳/i,
  /[(\[]portuguese|ポルトガル翻訳/i,
  /[(\[]thai(?: ภาษาไทย)?[)\]]|แปลไทย|タイ翻訳/i,
  /[(\[]german[)\]]|ドイツ翻訳/i,
  /[(\[]italiano?[)\]]|イタリア翻訳/i,
  /[(\[]vietnamese(?: Tiếng Việt)?[)\]]|ベトナム翻訳/i,
  /[(\[]polish[)\]]|ポーランド翻訳/i,
  /[(\[]hun(?:garian)?[)\]]|ハンガリー翻訳/i,
  /[(\[]dutch[)\]]|オランダ翻訳/i,
  /[(\[]jap(?:anese)?[)\]]|日本語/i,
];

export const LANG_LABELS = {
  EN: '英语', ZH: '中文', ES: '西班牙语', KO: '韩语', RU: '俄语', FR: '法语', PT: '葡萄牙语',
  TH: '泰语', DE: '德语', IT: '意大利语', VI: '越南语', PL: '波兰语', HU: '匈牙利语', NL: '荷兰语', JA: '日语',
};

function detectLanguage(tags, title) {
  if (tags && tags.length) {
    for (const tag of tags) {
      const t = String(tag).trim().toLowerCase();
      const i = S_LANG_TAGS.indexOf(t);
      if (i >= 0) return S_LANGS[i];
    }
  }
  if (title) {
    for (let i = 0; i < S_LANG_PATTERNS.length; i++) {
      if (S_LANG_PATTERNS[i].test(title)) return S_LANGS[i];
    }
  }
  return null;
}

export function langLabel(code) {
  return code ? LANG_LABELS[code] || code : '';
}

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */

function parseDoc(body) {
  if (body && typeof body === 'object' && typeof body.querySelector === 'function') return body;
  return new DOMParser().parseFromString(String(body == null ? '' : body), 'text/html');
}

function txt(el) {
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
}

function intOf(s, def = 0) {
  const n = parseInt(String(s == null ? '' : s).replace(/,/g, ''), 10);
  return Number.isFinite(n) ? n : def;
}

/**
 * 缩略图分辨率改写（EhUtils.handleThumbUrlResolution）
 * res: 0=原始 1=250 2=300
 */
export function handleThumbUrlResolution(url, res = 0) {
  if (!url) return url;
  const resolution = res === 1 ? '250' : res === 2 ? '300' : null;
  if (!resolution) return url;
  const index1 = url.lastIndexOf('_');
  const index2 = url.lastIndexOf('.');
  if (index1 >= 0 && index2 >= 0 && index1 < index2) {
    return url.substring(0, index1 + 1) + resolution + url.substring(index2);
  }
  return url;
}

/** EhUrl.getFixedPreviewThumbUrl —— 把旧的 exhentai 缩略图路径改写到 ehgt.org 前缀 */
export function getFixedPreviewThumbUrl(originUrl) {
  try {
    const u = new URL(originUrl);
    const seg = u.pathname.split('/').filter(Boolean);
    if (seg.length < 3) return originUrl;
    const last = seg[seg.length - 1];
    const secondLast = seg[seg.length - 2];
    const thirdLast = seg[seg.length - 3];
    if (last.startsWith(thirdLast) && last.startsWith(secondLast, thirdLast.length)) {
      return `https://ehgt.org/${thirdLast}/${secondLast}/${last}`;
    }
  } catch (_) { /* ignore */ }
  return originUrl;
}

/** 把 <br> 换行保留为 \n 的文本提取（评论内容用） */
function textWithBreaks(el) {
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return clone.textContent.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

/* ------------------------------------------------------------------ */
/* 分页栏（.ptt）                                                       */
/* ------------------------------------------------------------------ */

/**
 * 对应 GalleryListParser 的 pages/nextPage 解析：
 *   ptt.child(0).child(0).children() → 倒数第二个 td 为总页数，最后一个 td 的链接含 page=\d+
 */
function parsePtt(doc) {
  const out = { pages: -1, nextPage: 0 };
  const ptt = doc.querySelector('.ptt');
  if (!ptt) return out;
  try {
    const tr = ptt.tagName === 'TR' ? ptt : ptt.querySelector('tr');
    let cells;
    if (tr) cells = tr.children;
    else {
      const tbody = ptt.firstElementChild;
      const row = tbody && tbody.firstElementChild;
      cells = row ? row.children : ptt.children;
    }
    if (!cells || cells.length < 2) return out;
    out.pages = intOf(txt(cells[cells.length - 2]), -1);
    const last = cells[cells.length - 1];
    const a = last.querySelector('a');
    const href = a ? a.getAttribute('href') || '' : '';
    const m = href.match(/page=(\d+)/);
    if (m) out.nextPage = intOf(m[1], 0);
  } catch (_) { /* ignore */ }
  return out;
}

/* ------------------------------------------------------------------ */
/* 画廊列表（GalleryListParser）                                        */
/* ------------------------------------------------------------------ */

const GALLERY_HREF_RE = /\/g\/(\d+)\/([0-9a-f]{10})/i;

function parseRatingStyle(style) {
  const matches = [...String(style || '').matchAll(/(\d+)px/g)];
  if (matches.length < 2) return null;
  const num1 = intOf(matches[0][1], NaN);
  const num2 = intOf(matches[1][1], NaN);
  if (!Number.isFinite(num1) || !Number.isFinite(num2)) return null;
  let rate = 5 - Math.floor(num1 / 16);
  if (num2 === 21) return `${rate - 1}.5`;
  return String(rate);
}

const FAVORITE_SLOT_RGB = [
  ['0', '0', '0'], ['240', '0', '0'], ['240', '160', '0'], ['208', '208', '0'], ['0', '128', '0'],
  ['144', '240', '64'], ['64', '176', '240'], ['0', '0', '240'], ['80', '0', '128'], ['224', '128', '224'],
];

function parseFavoriteSlot(style) {
  const m = String(style || '').match(/background-color:\s*rgba\((\d+),\s*(\d+),\s*(\d+),/);
  if (!m) return -2;
  for (let i = 0; i < FAVORITE_SLOT_RGB.length; i++) {
    const rgb = FAVORITE_SLOT_RGB[i];
    if (m[1] === rgb[0] && m[2] === rgb[1] && m[3] === rgb[2]) return i;
  }
  return -2;
}

function parseTagGroupsFromTbody(tbody) {
  const groups = [];
  if (!tbody) return groups;
  for (const tr of tbody.children) {
    if (tr.tagName !== 'TR') continue;
    const tds = tr.children;
    if (tds.length < 2) continue;
    let name = txt(tds[0]).replace(/:$/, '');
    const tags = [];
    for (const a of tds[1].querySelectorAll('a, div')) {
      if (a.querySelector('a')) continue;
      const t = a.getAttribute('title') ? txt(a) : txt(a);
      if (t) tags.push(t);
    }
    if (!name && !tags.length) continue;
    if (name) groups.push({ ns: name, tags: [...new Set(tags)] });
  }
  return groups;
}

function parseGalleryItem(e) {
  const glname = e.querySelector('.glname');
  let href = null;
  let title = '';
  if (glname) {
    const anchor = glname.matches('a') ? glname
      : (glname.querySelector('a')
        || (glname.parentElement && glname.parentElement.matches('a') ? glname.parentElement : null));
    if (anchor) href = anchor.getAttribute('href');
    // 原实现：沿第一个子元素一路向下取文本（真实站点 glname 里还有 .gt 标签文字，不能直接取整段）
    let node = glname;
    while (node.children && node.children.length) node = node.children[0];
    title = txt(node);
    if (!title && anchor) title = txt(anchor);
  }
  if (!href) {
    const a = [...e.querySelectorAll('a[href]')].find((x) => GALLERY_HREF_RE.test(x.getAttribute('href') || ''));
    if (a) {
      href = a.getAttribute('href');
      if (!title) title = txt(a);
    }
  }
  if (!href) return null;
  const hm = href.match(GALLERY_HREF_RE);
  if (!hm) return null;
  const gid = Number(hm[1]);
  const token = hm[2].toLowerCase();
  if (!title) return null;

  // 标签：.gt / .gtl 的 title，以及 glname 内嵌的 tbody 标签
  let tgList = [...e.querySelectorAll('.gt, .gtl')].map((x) => x.getAttribute('title')).filter(Boolean);
  const tbody = glname ? glname.querySelector('tbody') : null;
  const groups = parseTagGroupsFromTbody(tbody);
  for (const g of groups) for (const t of g.tags) tgList.push(`${g.ns}:${t}`);
  tgList = [...new Set(tgList)];

  // 分类
  const ce = e.querySelector('.cn, .cs');
  const category = ce ? getCategory(txt(ce)) : CAT.UNKNOWN;

  // 缩略图
  let thumb = null;
  let thumbWidth = 0;
  let thumbHeight = 0;
  const styleSize = (style) => {
    const h = String(style || '').match(/height:\s*(\d+)px/i);
    const w = String(style || '').match(/width:\s*(\d+)px/i);
    return { w: w ? intOf(w[1]) : 0, h: h ? intOf(h[1]) : 0 };
  };
  const imgOf = (scope) => {
    if (!scope) return null;
    return scope.querySelector('img') || null;
  };
  const img = imgOf(e.querySelector('.glthumb')) || imgOf(e.querySelector('.gl1e')) || imgOf(e.querySelector('.gl3t')) || imgOf(e);
  if (img) {
    const src = img.getAttribute('data-src') || img.getAttribute('src') || '';
    if (src) {
      thumb = src;
      const s = styleSize(img.getAttribute('style'));
      thumbWidth = s.w;
      thumbHeight = s.h;
    }
  }

  // 上传者 / 页数
  let uploader = '';
  let pages = 0;
  const glhide = e.querySelector('.glhide');
  if (glhide) {
    const kids = glhide.children;
    if (kids.length > 0) uploader = txt(kids[0].querySelector('a') || kids[0]);
    if (kids.length > 1) {
      const m = txt(kids[1]).match(/(\d+)\s*page/i);
      if (m) pages = intOf(m[1]);
    }
  }
  if (!uploader) {
    const ua = e.querySelector('a[href*="/uploader/"]');
    if (ua) uploader = txt(ua);
  }
  if (!pages) {
    const gl5t = e.querySelector('.gl5t');
    if (gl5t) {
      const m = txt(gl5t).match(/(\d+)\s*page/i);
      if (m) pages = intOf(m[1]);
    }
  }
  if (!pages) {
    const m = (txt(e.querySelector('.gl3e') || e)).match(/(\d+)\s*page/i);
    if (m) pages = intOf(m[1]);
  }

  // 发布与收藏槽
  let posted = '';
  let favoriteSlot = -2;
  let postedNode = null;
  try {
    postedNode = e.querySelector(`#posted_${gid}`) || (e.ownerDocument && e.ownerDocument.getElementById(`posted_${gid}`));
  } catch (_) { postedNode = null; }
  if (postedNode) {
    posted = txt(postedNode);
    favoriteSlot = parseFavoriteSlot(postedNode.getAttribute('style'));
  }

  // 评分
  let rating = -1;
  let rated = false;
  const ir = e.querySelector('.ir');
  if (ir) {
    const r = parseRatingStyle(ir.getAttribute('style'));
    rating = r == null ? -1 : parseFloat(r);
    rated = ir.classList.contains('irr') || ir.classList.contains('irg') || ir.classList.contains('irb');
  }

  return {
    gid,
    token,
    title,
    titleJpn: '',
    thumb,
    thumbWidth,
    thumbHeight,
    category,
    posted,
    uploader,
    pages,
    rating,
    rated,
    tags: tgList,
    lang: detectLanguage(tgList, title),
    favSlot: favoriteSlot,
  };
}

/**
 * 解析画廊列表页（首页 / 热门 / 搜索 / 收藏共用）
 * @returns {{pages:number,nextPage:number,resultCount:string,galleries:object[],noWatchedTags:boolean,noHits:boolean}}
 */
export function parseGalleryList(body) {
  const doc = parseDoc(body);
  const raw = typeof body === 'string' ? body : '';
  const result = {
    pages: -1,
    nextPage: 0,
    resultCount: '',
    galleries: [],
    noWatchedTags: false,
    noHits: false,
    pagination: 'none',
    firstHref: '',
    prevHref: '',
    nextHref: '',
    lastHref: '',
  };
  const absHref = (href) => {
    if (!href) return '';
    const h = String(href).trim();
    if (!h || h === '#' || /^javascript:/i.test(h)) return '';
    try { return new URL(h, 'https://e-hentai.org/').href; } catch (_) { return ''; }
  };
  const navHref = (id) => {
    const el = doc.getElementById(id);
    return el ? absHref(el.getAttribute('href')) : '';
  };

  // 结果条数：列表页与搜索页都可能有 .searchtext
  const searchText = doc.querySelector('.searchtext');
  if (searchText) {
    const m = txt(searchText).match(/Found\s+([\d,]+\+?)\s+results?/i);
    result.resultCount = m ? m[1] : '';
  }
  const ptt = doc.querySelector('.ptt');
  if (!ptt) {
    // 现行站点的列表/搜索用 .searchnav 游标分页（#dnext / #unext → ?next=<gid>）
    result.firstHref = navHref('ufirst') || navHref('dfirst');
    result.prevHref = navHref('uprev') || navHref('dprev');
    result.nextHref = navHref('unext') || navHref('dnext');
    result.lastHref = navHref('ulast') || navHref('dlast');
    if (result.nextHref || result.prevHref || result.firstHref || result.lastHref) result.pagination = 'searchnav';
    if (raw.includes('No hits found</p>') || raw.includes('No hits found')) {
      result.noHits = true;
      result.pages = 0;
      return result;
    }
    if (raw.includes('You do not have any watched tags')) {
      result.noWatchedTags = true;
      result.pages = 0;
      return result;
    }
    if (!doc.querySelector('.itg')) {
      result.pages = 0;
      return result;
    }
  } else {
    const { pages, nextPage } = parsePtt(doc);
    result.pages = pages;
    result.nextPage = nextPage;
    result.pagination = 'ptt';
  }

  const itg = doc.querySelector('.itg');
  if (!itg) {
    if (result.pages < 0) result.pages = 0;
    return result;
  }
  let children;
  if (itg.tagName === 'TABLE') {
    children = itg.children[0] ? [...itg.children[0].children] : [];
  } else {
    children = [...itg.children];
  }
  for (const e of children) {
    const gi = parseGalleryItem(e);
    if (gi) result.galleries.push(gi);
  }
  if (result.galleries.length === 0) {
    // 空页 / 无结果
    if (result.pages < 0) result.pages = 0;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* 画廊详情（GalleryDetailParser）                                       */
/* ------------------------------------------------------------------ */

export class EhError extends Error {
  constructor(message, code = 'EH_ERROR', extra = null) {
    super(message);
    this.name = 'EhError';
    this.code = code;
    this.extra = extra;
  }
}

const PAGE_HREF_RE = /\/s\/([0-9a-f]{10})\/(\d+)-(\d+)/i;

export function parsePageUrl(url) {
  if (!url) return null;
  const m = String(url).match(PAGE_HREF_RE);
  if (!m) return null;
  const gid = intOf(m[2], -1);
  const page = intOf(m[3], 0) - 1;
  if (gid < 0 || page < 0) return null;
  return { gid, pToken: m[1].toLowerCase(), page };
}

function parsePreviewTiles(doc) {
  const tiles = [];
  const anchors = [...doc.querySelectorAll('a[href]')];
  for (const a of anchors) {
    const href = a.getAttribute('href') || '';
    const pm = href.match(PAGE_HREF_RE);
    if (!pm) continue;
    const pToken = pm[1].toLowerCase();
    const pageNo = intOf(pm[3], 0);
    if (pageNo <= 0) continue;
    const pos = pageNo - 1;

    // 找带 title="Page N: ..." 或带背景 url(...) 的容器
    const cand = a.querySelector('[title^="Page "]') || a.querySelector('[style*="url"]') || a.querySelector('div') || a;
    const titled = a.querySelector('[title^="Page "]') || (cand.getAttribute && /^Page\s/.test(cand.getAttribute('title') || '') ? cand : null);
    const styleEl = a.querySelector('[style*="url"]') || (cand.getAttribute && /url\(/.test(cand.getAttribute('style') || '') ? cand : null);
    let pageNum = 0, w = 0, h = 0, ext = '';
    const titleStr = (titled && titled.getAttribute('title')) || (a.getAttribute('title') || '');
    const tm = titleStr.match(/Page\s+(\d+):\s*(\d+)\s*x\s*(\d+)\s*\(([^)]+)\)/i);
    if (tm) {
      pageNum = intOf(tm[1]);
      w = intOf(tm[2]);
      h = intOf(tm[3]);
      ext = tm[4];
    }
    let imageUrl = '';
    let x = 0, y = 0;
    if (styleEl) {
      const style = styleEl.getAttribute('style') || '';
      const wm = style.match(/width:\s*(\d+)px/i);
      const hm = style.match(/height:\s*(\d+)px/i);
      if (wm) w = intOf(wm[1]) || w;
      if (hm) h = intOf(hm[1]) || h;
      const um = style.match(/url\(\s*(['"]?)([^'")]+)\1\s*\)/i);
      if (um) imageUrl = um[2];
      const after = style.slice(um ? style.indexOf(um[0]) + um[0].length : 0);
      const om = after.match(/(-?\d+)px\s+(-?\d+)(?:px)?/);
      if (om) { x = Math.abs(intOf(om[1])); y = Math.abs(intOf(om[2])); }
    }
    if (!imageUrl) {
      const img = a.querySelector('img');
      if (img) {
        imageUrl = img.getAttribute('data-src') || img.getAttribute('src') || '';
        const style = img.getAttribute('style') || '';
        const wm = style.match(/width:\s*(\d+)px/i);
        const hm = style.match(/height:\s*(\d+)px/i);
        if (wm && !w) w = intOf(wm[1]);
        if (hm && !h) h = intOf(hm[1]);
      }
    }
    if (!imageUrl) continue;
    tiles.push({
      pos: pageNum > 0 ? pageNum - 1 : pos,
      page: pageNum > 0 ? pageNum - 1 : pos,
      pToken,
      pageUrl: new URL(href, 'https://e-hentai.org/').href,
      imageUrl: getFixedPreviewThumbUrl(imageUrl),
      x, y,
      w: w || 180,
      h: h || 260,
    });
  }
  // 按 pos 去重排序
  const map = new Map();
  for (const t of tiles) if (!map.has(t.pos)) map.set(t.pos, t);
  return [...map.values()].sort((a, b) => a.pos - b.pos);
}

function parseComments(doc) {
  const comments = [];
  const cdiv = doc.getElementById('cdiv');
  if (!cdiv) return { comments, hasMore: false };
  for (const item of cdiv.querySelectorAll('.c1')) {
    try {
      const c3 = item.querySelector('.c3');
      const c4 = item.querySelector('.c4');
      const c5 = item.querySelector('.c5');
      const c6 = item.querySelector('.c6');
      let id = 0;
      const prev = item.previousElementSibling;
      if (prev) id = intOf((prev.getAttribute('name') || '').replace(/^[^\d]*/, ''), 0);
      let user = '';
      let time = '';
      if (c3) {
        const ua = c3.querySelector('a');
        user = ua ? txt(ua) : txt(c4);
        time = c3.textContent.replace(/\s+/g, ' ').trim();
        time = time.replace(/^Posted on\s*/i, '').replace(/\s*by:?.*$/i, '').trim();
      }
      let score = 0;
      if (c5 && c5.firstElementChild) score = intOf(txt(c5.firstElementChild), 0);
      const content = textWithBreaks(c6);
      if (content || user) comments.push({ id, user, time, score, content });
    } catch (_) { /* 跳过损坏评论 */ }
  }
  const chd = cdiv.querySelector('#chd') || doc.getElementById('chd');
  const hasMore = !!(chd && /click to show all/i.test(chd.textContent));
  return { comments, hasMore };
}

/**
 * 解析画廊详情页
 */
export function parseGalleryDetail(body) {
  const raw = typeof body === 'string' ? body : '';
  const doc = parseDoc(body);

  if (raw.includes('<p>(And if you choose to ignore this warning, you lose all rights to complain about it in the future.)</p>')) {
    throw new EhError('该画廊包含敏感内容，需要登录并同意免责声明后才能查看', 'OFFENSIVE');
  }
  if (raw.includes('<p>This gallery is pining for the fjords.</p>')) {
    throw new EhError('该画廊已被删除（pining）', 'PINED');
  }
  if (raw.includes('This gallery is unavailable')) {
    throw new EhError('该画廊不可用', 'UNAVAILABLE');
  }
  const em = raw.match(/<div class="d">\s*<p>([^<]+)<\/p>/);
  if (em) throw new EhError(em[1].trim(), 'EH_ERROR');

  const gidMatch = raw.match(/var gid\s*=\s*(\d+)\s*;/);
  const tokenMatch = raw.match(/var token\s*=\s*"([a-f0-9]+)"\s*;/);
  if (!gidMatch || !tokenMatch) {
    throw new EhError('无法解析画廊详情（页面结构可能变化，或站点返回了错误页）', 'PARSE_DETAIL');
  }
  const gid = Number(gidMatch[1]);
  const token = tokenMatch[1].toLowerCase();

  const gm = doc.querySelector('.gm') || doc;

  // 标题
  const title = txt(gm.querySelector('#gn'));
  const titleJpn = txt(gm.querySelector('#gj'));

  // 封面
  let thumb = '';
  const gd1 = gm.querySelector('#gd1');
  if (gd1) {
    const styled = gd1.querySelector('[style*="url"]') || gd1;
    const sm = (styled.getAttribute('style') || '').match(/url\(\s*(['"]?)([^'")]+)\1\s*\)/i);
    if (sm) thumb = sm[2];
    if (!thumb) {
      const img = gd1.querySelector('img');
      if (img) thumb = img.getAttribute('data-src') || img.getAttribute('src') || '';
    }
  }
  if (thumb) thumb = handleThumbUrlResolution(thumb, 0);

  // 分类
  const ce = gm.querySelector('#gdc .cn, #gdc .cs');
  const category = ce ? getCategory(txt(ce)) : CAT.UNKNOWN;

  // 上传者
  const uploader = txt(gm.querySelector('#gdn'));

  // 信息行
  const info = { posted: '', parent: '', visible: '', language: '', size: '', pages: 0, favoriteCount: 0 };
  for (const tr of gm.querySelectorAll('#gdd tr')) {
    const tds = tr.children;
    if (tds.length < 2) continue;
    const key = txt(tds[0]);
    const valEl = tds[1];
    const value = txt(valEl);
    if (key.startsWith('Posted')) info.posted = value;
    else if (key.startsWith('Parent')) {
      const a = valEl.querySelector('a');
      if (a) info.parent = a.getAttribute('href') || '';
    } else if (key.startsWith('Visible')) info.visible = value;
    else if (key.startsWith('Language')) info.language = value;
    else if (key.startsWith('File Size')) info.size = value;
    else if (key.startsWith('Length')) {
      const m = value.match(/^([\d,]+)/);
      info.pages = m ? intOf(m[1], 1) : 1;
    } else if (key.startsWith('Favorited')) {
      if (value === 'Never') info.favoriteCount = 0;
      else if (value === 'Once') info.favoriteCount = 1;
      else {
        const m = value.match(/^([\d,]+)/);
        info.favoriteCount = m ? intOf(m[1], 0) : 0;
      }
    }
  }
  // 关键正则回退（与原实现一致）
  const pm = raw.match(/<td[^>]*>Length:<\/td><td[^>]*>([\d,]+) pages<\/td>/);
  if (pm) info.pages = intOf(pm[1], info.pages);

  // 评分
  const ratingLabel = gm.querySelector('#rating_label');
  let rating = -1;
  if (ratingLabel) {
    const rtext = txt(ratingLabel);
    if (rtext === 'Not Yet Rated') rating = -1;
    else {
      const idx = rtext.indexOf(' ');
      const valueStr = idx === -1 ? rtext : rtext.slice(idx + 1);
      const m = valueStr.match(/(\d+(?:\.\d+)?)/);
      rating = m ? parseFloat(m[1]) : 0;
    }
  }
  const ratingCount = intOf(txt(gm.querySelector('#rating_count')), 0);

  // 收藏状态
  const gdf = gm.querySelector('#gdf');
  const gdfText = txt(gdf);
  const isFavorited = !!gdf && gdfText !== 'Add to Favorites';
  const favoriteName = isFavorited ? gdfText : null;

  // 标签组
  const tagGroups = [];
  for (const tr of doc.querySelectorAll('#taglist tr')) {
    const tds = tr.children;
    if (tds.length < 2) continue;
    const ns = txt(tds[0]).replace(/:$/, '');
    const tags = [];
    const anchors = [...tds[1].querySelectorAll('a')];
    if (anchors.length) {
      for (const a of anchors) {
        let t = txt(a);
        const bar = t.indexOf('|');
        if (bar >= 0) t = t.slice(0, bar).trim();
        if (t) tags.push(t);
      }
    } else {
      for (const part of txt(tds[1]).split(/\s+/)) {
        const t = part.split('|')[0].trim();
        if (t) tags.push(t);
      }
    }
    if (ns && tags.length) tagGroups.push({ ns, tags });
  }

  // 预览页数与预览图
  const ptt = doc.querySelector('.ptt');
  const previewPages = ptt ? parsePtt(doc).pages : 1;
  const previews = parsePreviewTiles(doc);

  // 评论
  const { comments, hasMore } = parseComments(doc);

  return {
    gid, token, title, titleJpn, thumb, category, uploader,
    ...info,
    rating, ratingCount, isFavorited, favoriteName,
    tagGroups, previewPages, previews, comments, commentsHasMore: hasMore,
    lang: detectLanguage(tagGroups.filter((g) => g.ns.toLowerCase() === 'language').flatMap((g) => g.tags.map((t) => `language:${t.toLowerCase()}`)), title),
  };
}

/** 只解析预览图（用于按需拉取 ?p=k 的详情页拿 pToken） */
export function parsePreviewSet(body) {
  const doc = parseDoc(body);
  const ptt = doc.querySelector('.ptt');
  return {
    previewPages: ptt ? parsePtt(doc).pages : 1,
    previews: parsePreviewTiles(doc),
  };
}

/* ------------------------------------------------------------------ */
/* 阅读页（GalleryPageParser）                                          */
/* ------------------------------------------------------------------ */

export function parseGalleryPage(body) {
  const raw = typeof body === 'string' ? body : '';
  const result = { imageUrl: '', originImageUrl: '', skipHathKey: '', showKey: '' };
  let m = raw.match(/<img[^>]*src="([^"]+)"[^>]*style/);
  if (m) result.imageUrl = m[1].trim();
  if (!result.imageUrl) {
    const doc = parseDoc(body);
    const img = doc.getElementById('img') || doc.querySelector('img#img, .img-container img');
    if (img) result.imageUrl = (img.getAttribute('src') || '').trim();
  }
  m = raw.match(/onclick="return nl\('([^)]+)'\)/);
  if (m) result.skipHathKey = m[1].trim();
  m = raw.match(/<a href="([^"]+)fullimg([^"]+)">/);
  if (m) result.originImageUrl = m[1] + 'fullimg' + m[2];
  m = raw.match(/var showkey="([0-9a-z]+)";/);
  if (m) result.showKey = m[1];
  if (!result.imageUrl) throw new EhError('无法解析阅读页图片地址（可能需要登录、配额用尽或画廊已失效）', 'PARSE_PAGE');
  return result;
}

/* ------------------------------------------------------------------ */
/* 收藏页（FavoritesParser）                                            */
/* ------------------------------------------------------------------ */

export function parseFavorites(body) {
  const raw = typeof body === 'string' ? body : '';
  if (/This page requires you to log on/i.test(raw)) {
    throw new EhError('需要登录后才能查看收藏夹', 'NEED_LOGIN');
  }
  const doc = parseDoc(body);
  const ido = doc.querySelector('.ido');
  if (!ido) {
    if (/No hits found|You have no favorites|don't have any favorites/i.test(raw)) {
      return { categories: [], favOrder: '', list: parseGalleryList(body) };
    }
    throw new EhError('无法解析收藏页（页面结构变化或未登录）', 'PARSE_FAVORITES');
  }
  const categories = [];
  const fps = [...ido.querySelectorAll('.fp')].slice(0, 10);
  for (const fp of fps) {
    const kids = fp.children;
    if (kids.length >= 3) {
      categories.push({ count: intOf(txt(kids[0]), 0), name: txt(kids[2]) });
    } else {
      categories.push({ count: 0, name: txt(fp) });
    }
  }
  let favOrder = '';
  const sel = doc.querySelector('.searchnav select option[selected], select option[selected]');
  if (sel) favOrder = sel.getAttribute('value') || '';
  const list = parseGalleryList(body);
  return { categories, favOrder, list };
}

/* ------------------------------------------------------------------ */
/* URL 构造（ListUrlBuilder / FavListUrlBuilder / EhUrl）               */
/* ------------------------------------------------------------------ */

export function siteHost(site) {
  return site === 'ex' ? 'https://exhentai.org' : 'https://e-hentai.org';
}

export function galleryDetailUrl(site, gid, token, index = 0, allComments = false) {
  let url = `${siteHost(site)}/g/${gid}/${token}/`;
  const params = [];
  if (index) params.push(`p=${index}`);
  if (allComments) params.push('hc=1');
  if (params.length) url += '?' + params.join('&');
  return url;
}

export function pageUrl(site, gid, index, pToken) {
  return `${siteHost(site)}/s/${pToken}/${gid}-${index + 1}`;
}

/**
 * 构造列表 / 搜索 URL（对应 ListUrlBuilder.build）
 * @param {object} o
 * @param {'home'|'popular'|'search'|'favorites'} o.mode
 */
export function buildListUrl(o) {
  const site = o.site || 'e';
  const host = siteHost(site);
  const page = o.page || 0;
  if (o.mode === 'home') {
    return host + '/' + (page > 0 ? `?page=${page}` : '');
  }
  if (o.mode === 'popular') {
    return host + '/popular' + (page > 0 ? `?page=${page}` : '');
  }
  if (o.mode === 'tag') {
    // 单标签页：完全对齐原版 EhViewer ListUrlBuilder.MODE_TAG ——
    // host + "tag/" + URLEncoder.encode("ns:tag")：冒号必须编码成 %3A（站点对未编码冒号的 /tag/ 路径不识别，会落回空结果/首页），
    // 空格编码成 +，其余按 application/x-www-form-urlencoded（encodeURIComponent 后再补 Java URLEncoder 会编码的 ! ' ( ) ~）。
    const ns = String(o.tagNs || '').trim().toLowerCase();
    const tag = String(o.tagName || '').trim().replace(/\s+/g, ' ');
    const enc = encodeURIComponent(`${ns}:${tag}`)
      .replace(/[!'()~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
      .replace(/%20/g, '+');
    return `${host}/tag/${enc}` + (page > 0 ? `/${page}` : '');
  }
  if (o.mode === 'favorites') {
    const params = [];
    const cat = o.favcat;
    if (Number.isInteger(cat) && cat >= 0 && cat <= 9) params.push(`favcat=${cat}`);
    if (o.keyword && o.keyword.trim()) {
      params.push('f_search=' + encodeURIComponent(o.keyword.trim()));
      params.push('sn=on', 'st=on', 'sf=on');
    }
    if (page > 0) params.push(`page=${page}`);
    return `${host}/favorites.php` + (params.length ? '?' + params.join('&') : '');
  }
  // search（普通 / 高级搜索，参数与原 ListUrlBuilder 对齐）
  const params = [];
  const mask = Number.isFinite(o.categoryMask) ? o.categoryMask : CAT.ALL;
  if (mask !== CAT.ALL && mask >= 0) params.push('f_cats=' + ((~mask) & CAT.ALL));
  const kw = (o.keyword || '').trim();
  if (kw) params.push('f_search=' + encodeURIComponent(kw));
  // E-Hentai 的日期锚点（列表从该日期开始列，官方支持的 seek 参数：YYYY-MM-DD / YYYY-MM / YYYY）
  if (o.seek) params.push('seek=' + encodeURIComponent(o.seek));
  if (page > 0) params.push('page=' + page);
  const adv = o.adv || {};
  if (adv.enabled) {
    params.push('advsearch=1');
    if (adv.sname !== false) params.push('f_sname=on');
    if (adv.stags !== false) params.push('f_stags=on');
    if (adv.sdesc) params.push('f_sdesc=on');
    if (adv.storr) params.push('f_storr=on');
    if (adv.sto) params.push('f_sto=on');
    if (adv.sdt1) params.push('f_sdt1=on');
    if (adv.sdt2) params.push('f_sdt2=on');
    if (adv.sh) params.push('f_sh=on');
    if (adv.sfl) params.push('f_sfl=on');
    if (adv.sfu) params.push('f_sfu=on');
    if (adv.sft) params.push('f_sft=on');
    if (adv.minRating != null && adv.minRating >= 0) params.push('f_sr=on', 'f_srdd=' + adv.minRating);
    if (adv.pageFrom != null || adv.pageTo != null) {
      params.push('f_sp=on');
      params.push('f_spf=' + (adv.pageFrom != null ? adv.pageFrom : ''));
      params.push('f_spt=' + (adv.pageTo != null ? adv.pageTo : ''));
    }
  }
  return host + '/' + (params.length ? '?' + params.join('&') : '');
}

/* --------------------------------------------------------------------------
   发布日期筛选（客户端过滤 + E-Hentai 的 seek 锚点）
   -------------------------------------------------------------------------- */

/** 解析列表里的 posted 文本（形如 "2026-12-18 14:25"）为本地时间毫秒；无法解析返回 NaN */
export function parsePostedMs(posted) {
  const m = String(posted == null ? '' : posted).match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), 0, 0).getTime();
}

/**
 * 由「年 / 月 / 日」构件算出发行日期范围与 seek 锚点（月、日可留空）：
 * - 只填年：整年 [Y-01-01, (Y+1)-01-01)，seek=Y-01-01
 * - 年 + 月：整月，seek=Y-MM-01
 * - 年 + 月 + 日：当天，seek=Y-MM-DD
 * 未填年份（或年份非法）返回 null。
 * @param {{y?:string|number,m?:string|number,d?:string|number}} parts
 * @returns {{start:number,end:number,seek:string,label:string}|null}
 */
export function dateRangeFromParts(parts) {
  const p = parts || {};
  const y = parseInt(p.y, 10);
  if (!Number.isFinite(y) || y < 2007 || y > 2100) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const m = parseInt(p.m, 10);
  if (Number.isFinite(m) && m >= 1 && m <= 12) {
    const d = parseInt(p.d, 10);
    if (Number.isFinite(d) && d >= 1 && d <= 31) {
      const start = new Date(y, m - 1, d).getTime();
      const end = new Date(y, m - 1, d + 1).getTime();
      return { start, end, seek: `${y}-${pad(m)}-${pad(d)}`, label: `${y}年${m}月${d}日` };
    }
    const start = new Date(y, m - 1, 1).getTime();
    const end = new Date(y, m, 1).getTime();
    return { start, end, seek: `${y}-${pad(m)}-01`, label: `${y}年${m}月` };
  }
  const start = new Date(y, 0, 1).getTime();
  const end = new Date(y + 1, 0, 1).getTime();
  return { start, end, seek: `${y}-01-01`, label: `${y}年` };
}
