#!/usr/bin/env node
/**
 * EhViewer Web —— 本地代理 + 静态服务（零框架，Node >= 20）
 *
 * 职责：
 *   1. 托管 PWA 静态资源（public/）
 *   2. /api/proxy  代取 E-Hentai / ExHentai / 论坛页面（带 Cookie、Referer、UA，规避浏览器 CORS）
 *   3. /api/img    代取图床（ehgt.org / *.hath.network），补 Referer 与 Cookie
 *   4. /api/login  用账号密码登录论坛并攫取 ipb_member_id / ipb_pass_hash / igneous
 *   5. /webclip.mobileconfig  生成 iOS「添加到主屏幕」用的 WebClip 配置描述文件
 *
 * 上游代理（访问 E-Hentai 需要时）按以下顺序自动识别，无需改代码：
 *   ① 环境变量 EH_PROXY（如 http://127.0.0.1:7890）
 *   ② Windows 系统代理（注册表 Internet Settings 里的 ProxyServer，且本机端口在监听）
 *   ③ 自动探测常见本地代理端口：7890 / 7897 / 10809 / 10808 / 1080 / 2080 …
 *   直连超时后会立刻重新探测一次，所以“先开网页、后开代理软件 → 点重试”也能直接生效。
 *
 * 环境变量：
 *   PORT       监听端口（默认 8788）
 *   EH_PROXY       上游代理，例如 http://127.0.0.1:7890
 *   DATA_DIR       Cookie 存储目录（默认 ./data）
 *   EH_ACCESS_TOKEN  访问口令（云上部署务必设置；启用后首次用 /?token=口令 打开）
 *   EH_PUBLIC_URL    对外基地址，如 https://eh.example.com（云上用于生成 WebClip）
 *   EH_MOCK_DIR    仅调试：/api/proxy 命中 mock://<name> 时读取该目录下的夹具
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import undici from 'undici';

const { fetch: uFetch, ProxyAgent } = undici;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const COOKIE_FILE = path.join(DATA_DIR, 'cookies.json');
const PORT = Number(process.env.PORT || 8788);
const MOCK_DIR = process.env.EH_MOCK_DIR || '';
const ENV_PROXY = normaliseProxy(process.env.EH_PROXY || process.env.EH_UPSTREAM_PROXY || '');
// 云上部署：访问口令（强烈建议设置）与对外访问地址（用于生成 WebClip）
const ACCESS_TOKEN = (process.env.EH_ACCESS_TOKEN || '').trim();
const PUBLIC_URL = (process.env.EH_PUBLIC_URL || '').trim().replace(/\/+$/, '');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PAGE_HOSTS = new Set(['e-hentai.org', 'exhentai.org', 'lofi.e-hentai.org', 'forums.e-hentai.org']);
const IMAGE_HOSTS = new Set(['ehgt.org', 'e-hentai.org', 'exhentai.org']);
const COMMON_PROXY_PORTS = [7890, 7897, 7891, 7892, 10809, 10808, 10807, 1080, 1081, 2080, 2081, 8889, 33210, 20171, 20808];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

/* ------------------------------ 上游代理识别 ------------------------------ */

function normaliseProxy(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  if (/^socks/i.test(s)) return ''; // 仅支持 http(s) 代理；socks 端口请用混合端口（mixed-port）
  try {
    const u = new URL(s);
    if (!u.hostname) return '';
    return `${u.protocol}//${u.host}`;
  } catch (_) { return ''; }
}

function tcpProbe(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    let done = false;
    const finish = (ok) => { if (done) return; done = true; sock.destroy(); resolve(ok); };
    sock.setTimeout(320);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
  });
}

function readWindowsSystemProxy() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('');
    execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], { timeout: 1500, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve('');
      const out = String(stdout);
      const m = out.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
      if (!m) return resolve('');
      const val = m[1].trim();
      // 形式：127.0.0.1:7890 或 http=127.0.0.1:7890;https=127.0.0.1:7890 或 socks=...
      const part = val.match(/(?:https?|socks)=([^;]+)/i);
      resolve(part ? part[1].trim() : val.split(';')[0].trim());
    });
  });
}

let proxyCache = { url: ENV_PROXY, source: ENV_PROXY ? 'env' : 'none', checkedAt: ENV_PROXY ? Date.now() : 0 };
const agents = new Map();

function agentFor(proxyUrl) {
  if (!proxyUrl) return undefined;
  if (!agents.has(proxyUrl)) {
    try { agents.set(proxyUrl, new ProxyAgent(proxyUrl)); } catch (_) { return undefined; }
  }
  return agents.get(proxyUrl);
}

