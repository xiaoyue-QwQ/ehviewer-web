/** 与本机代理服务（server/server.mjs）通信的薄封装 */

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

/**
 * 通过本机代理拉取 E-Hentai 页面 HTML。
 * @param {string} url 目标页面地址
 * @param {{referer?: string}} opts
 * @returns {Promise<string>}
 */
export async function fetchPage(url, opts = {}) {
  const q = new URLSearchParams({ url });
  if (opts.referer) q.set('referer', opts.referer);
  let res;
  try {
    res = await fetch(`/api/proxy?${q.toString()}`, { cache: 'no-store' });
  } catch (e) {
    const err = new Error(window.__EH_NATIVE__ ? '无法连接 App 内置网络层，请重启 App 再试' : '无法连接本机服务（请确认 node server/server.mjs 仍在运行）');
    err.code = 'LOCAL_OFFLINE';
    throw err;
  }
  if (!res.ok) {
    let message = `请求失败（HTTP ${res.status}）`;
    let hint = '';
    let code = '';
    try {
      const j = await res.json();
      if (j && j.message) message = j.message;
      else if (j && j.error) message = j.error;
      if (j && j.hint) hint = j.hint;
      if (j && j.code) code = j.code;
    } catch (_) { /* ignore */ }
    const err = new Error(message);
    err.status = res.status;
    err.hint = hint;
    err.code = code;
    throw err;
  }
  return res.text();
}

/** 把远程图片地址转成走本机代理的地址（补 Referer / Cookie） */
export function imgProxy(url, referer) {
  if (!url) return '';
  const q = new URLSearchParams({ url });
  if (referer) q.set('ref', referer);
  return `/api/img?${q.toString()}`;
}
