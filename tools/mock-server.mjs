#!/usr/bin/env node
/**
 * Mock 服务器：用于本机预览 UI / 截图 / 自动化测试（不需要真实网络与 E-Hentai 账号）。
 * 复用 public/ 静态资源与 tools/fixtures/ 夹具，所有 /api/* 返回预置数据。
 * 用法：npm run mock  →  http://localhost:8899/?no-sw=1
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const FIX_DIR = path.join(__dirname, 'fixtures');
const PORT = Number(process.env.MOCK_PORT || 8899);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const fix = (name) => fs.readFileSync(path.join(FIX_DIR, name), 'utf8');
const state = { loggedIn: true };

/* ------------------------------ 动态生成的夹具 ------------------------------ */

function detailFor(gid, token) {
  return fix('detail.html')
    .replace('var gid = 1234567;', `var gid = ${gid};`)
    .replace('var token = "abcdef0123";', `var token = "${token}";`);
}

function detailP1(gid, token) {
  const s = detailFor(gid, token);
  const start = s.indexOf('<div class="gt200">');
  const end = s.indexOf('<table class="ptt">');
  const block = `<div class="gt200">
  <div class="gdtm" style="height:210px; width:150px"><a href="https://e-hentai.org/s/2233445566/${gid}-4"><div title="Page 4: 1280 x 1800 (jpg)" style="width:150px;height:210px;background:transparent url(https://ehgt.org/m/aa/bb/sprite_250.jpg) -150px -210px no-repeat"></div></a></div>
  <div class="gdtm" style="height:210px; width:150px"><a href="https://e-hentai.org/s/3344556677/${gid}-5"><div title="Page 5: 1280 x 1800 (jpg)" style="width:150px;height:210px;background:transparent url(https://ehgt.org/m/aa/bb/sprite2_250.jpg) -0px -0px no-repeat"></div></a></div>
  <div class="gdtm" style="height:210px; width:150px"><a href="https://e-hentai.org/s/4455667788/${gid}-6"><div title="Page 6: 1280 x 1800 (jpg)" style="width:150px;height:210px;background:transparent url(https://ehgt.org/m/aa/bb/sprite2_250.jpg) -150px -0px no-repeat"></div></a></div>
</div>
`;
  return s.slice(0, start) + block + s.slice(end);
}

function detailAllComments(gid, token) {
  const s = detailFor(gid, token);
  return s.replace('<div id="chd"><a href="#">click to show all</a></div>', `
  <a id="c3" name="c3"></a>
  <div class="c1">
    <div class="c3">Posted on 05 January 2020, 12:00</div>
    <div class="c4">late</div>
    <div class="c6">Third comment loaded via hc=1.</div>
  </div>`);
}

function pageHtml(n) {
  return `<!DOCTYPE html><html><head><title>View Page ${n}</title></head><body>
<div id="i3"><img id="img" src="https://ehgt.org/fullimg/mock/${n}.jpg" style="height:1800px; width:1280px"></div>
<div id="i6"><a href="#" onclick="return nl('hathkey${n}')">Click here if the image doesn't load</a></div>
<script type="text/javascript">var showkey="a1b2c3d4e${n}";</script>
</body></html>`;
}

/* ------------------------------ SVG 占位图 ------------------------------ */

function thumbSvg(seed) {
  const h = crypto.createHash('md5').update(seed).digest('hex');
  const c1 = `#${h.slice(0, 6)}`, c2 = `#${h.slice(6, 12)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480" viewBox="0 0 360 480">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <rect width="360" height="480" fill="url(#g)"/>
  <rect width="360" height="480" fill="rgba(0,0,0,.22)"/>
  <g fill="none" stroke="rgba(255,255,255,.86)" stroke-width="9" stroke-linejoin="round" stroke-linecap="round">
    <path d="M92 188 Q150 168 180 184 Q210 168 268 188 L268 328 Q210 310 180 324 Q150 310 92 328 Z"/>
    <path d="M180 184 L180 324"/>
  </g>
  <text x="180" y="422" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="700" fill="rgba(255,255,255,.92)" letter-spacing="2">MOCK COVER</text>
</svg>`;
}

