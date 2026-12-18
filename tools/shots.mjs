/**
 * UI 截图 / 冒烟测试：用本机 Chrome 打开 mock 站点，走一遍 首页 → 详情 → 预览翻组 → 阅读器 → 搜索 → 收藏 → 设置
 * 用法：先启动 mock（node tools/mock-server.mjs），再 node tools/shots.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(path.dirname(__dirname), 'shots');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:8899';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

const shot = async (name) => {
  await sleep(350);
  await page.screenshot({ path: path.join(OUT, name + '.png') });
  console.log('shot', name);
};
const ready = async () => page.waitForSelector('.reader[data-state="ready"]', { timeout: 8000 });

await page.goto(BASE + '/?no-sw=1#/home', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.g-card:not(.skeleton)', { timeout: 8000 });
await sleep(700);
await shot('01-home');

// 加载更多
await page.evaluate(() => { const v = document.getElementById('view'); v.scrollTop = v.scrollHeight; });
await page.waitForFunction(() => document.querySelectorAll('.g-card:not(.skeleton)').length >= 5, { timeout: 8000 });
await sleep(500);
await shot('02-home-more');
const homeCount = await page.evaluate(() => document.querySelectorAll('.g-card').length);
console.log('home cards =', homeCount);

// 打开第一个画廊
await page.evaluate(() => document.getElementById('view').scrollTo(0, 0));
await page.click('.g-card');
await page.waitForSelector('.gd-hero', { timeout: 8000 });
await sleep(700);
await shot('03-gallery');
await page.evaluate(() => { document.getElementById('view').scrollTop = 330; });
await sleep(500);
await shot('04-gallery-previews');
console.log('pager label before =', await page.$eval('.pv-pg-label', (e) => e.textContent));
await page.click('.pv-pg-btn:last-child');
await page.waitForFunction(() => (document.querySelector('.pv-pg-label')?.textContent || '').startsWith('2 /'), { timeout: 6000 });
await sleep(600);
await shot('05-gallery-group2');
console.log('pager label after =', await page.$eval('.pv-pg-label', (e) => e.textContent));
await page.evaluate(() => { const v = document.getElementById('view'); v.scrollTop = v.scrollHeight; });
await sleep(400);
await shot('06-gallery-bottom');

// 展开评论
const cmtBtn = await page.$('.cmt-actions .btn');
if (cmtBtn) { await cmtBtn.click(); await sleep(400); }
await shot('07-gallery-comments-open');

// 阅读器
await page.evaluate(() => { document.getElementById('view').scrollTop = 0; });
await page.click('.btn-read');
await ready();
await sleep(500);
await shot('08-reader-page1');
console.log('reader indicator =', await page.$eval('.r-indicator', (e) => e.textContent));
await page.keyboard.press('ArrowRight');
await page.waitForFunction(() => (document.querySelector('.r-indicator')?.textContent || '').startsWith('2 /'), { timeout: 8000 });
await ready();
await sleep(600);
await shot('09-reader-page2');
console.log('reader indicator =', await page.$eval('.r-indicator', (e) => e.textContent));
// 跳到第 5 页触发 ?p=1 预览分组取 pToken
await page.evaluate(() => {
  const s = document.querySelector('.r-slider');
  s.value = '5'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForFunction(() => (document.querySelector('.r-indicator')?.textContent || '').startsWith('6 /'), { timeout: 10000 });
await ready();
await sleep(700);
await shot('10-reader-page6');
console.log('reader indicator =', await page.$eval('.r-indicator', (e) => e.textContent));

// 返回详情：先点中间唤出工具栏（会自动隐藏），再点返回
await page.evaluate(() => { if (document.querySelector('.reader.chrome-hidden')) document.querySelector('.reader-stage').click(); });
await sleep(450);
await page.evaluate(() => document.querySelector('.r-btn').click());
await page.waitForSelector('.gd-hero', { timeout: 8000 });
await sleep(500);
console.log('gallery actions after back =', await page.$$eval('.gd-actions .btn, .gd-actions .ext-link', (els) => els.map((e) => e.textContent.trim()).join(' | ')));
// 返回首页（验证列表快照恢复 + 继续阅读条）
await page.click('#btn-back');
await page.waitForSelector('.home-banner', { timeout: 6000 });
await sleep(600);
await shot('10b-home-recent');
console.log('recent items =', await page.$$eval('.recent-item', (els) => els.length));

// 搜索
await page.click('[data-tab="search"]');
await page.waitForSelector('.search-bar', { timeout: 6000 });
await sleep(400);
await shot('11-search-idle');
await page.type('.search-input', 'blue archive');
await page.keyboard.press('Enter');
await page.waitForSelector('.g-card:not(.skeleton)', { timeout: 8000 });
await sleep(700);
await shot('12-search-results');
console.log('search info =', await page.$eval('.list-info', (e) => e.textContent.trim()));

// 收藏
await page.click('[data-tab="favorites"]');
await page.waitForSelector('.fav-chip', { timeout: 8000 });
await page.waitForSelector('.g-card:not(.skeleton)', { timeout: 8000 });
await sleep(600);
await shot('13-favorites');

// 设置
await page.click('[data-tab="settings"]');
await page.waitForSelector('.set-card', { timeout: 6000 });
await sleep(500);
await shot('14-settings');
await page.evaluate(() => { document.getElementById('view').scrollTop = 520; });
await sleep(400);
await shot('15-settings-mid');
await page.evaluate(() => { const v = document.getElementById('view'); v.scrollTop = v.scrollHeight; });
await sleep(400);
await shot('16-settings-bottom');

// 浅色主题
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('ehviewer-web.settings.v1') || '{}');
  s.theme = 'light'; localStorage.setItem('ehviewer-web.settings.v1', JSON.stringify(s));
  location.hash = '#/home'; location.reload();
});
await page.waitForSelector('.g-card:not(.skeleton)', { timeout: 8000 });
await sleep(800);
await shot('17-home-light');
await page.click('.g-card');
await page.waitForSelector('.gd-hero', { timeout: 8000 });
await sleep(700);
await shot('18-gallery-light');

console.log('\nERRORS(' + errors.length + '):');
for (const e of errors) console.log(' -', e);

await browser.close();
process.exit(errors.length ? 2 : 0);
