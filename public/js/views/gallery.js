/** 画廊详情页：元信息、标签、雪碧图预览、评论 */

import { el, icon, clear, toast, externalLink } from '../util.js';
import { settings, getProgress } from '../store.js';
import { imgProxy, fetchPage } from '../api.js';
import { getCachedGallery, loadGallery, loadPreviewGroup } from '../gallery-store.js';
import { galleryDetailUrl, siteHost, parseGalleryDetail, langLabel } from '../parsers.js';
import { categoryBadge, ratingView, displayTitle, refForThumb, errorBox } from '../render.js';
import { requestSearch } from './search.js';
import { diagBox, getLastDiag } from '../diag.js';
import { loadTagDB, tagZh, groupZh, tagQuery } from '../tagdb.js';

const PREVIEW_COLS = 4;
let lastScroll = { gid: 0, top: 0 };

export async function mount(ctx) {
  const { shell, container } = ctx;
  const gid = Number(ctx.params.gid);
  const token = ctx.params.token;

  shell.setTabs(null);
  shell.setTitle('画廊详情');
  shell.setBack(true);
  shell.setActions([{ icon: 'refresh', label: '刷新', onClick: () => refresh() }]);

  let destroyed = false;
  let d = null;
  let pendingScrollTop = lastScroll.gid === gid ? lastScroll.top : 0;
  try {
    const cached = getCachedGallery(gid);
    if (cached && cached.token === token) d = cached;
  } catch (_) { d = null; }

  let pvGroup = 0;
  let pvLoading = false;
  let pvTiles = [];
  let pvGridEl = null;
  let previewSectionEl = null;
  let commentsExpanded = false;
  let loadingAllComments = false;
  let commentsSectionEl = null;
  let resizeObs = null;
  let lazyIO = null;

  const totalPages = () => {
    if (!d) return 0;
    const fromPreview = d.previews && d.previews.length ? d.previews[d.previews.length - 1].pos + 1 : 0;
    return Math.max(d.pages || 0, fromPreview, 0);
  };
  const detailHref = () => galleryDetailUrl(d && d.site ? d.site : settings.site, gid, token);
  const openReader = (page) => shell.navigate(`#/reader/${gid}/${token}?page=${page}`);

  container.textContent = '';
  container.scrollTop = 0;

  renderLoading();
  await init(false);

  return () => {
    destroyed = true;
    if (d) lastScroll = { gid, top: container.scrollTop };
    resizeObs?.disconnect();
    lazyIO?.disconnect();
  };

  /* ------------------------------ 数据加载 ------------------------------ */

  async function init(force) {
    if (!d || force) {
      if (!d) renderLoading();
      try {
        const loaded = await loadGallery(gid, token, { force: !!force });
        if (destroyed) return;
        d = loaded;
      } catch (e) {
        if (destroyed) return;
        if (d) { toast('刷新失败：' + (e.message || e), 'error'); return; }
        renderError(e);
        return;
      }
    }
    if (destroyed) return;
    await loadTagDB().catch(() => null);
    if (destroyed) return;
    renderDetail();
  }

  async function refresh() {
    if (!d) { container.textContent = ''; renderLoading(); await init(true); return; }
    try {
      d = await loadGallery(gid, token, { force: true });
      if (destroyed) return;
      await loadTagDB().catch(() => null);
      if (destroyed) return;
      pvGroup = 0;
      commentsExpanded = false;
      renderDetail(true);
      toast('已刷新');
    } catch (e) {
      if (!destroyed) toast('刷新失败：' + (e.message || e), 'error');
    }
  }

  /* ------------------------------ 状态占位 ------------------------------ */

  function renderLoading() {
    clear(container);
    const sk = el('div', { class: 'gd-skeleton' },
      el('div', { class: 'gd-hero' },
        el('div', { class: 'gd-cover sk' }),
        el('div', { class: 'gd-hero-info' },
          el('div', { class: 'sk sk-line w40' }),
          el('div', { class: 'sk sk-line w90' }),
          el('div', { class: 'sk sk-line w70' }),
          el('div', { class: 'sk sk-line w50' }),
        ),
      ),
      el('div', { class: 'sk sk-block' }),
      el('div', { class: 'sk-grid' }, Array.from({ length: 8 }, () => el('div', { class: 'sk sk-tile' }))),
    );
    container.append(sk);
  }

  function renderError(e) {
    clear(container);
    const needLogin = /log on|log in|登录|sad panda|requires/i.test(e.message || '');
    const hint = e.hint || (needLogin
      ? '里站（exhentai）需要先登录且有里站权限；可在「设置」中登录账号或导入 Cookie'
      : '检查网络 / 代理后重试；页面结构变化也可能导致解析失败');
    container.append(errorBox({
      title: '画廊加载失败',
      message: e.message || String(e),
      hint,
      onRetry: () => { clear(container); renderLoading(); init(true); },
    }));
    const dg = e.diag || getLastDiag();
    if (dg) container.append(diagBox(dg, { open: true }));
  }

  /* ------------------------------ 详情渲染 ------------------------------ */

  function renderDetail(keepScroll = false) {
    clear(container);
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    if (lazyIO) { lazyIO.disconnect(); lazyIO = null; }

    pvGroup = 0;
    commentsExpanded = false;

    const hero = buildHero();
    const actions = buildActions();
    const stats = buildStats();
    const tags = buildTags();
    previewSectionEl = buildPreviews();
    commentsSectionEl = buildComments();
    const foot = el('div', { class: 'gd-foot', text: `GID ${gid} · ${token}` });

    for (const node of [hero, actions, stats, tags, previewSectionEl, commentsSectionEl, foot]) {
      if (node) container.append(node);
    }
    if (!keepScroll) container.scrollTop = 0;
    if (pendingScrollTop) {
      const y = pendingScrollTop;
      pendingScrollTop = 0;
      requestAnimationFrame(() => { if (!destroyed) container.scrollTop = y; });
    }
    requestAnimationFrame(() => { if (!destroyed) { layoutSprites(); setupLazy(); } });
  }

  function buildHero() {
    const cover = el('div', { class: 'gd-cover' },
      d.thumb
        ? el('img', { src: imgProxy(d.thumb, refForThumb()), alt: '', onerror(e) { e.currentTarget.classList.add('img-broken'); } })
        : el('span', { class: 'g-thumb-ph' }, icon('image')),
    );
    const badges = el('div', { class: 'gd-badges' },
      categoryBadge(d.category),
      d.lang ? el('span', { class: 'lang-chip', text: langLabel(d.lang) }) : null,
      el('span', { class: 'rating-chip' }, ratingView(d.rating, true)),
    );
    const title = el('h1', { class: 'gd-title', text: d.title || displayTitle(d) });
    const sub = d.titleJpn && d.titleJpn !== d.title ? el('div', { class: 'gd-sub', text: d.titleJpn }) : null;
    const meta = el('div', { class: 'gd-meta' },
      d.uploader ? el('span', { class: 'gd-meta-item' }, icon('user'), d.uploader) : null,
      d.posted ? el('span', { class: 'gd-meta-item' }, icon('clock'), String(d.posted).replace(/\s*\+00:00$/, '')) : null,
    );
    return el('section', { class: 'gd-hero' },
      cover,
      el('div', { class: 'gd-hero-info' }, badges, title, sub, meta),
    );
  }

  function buildActions() {
    const prog = getProgress(gid);
    const pages = totalPages();
    const canResume = prog && Number.isFinite(prog.page) && prog.page > 0 && (!pages || prog.page < pages);
    const readPage = canResume ? prog.page : 0;
    const btns = [];
    btns.push(el('button', {
      class: 'btn btn-primary btn-read', attrs: { type: 'button' },
      onclick: () => openReader(readPage),
    }, icon('book'), canResume ? `继续阅读 · 第 ${readPage + 1} 页` : '开始阅读'));
    if (canResume) {
      btns.push(el('button', {
        class: 'btn btn-ghost', attrs: { type: 'button' },
        onclick: () => openReader(0),
      }, '从头开始'));
    }
    btns.push(externalLink(detailHref(), icon('external'), '原站'));
    return el('section', { class: 'gd-actions' }, btns);
  }

  function buildStats() {
    const cell = (label, value, extra) => el('div', { class: 'stat-cell' },
      el('div', { class: 'stat-label', text: label }),
      el('div', { class: 'stat-value', text: value == null || value === '' ? '—' : String(value) }),
      extra ? el('div', { class: 'stat-extra', text: extra }) : null,
    );
    const pages = totalPages();
    const ratingText = d.rating > 0 ? d.rating.toFixed(2) : '—';
    const fc = d.favoriteCount > 0 ? d.favoriteCount : 0;
    return el('section', { class: 'gd-stats' },
      cell('页数', pages ? `${pages} 页` : '—'),
      cell('评分', ratingText, d.ratingCount ? `${d.ratingCount} 人` : ''),
      cell('收藏', d.isFavorited ? `${fc}` : `${fc}`, d.favoriteName ? d.favoriteName : ''),
      cell('语言', d.language || (d.lang ? langLabel(d.lang) : '—')),
      cell('大小', d.size || '—'),
      cell('发布', d.posted ? String(d.posted).slice(0, 10) : '—'),
    );
  }

  function buildTags() {
    const sec = el('section', { class: 'gd-section' });
    if (!d.tagGroups || !d.tagGroups.length) return el('div', { class: 'hidden' });
    sec.append(el('h2', { class: 'section-title' }, icon('tag'), '标签'));
    const blocks = el('div', { class: 'tag-blocks' });
    for (const g of d.tagGroups) {
      const items = el('div', { class: 'tag-items' });
      for (const t of g.tags) {
        // 搜索关键词只用英文标签（括号里的中文译文不参与搜索、也不进请求 URL）；
        // 多词标签用 `ns:"tag$"`（$ 是 E-Hentai 的精确标签结束符，缺少会搜不到）
        const kw = tagQuery(g.ns, t);
        const zh = tagZh(g.ns, t);
        const label = zh && zh !== t ? `${t} (${zh})` : t;
        items.append(el('button', {
          class: 'tag-chip', attrs: { type: 'button', title: `搜索 ${kw}` },
          onclick: () => { requestSearch(kw); shell.navigate('#/search'); },
        }, label));
      }
      blocks.append(el('div', { class: 'tag-block' },
        el('div', { class: 'tag-ns', text: groupZh(g.ns) || g.ns, attrs: { title: g.ns } }),
        items,
      ));
    }
    sec.append(blocks);
    return sec;
  }

  /* ------------------------------ 预览网格 ------------------------------ */

  function buildPreviews() {
    const sec = el('section', { class: 'gd-section gd-previews' });
    const groups = Math.max(1, d.previewPages || 1);
    const head = el('div', { class: 'section-head-inline' },
      el('h2', { class: 'section-title' }, icon('image'), '预览'),
      el('span', { class: 'pv-count', text: `共 ${totalPages()} 页` }),
    );
    sec.append(head);

    if (groups > 1) {
      const pager = el('div', { class: 'pv-pager' });
      const prev = el('button', { class: 'pv-pg-btn', attrs: { type: 'button', 'aria-label': '上一组预览' } }, icon('left'));
      const next = el('button', { class: 'pv-pg-btn', attrs: { type: 'button', 'aria-label': '下一组预览' } }, icon('right'));
      const label = el('span', { class: 'pv-pg-label' });
      prev.onclick = () => switchGroup(pvGroup - 1);
      next.onclick = () => switchGroup(pvGroup + 1);
      pager.append(prev, label, next);
      sec.append(pager);
      sec._pager = { prev, next, label };
    }

    pvGridEl = el('div', { class: 'pv-grid', style: { '--pv-cols': String(PREVIEW_COLS) } });
    sec.append(pvGridEl);

    const tiles = (d.groups && d.groups.get(pvGroup)) || d.previews || [];
    pvTiles = tiles;
    renderPreviewTiles(pvGridEl, tiles);
    if (sec._pager) updatePager(sec);

    resizeObs = new ResizeObserver(() => { layoutSprites(); });
    resizeObs.observe(pvGridEl);
    lazyIO = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const inner = en.target;
        if (inner.dataset.loaded) { lazyIO.unobserve(inner); continue; }
        const url = inner.dataset.img;
        const ref = inner.dataset.ref || refForThumb();
        if (url) {
          inner.style.backgroundImage = `url("${imgProxy(url, ref)}")`;
          inner.dataset.loaded = '1';
        }
        lazyIO.unobserve(inner);
      }
    }, { root: container, rootMargin: '600px 0px' });
    return sec;
  }

  function renderPreviewTiles(gridEl, tiles) {
    clear(gridEl);
    if (!tiles || !tiles.length) {
      gridEl.append(el('div', { class: 'pv-empty', text: '这一组没有可显示的预览图（可能需要登录或画廊被限制）' }));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const t of tiles) {
      const wrap = el('button', {
        class: 'pv-tile', style: { aspectRatio: `${t.w} / ${t.h}` },
        attrs: { type: 'button', 'aria-label': `第 ${t.pos + 1} 页` },
        onclick: () => openReader(t.pos),
      });
      const inner = el('div', { class: 'pv-sprite' });
      inner.dataset.img = t.imageUrl || '';
      inner.dataset.ref = t.pageUrl || '';
      inner.dataset.w = String(t.w || 180);
      inner.style.width = `${t.w}px`;
      inner.style.height = `${t.h}px`;
      inner.style.backgroundPosition = `-${t.x || 0}px -${t.y || 0}px`;
      wrap.append(inner);
      frag.append(wrap);
    }
    gridEl.append(frag);
    if (lazyIO) gridEl.querySelectorAll('.pv-sprite').forEach((n) => lazyIO.observe(n));
  }

  function layoutSprites() {
    if (!pvGridEl) return;
    for (const inner of pvGridEl.querySelectorAll('.pv-sprite')) {
      const wrap = inner.parentElement;
      const w = Number(inner.dataset.w) || 180;
      const scale = wrap.clientWidth > 0 ? wrap.clientWidth / w : 1;
      inner.style.transform = `scale(${scale})`;
    }
  }

  function setupLazy() {
    if (!lazyIO || !pvGridEl) return;
    pvGridEl.querySelectorAll('.pv-sprite').forEach((n) => lazyIO.observe(n));
  }

  function updatePager(sec = previewSectionEl) {
    if (!sec || !sec._pager) return;
    const { prev, next, label } = sec._pager;
    const groups = Math.max(1, d.previewPages || 1);
    prev.disabled = pvLoading || pvGroup <= 0;
    next.disabled = pvLoading || pvGroup >= groups - 1;
    label.textContent = pvLoading ? '加载中…' : `${pvGroup + 1} / ${groups}`;
  }

  async function switchGroup(next) {
    if (pvLoading) return;
    const groups = Math.max(1, d.previewPages || 1);
    next = Math.max(0, Math.min(groups - 1, next));
    if (next === pvGroup) return;
    pvLoading = true;
    updatePager();
    try {
      let tiles = d.groups.get(next);
      if (!tiles) {
        const parsed = await loadPreviewGroup(gid, token, next);
        tiles = parsed.previews;
      }
      if (destroyed) return;
      pvGroup = next;
      pvTiles = tiles;
      renderPreviewTiles(pvGridEl, tiles);
      if (lazyIO) pvGridEl.querySelectorAll('.pv-sprite').forEach((n) => lazyIO.observe(n));
      requestAnimationFrame(layoutSprites);
    } catch (e) {
      if (!destroyed) toast('加载预览失败：' + (e.message || e), 'error');
    } finally {
      pvLoading = false;
      updatePager();
    }
  }

  /* ------------------------------ 评论区 ------------------------------ */

  function buildComments() {
    const sec = el('section', { class: 'gd-section gd-comments' });
    const comments = d.comments || [];
    sec.append(el('div', { class: 'section-head-inline' },
      el('h2', { class: 'section-title' }, icon('info'), '评论'),
      el('span', { class: 'cmt-count', text: comments.length ? `${comments.length}${d.commentsHasMore ? '+' : ''} 条` : '' }),
    ));
    if (!comments.length) {
      sec.append(el('div', { class: 'cmt-empty', text: '暂无评论' }));
    } else {
      const shown = commentsExpanded ? comments : comments.slice(0, 4);
      const list = el('div', { class: 'cmt-list' });
      for (const c of shown) {
        list.append(el('div', { class: 'cmt' },
          el('div', { class: 'cmt-head' },
            el('span', { class: 'cmt-user', text: c.user || '匿名' }),
            c.score ? el('span', { class: 'cmt-score', text: `+${c.score}` }) : null,
            el('span', { class: 'cmt-time', text: c.time || '' }),
          ),
          el('div', { class: 'cmt-body', text: c.content || '' }),
        ));
      }
      sec.append(list);
      const btns = el('div', { class: 'cmt-actions' });
      if (comments.length > 4) {
        btns.append(el('button', {
          class: 'btn btn-ghost btn-sm', attrs: { type: 'button' },
          onclick: () => { commentsExpanded = !commentsExpanded; replaceComments(); },
        }, commentsExpanded ? '收起评论' : `展开全部 ${comments.length} 条评论`));
      }
      if (d.commentsHasMore) {
        btns.append(el('button', {
          class: 'btn btn-ghost btn-sm', attrs: { type: 'button', disabled: loadingAllComments },
          onclick: () => loadAllComments(),
        }, loadingAllComments ? '加载中…' : '加载完整评论'));
      }
      if (btns.childNodes.length) sec.append(btns);
    }
    return sec;
  }

  function replaceComments() {
    if (!commentsSectionEl || !commentsSectionEl.parentNode) return;
    const fresh = buildComments();
    commentsSectionEl.replaceWith(fresh);
    commentsSectionEl = fresh;
  }

  async function loadAllComments() {
    if (loadingAllComments) return;
    loadingAllComments = true;
    replaceComments();
    try {
      const url = galleryDetailUrl(d.site || settings.site, gid, token, 0, true);
      const html = await fetchPage(url, { referer: siteHost(d.site || settings.site) + '/' });
      const parsed = parseGalleryDetail(html);
      if (destroyed) return;
      d.comments = parsed.comments;
      d.commentsHasMore = parsed.commentsHasMore;
      commentsExpanded = true;
    } catch (e) {
      if (!destroyed) toast('加载评论失败：' + (e.message || e), 'error');
    } finally {
      loadingAllComments = false;
      if (!destroyed) replaceComments();
    }
  }
}
