/** 站内搜索（优先级 2）：普通 / 高级搜索，参数对齐 ListUrlBuilder */

import { el, icon, clear, toast } from '../util.js';
import { settings } from '../store.js';
import { fetchPage } from '../api.js';
import { parseGalleryList, buildListUrl, siteHost, CAT, CATEGORY_META, CATEGORY_LIST, parsePostedMs, dateRangeFromParts } from '../parsers.js';
import { GalleryFeed } from '../feed.js';
import { loadTagDB, translateQuery, suggestZh, suggestEn, parseSingleTag, splitQueryTerms, tagZh } from '../tagdb.js';

const HIST_KEY = 'ehviewer-web.search-history.v1';
const MAX_HISTORY = 12;
// 日期筛选时最多连续自动探查的页数（防止定位不到目标日期时无限翻页）
const DATE_PAGE_BUDGET = 8;

let S = null;
let pendingQuery = null;

/** 供详情页标签点击时调用：打开搜索页并直接搜索该关键词 */
export function requestSearch(keyword) {
  pendingQuery = keyword;
}

function defaultForm() {
  return {
    keyword: '',
    mask: CAT.ALL,
    date: { y: '', m: '', d: '' },
    adv: { enabled: false, sname: true, stags: true, sdesc: false, minRating: -1, pageFrom: null, pageTo: null },
  };
}

function loadHistory() {
  try {
    const arr = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string').slice(0, MAX_HISTORY) : [];
  } catch (_) { return []; }
}

function saveHistory(kw) {
  const k = kw.trim();
  if (!k) return;
  const list = loadHistory().filter((x) => x !== k);
  list.unshift(k);
  try { localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, MAX_HISTORY))); } catch (_) { /* ignore */ }
}

function clearHistory() {
  try { localStorage.setItem(HIST_KEY, '[]'); } catch (_) { /* ignore */ }
}

