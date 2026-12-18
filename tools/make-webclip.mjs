#!/usr/bin/env node
/**
 * 生成 iOS「添加到主屏幕」用的 WebClip 描述文件（.mobileconfig）
 *
 * 用法：
 *   node tools/make-webclip.mjs                 # 自动取本机局域网 IP 与默认端口 8788
 *   node tools/make-webclip.mjs --host 192.168.1.23 --port 8788 --label EhViewer
 *   node tools/make-webclip.mjs --url https://eh.example.com --token 你的口令   # 云上 HTTPS 实例
 *   node tools/make-webclip.mjs --out ~/ehviewer-webclip.mobileconfig
 *
 * 说明：WebClip 只是把某个 URL 变成主屏幕上的全屏图标（等价于 Safari 分享→添加到主屏幕），
 *      本身不包含任何可执行代码。iPhone 打开 .mobileconfig 后按提示到「设置」里安装即可。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { out[key] = next; i++; } else out[key] = true;
    }
  }
  return out;
}

function lanAddresses() {
  const list = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const info of ifs[name] || []) {
      if (info.family === 'IPv4' && !info.internal) list.push(info.address);
    }
  }
  return list;
}

const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function uuidFrom(seed) {
  const h = crypto.createHash('sha1').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function buildProfile({ label, url, uuid }) {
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
      <string>${xmlEscape(url)}</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>EhViewer Web 主屏幕快捷方式（由本机脚本生成）</string>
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

const args = parseArgs(process.argv.slice(2));
const port = Number(args.port || 8788);
let host = args.host;
if (!host || host === true) {
  const ips = lanAddresses();
  host = ips[0] || '127.0.0.1';
}
const label = typeof args.label === 'string' ? args.label : 'EhViewer';
const urlArg = typeof args.url === 'string' ? args.url.trim().replace(/\/+$/, '') : '';
const token = typeof args.token === 'string' ? args.token.trim() : '';
const suffix = token ? '?token=' + encodeURIComponent(token) : '';
const url = urlArg ? `${urlArg}/${suffix}` : `http://${host}:${port}/${suffix}`;
const outFile = path.resolve(process.cwd(), typeof args.out === 'string' ? args.out : path.join(ROOT, 'ehviewer-webclip.mobileconfig'));
const uuid = uuidFrom(`ehviewer-web-webclip-${host}-${port}`);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, buildProfile({ label, url, uuid }), 'utf8');
console.log('已生成 WebClip 描述文件：', outFile);
console.log('  Label :', label);
console.log('  URL   :', url);
console.log('');
console.log('安装方式：把这个 .mobileconfig 通过隔空投送 / 微信 / 邮件发到 iPhone，点开后到「设置」里安装；');
console.log('          或者直接在 Safari 打开 ' + url + ' ，点分享 →「添加到主屏幕」，效果相同。');
if (!urlArg && host === '127.0.0.1') console.log('提示：未找到局域网 IP，已回退到 127.0.0.1；可用 --host 指定电脑的局域网 IP。');
