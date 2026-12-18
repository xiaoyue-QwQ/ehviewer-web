/** 阅读器：单页模式，按需取 pToken → 取阅读页 → 取图（全屏覆盖层） */

import { el, icon, clear, toast } from '../util.js';
import { settings, saveProgress } from '../store.js';
import { imgProxy, fetchPage } from '../api.js';
import { getCachedGallery, loadGallery, tokenForPage } from '../gallery-store.js';
import { parseGalleryPage, pageUrl, galleryDetailUrl } from '../parsers.js';
import { displayTitle } from '../render.js';

export async function mount(ctx) {
  const { shell } = ctx;
  const gid = Number(ctx.params.gid);
  const token = ctx.params.token;
  let startPage = Number.parseInt(ctx.query && ctx.query.page, 10);
  if (!Number.isFinite(startPage) || startPage < 0) startPage = 0;

  shell.setTabs(null);
  shell.setTitle('');
  shell.setBack(false);
  shell.setActions([]);

  let destroyed = false;
  let d = null;
  let total = 0;
  let cur = startPage;
  let navSeq = 0;
  let chromeVisible = true;
  let hideTimer = 0;
  let suppressClick = false;
  let touchStart = null;
  const prepared = new Map();

  /* ---------------- DOM ---------------- */
  const img = el('img', { class: 'reader-img', alt: '', attrs: { draggable: 'false' } });
  const spinner = el('div', { class: 'reader-spinner' }, el('span', { class: 'spinner' }));
  const errorEl = el('div', { class: 'reader-error hidden' });
  const stage = el('div', { class: 'reader-stage' }, img, spinner, errorEl);

  const btnBack = el('button', { class: 'r-btn', attrs: { type: 'button', 'aria-label': '返回' }, onclick: () => history.back() }, icon('back'));
  const titleEl = el('div', { class: 'r-title' });
  const btnOpen = el('a', { class: 'r-btn', attrs: { 'aria-label': '在原站打开', target: '_blank', rel: 'noopener noreferrer' } }, icon('external'));
  const topbar = el('div', { class: 'reader-top' }, btnBack, titleEl, btnOpen);

  const btnPrev = el('button', { class: 'r-nav', attrs: { type: 'button', 'aria-label': '上一页' }, onclick: prev }, icon('left'));
  const btnNext = el('button', { class: 'r-nav', attrs: { type: 'button', 'aria-label': '下一页' }, onclick: next }, icon('right'));
  const slider = el('input', { class: 'r-slider', type: 'range', min: '0', max: '0', step: '1', value: '0', attrs: { 'aria-label': '跳页' } });
  const indicator = el('div', { class: 'r-indicator', text: '– / –' });
  const bottombar = el('div', { class: 'reader-bottom' }, btnPrev, el('div', { class: 'r-mid' }, slider, indicator), btnNext);

  const overlay = el('div', { class: 'reader', id: 'reader', dataset: { state: 'loading' } }, stage, topbar, bottombar);
  document.body.append(overlay);
  document.body.classList.add('reader-open');

  /* ---------------- 事件 ---------------- */
  function onKey(e) {
    const tgt = e.target;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
    switch (e.key) {
      case 'ArrowRight': case 'PageDown': e.preventDefault(); next(); break;
      case 'ArrowLeft': case 'PageUp': e.preventDefault(); prev(); break;
      case 'Escape': e.preventDefault(); history.back(); break;
      case ' ': e.preventDefault(); if (e.shiftKey) prev(); else next(); break;
      default: break;
    }
  }
  window.addEventListener('keydown', onKey);

  function onTouchStart(e) {
    if (e.touches.length !== 1) { touchStart = null; return; }
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }
  function onTouchEnd(e) {
    if (!touchStart) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStart.x;
    const dy = t.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 80);
      if (dx < 0) next(); else prev();
    }
  }
  stage.addEventListener('touchstart', onTouchStart, { passive: true });
  stage.addEventListener('touchend', onTouchEnd, { passive: true });
  stage.addEventListener('click', (e) => {
    if (suppressClick) return;
    if (overlay.dataset.state === 'error') return;
    const rect = stage.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (x < 0.3) prev();
    else if (x > 0.7) next();
    else toggleChrome();
  });
  slider.addEventListener('input', () => {
    if (total > 0) indicator.textContent = `${Number(slider.value) + 1} / ${total}`;
  });
  slider.addEventListener('change', () => {
    const v = Number(slider.value);
    if (v !== cur) loadPage(v);
  });

  /* ---------------- 工具栏显隐 ---------------- */
  function setChrome(visible) {
    chromeVisible = visible;
    overlay.classList.toggle('chrome-hidden', !visible);
    clearTimeout(hideTimer);
    if (visible && overlay.dataset.state === 'ready') scheduleAutoHide();
  }
  function scheduleAutoHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!destroyed && overlay.dataset.state === 'ready' && chromeVisible) setChrome(false);
    }, 2600);
  }
  function toggleChrome() {
    if (chromeVisible) { clearTimeout(hideTimer); overlay.classList.add('chrome-hidden'); chromeVisible = false; }
    else setChrome(true);
  }

  /* ---------------- 数据 ---------------- */
  function preparePage(i) {
    if (prepared.has(i)) return prepared.get(i);
    const p = (async () => {
      const site = (d && d.site) || settings.site;
      const tile = await tokenForPage(gid, token, i);
      if (!tile) throw new Error(`无法获取第 ${i + 1} 页的页地址（该页可能已失效，或超出可解析范围）`);
      const pUrl = pageUrl(site, gid, i, tile.pToken);
      const html = await fetchPage(pUrl, { referer: galleryDetailUrl(site, gid, token) });
      const parsed = parseGalleryPage(html);
      return { src: imgProxy(parsed.imageUrl, pUrl), pUrl };
    })();
    prepared.set(i, p);
    p.catch(() => { if (prepared.get(i) === p) prepared.delete(i); });
    return p;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve();
      im.onerror = () => reject(new Error('图片加载失败（图床拒绝访问或网络超时）'));
      im.src = src;
    });
  }

  function showError(e) {
    clear(errorEl);
    errorEl.classList.remove('hidden');
    errorEl.append(
      el('div', { class: 'reader-err-title', text: '这一页加载失败' }),
      el('div', { class: 'reader-err-msg', text: (e && e.message) || String(e) }),
      (e && e.hint) ? el('div', { class: 'reader-err-hint', text: e.hint }) : null,
      el('div', { class: 'reader-err-actions' },
        el('button', { class: 'btn btn-primary btn-sm', attrs: { type: 'button' }, onclick: () => loadPage(cur) }, '重试'),
        cur < total - 1
          ? el('button', { class: 'btn btn-ghost btn-sm', attrs: { type: 'button' }, onclick: () => loadPage(cur + 1) }, '下一页')
          : null,
      ),
    );
    overlay.dataset.state = 'error';
    clearTimeout(hideTimer);
    overlay.classList.remove('chrome-hidden');
    chromeVisible = true;
  }

  function showInitError(e) {
    clear(errorEl);
    errorEl.classList.remove('hidden');
    errorEl.append(
      el('div', { class: 'reader-err-title', text: '无法打开画廊' }),
      el('div', { class: 'reader-err-msg', text: (e && e.message) || String(e) }),
      (e && e.hint) ? el('div', { class: 'reader-err-hint', text: e.hint }) : null,
      el('div', { class: 'reader-err-actions' },
        el('button', { class: 'btn btn-primary btn-sm', attrs: { type: 'button' }, onclick: () => { location.hash = `#/gallery/${gid}/${token}`; } }, '返回详情'),
        el('button', { class: 'btn btn-ghost btn-sm', attrs: { type: 'button' }, onclick: () => history.back() }, '返回'),
      ),
    );
    overlay.dataset.state = 'error';
    clearTimeout(hideTimer);
    overlay.classList.remove('chrome-hidden');
    chromeVisible = true;
  }

  function updateNav() {
    btnPrev.disabled = cur <= 0;
    btnNext.disabled = cur >= total - 1;
    slider.value = String(cur);
    indicator.textContent = total > 0 ? `${cur + 1} / ${total}` : '– / –';
    slider.disabled = total <= 1;
    const pct = total > 1 ? (cur / (total - 1)) * 100 : 0;
    slider.style.setProperty('--pct', `${pct}%`);
  }

  function prev() {
    if (overlay.dataset.state === 'error') return;
    if (cur <= 0) { toast('已经是第一页'); return; }
    loadPage(cur - 1);
  }
  function next() {
    if (overlay.dataset.state === 'error') return;
    if (cur >= total - 1) { toast('已经是最后一页'); return; }
    loadPage(cur + 1);
  }

  async function loadPage(i) {
    if (i < 0 || i >= total) return;
    const seq = ++navSeq;
    cur = i;
    overlay.dataset.state = 'loading';
    errorEl.classList.add('hidden');
    clear(errorEl);
    updateNav();
    history.replaceState(null, '', `#/reader/${gid}/${token}?page=${i}`);
    try {
      const info = await preparePage(i);
      if (destroyed || seq !== navSeq) return;
      await loadImage(info.src);
      if (destroyed || seq !== navSeq) return;
      img.src = info.src;
      img.alt = `第 ${i + 1} 页`;
      overlay.dataset.state = 'ready';
      saveProgress(gid, {
        page: i, pages: total, title: d.title, titleJpn: d.titleJpn || '',
        token, thumb: d.thumb || '', site: d.site || settings.site,
      });
      updateNav();
      setChrome(true);
      scheduleAutoHide();
      // 预加载后续页
      const n = Math.max(0, Math.min(6, Number(settings.preload) || 0));
      for (let j = i + 1; j <= Math.min(total - 1, i + n); j++) {
        preparePage(j).then((p) => { const im = new Image(); im.src = p.src; }).catch(() => {});
      }
    } catch (e) {
      if (destroyed || seq !== navSeq) return;
      showError(e);
    }
  }

  /* ---------------- 启动 ---------------- */
  try {
    let cached = getCachedGallery(gid);
    if (cached && cached.token !== token) cached = null;
    d = cached || await loadGallery(gid, token, { force: false });
  } catch (e) {
    if (!destroyed) showInitError(e);
    return cleanupFn;
  }
  if (destroyed) return cleanupFn;

  const fromPreview = d.previews && d.previews.length ? d.previews[d.previews.length - 1].pos + 1 : 0;
  total = Math.max(d.pages || 0, fromPreview, 1);
  if (startPage >= total) startPage = total - 1;
  cur = startPage;
  const t = displayTitle(d);
  titleEl.textContent = t;
  titleEl.title = t;
  btnOpen.href = galleryDetailUrl(d.site || settings.site, gid, token);
  slider.max = String(Math.max(0, total - 1));
  updateNav();
  loadPage(cur);

  return cleanupFn;

  function cleanupFn() {
    destroyed = true;
    clearTimeout(hideTimer);
    window.removeEventListener('keydown', onKey);
    overlay.remove();
    document.body.classList.remove('reader-open');
  }
}