function spriteSvg(base) {
  const palette = ['#3f6f8f', '#8f5a6e', '#5f8f6a', '#8f7a4f', '#6a5f9f', '#4f8f8a', '#9f5f5f', '#5f7f9f'];
  const cells = [
    [0, 0, 150, 210], [150, 0, 150, 210], [0, 210, 150, 210], [150, 210, 150, 210],
  ];
  let parts = '';
  cells.forEach((c, i) => {
    const n = base + i;
    const col = palette[(n - 1) % palette.length];
    parts += `<g><rect x="${c[0] + 3}" y="${c[1] + 3}" width="${c[2] - 6}" height="${c[3] - 6}" rx="10" fill="${col}"/>
      <rect x="${c[0] + 3}" y="${c[1] + 3}" width="${c[2] - 6}" height="${c[3] - 6}" rx="10" fill="rgba(0,0,0,.18)"/>
      <text x="${c[0] + 75}" y="${c[1] + 128}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="74" font-weight="800" fill="rgba(255,255,255,.9)">${n}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420" viewBox="0 0 300 420"><rect width="300" height="420" fill="#1b222d"/>${parts}</svg>`;
}

function pageSvg(n) {
  const hues = [200, 330, 150, 28, 262, 188];
  const hue = hues[(n - 1) % hues.length];
  const panel = (x, y, w, h, rot, txt) => `<g transform="rotate(${rot} ${x + w / 2} ${y + h / 2})">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="26" fill="rgba(255,255,255,.09)" stroke="rgba(255,255,255,.28)" stroke-width="6"/>
    <text x="${x + w / 2}" y="${y + h / 2 + 22}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="700" fill="rgba(255,255,255,.5)">${txt}</text>
  </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="1800" viewBox="0 0 1280 1800">
  <rect width="1280" height="1800" fill="hsl(${hue} 30% 16%)"/>
  <rect x="70" y="70" width="1140" height="1660" rx="40" fill="hsl(${hue} 28% 22%)"/>
  ${panel(130, 140, 480, 560, -2, 'PANEL A')}
  ${panel(670, 140, 480, 560, 2, 'PANEL B')}
  ${panel(130, 780, 1020, 520, 0, 'PANEL C')}
  <text x="640" y="1460" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="240" font-weight="800" fill="rgba(255,255,255,.94)">${n}</text>
  <text x="640" y="1580" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="42" font-weight="600" fill="rgba(255,255,255,.7)" letter-spacing="4">PAGE ${n} · MOCK</text>
</svg>`;
}

/* ------------------------------ 响应助手 ------------------------------ */

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function sendHtml(res, html) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}
function sendSvg(res, svg) {
  res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
  res.end(svg);
}

/* ------------------------------ API ------------------------------ */

function handleProxy(res, url) {
  const target = url.searchParams.get('url') || '';
  let t;
  try { t = new URL(target); } catch (_) { return sendJson(res, 403, { error: 'BAD_URL', message: 'mock: 非法地址' }); }
  const p = t.pathname;
  const q = t.searchParams;

  if (p === '/') {
    const isSearch = q.has('f_search') || q.has('f_cats') || q.has('advsearch') || q.has('seek');
    if (isSearch) {
      const kw = q.get('f_search') || '';
      const page = Number(q.get('page') || '0');
      if (/zzzz/i.test(kw)) return sendHtml(res, fix('list_empty.html'));
      return sendHtml(res, fix(page === 0 ? 'list_home.html' : 'list_home_page2.html'));
    }
    const page = Number(q.get('page') || '0');
    return sendHtml(res, page === 0 ? fix('list_home.html') : fix('list_home_page2.html'));
  }
  if (p.startsWith('/tag/')) {
    const seg = p.split('/').filter(Boolean);
    const tag = seg[1] || '';
    const idx = seg.length > 2 ? Number(seg[2]) || 0 : 0;
    if (/zzzz/i.test(tag)) return sendHtml(res, fix('list_empty.html'));
    return sendHtml(res, fix(idx === 0 ? 'list_home.html' : 'list_home_page2.html'));
  }
  if (p === '/popular') return sendHtml(res, fix('popular.html'));
  if (p === '/favorites.php') {
    if (!state.loggedIn) return sendHtml(res, fix('favorites_needlogin.html'));
    return sendHtml(res, fix('favorites.html'));
  }
  let m = p.match(/^\/g\/(\d+)\/([0-9a-f]{10})\/?$/i);
  if (m) {
    const gid = Number(m[1]);
    const token = m[2].toLowerCase();
    if (q.get('hc') === '1') return sendHtml(res, detailAllComments(gid, token));
    if (q.get('p') && q.get('p') !== '0') return sendHtml(res, detailP1(gid, token));
    return sendHtml(res, detailFor(gid, token));
  }
  m = p.match(/^\/s\/[0-9a-f]{10}\/\d+-(\d+)$/);
  if (m) return sendHtml(res, pageHtml(Number(m[1])));
  return sendJson(res, 404, { error: 'MOCK_404', message: `mock 未覆盖的路由：${p}` });
}

function handleImg(res, url) {
  const target = (url.searchParams.get('url') || '').toLowerCase();
  if (target.includes('sprite2')) return sendSvg(res, spriteSvg(5));
  if (target.includes('sprite')) return sendSvg(res, spriteSvg(1));
  if (target.includes('fullimg')) {
    const m = target.match(/(\d+)\.jpg/);
    return sendSvg(res, pageSvg(Number(m ? m[1] : 1)));
  }
  return sendSvg(res, thumbSvg(target));
}

/* ------------------------------ 静态文件 ------------------------------ */

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) { res.writeHead(403); res.end('forbidden'); return; }
  try {
    const st = await fsp.stat(filePath);
    if (st.isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    const noCache = ['.html', '.js', '.css', '.webmanifest'].includes(ext);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600' });
    fs.createReadStream(filePath).pipe(res);
  } catch (_) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const p = url.pathname;
    if (p === '/api/proxy') return handleProxy(res, url);
    if (p === '/api/img') return handleImg(res, url);
    if (p === '/api/status') return sendJson(res, 200, { loggedIn: state.loggedIn, hasIgneous: state.loggedIn, memberId: state.loggedIn ? '1234567' : null, cookieCount: state.loggedIn ? 3 : 0, proxy: { source: 'none', url: '' }, mock: true });
    if (p === '/api/login') {
      state.loggedIn = true;
      return sendJson(res, 200, { ok: true, name: 'MockUser', hasIgneous: true, loggedIn: true });
    }
    if (p === '/api/logout') { state.loggedIn = false; return sendJson(res, 200, { ok: true }); }
    if (p === '/api/cookies') return sendJson(res, 200, { ok: true, count: 3 });
    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'NOT_FOUND' });
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    return serveStatic(req, res, p);
  } catch (e) {
    if (!res.headersSent) sendJson(res, 500, { error: 'INTERNAL', message: String(e) });
    else res.end();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`EhViewer Web mock 已启动：http://127.0.0.1:${PORT}/?no-sw=1`);
});
