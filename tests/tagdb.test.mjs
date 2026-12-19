import test from 'node:test';
import assert from 'node:assert/strict';

import { loadTagDB, tagZh, groupZh, translateQuery, suggestZh } from '../public/js/tagdb.js';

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
  assert.match(r.out, /language:chinese/);
  assert.match(r.out, /female:"big breasts"/);
  assert.equal(r.changes.length, 2);
  assert.deepEqual(r.unresolved, []);

  const r2 = translateQuery('全彩');
  assert.equal(r2.out, 'other:"full color"');

  const r3 = translateQuery('单女主 无码');
  assert.match(r3.out, /female:"sole female"/);
  assert.match(r3.out, /other:uncensored/);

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
  assert.match(r2.out, /female:"big breasts"/);
  assert.deepEqual(r2.unresolved, ['龘靐齉']);

  // 纯 ASCII 别名要求词边界，不能把英文单词拆坏
  const r3 = translateQuery('bluearchive');
  assert.equal(r3.out, 'bluearchive');
});

test('tagdb: 中文联想候选', async () => {
  await loadTagDB();
  const list = suggestZh('巨乳', 5);
  assert.ok(list.length >= 1);
  assert.equal(list[0].zh, '巨乳');
  assert.match(list[0].query, /female:"big breasts"/);
  const alias = suggestZh('中文', 5);
  assert.ok(alias.some((x) => x.query === 'language:chinese'));
  assert.deepEqual(suggestZh('', 5), []);
});
