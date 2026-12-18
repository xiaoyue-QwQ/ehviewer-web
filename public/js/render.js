/** 列表 / 卡片 / 状态占位等通用渲染片段 */

import { el, icon } from './util.js';
import { imgProxy } from './api.js';
import { settings } from './store.js';
import { categoryMeta, siteHost, langLabel } from './parsers.js';

export function displayTitle(gi) {
  if (settings.showJpn && gi.titleJpn) return gi.titleJpn;
  return gi.title || gi.titleJpn || '(无标题)';
}

export function refForThumb() {
  return siteHost(settings.site) + '/';
}

export function categoryBadge(cat) {
  const meta = categoryMeta(cat);
  return el('span', { class: 'cat-badge', style: { '--cat': meta.color } }, el('i', { class: 'cat-dot' }), meta.label);
}

export function ratingView(rating, rated) {
  const ok = Number.isFinite(rating) && rating > 0;
  const star = icon('star', `star ${ok && rated !== false ? 'star-on' : ''}`.trim());
  return el('span', { class: 'rating', attrs: { title: ok ? `评分 ${rating}` : '暂无评分' } }, star, ok ? rating.toFixed(1) : '—');
}

function tagsLine(gi) {
  const tags = (gi.tags || []).filter((t) => !/^language:/i.test(t)).slice(0, 4);
  if (!tags.length && !gi.lang) return null;
  const parts = [];
  if (gi.lang) parts.push(langLabel(gi.lang));
  for (const t of tags) parts.push(t.includes(':') ? t.slice(t.indexOf(':') + 1).trim() : t);
  return el('div', { class: 'g-tags', text: parts.join(' · ') });
}

export function galleryCard(gi, { onOpen } = {}) {
  const ar = gi.thumbWidth && gi.thumbHeight ? `${gi.thumbWidth} / ${gi.thumbHeight}` : '3 / 4';
  const thumb = el('div', { class: 'g-thumb', style: { aspectRatio: ar } });
  if (gi.thumb) {
    thumb.append(el('img', {
      src: imgProxy(gi.thumb, refForThumb()),
      alt: '',
      loading: 'lazy',
      decoding: 'async',
      onerror(e) { e.currentTarget.classList.add('img-broken'); },
    }));
  } else {
    thumb.append(el('span', { class: 'g-thumb-ph' }, icon('image')));
  }
  const title = displayTitle(gi);
  const card = el('article', {
    class: 'g-card',
    attrs: { role: 'button', tabindex: '0', 'aria-label': title },
    onclick: () => onOpen && onOpen(gi),
    onkeydown(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen && onOpen(gi); } },
  },
  thumb,
  el('div', { class: 'g-body' },
    el('h3', { class: 'g-title', text: title }),
    el('div', { class: 'g-meta g-meta-1' },
      categoryBadge(gi.category),
      ratingView(gi.rating, gi.rated),
      gi.pages ? el('span', { class: 'g-pages', text: `${gi.pages}P` }) : null,
    ),
    el('div', { class: 'g-meta g-meta-2' },
      gi.uploader ? el('span', { class: 'g-uploader', text: gi.uploader }) : null,
      gi.posted ? el('span', { class: 'g-posted', text: String(gi.posted).slice(0, 10) }) : null,
      gi.favSlot >= 0 ? el('span', { class: 'g-fav', attrs: { title: '已收藏' } }, icon('heart')) : null,
    ),
    tagsLine(gi),
  ));
  return card;
}

export function skeletonCards(n = 5) {
  const arr = [];
  for (let i = 0; i < n; i++) {
    arr.push(el('div', { class: 'g-card skeleton' },
      el('div', { class: 'g-thumb sk' }),
      el('div', { class: 'g-body' },
        el('div', { class: 'sk sk-line w80' }),
        el('div', { class: 'sk sk-line w50' }),
        el('div', { class: 'sk sk-line w60' }),
      ),
    ));
  }
  return arr;
}

export function spinner(text = '加载中…') {
  return el('div', { class: 'spinner-wrap' }, el('span', { class: 'spinner' }), text ? el('span', { text }) : null);
}

export function errorBox({ title = '出错了', message = '', onRetry = null, hint = '' } = {}) {
  return el('div', { class: 'state-box error' },
    el('div', { class: 'state-ic' }, icon('info')),
    el('div', { class: 'state-title', text: title }),
    message ? el('div', { class: 'state-msg', text: message }) : null,
    hint ? el('div', { class: 'state-hint', text: hint }) : null,
    onRetry ? el('button', { class: 'btn btn-primary', onclick: onRetry }, '重试') : null,
  );
}

export function emptyBox(title = '空空如也', hint = '') {
  return el('div', { class: 'state-box' },
    el('div', { class: 'state-ic' }, icon('book')),
    el('div', { class: 'state-title', text: title }),
    hint ? el('div', { class: 'state-hint', text: hint }) : null,
  );
}
