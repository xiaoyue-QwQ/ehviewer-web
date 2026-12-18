/** 与本机代理服务（server/server.mjs）或 App 原生网络层通信的薄封装 */

import { recordDiag } from './diag.js';

export async function getStatus() {
  const res = await fetch('/api/status', { cache: 'no-store' });
  if (!res.ok) throw new Error('状态查询失败');
  return res.json();
}

export async function login(username, password) {
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return res.json();
}

export async function logout() {
  const res = await fetch('/api/logout', { method: 'POST' });
  return res.json();
}

export async function importCookies(cookie) {
  const res = await fetch('/api/cookies', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cookie }),
  });
  return res.json();
}

function headerOf(res, name) {
  try { return res.headers.get(name) || ''; } catch (_) { return ''; }
}

function summarizeHtml(text) {
  const title = (((text.match(/<title>([^<]*)<\/title>/i) || [])[1]) || '').trim().replace(/\s+/g, ' ').slice(0, 90);
  const visible = String(text)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { title, head: visible.slice(0, 200) };
}

/**
 * 通过本机代理（或 App 原生网络层）拉取 E-Hentai 页面 HTML。
 * 每次请求都会记录一条诊断（状态 / 字节 / 最终地址 / 重定向 / 标题 / 开头文字），
 * 供错误页、搜索无结果页与设置 → 网络诊断展示。
 * @param {string} url 目标页面地址
 * @param {{referer?: string}} opts
 * @returns {Promise<string>}
 */
export async function fetchPage(url, opts = {}) {
  const q = new URLSearchParams({ url });
  if (opts.referer) q.set('referer', opts.referer);
  const t0 = Date.now();
  let res;
  let timer = null;
  try {
    res = await Promise.race([
      fetch(`/api/proxy?${q.toString()}`, { cache: 'no-store' }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const e = new Error('请求超时：25 秒内没有收到响应');
          e.code = 'TIMEOUT';
          reject(e);
        }, 25000);
      }),
    ]);
  } catch (e) {
    if (timer) clearTimeout(timer);
    if (e && e.code === 'TIMEOUT') {
      recordDiag({ t: Date.now(), kind: 'proxy', url, status: 0, bytes: 0, ms: Date.now() - t0, error: true, head: String(e.message) });
      e.hint = '手机系统网络可能没连上 VPN / 代理节点，检查后点「重试」。';
      throw e;
    }
    const err = new Error(window.__EH_NATIVE__
      ? '无法连接 App 内置网络层，请重启 App 再试'
      : '无法连接本机服务（请确认 node server/server.mjs 仍在运行）');
    err.code = 'LOCAL_OFFLINE';
    recordDiag({ t: Date.now(), kind: 'proxy', url, status: 0, bytes: 0, ms: Date.now() - t0, error: true, head: String(err.message) });
    throw err;
  }
  if (timer) clearTimeout(timer);

  const text = await res.text();
  const ms = Date.now() - t0;
  const { title, head } = summarizeHtml(text);
  const diag = {
    t: Date.now(), kind: 'proxy', url, status: res.status, bytes: text.length, ms,
    final: headerOf(res, 'x-eh-final'),
    hops: headerOf(res, 'x-eh-hops'),
    sentCookie: headerOf(res, 'x-eh-cookie'),
    ct: headerOf(res, 'x-eh-ct'),
    title, head,
  };

  if (!res.ok) {
    let message = `请求失败（HTTP ${res.status}）`;
    let hint = '';
    let code = '';
    try {
      const j = JSON.parse(text);
      if (j && j.message) message = j.message;
      else if (j && j.error) message = j.error;
      if (j && j.hint) hint = j.hint;
      if (j && j.code) code = j.code;
    } catch (_) { /* ignore */ }
    const err = new Error(message);
    err.status = res.status;
    err.hint = hint;
    err.code = code;
    diag.title = '';
    diag.head = message + (hint ? '｜' + hint : '');
    diag.error = true;
    err.diag = diag;
    recordDiag(diag);
    throw err;
  }

  recordDiag(diag);
  return text;
}

/** 把远程图片地址转成走本机代理的地址（补 Referer / Cookie） */
export function imgProxy(url, referer) {
  if (!url) return '';
  const q = new URLSearchParams({ url });
  if (referer) q.set('ref', referer);
  return `/api/img?${q.toString()}`;
}
