/** 网络诊断记录：最近 /api/proxy 请求的结果摘要（错误页、搜索无结果、设置页共用） */

import { el } from './util.js';

const KEY = 'ehviewer-web.diag.v1';
const MAX = 20;
let mem = null;

function load() {
  if (mem) return mem;
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '[]');
    mem = Array.isArray(a) ? a : [];
  } catch (_) { mem = []; }
  return mem;
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(load().slice(0, MAX))); } catch (_) { /* ignore */ }
}

/** 记录一条诊断（新记录在前） */
export function recordDiag(d) {
  const a = load();
  a.unshift(d);
  if (a.length > MAX) a.length = MAX;
  mem = a;
  save();
  try { window.__EH_LAST_DIAG__ = d; } catch (_) { /* ignore */ }
}

export function getDiags() {
  return load().slice();
}

export function getLastDiag() {
  return load()[0] || null;
}

export function clearDiags() {
  mem = [];
  try { localStorage.removeItem(KEY); } catch (_) { /* ignore */ }
}

export function fmtTime(t) {
  const d = new Date(t || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function shortUrl(u, max = 68) {
  u = String(u || '');
  return u.length > max ? u.slice(0, max - 1) + '…' : u;
}

/**
 * 可折叠的诊断框。
 * @param {object} diag recordDiag 的记录
 * @param {{open?: boolean, summary?: string}} [opts]
 */
export function diagBox(diag, opts = {}) {
  if (!diag) return null;
  const rows = [
    ['时间', fmtTime(diag.t)],
    ['请求', diag.url],
    ['状态', `${diag.status || 0} · ${diag.bytes || 0} B${diag.ms != null ? ' · ' + diag.ms + ' ms' : ''}`],
    ['最终', diag.final || '（与请求相同 / 未返回）'],
    ['跳转', diag.hops || '无'],
    ['Cookie', diag.sentCookie || '（未发送）'],
    ['类型', diag.ct || '—'],
    ['标题', diag.title || '—'],
    ['开头', diag.head || '—'],
  ];
  const summary = opts.summary || `诊断信息（${fmtTime(diag.t)} · HTTP ${diag.status || 0} · ${diag.bytes || 0} B）`;
  const props = { class: 'diag', attrs: { open: opts.open ? true : null } };
  return el('details', props,
    el('summary', { text: summary }),
    el('div', { class: 'diag-rows' },
      ...rows.map(([k, v]) => el('div', { class: 'diag-row' },
        el('b', { text: k }),
        el('span', { text: String(v == null || v === '' ? '—' : v) }),
      )),
    ),
  );
}

/** 设置页用的单条紧凑行：标题带时间/状态/大小，点开看详情 */
export function diagItem(diag) {
  const label = `${fmtTime(diag.t)} · HTTP ${diag.status || 0} · ${diag.bytes || 0} B · ${shortUrl(diag.final || diag.url, 46)}`;
  return diagBox(diag, { open: false, summary: label });
}
