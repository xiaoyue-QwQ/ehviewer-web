/** 本地设置 / 阅读进度 / 最近阅读（localStorage） */

const SET_KEY = 'ehviewer-web.settings.v1';
const RECENT_KEY = 'ehviewer-web.recent.v1';
const PROGRESS_PREFIX = 'ehviewer-web.progress.';

export const DEFAULT_SETTINGS = Object.freeze({
  site: 'e',          // 'e' | 'ex'
  showJpn: false,     // 列表优先显示日文标题
  thumbRes: 0,        // 0 原图 / 1 250px / 2 300px
  preload: 2,         // 阅读器预加载页数
  theme: 'dark',      // dark | light | auto
  mergeTags: true,    // 详情页按命名空间合并标签
});

export const settings = { ...DEFAULT_SETTINGS };

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SET_KEY) || '{}');
    Object.assign(settings, DEFAULT_SETTINGS, raw && typeof raw === 'object' ? raw : {});
  } catch (_) {
    Object.assign(settings, DEFAULT_SETTINGS);
  }
  applyTheme();
  return settings;
}

export function saveSettings(patch = {}) {
  Object.assign(settings, patch);
  try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (_) { /* ignore */ }
  applyTheme();
  return settings;
}

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

function resolveTheme() {
  if (settings.theme === 'auto') return mq && mq.matches ? 'light' : 'dark';
  return settings.theme === 'light' ? 'light' : 'dark';
}

export function applyTheme() {
  const theme = resolveTheme();
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f4f5f7' : '#0f1115');
}

if (mq && mq.addEventListener) {
  mq.addEventListener('change', () => { if (settings.theme === 'auto') applyTheme(); });
}

/* ------------------------------ 最近阅读 & 进度 ------------------------------ */

export function getProgress(gid) {
  try {
    const v = JSON.parse(localStorage.getItem(PROGRESS_PREFIX + gid) || 'null');
    return v && Number.isFinite(v.page) ? v : null;
  } catch (_) { return null; }
}

export function saveProgress(gid, info) {
  try {
    const prev = getProgress(gid) || {};
    const data = { ...prev, ...info, gid: Number(gid), ts: Date.now() };
    localStorage.setItem(PROGRESS_PREFIX + gid, JSON.stringify(data));
    // 更新最近列表
    const recent = getRecent().filter((r) => Number(r.gid) !== Number(gid));
    recent.unshift({
      gid: data.gid, token: data.token, title: data.title || '',
      thumb: data.thumb || '', page: data.page, pages: data.pages || 0, ts: data.ts,
    });
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, 12)));
  } catch (_) { /* ignore */ }
}

export function getRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && x.gid && x.token) : [];
  } catch (_) { return []; }
}

export function clearRecent() {
  try { localStorage.setItem(RECENT_KEY, '[]'); } catch (_) { /* ignore */ }
}
