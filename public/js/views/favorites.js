/** 云端收藏（与账号同步，优先级 1） */

import { el, icon, clear, toast } from '../util.js';
import { settings } from '../store.js';
import { fetchPage, getStatus } from '../api.js';
import { parseFavorites, buildListUrl, siteHost } from '../parsers.js';
import { GalleryFeed } from '../feed.js';
import { errorBox, emptyBox } from '../render.js';

let S = null; // { favcat, keyword, categories, snapshot, feed }

export async function mount(ctx) {
  const { shell, container } = ctx;
  shell.setTabs('favorites', true);
  shell.setTitle('收藏');
  shell.setBack(false);

  if (!S) S = { favcat: 'all', keyword: '', categories: [], snapshot: null, feed: null };
  let destroyed = false;
  let feed = S.feed;
  let listEl, footerEl, catsEl, gateEl;

  shell.setActions([
    { icon: 'refresh', label: '刷新', onClick: () => { if (S.loggedIn) doRefresh(); } },
  ]);

  container.textContent = '';
  const head = el('div', { class: 'fav-head' });
  catsEl = el('div', { class: 'fav-cats' });
  head.append(catsEl);

  const input = el('input', {
    class: 'search-input', type: 'search', placeholder: '在收藏中搜索（标题 / 标签 / 备注）',
    value: S.keyword, attrs: { enterkeyhint: 'search', autocomplete: 'off' },
  });
  const form = el('form', {
    class: 'search-bar fav-search', attrs: { role: 'search' },
    onsubmit: (e) => { e.preventDefault(); S.keyword = input.value.trim(); S.snapshot = null; run(); },
  }, el('span', { class: 'search-ic' }, icon('search')), input,
  el('button', { class: 'btn btn-primary search-go', attrs: { type: 'submit' } }, '筛选'));
  head.append(form);

  listEl = el('div', { class: 'g-list' });
  footerEl = el('div', { class: 'feed-footer' });
  gateEl = el('div', { class: 'fav-gate hidden' });
  container.append(head, gateEl, listEl, footerEl);

  /* ---------------- 分类标签 ---------------- */
  function syncCatChips() {
    catsEl.querySelectorAll('.fav-chip').forEach((c) => {
      const v = c.dataset.value;
      c.classList.toggle('active', String(S.favcat) === v);
    });
  }

  function renderCats() {
    clear(catsEl);
    if (!S.categories.length) return;
    const total = S.categories.reduce((a, c) => a + (c.count || 0), 0);
    const mk = (value, idx, count) => {
      const chip = el('button', {
        class: 'fav-chip', dataset: { value: String(value) }, attrs: { type: 'button', title: value === 'all' ? '全部收藏' : `Favorites ${idx}` },
      },
      el('span', { class: 'fav-chip-idx', text: value === 'all' ? '全部' : String(idx) }),
      el('span', { class: 'fav-chip-count', text: String(count) }));
      chip.addEventListener('click', () => {
        if (String(S.favcat) === String(value)) return;
        S.favcat = value;
        syncCatChips();
        S.snapshot = null;
        run();
      });
      return chip;
    };
    catsEl.append(mk('all', -1, total));
    S.categories.forEach((c, i) => catsEl.append(mk(i, i, c.count || 0)));
    syncCatChips();
  }

  /* ---------------- 登录门槛 ---------------- */
  function renderGate(title, message) {
    clear(gateEl);
    gateEl.classList.remove('hidden');
    listEl.classList.add('hidden');
    footerEl.classList.add('hidden');
    catsEl.classList.add('hidden');
    form.classList.add('hidden');
    gateEl.append(errorBox({
      title,
      message,
      hint: '收藏夹读取的是你在服务器上的账号数据（云端收藏）',
      onRetry: null,
    }));
    gateEl.append(el('div', { class: 'gate-actions' },
      el('button', { class: 'btn btn-primary', onclick: () => shell.navigate('#/settings') }, '去设置里登录'),
    ));
  }

  function hideGate() {
    gateEl.classList.add('hidden');
    clear(gateEl);
    listEl.classList.remove('hidden');
    footerEl.classList.remove('hidden');
    catsEl.classList.remove('hidden');
    form.classList.remove('hidden');
  }

  /* ---------------- 数据加载 ---------------- */
  async function fetchFavPage(pageIndex, nextUrl) {
    const site = settings.site;
    const url = nextUrl || buildListUrl({
      mode: 'favorites', site, page: pageIndex,
      favcat: S.favcat === 'all' ? undefined : Number(S.favcat),
      keyword: S.keyword,
    });
    const html = await fetchPage(url, { referer: siteHost(site) + '/' });
    let parsed;
    try {
      parsed = parseFavorites(html);
    } catch (e) {
      if (e.code === 'NEED_LOGIN') S.loggedIn = false;
      throw e;
    }
    if (parsed.categories && parsed.categories.length) {
      S.categories = parsed.categories;
      renderCats();
    }
    const list = parsed.list;
    const hasMore = !!list.nextHref || list.nextPage > 0 || (list.pages > 0 && pageIndex + 1 < list.pages);
    return {
      items: list.galleries, pages: list.pages, nextPage: list.nextPage, nextToken: list.nextHref || null,
      resultCount: '', hasMore,
    };
  }

  function ensureFeed() {
    if (!feed) {
      feed = new GalleryFeed({
        listEl, footerEl, scroller: container,
        fetchPage: fetchFavPage,
        onOpen: (gi) => shell.navigate(`#/gallery/${gi.gid}/${gi.token}`),
        emptyTitle: '这里还没有收藏',
        emptyHint: '换个分类或关键词试试；也可能该分类下没有内容',
        onPageError: (e) => {
          if (e.code === 'NEED_LOGIN') {
            renderGate('需要登录', '登录状态已失效，请重新登录后查看收藏');
          }
        },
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

  function run() {
    ensureFeed();
    feed.reset();
  }

  function doRefresh() {
    S.snapshot = null;
    container.scrollTop = 12;
    run();
  }

  /* ---------------- 进入页面 ---------------- */
  renderCats();
  container.scrollTop = 0;

  const status = await getStatus().catch(() => null);
  S.loggedIn = !!(status && status.loggedIn);
  S.online = !!status;

  if (!S.loggedIn) {
    if (status == null) renderGate('无法连接本机服务', '请确认 node server/server.mjs 正在运行');
    else renderGate('需要登录', '尚未登录 E-Hentai 账号，登录后会同步显示账号的云端收藏');
  } else {
    hideGate();
    if (S.snapshot) {
      ensureFeed();
      if (feed.restore(S.snapshot)) {
        renderCats();
        requestAnimationFrame(() => { if (!destroyed) container.scrollTop = S.snapshot.scrollTop || 0; });
      } else {
        run();
      }
    } else {
      run();
    }
  }

  return () => {
    destroyed = true;
    if (S.loggedIn && feed) {
      S.snapshot = feed.serialize(container.scrollTop);
      feed._destroyed = true;
      feed.observer?.disconnect();
    }
  };
}
