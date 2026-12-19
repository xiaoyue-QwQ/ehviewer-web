/** 通用画廊列表流：分页、无限滚动、骨架屏、错误重试、状态快照恢复 */

import { el, icon } from './util.js';
import { galleryCard, skeletonCards, spinner, errorBox, emptyBox } from './render.js';
import { diagBox } from './diag.js';

export class GalleryFeed {
  /**
   * @param {object} o
   * @param {HTMLElement} o.listEl
   * @param {HTMLElement} o.footerEl
   * @param {HTMLElement} o.scroller
   * @param {(pageIndex:number)=>Promise<{items:object[],pages?:number,nextPage?:number,resultCount?:string,hasMore?:boolean,extra?:any}>} o.fetchPage
   * @param {(gi:object)=>void} o.onOpen
   * @param {(res:object,pageIndex:number)=>void} [o.onPage]
   * @param {string} [o.emptyTitle]
   * @param {string} [o.emptyHint]
   * @param {number} [o.skeletonCount]
   */
  constructor(o) {
    this.listEl = o.listEl;
    this.footerEl = o.footerEl;
    this.scroller = o.scroller;
    this.fetchPage = o.fetchPage;
    this.onOpen = o.onOpen;
    this.onPage = o.onPage || null;
    this.onPageError = o.onPageError || null;
    this.onUpdate = o.onUpdate || null;
    this.emptyTitle = o.emptyTitle || '没有内容';
    this.emptyHint = o.emptyHint || '';
    this.emptyActions = o.emptyActions || null;
    this.skeletonCount = o.skeletonCount || 5;

    this.items = [];
    this.nextIndex = 0;
    this.finished = false;
    this.started = false;
    this.loading = false;
    this.error = null;
    this.pages = 0;
    this.resultCount = '';
    this.nextToken = null;
    this.skeletonEl = null;
    this.observer = null;
    this._destroyed = false;
    this._setupObserver();
  }

  _setupObserver() {
    if (typeof IntersectionObserver !== 'function') return;
    this.observer = new IntersectionObserver((entries) => {
      if (this._destroyed) return;
      for (const en of entries) {
        if (en.isIntersecting) {
          if (!this.loading && !this.finished && !this.error) this.loadMore();
        }
      }
    }, { root: this.scroller, rootMargin: '700px 0px' });
    this.observer.observe(this.footerEl);
  }

  reset() {
    this.items = [];
    this.nextIndex = 0;
    this.finished = false;
    this.started = false;
    this.loading = false;
    this.error = null;
    this.pages = 0;
    this.resultCount = '';
    this.nextToken = null;
    this.listEl.textContent = '';
    this.footerEl.textContent = '';
    this.skeletonEl = null;
    this.loadMore();
  }

  /** 恢复到快照状态（用于返回列表时保留数据与滚动位置） */
  restore(snap) {
    if (!snap) return false;
    this.items = snap.items || [];
    this.nextIndex = snap.nextIndex || 0;
    this.finished = !!snap.finished;
    this.started = true;
    this.loading = false;
    this.error = null;
    this.pages = snap.pages || 0;
    this.resultCount = snap.resultCount || '';
    this.nextToken = snap.nextToken || null;
    this.listEl.textContent = '';
    this.skeletonEl = null;
    const frag = document.createDocumentFragment();
    for (const gi of this.items) frag.append(galleryCard(gi, { onOpen: this.onOpen }));
    this.listEl.append(frag);
    this.renderFooter();
    this._autoFillIfNeeded();
    return true;
  }

  /** 首屏内容不足一屏（或离底部很近）时自动续拉下一页，避免“加载更多”按钮孤立在短列表下方 */
  _autoFillIfNeeded() {
    if (this._destroyed || this.loading || this.finished || this.error) return;
    requestAnimationFrame(() => {
      if (this._destroyed || this.loading || this.finished || this.error) return;
      if (!this.footerEl.isConnected) return;
      const fr = this.footerEl.getBoundingClientRect();
      const sr = this.scroller.getBoundingClientRect();
      if (fr.top < sr.bottom + 600) this.loadMore();
    });
  }