async function resolveProxy(force = false) {
  if (ENV_PROXY) return proxyCache;
  const now = Date.now();
  if (!force && now - proxyCache.checkedAt < 10000) return proxyCache;

  // ② 系统代理
  try {
    const sysUrl = normaliseProxy(await readWindowsSystemProxy());
    if (sysUrl) {
      const u = new URL(sysUrl);
      const local = /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(u.hostname);
      if (!local) {
        proxyCache = { url: sysUrl, source: 'system', checkedAt: now };
        return proxyCache;
      }
      const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
      if (await tcpProbe(port, u.hostname)) {
        proxyCache = { url: sysUrl, source: 'system', checkedAt: now };
        return proxyCache;
      }
    }
  } catch (_) { /* ignore */ }

  // ③ 常见本地代理端口
  const hits = await Promise.all(COMMON_PROXY_PORTS.map((p) => tcpProbe(p).then((ok) => (ok ? p : 0))));
  const port = hits.find((p) => p > 0);
  proxyCache = port
    ? { url: `http://127.0.0.1:${port}`, source: `auto:${port}`, checkedAt: now }
    : { url: '', source: 'none', checkedAt: now };
  return proxyCache;
}

async function proxyStatus() {
  const p = await resolveProxy(false);
  return { source: p.source, url: p.url };
}

/* ------------------------------ 访问口令 ------------------------------ */

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function tokenFromReq(req, url) {
  if (!ACCESS_TOKEN) return true;
  const qt = url.searchParams.get('token');
  if (qt && safeEqual(qt, ACCESS_TOKEN)) return true;
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)ehwt=([^;]+)/);
  return !!(m && safeEqual(decodeURIComponent(m[1]), ACCESS_TOKEN));
}

function unauthorized(res, wantsJson) {
  if (wantsJson) {
    return sendJson(res, 401, { error: 'UNAUTHORIZED', message: '需要访问口令（首次请用 页面地址?token=口令 打开一次）' });
  }
  res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>需要访问口令</title><body style="font-family:system-ui,-apple-system,'PingFang SC',sans-serif;background:#0f1115;color:#e9ecf3;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0"><div style="max-width:330px;padding:24px;text-align:center"><div style="font-size:22px;font-weight:800;margin-bottom:6px">EhViewer Web</div><h2 style="font-size:16px;margin:10px 0;color:#4db6a4">需要访问口令</h2><p style="color:#a7b0c2;font-size:14px;line-height:1.75;margin:0">这是一个私有实例。请在网址后加上 <code style="background:#1f2531;padding:2px 6px;border-radius:6px">?token=你的口令</code> 重新打开一次；验证后会记住一年，之后可直接打开或添加到主屏幕。</p></div></body></html>`);
}

/* ------------------------------ Cookie 罐 ------------------------------ */

let jar = {};

async function loadJar() {
  try {
    const raw = await fsp.readFile(COOKIE_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (data && typeof data === 'object') jar = data;
  } catch (_) { jar = {}; }
}

async function saveJar() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  await fsp.writeFile(COOKIE_FILE, JSON.stringify(jar, null, 2), 'utf8');
}

function cookieHeader() {
  return Object.entries(jar)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function applySetCookies(res) {
  let list = [];
  if (typeof res.headers.getSetCookie === 'function') list = res.headers.getSetCookie();
  else {
    const sc = res.headers.get('set-cookie');
    if (sc) list = [sc];
  }
  for (const line of list) {
    const first = String(line).split(';')[0];
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    if (!name) continue;
    if (value === '' || /deleted/i.test(line)) delete jar[name];
    else jar[name] = value;
  }
}

/* ------------------------------ 工具 ------------------------------ */

function isPageHost(host) {
  return PAGE_HOSTS.has(host);
}

function isImageHost(host) {
  return IMAGE_HOSTS.has(host) || host.endsWith('.ehgt.org') || host.endsWith('.hath.network');
}

function validateUpstream(raw, kind) {
  let u;
  try { u = new URL(raw); } catch (_) { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase();
  if (kind === 'img' ? !isImageHost(host) : !isPageHost(host)) return null;
  return u;
}

function safeReferer(raw, fallbackHost) {
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' && isPageHost(u.hostname.toLowerCase())) return u.href;
    } catch (_) { /* ignore */ }
  }
  return `https://${fallbackHost}/`;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (_) { return null; }
}

