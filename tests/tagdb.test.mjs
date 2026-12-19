import test from 'node:test';
import assert from 'node:assert/strict';

import { loadTagDB, tagZh, groupZh, translateQuery, suggestZh, tagQuery, parseSingleTag } from '../public/js/tagdb.js';
import { buildListUrl } from '../public/js/parsers.js';

test('tagdb: 中文译文查询（标签与分组）', async () => {
  await loadTagDB();
  assert.equal(groupZh('female'), '女性');
  assert.equal(groupZh('language'), '语言');
  assert.equal(tagZh('female', 'big breasts'), '巨乳');
  assert.equal(tagZh('female', 'Big Breasts'), '巨乳'); // 大小写容错
  assert.equal(tagZh('language', 'chinese'), '汉语');
  assert.equal(tagZh('language', 'japanese'), '日语');
  assert.equal(tagZh('female', 'no such tag xyz'), '');
  assert.equal(tagZh('unknown_ns', 'big breasts'), '');
});

test('tagdb: 中文搜索自动转英文标签', async () => {
  await loadTagDB();
  const r = translateQuery('中文 巨乳');
  assert.equal(r.out, 'language:chinese female:"big breasts$"');
  assert.equal(r.changes.length, 2);
  assert.deepEqual(r.unresolved, []);

  const r2 = translateQuery('全彩');
  assert.equal(r2.out, 'other:"full color$"');

  const r3 = translateQuery('单女主 无码');
  assert.equal(r3.out, 'female:"sole female$" other:uncensored');

  const r4 = translateQuery('黑丝');
  assert.equal(r4.out, 'female:stockings');
});

test('tagdb: 英文查询保持原样，未识别中文保留并上报', async () => {
  await loadTagDB();
  const r = translateQuery('blue archive');
  assert.equal(r.out, 'blue archive');
  assert.equal(r.changes.length, 0);
  assert.deepEqual(r.unresolved, []);

  const r2 = translateQuery('巨乳 龘靐齉');
  assert.match(r2.out, /female:"big breasts\$/);
  assert.deepEqual(r2.unresolved, ['龘靐齉']);

  // 纯 ASCII 别名要求词边界，不能把英文单词拆坏
  const r3 = translateQuery('bluearchive');
  assert.equal(r3.out, 'bluearchive');
});

test('tagdb: 标签查询格式（多词加引号和 $，单词不加）', () => {
  assert.equal(tagQuery('female', 'big breasts'), 'female:"big breasts$"');
  assert.equal(tagQuery('female', 'glasses'), 'female:glasses');
  assert.equal(tagQuery('other', 'full color'), 'other:"full color$"');
  assert.equal(tagQuery('language', 'chinese'), 'language:chinese');
});

test('tagdb: 手写引号标签自动补 $ 精确结束符', async () => {
  await loadTagDB();
  const r = translateQuery('female:"big breasts"');
  assert.equal(r.out, 'female:"big breasts$"');
  const r2 = translateQuery('female:"big breasts$"');
  assert.equal(r2.out, 'female:"big breasts$"'); // 已有 $ 不重复加
  const r3 = translateQuery('"blue archive"');
  assert.equal(r3.out, '"blue archive"'); // 普通短语不加 $
});

test('tagdb: 中文联想候选', async () => {
  await loadTagDB();
  const list = suggestZh('巨乳', 5);
  assert.ok(list.length >= 1);
  assert.equal(list[0].zh, '巨乳');
  assert.equal(list[0].query, 'female:"big breasts$"');
  assert.equal(list[0].display, 'female:"big breasts"');
  const alias = suggestZh('中文', 5);
  assert.ok(alias.some((x) => x.query === 'language:chinese'));
  assert.deepEqual(suggestZh('', 5), []);
});

test('tagdb: 单标签查询识别（走 /tag/ 标签页）', () => {
  assert.deepEqual(parseSingleTag('female:"oppai loli$"'), { ns: 'female', tag: 'oppai loli' });
  assert.deepEqual(parseSingleTag('language:chinese'), { ns: 'language', tag: 'chinese' });
  assert.deepEqual(parseSingleTag('other:"full color"'), { ns: 'other', tag: 'full color' });
  assert.deepEqual(parseSingleTag('female:"big breasts$"'), { ns: 'female', tag: 'big breasts' });
  assert.equal(parseSingleTag('language:chinese female:"big breasts$"'), null);
  assert.equal(parseSingleTag('-yaoi'), null);
  assert.equal(parseSingleTag('-female:"big breasts$"'), null);
  assert.equal(parseSingleTag('blue archive'), null);
  assert.equal(parseSingleTag('http:"//example.com"'), null);
  assert.equal(parseSingleTag(''), null);
});

test('tagdb: /tag/ 标签页 URL 对齐原版 MODE_TAG（整段 ns:tag 经 URLEncoder：冒号→%3A、空格→+）', () => {
  assert.equal(buildListUrl({ mode: 'tag', site: 'e', page: 0, tagNs: 'female', tagName: 'big breasts' }),
    'https://e-hentai.org/tag/female%3Abig+breasts');
  assert.equal(buildListUrl({ mode: 'tag', site: 'e', page: 0, tagNs: 'female', tagName: 'lolicon' }),
    'https://e-hentai.org/tag/female%3Alolicon');
  assert.equal(buildListUrl({ mode: 'tag', site: 'e', page: 0, tagNs: 'language', tagName: 'chinese' }),
    'https://e-hentai.org/tag/language%3Achinese');
  assert.equal(buildListUrl({ mode: 'tag', site: 'e', page: 0, tagNs: 'other', tagName: 'variant set' }),
    'https://e-hentai.org/tag/other%3Avariant+set');
  assert.equal(buildListUrl({ mode: 'tag', site: 'e', page: 1, tagNs: 'female', tagName: 'big breasts' }),
    'https://e-hentai.org/tag/female%3Abig+breasts/1');
  assert.equal(buildListUrl({ mode: 'tag', site: 'ex', page: 0, tagNs: 'female', tagName: 'yuri' }),
    'https://exhentai.org/tag/female%3Ayuri');
  assert.equal(buildListUrl({ mode: 'tag', site: 'e', page: 0, tagNs: 'female', tagName: 'fate/stay night' }),
    'https://e-hentai.org/tag/female%3Afate%2Fstay+night');
  // 与原版 Java URLEncoder 对齐的边角字符
  assert.equal(buildListUrl({ mode: 'tag', site: 'e', page: 0, tagNs: 'other', tagName: "it's (test)~" }),
    'https://e-hentai.org/tag/other%3Ait%27s+%28test%29%7E');
});