  serialize(scrollTop = 0) {
    return {
      items: this.items,
      nextIndex: this.nextIndex,
      finished: this.finished,
      pages: this.pages,
      resultCount: this.resultCount,
      nextToken: this.nextToken,
      scrollTop,
    };
  }

  _showSkeleton() {
    this.skeletonEl = el('div', { class: 'skeleton-wrap' }, skeletonCards(this.skeletonCount));
    this.listEl.append(this.skeletonEl);
  }

  async loadMore() {
    if (this.loading || this.finished || this._destroyed) return;
    this.loading = true;
    this.error = null;
    if (!this.started) {
      this.started = true;
      this._showSkeleton();
    }
    this.renderFooter();
    const pageIndex = this.nextIndex;
    try {
      const res = await this.fetchPage(pageIndex, this.nextToken);
      if (this._destroyed) return;
      if (this.skeletonEl) { this.skeletonEl.remove(); this.skeletonEl = null; }
      const items = (res && res.items) || [];
      if (typeof res.pages === 'number' && res.pages >= 0) this.pages = res.pages;
      if (res.resultCount) this.resultCount = res.resultCount;
      const hasNext = res.hasMore != null
        ? !!res.hasMore
        : ((res.nextPage && res.nextPage > pageIndex) || (this.pages > 0 && pageIndex + 1 < this.pages));
      this.items.push(...items);
      this.nextToken = res.nextToken || null;
      this.nextIndex = pageIndex + 1;
      if (!hasNext || items.length === 0) this.finished = true;
      const frag = document.createDocumentFragment();
      items.forEach((gi, i) => {
        const card = galleryCard(gi, { onOpen: this.onOpen });
        card.style.setProperty('--i', String(Math.min(i, 8)));
        frag.append(card);
      });
      this.listEl.append(frag);
      this.loading = false;
      this.renderFooter();
      if (this.onPage) this.onPage(res, pageIndex);
      if (this.onUpdate) this.onUpdate();
      this._autoFillIfNeeded();
    } catch (e) {
      if (this._destroyed) return;
      if (this.skeletonEl) { this.skeletonEl.remove(); this.skeletonEl = null; }
      this.loading = false;
      this.error = e;
      this.renderFooter();
      if (this.onPageError) this.onPageError(e);
    }
  }

  renderFooter() {
    const f = this.footerEl;
    f.textContent = '';
    if (this.loading) {
      if (this.items.length > 0) f.append(spinner('正在加载更多…'));
      return;
    }
    if (this.error) {
      const retry = () => { this.error = null; this.loadMore(); };
      if (this.items.length === 0) {
        f.append(errorBox({
          title: '加载失败',
          message: this.error.message || String(this.error),
          hint: this.error.hint || '',
          onRetry: retry,
        }));
      } else {
        f.append(el('div', { class: 'feed-error' },
          el('div', { class: 'feed-error-msg', text: this.error.message || String(this.error) }),
          el('button', { class: 'btn btn-ghost', onclick: retry }, '重试'),
        ));
      }
      return;
    }
    if (!this.started) return;
    if (this.items.length === 0 && this.finished) {
      f.append(emptyBox(this.emptyTitle, this.emptyHint));
      if (typeof this.emptyActions === 'function') {
        try {
          const extra = this.emptyActions();
          if (extra) f.append(extra);
        } catch (_) { /* 忽略空状态扩展渲染失败 */ }
      }
      const lastDiag = (typeof window !== 'undefined' && window.__EH_LAST_DIAG__) || null;
      if (lastDiag) f.append(diagBox(lastDiag, { open: true }));
      return;
    }
    if (this.finished) {
      f.append(el('div', { class: 'feed-end', text: '已经到底了' }));
      return;
    }
    // 有更多且空闲：给出显式按钮（IO 不可用或未触发时也能继续）
    f.append(el('button', { class: 'btn btn-ghost feed-more', onclick: () => this.loadMore() }, '加载更多'));
  }

  destroy() {
    this._destroyed = true;
    if (this.observer) { this.observer.disconnect(); this.observer = null; }
  }
}

export { errorBox, spinner, emptyBox, icon };