function errorText(e) {
  if (!e) return '未知错误';
  if (e.name === 'TimeoutError' || /aborted/i.test(String(e.message))) return '请求超时';
  const cause = e.cause && (e.cause.code || e.cause.message);
  return cause ? `${e.message} (${cause})` : e.message || String(e);
}

function errorCode(e) {
  if (!e) return '';
  return (e.cause && (e.cause.code || e.cause.name)) || e.code || e.name || '';
}

function isConnectFailure(e) {
  const code = String(errorCode(e));
  return /CONNECT_TIMEOUT|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|UND_ERR_CONNECT|UND_ERR_SOCKET|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|TimeoutError|AbortError/i.test(code)
    || /timeout|aborted/i.test(String(e && e.message));
}

function explainUpstreamError(e, host) {
  const code = String(errorCode(e));
  if (/CONNECT_TIMEOUT|ETIMEDOUT|TimeoutError|AbortError/i.test(code) || /timeout|aborted/i.test(String(e && e.message))) {
    return { code: 'CONNECT_TIMEOUT', message: `连接 ${host} 超时：当前网络无法直连该站点` };
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(code)) return { code: 'DNS', message: `无法解析域名 ${host}（DNS 异常或被污染）` };
  if (/ECONNREFUSED/i.test(code)) return { code: 'REFUSED', message: `连接 ${host} 被拒绝` };
  if (/ECONNRESET|UND_ERR_SOCKET/i.test(code)) return { code: 'RESET', message: `与 ${host} 的连接被重置` };
  if (/CERT|SSL|TLS|ERR_TLS/i.test(code)) return { code: 'TLS', message: `与 ${host} 的 HTTPS 握手失败` };
  return { code: code || 'FETCH', message: `无法连接 ${host}：${errorText(e)}` };
}

function upstreamHint(info, proxy) {
  if (info.code === 'CONNECT_TIMEOUT' || info.code === 'DNS') {
    if (!proxy || !proxy.url) {
      return '未检测到可用代理。请先在电脑上开启代理软件（如桌面上的“白云机场”/Clash 等，确认节点已连接）再点“重试”——服务会自动识别 7890 / 7897 / 10808 / 1080 等本地端口；也可用 EH_PROXY=http://127.0.0.1:端口 启动。';
    }
    return `已通过代理 ${proxy.url} 访问但仍失败：请检查代理节点是否可用，或在代理软件里换一个节点后重试。`;
  }
  if (info.code === 'TLS') {
    return proxy && proxy.url ? `代理 ${proxy.url} 可能不支持 HTTPS 隧道，请确认它是 HTTP 混合端口或换节点。` : '';
  }
  if (info.code === 'REFUSED' || info.code === 'RESET') {
    return proxy && proxy.url ? `代理 ${proxy.url} 可能未就绪或节点不可用，检查后重试。` : '';
  }
  return '';
}

/* ------------------------------ 上游请求 ------------------------------ */

async function doFetch(url, opts, agent) {
  const { method = 'GET', headers = {}, body, timeout = 25000, redirect = 'follow' } = opts;
  return uFetch(url, {
    method,
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      ...headers,
    },
    body,
    redirect,
    dispatcher: agent,
    signal: AbortSignal.timeout(timeout),
  });
}

/**
 * 带自动代理识别/重试的上游请求。失败时抛出的错误带 _proxy 字段供提示用。
 */
async function upstreamFetch(url, opts = {}) {
  const proxy = await resolveProxy(false);
  try {
    return await doFetch(url, opts, agentFor(proxy.url));
  } catch (e) {
    if (!ENV_PROXY && isConnectFailure(e)) {
      // 用户可能刚打开代理软件：强制重新探测一次，若换了出口则重试
      const again = await resolveProxy(true);
      if (again.url && again.url !== proxy.url) {
        try {
          return await doFetch(url, opts, agentFor(again.url));
        } catch (e2) {
          e2._proxy = again;
          throw e2;
        }
      }
      e._proxy = again;
      throw e;
    }
    e._proxy = proxy;
    throw e;
  }
}

/* ------------------------------ 各 API ------------------------------ */

