import test from 'node:test';
import assert from 'node:assert/strict';

import { loadTagDB, tagZh, groupZh, translateQuery, suggestZh, suggestEn, tagQuery, parseSingleTag, splitQueryTerms } from '../public/js/tagdb.js';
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

test('tagdb: +包含 / -排除 前缀搜索（空格分隔 token，中文与英文混用）', async () => {
  await loadTagDB();

  const r1 = translateQuery('+巨乳 +中文');
  assert.equal(r1.out, 'female:"big breasts$" language:chinese');
  assert.deepEqual(r1.unresolved, []);
  assert.equal(r1.changes.length, 2);
  assert.equal(r1.changes[0].from, '+巨乳');
  assert.equal(r1.changes[0].to, 'female:"big breasts$"');

  const r2 = translateQuery('+巨乳 -中文');
  assert.equal(r2.out, 'female:"big breasts$" -language:chinese');
  assert.equal(r2.changes.length, 2);
  assert.equal(r2.changes[1].from, '-中文');
  assert.equal(r2.changes[1].to, '-language:chinese');

  const r3 = translateQuery('-女同');
  assert.equal(r3.out, '-female:yuri');

  const r4 = translateQuery('+female:"big breasts" -yaoi');
  assert.equal(r4.out, 'female:"big breasts$" -yaoi');

  const r5 = translateQuery('-female:"big breasts$"');
  assert.equal(r5.out, '-female:"big breasts$"');

  const r6 = translateQuery('+"blue archive" -"foo bar"');
  assert.equal(r6.out, '"blue archive" -"foo bar"');

  // 不加 + 的普通词与带符号的词混用
  const r7 = translateQuery('巨乳 -中文');
  assert.equal(r7.out, 'female:"big breasts$" -language:chinese');

  // 单个 +标签：去掉 + 后仍识别为单标签（走 /tag/ 路由）
  const r8 = translateQuery('+中文');
  assert.equal(r8.out, 'language:chinese');
  assert.notEqual(parseSingleTag(r8.out), null);
  const r9 = translateQuery('+巨乳');
  assert.equal(r9.out, 'female:"big breasts$"');
  assert.deepEqual(parseSingleTag(r9.out), { ns: 'female', tag: 'big breasts' });
  // 多标签 / 排除项不走单标签路由
  assert.equal(parseSingleTag(r2.out), null);
  assert.equal(parseSingleTag('-female:yuri'), null);

  // 多个中文 token 用多空格/制表符分隔也正常
  const r10 = translateQuery('+巨乳   +中文');
  assert.equal(r10.out, 'female:"big breasts$" language:chinese');
});

test('tagdb: 同义/异体字标签与近似匹配（姊妹→sister，繁体觸手→tentacles）', async () => {
  await loadTagDB();
  // 别名/异体折叠：姊妹、姐姐、姊姊、妹妹 都映射到 female:sister
  const r1 = translateQuery('+巨乳 +姊妹');
  assert.equal(r1.out, 'female:"big breasts$" female:sister');
  assert.deepEqual(r1.unresolved, []);
  assert.deepEqual(r1.approx, []);
  assert.equal(r1.changes.length, 2);
  const r2 = translateQuery('-姊妹');
  assert.equal(r2.out, '-female:sister');
  // 词库没有的繁体写法：折叠后近似命中并标注 approx
  const r3 = translateQuery('觸手');
  assert.equal(r3.out, 'female:tentacles');
  assert.deepEqual(r3.unresolved, []);
  assert.equal(r3.approx.length, 1);
  assert.equal(r3.approx[0].from, '觸手');
  assert.equal(r3.approx[0].via, '触手');
  assert.equal(r3.approx[0].to, 'female:tentacles');
  const r4 = translateQuery('-觸手');
  assert.equal(r4.out, '-female:tentacles');
  assert.equal(r4.approx[0].to, '-female:tentacles');
  // 与其它词混用
  const r5 = translateQuery('+贫乳 +觸手');
  assert.equal(r5.out, 'female:"small breasts$" female:tentacles');
  assert.equal(r5.approx.length, 1);
  // 完全找不到近似时仍保留原文并上报
  const r6 = translateQuery('龘靐齉');
  assert.equal(r6.out, '龘靐齉');
  assert.deepEqual(r6.unresolved, ['龘靐齉']);
  assert.deepEqual(r6.approx, []);
});

test('tagdb: 中文候选支持折叠匹配与近似，英文候选带中文标注', async () => {
  await loadTagDB();
  const s1 = suggestZh('姊妹', 8);
  assert.ok(s1.length >= 1);
  assert.ok(s1.some((x) => x.query === 'female:sister'));
  assert.equal(s1[0].query, 'female:sister');
  assert.equal(s1.filter((x) => x.query === 'female:sister').length, 1); // 同一查询去重

  // 词库里没有的词：走近似候选
  const s2 = suggestZh('觸手', 5);
  assert.ok(s2.length >= 1);
  assert.equal(s2[0].query, 'female:tentacles');
  assert.equal(s2[0].zh, '触手');

  // 英文输入候选：英文标签 + 中文译文
  const e1 = suggestEn('breast', 8);
  assert.ok(e1.length >= 1);
  assert.ok(e1.every((x) => x.zh && x.query));
  assert.ok(e1.some((x) => /big breasts/i.test(x.query) && x.zh === '巨乳'));
  const e2 = suggestEn('small brea', 5);
  assert.ok(e2.some((x) => /small breasts/i.test(x.query) && x.zh));
  assert.deepEqual(suggestEn('a', 8), []);
  assert.deepEqual(suggestEn('zzzzzz', 8), []);
});

test('tagdb: splitQueryTerms 按空白切分且保留引号内空格', () => {
  assert.deepEqual(splitQueryTerms('female:"small breasts$" female:incest language:chinese'),
    ['female:"small breasts$"', 'female:incest', 'language:chinese']);
  assert.deepEqual(splitQueryTerms('+巨乳  -中文   +中文'), ['+巨乳', '-中文', '+中文']);
  assert.deepEqual(splitQueryTerms('"blue archive" -"foo bar"'), ['"blue archive"', '-"foo bar"']);
  assert.deepEqual(splitQueryTerms(''), []);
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
