/** 应用入口：外壳、路由、底部导航 */

import { el, icon } from './util.js';
import { loadSettings } from './store.js';
import { errorBox } from './render.js';
import { createListView } from './views/list.js';
import * as searchView from './views/search.js';
import * as favoritesView from './views/favorites.js';
import * as galleryView from './views/gallery.js';
import * as readerView from './views/reader.js';
import * as settingsView from './views/settings.js';

const TABS = [
  { key: 'home', label: '首页', icon: 'home', hash: '#/home' },
  { key: 'popular', label: '热门', icon: 'fire', hash: '#/popular' },
  { key: 'search', label: '搜索', icon: 'search', hash: '#/search' },
  { key: 'favorites', label: '收藏', icon: 'heart', hash: '#/favorites' },
  { key: 'settings', label: '设置', icon: 'settings', hash: '#/settings' },
];

const views = {
  home: createListView('home'),
  popular: createListView('popular'),
  search: searchView,
  favorites: favoritesView,
  gallery: galleryView,
  reader: readerView,
  settings: settingsView,
};

const viewEl = document.getElementById('view');
const titleEl = document.getElementById('page-title');
const backBtn = document.getElementById('btn-back');
const actionsEl = document.getElementById('top-actions');
const tabbar = document.getElementById('tabbar');

let activeTab = null;

backBtn.append(icon('back'));
backBtn.addEventListener('click', () => {
  if (history.length > 1) history.back();
  else location.hash = '#/home';
});

for (const tab of TABS) {
  const btn = el('button', {
    class: 'tab-btn', attrs: { type: 'button', 'data-tab': tab.key, 'aria-label': tab.label },
    onclick: () => {
      if (location.hash === tab.hash || (!location.hash && tab.key === 'home')) {
        viewEl.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      location.hash = tab.hash;
    },
  }, icon(tab.icon), el('span', { class: 'tab-label', text: tab.label }));
  tabbar.append(btn);
}

const shell = {
  container: viewEl,
  navigate(hash) {
    if (location.hash === hash) return;
    location.hash = hash;
  },
  setTitle(text) {
    titleEl.textContent = text || '';
    document.title = text ? `${text} · EhViewer Web` : 'EhViewer Web';
  },
  setBack(show) {
    backBtn.style.visibility = show ? 'visible' : 'hidden';
    backBtn.disabled = !show;
  },
  setActions(actions = []) {
    actionsEl.textContent = '';
    for (const a of actions) {
      actionsEl.append(el('button', {
        class: 'top-act', attrs: { type: 'button', 'aria-label': a.label || '', title: a.label || '' },
        onclick: (e) => { e.preventDefault(); if (typeof a.onClick === 'function') a.onClick(); },
      }, icon(a.icon)));
    }
  },
  setTabs(activeKey, visible = true) {
    activeTab = visible ? activeKey : null;
    tabbar.hidden = !visible || !activeKey;
    tabbar.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', visible && b.dataset.tab === activeKey);
    });
  },
};

function parseHash() {
  let h = location.hash || '#/home';
  if (h === '#' || h === '#/') h = '#/home';
  if (!h.startsWith('#/')) h = '#/home';
  const qIdx = h.indexOf('?');
  const path = qIdx >= 0 ? h.slice(0, qIdx) : h;
  const query = {};
  if (qIdx >= 0) new URLSearchParams(h.slice(qIdx + 1)).forEach((v, k) => { query[k] = v; });
  let m;
  if (path === '#/home') return { name: 'home', key: '#/home' };
  if (path === '#/popular') return { name: 'popular', key: '#/popular' };
  if (path === '#/search') return { name: 'search', key: '#/search' };
  if (path === '#/favorites') return { name: 'favorites', key: '#/favorites' };
  if (path === '#/settings') return { name: 'settings', key: '#/settings' };
  m = path.match(/^#\/gallery\/(\d+)\/([0-9a-f]{10})$/i);
  if (m) return { name: 'gallery', key: path, params: { gid: m[1], token: m[2].toLowerCase() } };
  m = path.match(/^#\/reader\/(\d+)\/([0-9a-f]{10})$/i);
  if (m) return { name: 'reader', key: path, params: { gid: m[1], token: m[2].toLowerCase() }, query };
  return { name: 'home', key: '#/home' };
}

let currentCleanup = null;
let navSeq = 0;

function presentFatal(e) {
  viewEl.textContent = '';
  tabbar.hidden = true;
  shell.setTitle('出错了');
  shell.setBack(false);
  viewEl.append(errorBox({
    title: '页面渲染出错',
    message: (e && e.message) || String(e),
    onRetry: () => location.reload(),
  }));
}

async function handleRoute() {
  const my = ++navSeq;
  const route = parseHash();
  if (currentCleanup) {
    try { currentCleanup(); } catch (e) { console.warn('cleanup failed', e); }
    currentCleanup = null;
  }
  actionsEl.textContent = '';
  backBtn.style.visibility = 'hidden';
  viewEl.scrollTop = 0;

  const view = views[route.name];
  if (!view) { location.hash = '#/home'; return; }
  const ctx = { shell, params: route.params || {}, query: route.query || {}, route, container: viewEl };
  let cleanup = null;
  try {
    cleanup = await view.mount(ctx);
  } catch (e) {
    console.error(e);
    if (my === navSeq) presentFatal(e);
    return;
  }
  if (my !== navSeq) {
    if (typeof cleanup === 'function') { try { cleanup(); } catch (_) { /* ignore */ } }
    return;
  }
  currentCleanup = typeof cleanup === 'function' ? cleanup : null;
}

window.addEventListener('hashchange', handleRoute);

function init() {
  loadSettings();
  if (!location.hash || location.hash === '#' || location.hash === '#/') {
    history.replaceState(null, '', '#/home');
  }
  handleRoute();

  if ('serviceWorker' in navigator && !window.__EH_NATIVE__ && location.protocol !== 'file:'
    && !new URLSearchParams(location.search).has('no-sw')) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* http 局域网环境注册失败属正常 */ });
  }
}

init();