export async function mount(ctx) {
  const { shell, container } = ctx;
  shell.setTabs('search', true);
  shell.setTitle('搜索');
  shell.setBack(false);
  shell.setActions([]);

  if (!S) S = { form: defaultForm(), searched: false, snapshot: null, feed: null };
  if (!S.form.date) S.form.date = { y: '', m: '', d: '' };
  let newRun = false;
  if (pendingQuery != null) {
    S.form.keyword = pendingQuery;
    S.form.date = { y: '', m: '', d: '' };
    S.note = null;
    pendingQuery = null;
    S.searched = true;
    S.snapshot = null;
    newRun = true;
  }
  loadTagDB().catch(() => null);
  let destroyed = false;
  let feed = S.feed;
  let listEl, footerEl, infoEl, histEl;

  container.textContent = '';
  const head = el('div', { class: 'search-head' });

  // 搜索框
  const input = el('input', {
    class: 'search-input', type: 'search', placeholder: '关键词 / 中文标签；+包含 -排除，如 +巨乳 -中文',
    value: S.form.keyword, attrs: { enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' },
  });
  const form = el('form', { class: 'search-bar', attrs: { role: 'search' }, onsubmit: (e) => { e.preventDefault(); submitSearch(); } },
    el('span', { class: 'search-ic' }, icon('search')),
    input,
    el('button', { class: 'btn btn-primary search-go', attrs: { type: 'submit' } }, '搜索'),
  );
  head.append(form);

  // 发布日期筛选（单独一行放在搜索栏下）：年 / 月 / 日，月日可留空（只选年 = 筛选整年发布的作品）
  const dfYear = el('select', { class: 'date-sel date-y', attrs: { 'aria-label': '发布年份' } });
  const dfMonth = el('select', { class: 'date-sel date-m', attrs: { 'aria-label': '发布月份' } });
  const dfDay = el('select', { class: 'date-sel date-d', attrs: { 'aria-label': '发布日期（日）' } });
  const dfClear = el('button', { class: 'chip chip-date-clear', attrs: { type: 'button', 'aria-label': '清除日期筛选' } }, '清除');
  const dateBox = el('div', { class: 'date-filter', attrs: { role: 'group', 'aria-label': '按发布日期筛选' } },
    el('span', { class: 'date-filter-label' }, '发布日期'), dfYear, dfMonth, dfDay, dfClear);

  const dateState = S.form.date || (S.form.date = { y: '', m: '', d: '' });
  const thisYear = new Date().getFullYear();
  dfYear.append(el('option', { value: '', text: '全部年份' }));
  for (let y = thisYear; y >= 2007; y--) dfYear.append(el('option', { value: String(y), text: `${y}年` }));

  function dateDaysMax() {
    const y = parseInt(dfYear.value, 10) || 2000;
    const m = parseInt(dfMonth.value, 10) || 1;
    return new Date(y, m, 0).getDate();
  }
  function fillMonths(keep) {
    dfMonth.textContent = '';
    dfMonth.append(el('option', { value: '', text: '全部月份' }));
    for (let m = 1; m <= 12; m++) dfMonth.append(el('option', { value: String(m), text: `${m}月` }));
    dfMonth.value = dfYear.value ? (keep || '') : '';
  }
  function fillDays(keep) {
    const max = dateDaysMax();
    dfDay.textContent = '';
    dfDay.append(el('option', { value: '', text: '全部日' }));
    for (let d = 1; d <= max; d++) dfDay.append(el('option', { value: String(d), text: `${d}日` }));
    dfDay.value = (keep && Number(keep) <= max) ? String(keep) : '';
  }
  function syncDateUI() {
    if (!dfYear.value) { dfMonth.value = ''; dfDay.value = ''; }
    dfMonth.disabled = !dfYear.value;
    dfDay.disabled = !dfYear.value || !dfMonth.value;
    if (!dfMonth.value) dfDay.value = '';
    dateBox.classList.toggle('is-active', !!dfYear.value);
    dfClear.classList.toggle('hidden', !dfYear.value && !dfMonth.value && !dfDay.value);
  }
  function currentDateParts() {
    return {
      y: dfYear.value || '',
      m: dfYear.value ? (dfMonth.value || '') : '',
      d: (dfYear.value && dfMonth.value) ? (dfDay.value || '') : '',
    };
  }
  function applyDateFilter() {
    S.form.date = currentDateParts();
    syncDateUI();
    S.snapshot = null;
    S.searched = true;
    container.scrollTop = 0;
    runSearch();
  }
  dfYear.addEventListener('change', () => { fillMonths(''); fillDays(''); applyDateFilter(); });
  dfMonth.addEventListener('change', () => { fillDays(''); applyDateFilter(); });
  dfDay.addEventListener('change', () => { applyDateFilter(); });
  dfClear.addEventListener('click', () => {
    dfYear.value = '';
    fillMonths('');
    fillDays('');
    applyDateFilter();
  });
  dfYear.value = dateState.y || '';
  fillMonths(dateState.m || '');
  dfMonth.value = dfYear.value ? (dateState.m || '') : '';
  fillDays(dateState.d || '');
  dfDay.value = (dfMonth.value && dateState.d) ? String(dateState.d) : '';
  syncDateUI();
  head.append(dateBox);

  // 中文标签联想下拉（输入中文时出现，点选后替换为英文标签并直接搜索）
  const sugEl = el('div', { class: 'tag-sug hidden', attrs: { role: 'listbox', 'aria-label': '中文标签候选' } });
  const noteEl = el('div', { class: 'search-note hidden' });
  head.append(sugEl, noteEl);
  let sugList = [];
  let sugRange = { start: 0, end: 0 };

  function hideSuggestions() {
    sugList = [];
    sugEl.classList.add('hidden');
    clear(sugEl);
  }

  function currentWordInfo() {
    const v = input.value;
    const end = typeof input.selectionStart === 'number' ? input.selectionStart : v.length;
    let start = end;
    while (start > 0 && !/\s/.test(v[start - 1])) start -= 1;
    return { word: v.slice(start, end), start, end };
  }

  function pickSuggestion(i) {
    const it = sugList[i];
    if (!it) return;
    const v = input.value;
    const before = v.slice(0, sugRange.start);
    const after = v.slice(sugRange.end);
    const sepA = before && !/\s$/.test(before) ? ' ' : '';
    const sepB = after && !/^\s/.test(after) ? ' ' : '';
    // 保留手写的 `-` 排除前缀（`+` 会被去掉）
    const sign = v[sugRange.start] === '-' ? '-' : '';
    input.value = before + sepA + sign + it.query + sepB + after;
    hideSuggestions();
    try { input.focus(); } catch (_) { /* ignore */ }
    submitSearch({ picked: it });
  }

  /** 从 display（如 female:"big breasts"）取出英文标签词（big breasts）用于候选展示 */
  function englishWordOf(disp) {
    let t = String(disp || '').replace(/^[A-Za-z][A-Za-z0-9_-]*:/, '');
    if (/^".*"$/.test(t)) t = t.slice(1, -1);
    return t || String(disp || '');
  }

  async function refreshSuggestions() {
    if (destroyed) return;
    const { word, start, end } = currentWordInfo();
    const signCh = (word[0] === '+' || word[0] === '-') ? word[0] : '';
    const bare = signCh ? word.slice(1) : word;
    const isZh = /[\u3400-\u4dbf\u4e00-\u9fff]/.test(bare);
    const isEn = !isZh && /^[A-Za-z][A-Za-z0-9_-]{1,}$/.test(bare) && !bare.includes(':');
    if (!isZh && !isEn) { hideSuggestions(); return; }
    await loadTagDB();
    if (destroyed) return;
    const list = isZh ? suggestZh(bare, 8) : suggestEn(bare, 8);
    sugList = list;
    sugRange = { start, end };
    clear(sugEl);
    if (!list.length) { sugEl.classList.add('hidden'); return; }
    list.forEach((it, i) => {
      const en = englishWordOf(it.display || it.query);
      sugEl.append(el('button', {
        class: 'tag-sug-item', attrs: { type: 'button', title: `使用 ${it.query}` },
        onclick: () => pickSuggestion(i),
      },
        el('span', { class: 'tag-sug-en', text: en }),
        el('span', { class: 'tag-sug-zh', text: `(${it.zh})` }),
      ));
    });
    sugEl.classList.remove('hidden');
  }

  input.addEventListener('input', () => { refreshSuggestions(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideSuggestions(); });
  input.addEventListener('blur', () => { setTimeout(() => { if (!destroyed) hideSuggestions(); }, 160); });

  function renderNote() {
    clear(noteEl);
    const n = S.note;
    if (!n || !S.searched) { noteEl.classList.add('hidden'); return; }
    const kids = [];
    if (n.changes && n.changes.length) {
      kids.push(el('span', { class: 'search-note-label', text: '中文已转换：' }));
      for (const c of n.changes) {
        kids.push(el('span', { class: 'search-note-item' },
          el('b', { text: c.from }), ' → ', el('code', { text: c.to })));
      }
    }
    if (n.approx && n.approx.length) {
      kids.push(el('span', { class: 'search-note-label', text: '近似匹配：' }));
      for (const c of n.approx) {
        kids.push(el('span', { class: 'search-note-item' }, el('b', { text: c.from }), ' ≈ ', el('b', { text: c.via }), ' → ', el('code', { text: c.to })));
      }
    }
    if (n.normalized && n.normalized.from !== n.normalized.to) {
      kids.push(el('span', { class: 'search-note-label', text: '已规范化：' }),
        el('span', { class: 'search-note-item' }, el('b', { text: n.normalized.from }), ' → ', el('code', { text: n.normalized.to })));
    }
    if (n.unresolved && n.unresolved.length) {
      kids.push(el('span', { class: 'search-note-warn', text: `未识别中文：${n.unresolved.join('、')}（没有足够接近的英文标签，已保留原文参与搜索；可在输入框下拉里挑选候选）` }));
    }
    if (!kids.length) { noteEl.classList.add('hidden'); return; }
    noteEl.append(...kids);
    noteEl.classList.remove('hidden');
  }

  // 常用标签快捷搜索：直接按站点要求的 命名空间:标签 形式填入（多词标签自动加引号）
  const QUICK_TAGS = [
    ['中文', 'language:chinese'],
    ['日文', 'language:japanese'],
    ['英文', 'language:english'],
    ['韩文', 'language:korean'],
    ['巨乳', 'female:"big breasts$"'],
    ['单女主', 'female:"sole female$"'],
    ['单男主', 'male:"sole male$"'],
    ['排除耽美', '-yaoi'],
  ];
  const quickRow = el('div', { class: 'tag-quick', attrs: { 'aria-label': '常用标签搜索' } },
    el('span', { class: 'tag-quick-label', text: '常用标签' }),
    ...QUICK_TAGS.map(([label, kw]) => el('button', {
      class: 'chip chip-tag', attrs: { type: 'button', title: `搜索 ${kw}` },
      onclick: () => { input.value = kw; submitSearch(); },
    }, label)),
  );
  head.append(quickRow);

  // 分类多选
  const chipsEl = el('div', { class: 'cat-chips', attrs: { 'aria-label': '分类筛选' } });
  const allChip = el('button', { class: 'chip', attrs: { type: 'button' } }, '全部');
  allChip.addEventListener('click', () => { S.form.mask = CAT.ALL; syncChips(); rerunIfSearched(); });
  chipsEl.append(allChip);
  const catChips = new Map();
  for (const cat of CATEGORY_LIST) {
    const meta = CATEGORY_META[cat];
    const chip = el('button', { class: 'chip chip-cat', style: { '--cat': meta.color }, attrs: { type: 'button' } },
      el('i', { class: 'cat-dot' }), meta.label);
    chip.addEventListener('click', () => {
      let m = S.form.mask;
      if (m === CAT.ALL) m = CAT.ALL & ~cat;
      else if (m & cat) m &= ~cat;
      else m |= cat;
      S.form.mask = m === 0 ? CAT.ALL : m;
      syncChips();
      rerunIfSearched();
    });
    catChips.set(cat, chip);
    chipsEl.append(chip);
  }
  head.append(chipsEl);

  function syncChips() {
    const m = S.form.mask;
    allChip.classList.toggle('active', m === CAT.ALL);
    for (const [cat, chip] of catChips) chip.classList.toggle('active', m !== CAT.ALL && !!(m & cat));
  }

  // 高级选项
  const adv = S.form.adv;
  const advInputs = {};
  const advBox = el('details', { class: 'adv-box' });
  if (adv.enabled) advBox.open = true;
  const mkSwitch = (label, key, checked) => {
    const cb = el('input', { type: 'checkbox', checked });
    advInputs[key] = cb;
    return el('label', { class: 'adv-check' }, cb, el('span', { text: label }));
  };
  const minRatingSel = el('select', { class: 'adv-select' },
    el('option', { value: '-1', text: '不限' }),
    ...[1, 2, 3, 4, 5].map((n) => el('option', { value: String(n), text: `${n} 星及以上` })),
  );
  minRatingSel.value = String(adv.minRating);
  advInputs.minRating = minRatingSel;
  const pfInput = el('input', { class: 'adv-num', type: 'number', min: '0', inputmode: 'numeric', placeholder: '最少', value: adv.pageFrom != null ? String(adv.pageFrom) : '' });
  const ptInput = el('input', { class: 'adv-num', type: 'number', min: '0', inputmode: 'numeric', placeholder: '最多', value: adv.pageTo != null ? String(adv.pageTo) : '' });
  advInputs.pageFrom = pfInput;
  advInputs.pageTo = ptInput;
  advBox.append(
    el('summary', {}, '高级选项'),
    el('div', { class: 'adv-body' },
      el('label', { class: 'adv-check' }, advInputs.enabled = el('input', { type: 'checkbox', checked: adv.enabled }), el('span', { text: '启用高级搜索' })),
      el('div', { class: 'adv-grid' },
        mkSwitch('标题 f_sname', 'sname', adv.sname),
        mkSwitch('标签 f_stags', 'stags', adv.stags),
        mkSwitch('描述 f_sdesc', 'sdesc', adv.sdesc),
      ),
      el('div', { class: 'adv-row' },
        el('label', { class: 'adv-label' }, '最低评分', minRatingSel),
        el('label', { class: 'adv-label' }, '页数范围', el('span', { class: 'adv-range' }, pfInput, '~', ptInput)),
      ),
      el('div', { class: 'adv-foot' },
        el('span', { class: 'adv-note', text: '修改高级选项后点“应用”' }),
        el('button', { class: 'btn btn-ghost btn-sm', attrs: { type: 'button' }, onclick: () => { readAdv(); rerunIfSearched(true); } }, '应用'),
      ),
    ),
  );
  function readAdv() {
    adv.enabled = !!advInputs.enabled.checked;
    adv.sname = !!advInputs.sname.checked;
    adv.stags = !!advInputs.stags.checked;
    adv.sdesc = !!advInputs.sdesc.checked;
    adv.minRating = Number(advInputs.minRating.value);
    const pf = advInputs.pageFrom.value.trim();
    const pt = advInputs.pageTo.value.trim();
    adv.pageFrom = pf === '' ? null : Math.max(0, parseInt(pf, 10) || 0);
    adv.pageTo = pt === '' ? null : Math.max(0, parseInt(pt, 10) || 0);
  }
  head.append(advBox);

  // 历史
  histEl = el('div', { class: 'search-history' });
  head.append(histEl);

  function renderHistory() {
    clear(histEl);
    if (S.searched) return;
    const list = loadHistory();
    if (!list.length) {
      histEl.append(el('div', { class: 'hero-tip' },
        icon('search'),
        el('p', {}, '服务器最新列表优先显示在「首页 / 热门」；这里用于站内搜索：'),
        el('p', { class: 'hero-sub' }, '输入中文标签或关键词；空格表示同时满足，+ 表示包含、- 表示排除：'),
        el('div', { class: 'hero-codes' },
          el('code', { text: '+巨乳 +中文' }),
          el('code', { text: '+巨乳 -中文' }),
          el('code', { text: '-yaoi' }),
          el('code', { text: 'female:"big breasts"' }),
        ),
      ));
      return;
    }
    histEl.append(
      el('div', { class: 'section-head small' },
        el('h2', {}, icon('clock'), '搜索历史'),
        el('button', { class: 'link-btn', attrs: { type: 'button' }, onclick: () => { clearHistory(); renderHistory(); } }, '清空'),
      ),
    );
    const row = el('div', { class: 'hist-row' });
    for (const kw of list) {
      row.append(el('button', {
        class: 'chip chip-hist', attrs: { type: 'button' }, text: kw,
        onclick: () => { input.value = kw; submitSearch(); },
      }));
    }
    histEl.append(row);
  }

  infoEl = el('div', { class: 'list-info hidden' });
  listEl = el('div', { class: 'g-list' });
  footerEl = el('div', { class: 'feed-footer' });
  container.append(head, infoEl, listEl, footerEl);

  function updateInfo(res) {
    clear(infoEl);
    if (!res || !S.searched) { infoEl.classList.add('hidden'); return; }
    infoEl.classList.remove('hidden');
    const parts = [];
    const dr = dateRangeFromParts(S.form.date);
    const rc = res.resultCount || (feed && feed.resultCount) || '';
    // 日期筛选为客户端过滤，站点的结果总数不再准确，改为显示筛选条件
    if (rc && !dr) parts.push(`共 ${rc} 条`);
    if (dr) parts.push(`日期：${dr.label}`);
    if (feed && feed.items.length) parts.push(`已加载 ${feed.items.length} 项`);
    infoEl.append(
      el('span', { class: 'list-info-site' }, el('i', { class: 'live-dot' }), siteHost(settings.site).replace('https://', '')),
      el('span', { class: 'list-info-text', text: `搜索：${S.form.keyword || (dr ? '（按日期浏览）' : '（分类筛选）')}${parts.length ? ' · ' + parts.join(' · ') : ''}` }),
    );
  }

  async function fetchSearchPage(pageIndex, nextUrl) {
    const site = settings.site;
    const f = S.form;
    const dr = dateRangeFromParts(f.date);
    // 单个标签优先走站点规范的 /tag/<ns>:<tag> 标签页（与画廊页标签链接一致）：
    // e-hentai 的 ?f_search= 对「命名空间+引号标签」经常返回 No hits，而 /tag/ 一定能命中
    // 但日期筛选需要 f_search + seek 组合定位（seek 让列表从目标日期开始），所以有日期时不走 /tag/ 路由
    const single = parseSingleTag(f.keyword);
    const url = nextUrl || ((!dr && single)
      ? buildListUrl({ mode: 'tag', site, page: pageIndex, tagNs: single.ns, tagName: single.tag })
      : buildListUrl({
          mode: 'search', site, page: pageIndex, keyword: f.keyword, categoryMask: f.mask,
          adv: f.adv.enabled ? { ...f.adv } : null, seek: dr ? dr.seek : '',
        }));
    const html = await fetchPage(url, { referer: siteHost(site) + '/' });
    const res = parseGalleryList(html);
    let items = res.galleries;
    let hasMore = res.noHits ? false : (!!res.nextHref || res.nextPage > 0 || (res.pages > 0 && pageIndex + 1 < res.pages));
    if (dr) {
      // 客户端按 posted 日期过滤：站点的 seek 只是把列表定位到起始日期，不能精确筛到年/月/日
      items = items.filter((g) => {
        const t = parsePostedMs(g.posted);
        return !Number.isFinite(t) || (t >= dr.start && t < dr.end);
      });
      S.datePages = (S.datePages || 0) + 1;
      let oldest = Infinity;
      for (const g of res.galleries) {
        const t = parsePostedMs(g.posted);
        if (Number.isFinite(t) && t < oldest) oldest = t;
      }
      if (Number.isFinite(oldest) && oldest < dr.start) S.dateReachedStart = true;
      if (S.datePages >= DATE_PAGE_BUDGET) S.dateCapped = true;
      if (S.dateReachedStart || S.dateCapped) hasMore = false;
    }
    return {
      items, pages: res.pages, nextPage: res.nextPage, nextToken: res.nextHref || null,
      resultCount: res.resultCount, hasMore, extra: { noHits: res.noHits },
    };
  }

  function openGallery(gi) {
    shell.navigate(`#/gallery/${gi.gid}/${gi.token}`);
  }

  /** 空结果时的说明与“放宽条件”按钮：日期筛选说明 + 多标签（AND）时一键去掉某个标签重搜 */
  function buildRelaxActions() {
    const kids = [];
    const dr = dateRangeFromParts(S.form.date);
    if (dr) {
      let msg = `日期筛选：${dr.label}（按发布日期）没有命中`;
      if (S.dateReachedStart) msg += '，已检查到该日期之前的作品';
      else if (S.dateCapped && !S.dateReachedStart) msg += `，已连续探查最近 ${S.datePages} 页仍未到达该日期（该时段可能太早），可换更近的年份/月份或加上关键词`;
      kids.push(el('div', { class: 'relax-title', text: msg }));
    }
    const kw = (S.form.keyword || '').trim();
    const terms = kw ? splitQueryTerms(kw) : [];
    const includes = terms.filter((t) => t && t !== '+' && t !== '-' && t[0] !== '-');
    if (includes.length >= 2) {
      if (!dr) kids.push(el('div', { class: 'relax-title', text: `全部 ${includes.length} 个条件需同时满足（空格/+ 为 AND），没有作品同时命中。可去掉一个条件重试：` }));
      const labelOf = (term) => {
        const single = parseSingleTag(term);
        if (!single) return term.replace(/^"|"$/g, '');
        const zh = tagZh(single.ns, single.tag);
        return zh || single.tag;
      };
      const row = el('div', { class: 'relax-row', attrs: { 'aria-label': '去掉一个标签重新搜索' } });
      for (const term of includes) {
        row.append(el('button', {
          class: 'chip chip-relax', attrs: { type: 'button', title: `去掉 ${term} 再搜索` },
          onclick: () => {
            const rest = terms.filter((t) => t !== term).join(' ');
            input.value = rest;
            submitSearch();
          },
        }, `去掉「${labelOf(term)}」`));
      }
      kids.push(row);
    }
    if (!kids.length) return null;
    return el('div', { class: 'relax-box' }, ...kids);
  }

  function ensureFeed() {
    if (!feed) {
      feed = new GalleryFeed({
        listEl, footerEl, scroller: container,
        fetchPage: fetchSearchPage, onOpen: openGallery,
        emptyTitle: '没有找到结果',
        emptyHint: '换个关键词，或放宽分类 / 高级筛选条件。多个标签（空格或 + 连接）表示「同时满足」，标签越多结果越少；可点下方按钮去掉某个标签重试。可直接输入中文标签（如 巨乳、中文、姊妹）自动转成英文，词库没有的按最接近的标签近似匹配；输入时会弹出「英文 (中文)」候选；支持 +包含 / -排除。',
        emptyActions: buildRelaxActions,
        onPage: (res) => updateInfo(res),
      });
      S.feed = feed;
    } else {
      feed.listEl = listEl;
      feed.footerEl = footerEl;
      feed.scroller = container;
      feed.observer?.disconnect();
      feed._destroyed = false;
      feed._setupObserver();
    }
    return feed;
  }

  function runSearch() {
    S.datePages = 0;
    S.dateReachedStart = false;
    S.dateCapped = false;
    ensureFeed();
    updateInfo(null);
    container.scrollTop = 0;
    feed.reset();
  }

  async function submitSearch(opts = {}) {
    hideSuggestions();
    readAdv();
    await loadTagDB();
    if (destroyed) return;
    const raw = input.value.trim();
    const tr = translateQuery(raw);
    if (tr.changes.length) {
      // 把中文标签替换成英文查询写回输入框：搜索 URL、历史记录都只含英文
      input.value = tr.out;
      toast('已转换中文标签：' + tr.changes.map((c) => `${c.from} → ${c.to}`).join('，'), 'info', 3200);
    } else if (tr.out !== raw) {
      // 手写的 `female:"big breasts"` 自动补上精确标签结束符 `$`
      input.value = tr.out;
    }
    let note = { changes: tr.changes, unresolved: tr.unresolved, approx: tr.approx || [], original: raw };
    if (!tr.changes.length && !(tr.approx && tr.approx.length) && !tr.unresolved.length && tr.out !== raw) {
      note.normalized = { from: raw, to: tr.out };
    }
    if (!tr.changes.length && opts && opts.picked) {
      note = { changes: [{ from: opts.picked.zh, to: opts.picked.query }], unresolved: [] };
    }
    S.note = note;
    S.searched = true;
    renderNote();
    S.form.keyword = input.value.trim();
    saveHistory(S.form.keyword);
    S.snapshot = null;
    renderHistory();
    container.scrollTop = 0;
    runSearch();
  }

  function rerunIfSearched(force = false) {
    if (!S.searched) return;
    S.snapshot = null;
    if (force || true) {
      updateInfo(null);
      ensureFeed();
      feed.reset();
    }
  }

  // 初始渲染状态
  syncChips();
  renderNote();
  renderHistory();

  if (newRun) {
    container.scrollTop = 0;
    runSearch();
  } else if (S.searched && S.snapshot) {
    ensureFeed();
    if (feed.restore(S.snapshot)) {
      updateInfo({ resultCount: S.snapshot.resultCount });
      requestAnimationFrame(() => { if (!destroyed) container.scrollTop = S.snapshot.scrollTop || 0; });
    } else {
      runSearch();
    }
  } else if (S.searched) {
    runSearch();
  } else {
    updateInfo(null);
  }

  return () => {
    destroyed = true;
    if (S.searched && feed) {
      S.snapshot = feed.serialize(container.scrollTop);
      feed._destroyed = true;
      feed.observer?.disconnect();
    }
  };
}
