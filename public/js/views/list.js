/** 首页 / 热门：服务器同步内容（优先级 1） */

import { el, icon, clear } from '../util.js';
import { settings, getRecent, clearRecent } from '../store.js';
import { fetchPage, imgProxy } from '../api.js';
import { parseGalleryList, buildListUrl, siteHost } from '../parsers.js';
import { GalleryFeed } from '../feed.js';
import { errorBox, emptyBox, spinner, displayTitle } from '../render.js';

const META = {
  home: { title: '首页', emptyTitle: '服务器暂无内容', emptyHint: '站点可能暂时不可用，稍后下拉或点右上角刷新重试' },
  popular: { title: '热门', emptyTitle: '暂无热门内容', emptyHint: '换个时间再看看' },
};

export function createListView(kind) {
  const meta = META[kind];
  let S = null; // { snapshot, feed }
  let container, shell, listEl, footerEl, infoEl, headEl, feed;
  let destroyed = false;

  async function fetchListPage(pageIndex, nextUrl) {
    const site = settings.site;
    const url = nextUrl || buildListUrl({ mode: kind, site, page: pageIndex });
    const html = await fetchPage(url, { referer: siteHost(site) + '/' });
    const res = parseGalleryList(html);
    const hasMore = res.noHits ? false : (!!res.nextHref || res.nextPage > 0 || (res.pages > 0 && pageIndex + 1 < res.pages));
    return {
      items: res.galleries,
      pages: res.pages,
      nextPage: res.nextPage,
      nextToken: res.nextHref || null,
      resultCount: res.resultCount,
      hasMore,
      extra: { noHits: res.noHits, noWatchedTags: res.noWatchedTags },
    };
  }

  function openGallery(gi) {
    shell.navigate(`#/gallery/${gi.gid}/${gi.token}`);
  }

  function buildRecent() {
    if (kind !== 'home') return null;
    const recent = getRecent();
    if (!recent.length) return null;
    const row = el('div', { class: 'recent-row' });
    for (const r of recent) {
      const open = () => shell.navigate(`#/reader/${r.gid}/${r.token}?page=${r.page || 0}`);
      row.append(el('button', { class: 'recent-item', attrs: { type: 'button' }, onclick: open },
        el('div', { class: 'recent-thumb' },
          r.thumb ? el('img', { src: imgProxy(r.thumb, siteHost(settings.site) + '/'), alt: '', loading: 'lazy' }) : icon('book'),
        ),
        el('div', { class: 'recent-info' },
          el('div', { class: 'recent-title', text: r.title || `#${r.gid}` }),
          el('div', { class: 'recent-progress', text: r.pages ? `读到第 ${(r.page || 0) + 1} / ${r.pages} 页` : '继续阅读' }),
        ),
      ));
    }
    return el('section', { class: 'recent' },
      el('div', { class: 'section-head' },
        el('h2', {}, icon('clock'), '继续阅读'),
        el('button', {
          class: 'link-btn', attrs: { type: 'button' },
          onclick: () => { clearRecent(); const n = buildRecent(); headEl.replaceChildren(...(n ? [buildHomeBanner(), n] : [buildHomeBanner()])); },
        }, '清空记录'),
      ),
      row,
    );
  }

  function buildHomeBanner() {
    const host = siteHost(settings.site).replace('https://', '');
    return el('section', { class: 'home-banner' },
      el('div', { class: 'home-banner-main' },
        el('div', { class: 'brand-line' }, 'EhViewer', el('span', { class: 'brand-tag', text: 'Web' })),
        el('div', { class: 'home-banner-sub' },
          el('span', { class: 'live-dot' }),
          `实时同步自 ${host}`,
        ),
      ),
      el('div', { class: 'home-banner-hint', text: '服务器最新列表优先 · 站内搜索次之' }),
    );
  }

  async function mount(ctx) {
    shell = ctx.shell;
    container = ctx.container;
    const firstMount = !S;
    if (!S) S = { snapshot: null, feed: null };
    destroyed = false;

    shell.setTabs(kind, true);
    shell.setTitle(meta.title);
    shell.setBack(false);
    shell.setActions([
      { icon: 'refresh', label: '刷新', onClick: () => doRefresh() },
    ]);

    container.textContent = '';
    headEl = el('div', { class: 'list-head' });
    infoEl = el('div', { class: 'list-info' });
    listEl = el('div', { class: 'g-list' });
    footerEl = el('div', { class: 'feed-footer' });
    if (kind === 'home') {
      headEl.append(buildHomeBanner());
      const recent = buildRecent();
      if (recent) headEl.append(recent);
    }
    container.append(headEl, infoEl, listEl, footerEl);

    if (!feed) {
      feed = new GalleryFeed({
        listEl, footerEl, scroller: container,
        fetchPage: fetchListPage,
        onOpen: openGallery,
        emptyTitle: meta.emptyTitle,
        emptyHint: meta.emptyHint,
        onPage: (res) => updateInfo(res),
      });
      S.feed = feed;
    } else {
      // 复用 feed 实例但挂到新 DOM 上
      feed.listEl = listEl;
      feed.footerEl = footerEl;
      feed.scroller = container;
      feed.observer?.disconnect();
      feed._destroyed = false;
      feed._setupObserver();
    }

    const snap = S.snapshot;
    if (firstMount || !snap) {
      updateInfo(null);
      feed.reset();
    } else {
      const restored = feed.restore(snap);
      if (restored) {
        updateInfo({ resultCount: snap.resultCount, total: feed.items.length });
        requestAnimationFrame(() => { if (!destroyed) container.scrollTop = snap.scrollTop || 0; });
      } else {
        feed.reset();
      }
    }

    return () => {
      destroyed = true;
      S.snapshot = feed.serialize(container.scrollTop);
      // 注意：不在卸载时 destroy feed 的 IO 会持续观察旧 DOM，这里先保存快照
      feed._destroyed = true;
      feed.observer?.disconnect();
    };
  }

  function updateInfo(res) {
    clear(infoEl);
    if (!res) { infoEl.classList.add('hidden'); return; }
    infoEl.classList.remove('hidden');
    const parts = [];
    const rc = res.resultCount || (feed && feed.resultCount) || '';
    if (rc) parts.push(`共 ${rc} 条`);
    if (res.total != null && !rc) parts.push(`已加载 ${res.total} 项`);
    if (feed && feed.pages > 1) parts.push(`共 ${feed.pages} 页`);
    infoEl.append(
      el('span', { class: 'list-info-site' }, el('i', { class: 'live-dot' }), siteHost(settings.site).replace('https://', '')),
      el('span', { class: 'list-info-text', text: parts.join(' · ') }),
    );
  }

  function doRefresh() {
    S.snapshot = null;
    if (kind === 'home') {
      headEl.textContent = '';
      headEl.append(buildHomeBanner());
      const recent = buildRecent();
      if (recent) headEl.append(recent);
    }
    container.scrollTop = 0;
    updateInfo(null);
    feed.reset();
  }

  return { mount };
}