async function handleProxy(req, res, url) {
  const target = url.searchParams.get('url') || '';
  const fallbackHost = /exhentai\.org/i.test(target) ? 'exhentai.org' : (/forums\./i.test(target) ? 'forums.e-hentai.org' : 'e-hentai.org');
  const referer = safeReferer(url.searchParams.get('referer') || url.searchParams.get('ref'), fallbackHost);

  // 仅调试：mock://name → fixtures/<name>.html
  if (MOCK_DIR && target.startsWith('mock://')) {
    const name = target.slice('mock://'.length).replace(/[^a-zA-Z0-9_-]/g, '');
    const file = path.join(MOCK_DIR, `${name}.html`);
    try {
      const html = await fsp.readFile(file, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Mock': name });
      res.end(html);
    } catch (_) {
      sendJson(res, 404, { error: 'MOCK_NOT_FOUND', message: `找不到夹具 ${name}.html` });
    }
    return;
  }

  const u = validateUpstream(target, 'page');
  if (!u) {
    sendJson(res, 403, { error: 'BAD_URL', message: '只允许代理 E-Hentai / ExHentai / 论坛的 https 页面地址' });
    return;
  }
  try {
    const upstream = await upstreamFetch(u.href, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Referer': referer,
        'Cookie': cookieHeader(),
      },
    });
    const text = await upstream.text();
    if (upstream.status >= 400) {
      sendJson(res, 502, {
        error: 'UPSTREAM_STATUS',
        code: 'HTTP_' + upstream.status,
        status: upstream.status,
        message: `站点返回 HTTP ${upstream.status}${upstream.status === 403 ? '（可能被站点防火墙拦截，换节点/网络或稍后再试）' : ''}`,
        hint: upstream.status === 403 ? '403 常见于代理出口 IP 被站点限制：换一个节点，或确认已登录 / Cookie 有效。' : '',
      });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Upstream-Status': String(upstream.status),
    });
    res.end(text);
  } catch (e) {
    const info = explainUpstreamError(e, u.hostname);
    const proxy = e._proxy || (await resolveProxy(false));
    sendJson(res, 502, {
      error: 'UPSTREAM_FETCH', code: info.code, message: info.message, hint: upstreamHint(info, proxy),
    });
  }
}

async function handleImg(req, res, url) {
  const target = url.searchParams.get('url') || '';
  const u = validateUpstream(target, 'img');
  if (!u) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('bad image url');
    return;
  }
  const referer = safeReferer(url.searchParams.get('ref'), 'e-hentai.org');
  try {
    const upstream = await upstreamFetch(u.href, {
      headers: {
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        'Referer': referer,
        'Cookie': cookieHeader(),
      },
      timeout: 30000,
    });
    if (!upstream.ok || !upstream.body) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`upstream ${upstream.status}`);
      return;
    }
    const headers = {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'private, max-age=86400',
    };
    const len = upstream.headers.get('content-length');
    if (len) headers['Content-Length'] = len;
    res.writeHead(200, headers);
    const reader = upstream.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.write(Buffer.from(value))) await new Promise((r) => res.once('drain', r));
      }
    } catch (_) { /* 客户端中断 */ }
    res.end();
  } catch (e) {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`upstream error: ${errorText(e)}`);
    } else {
      res.end();
    }
  }
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  if (!body || !body.username || !body.password) {
    sendJson(res, 400, { ok: false, error: '请输入账号和密码' });
    return;
  }
  const form = new URLSearchParams({
    UserName: String(body.username).trim(),
    PassWord: String(body.password),
    submit: 'Log me in',
    CookieDate: '1',
    temporary_https: 'off',
  });
  const loginUrl = 'https://forums.e-hentai.org/index.php?act=Login&CODE=01';
  const collected = {};
  let currentUrl = loginUrl;
  let method = 'POST';
  let requestBody = form.toString();
  let html = '';
  try {
    for (let hop = 0; hop < 6; hop++) {
      const upstream = await upstreamFetch(currentUrl, {
        method,
        redirect: 'manual',
        headers: {
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': 'https://forums.e-hentai.org/index.php?act=Login&CODE=00',
          'Origin': 'https://forums.e-hentai.org',
          'Cookie': [...Object.entries(collected).map(([k, v]) => `${k}=${v}`), cookieHeader()].filter(Boolean).join('; '),
        },
        body: requestBody,
        timeout: 25000,
      });
      // 收集这一跳的 Set-Cookie
      const list = typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
      for (const line of list) {
        const first = String(line).split(';')[0];
        const eq = first.indexOf('=');
        if (eq > 0) {
          const name = first.slice(0, eq).trim();
          const value = first.slice(eq + 1).trim();
          if (name) {
            if (value === '' || /deleted/i.test(line)) delete collected[name];
            else collected[name] = value;
          }
        }
      }
      const loc = upstream.headers.get('location');
      if (upstream.status >= 300 && upstream.status < 400 && loc) {
        currentUrl = new URL(loc, currentUrl).href;
        if (!isPageHost(new URL(currentUrl).hostname.toLowerCase())) throw new Error('登录跳转到了非预期站点');
        method = 'GET';
        requestBody = undefined;
        await upstream.body?.cancel?.();
        continue;
      }
      html = await upstream.text();
      break;
    }
  } catch (e) {
    const info = explainUpstreamError(e, 'forums.e-hentai.org');
    const proxy = e._proxy || (await resolveProxy(false));
    sendJson(res, 502, { ok: false, error: `登录请求失败：${info.message}`, hint: upstreamHint(info, proxy) });
    return;
  }

  const okMatch = html.match(/You are now logged in as:\s*(.+?)</);
  if (!okMatch) {
    let msg = '登录失败：账号或密码错误';
    const em = html.match(/The error returned was:<\/h4>\s*<p>(.+?)<\/p>/s) || html.match(/<span class="postcolor">(.+?)<\/span>/s);
    if (em) msg = '登录失败：' + em[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    else if (!html) msg = '登录失败：站点未返回内容';
    sendJson(res, 200, { ok: false, error: msg });
    return;
  }

  for (const [k, v] of Object.entries(collected)) jar[k] = v;
  // 取 exhentai 的 igneous
  try {
    const ex = await upstreamFetch('https://exhentai.org/', {
      headers: { 'Accept': 'text/html,application/xhtml+xml', 'Referer': 'https://e-hentai.org/', 'Cookie': cookieHeader() },
      timeout: 15000,
    });
    applySetCookies(ex);
    await ex.body?.cancel?.();
  } catch (_) { /* igneous 缺失时里站不可用，但表站正常 */ }

  await saveJar();
  sendJson(res, 200, {
    ok: true,
    name: okMatch[1].trim(),
    hasIgneous: !!jar.igneous,
    loggedIn: !!(jar.ipb_member_id && jar.ipb_pass_hash),
  });
}

