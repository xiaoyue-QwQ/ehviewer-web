/** 站内搜索（优先级 2）：普通 / 高级搜索，参数对齐 ListUrlBuilder */

import { el, icon, clear, toast } from '../util.js';
import { settings } from '../store.js';
import { fetchPage } from '../api.js';
import { parseGalleryList, buildListUrl, siteHost, CAT, CATEGORY_META, CATEGORY_LIST } from '../parsers.js';
import { GalleryFeed } from '../feed.js';

const HIST_KEY = 'ehviewer-web.search-history.v1';
const MAX_HISTORY = 12;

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
  let newRun = false;
  if (pendingQuery != null) {
    S.form.keyword = pendingQuery;
    pendingQuery = null;
    S.searched = true;
    S.snapshot = null;
    newRun = true;
  }
  let destroyed = false;
  let feed = S.feed;
  let listEl, footerEl, infoEl, histEl;

  container.textContent = '';
  const head = el('div', { class: 'search-head' });

  // 搜索框
  const input = el('input', {
    class: 'search-input', type: 'search', placeholder: '关键词 / 标签，如 blue archive 或 female:"big breasts"',
    value: S.form.keyword, attrs: { enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' },
  });
  const form = el('form', { class: 'search-bar', attrs: { role: 'search' }, onsubmit: (e) => { e.preventDefault(); submitSearch(); } },
    el('span', { class: 'search-ic' }, icon('search')),
    input,
    el('button', { class: 'btn btn-primary search-go', attrs: { type: 'submit' } }, '搜索'),
  );
  head.append(form);

  // 常用标签快捷搜索：直接按站点要求的 命名空间:标签 形式填入（多词标签自动加引号）
  const QUICK_TAGS = [
    ['中文', 'language:chinese'],
    ['日文', 'language:japanese'],
    ['英文', 'language:english'],
    ['韩文', 'language:korean'],
    ['巨乳', 'female:"big breasts"'],
    ['单女主', 'female:sole female'],
    ['单男主', 'male:sole male'],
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
        el('p', { class: 'hero-sub' }, '输入关键词或标签，支持多个词空格分隔，也支持：'),
        el('div', { class: 'hero-codes' },
          el('code', { text: 'female:"big breasts"' }),
          el('code', { text: 'language:chinese' }),
          el('code', { text: '-yaoi' }),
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
    const rc = res.resultCount || (feed && feed.resultCount) || '';
    if (rc) parts.push(`共 ${rc} 条`);
    if (feed && feed.items.length) parts.push(`已加载 ${feed.items.length} 项`);
    infoEl.append(
      el('span', { class: 'list-info-site' }, el('i', { class: 'live-dot' }), siteHost(settings.site).replace('https://', '')),
      el('span', { class: 'list-info-text', text: `搜索：${S.form.keyword || '（分类筛选）'}${parts.length ? ' · ' + parts.join(' · ') : ''}` }),
    );
  }

  async function fetchSearchPage(pageIndex, nextUrl) {
    const site = settings.site;
    const f = S.form;
    const url = nextUrl || buildListUrl({
      mode: 'search', site, page: pageIndex, keyword: f.keyword, categoryMask: f.mask,
      adv: f.adv.enabled ? { ...f.adv } : null,
    });
    const html = await fetchPage(url, { referer: siteHost(site) + '/' });
    const res = parseGalleryList(html);
    const hasMore = res.noHits ? false : (!!res.nextHref || res.nextPage > 0 || (res.pages > 0 && pageIndex + 1 < res.pages));
    return {
      items: res.galleries, pages: res.pages, nextPage: res.nextPage, nextToken: res.nextHref || null,
      resultCount: res.resultCount, hasMore, extra: { noHits: res.noHits },
    };
  }

  function openGallery(gi) {
    shell.navigate(`#/gallery/${gi.gid}/${gi.token}`);
  }

  function ensureFeed() {
    if (!feed) {
      feed = new GalleryFeed({
        listEl, footerEl, scroller: container,
        fetchPage: fetchSearchPage, onOpen: openGallery,
        emptyTitle: '没有找到结果',
        emptyHint: '换个关键词，或放宽分类 / 高级筛选条件。标签请用英文写法「命名空间:标签」，多词加引号，如 female:"big breasts"、language:chinese（中文标签名无法直接搜，可用上方常用标签）。',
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
    ensureFeed();
    updateInfo(null);
    container.scrollTop = 0;
    feed.reset();
  }

  function submitSearch() {
    readAdv();
    S.form.keyword = input.value.trim();
    saveHistory(S.form.keyword);
    S.searched = true;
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