async function handleImportCookies(req, res) {
  const body = await readJson(req);
  const raw = body && typeof body.cookie === 'string' ? body.cookie : '';
  const pairs = raw.split(/;|\r?\n/).map((s) => s.trim()).filter(Boolean);
  let count = 0;
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name) continue;
    if (value) jar[name] = value;
    count++;
  }
  if (!count) {
    sendJson(res, 400, { ok: false, error: '没有识别到合法的 Cookie（形如 name=value; ...）' });
    return;
  }
  await saveJar();
  sendJson(res, 200, { ok: true, count, status: statusPayload() });
}

function statusPayload() {
  return {
    loggedIn: !!(jar.ipb_member_id && jar.ipb_pass_hash),
    hasIgneous: !!jar.igneous,
    memberId: jar.ipb_member_id || null,
    cookieCount: Object.keys(jar).length,
  };
}

/* ------------------------------ WebClip 描述文件 ------------------------------ */

function lanAddresses() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const info of ifs[name] || []) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  return out;
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildWebclipProfile(label, targetUrl, uuid) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>
      <key>Icon</key>
      <data></data>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>${xmlEscape(label)}</string>
      <key>PayloadDescription</key>
      <string>将 EhViewer Web 添加到主屏幕</string>
      <key>PayloadDisplayName</key>
      <string>${xmlEscape(label)} WebClip</string>
      <key>PayloadIdentifier</key>
      <string>local.ehviewer.web.webclip.${uuid}</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>${uuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>URL</key>
      <string>${xmlEscape(targetUrl)}</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>EhViewer Web 主屏幕快捷方式（由本机服务生成）</string>
  <key>PayloadDisplayName</key>
  <string>EhViewer Web</string>
  <key>PayloadIdentifier</key>
  <string>local.ehviewer.web.profile.${uuid}</string>
  <key>PayloadOrganization</key>
  <string>EhViewer Web</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${uuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}

function webclipUuid() {
  const h = crypto.createHash('sha1').update(`ehviewer-web-webclip-${PORT}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function handleWebclip(req, res, url) {
  const host = url.searchParams.get('host');
  const ips = lanAddresses();
  const targetHost = host || ips[0] || '127.0.0.1';
  const base = PUBLIC_URL || `http://${targetHost}:${PORT}`;
  // 启用口令时把口令带进 WebClip 的 URL：独立主屏应用首次打开即种下 Cookie
  const targetUrl = `${base}/${ACCESS_TOKEN ? '?token=' + encodeURIComponent(ACCESS_TOKEN) : ''}`;
  const label = url.searchParams.get('label') || 'EhViewer';
  const xml = buildWebclipProfile(label, targetUrl, webclipUuid());
  res.writeHead(200, {
    'Content-Type': 'application/x-apple-aspen-config; charset=utf-8',
    'Content-Disposition': 'attachment; filename="ehviewer-webclip.mobileconfig"',
    'Cache-Control': 'no-store',
  });
  res.end(xml);
}

/* ------------------------------ 静态文件 ------------------------------ */

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('forbidden');
    return;
  }
  try {
    const st = await fsp.stat(filePath);
    if (st.isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const noCache = ext === '.html' || ext === '.js' || ext === '.css' || ext === '.webmanifest';
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': noCache ? 'no-cache' : 'public, max-age=86400',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).pipe(res);
  } catch (_) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
}

/* ------------------------------ 路由 ------------------------------ */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    // 容器健康检查（不需要口令、不泄露任何信息）
    if (pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('{"ok":true}');
    }
    // 访问口令：URL 带 ?token= 的页面请求 → 种 Cookie 后 302 去掉 token；其余请求校验 Cookie/参数
    if (ACCESS_TOKEN) {
      const qt = url.searchParams.get('token');
      if (qt && safeEqual(qt, ACCESS_TOKEN) && !pathname.startsWith('/api/')) {
        const target = new URL(url.href);
        target.searchParams.delete('token');
        const loc = target.pathname + (target.search || '');
        res.writeHead(302, {
          'Set-Cookie': `ehwt=${encodeURIComponent(ACCESS_TOKEN)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`,
          'Location': loc,
          'Cache-Control': 'no-store',
        });
        return res.end();
      }
      if (!tokenFromReq(req, url)) {
        return unauthorized(res, pathname.startsWith('/api/'));
      }
    }
    if (pathname === '/api/proxy') {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'METHOD' });
      return await handleProxy(req, res, url);
    }
    if (pathname === '/api/img') {
      if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
      return await handleImg(req, res, url);
    }
    if (pathname === '/api/login') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'METHOD' });
      return await handleLogin(req, res);
    }
    if (pathname === '/api/logout') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'METHOD' });
      jar = {};
      await saveJar();
      return sendJson(res, 200, { ok: true, status: statusPayload() });
    }
    if (pathname === '/api/cookies') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'METHOD' });
      return await handleImportCookies(req, res);
    }
    if (pathname === '/api/status') {
      return sendJson(res, 200, { ...statusPayload(), proxy: await proxyStatus(), mock: !!MOCK_DIR });
    }
    if (pathname === '/webclip.mobileconfig' || pathname === '/ehviewer.mobileconfig') {
      return handleWebclip(req, res, url);
    }
    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'NOT_FOUND' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405); res.end(); return;
    }
    return await serveStatic(req, res, pathname);
  } catch (e) {
    if (!res.headersSent) sendJson(res, 500, { error: 'INTERNAL', message: errorText(e) });
    else res.end();
  }
});

await loadJar();
const bootProxy = await resolveProxy(true);

server.listen(PORT, '0.0.0.0', () => {
  const ips = lanAddresses();
  const proxyDesc = !bootProxy.url ? '未检测到（直连）'
    : bootProxy.source === 'env' ? `环境变量 EH_PROXY → ${bootProxy.url}`
      : bootProxy.source === 'system' ? `系统代理 → ${bootProxy.url}`
        : `自动识别 → ${bootProxy.url}`;
  console.log('');
  console.log('  EhViewer Web 已启动');
  console.log(`  本机:     http://localhost:${PORT}/`);
  for (const ip of ips) console.log(`  局域网:   http://${ip}:${PORT}/  （iPhone 同一 Wi-Fi 下访问，Safari 分享→添加到主屏幕）`);
  if (ips[0]) console.log(`  WebClip:  http://${ips[0]}:${PORT}/webclip.mobileconfig`);
  if (PUBLIC_URL) console.log(`  对外地址: ${PUBLIC_URL}/`);
  if (ACCESS_TOKEN) console.log('  访问口令: 已启用（首次请用 地址/?token=口令 打开；WebClip 会自动带上）');
  console.log(`  上游代理: ${proxyDesc}${MOCK_DIR ? '   调试夹具: ' + MOCK_DIR : ''}`);
  console.log('  提示: 需要代理才能访问 E-Hentai 时，先开代理软件再刷新/重试即可（会自动识别本地端口）。');
  console.log('');
});
