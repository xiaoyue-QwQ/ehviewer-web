import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.resolve(__dirname, '../tools/fixtures');
const win = new JSDOM('').window;
globalThis.DOMParser = win.DOMParser;

const {
  parseGalleryList, parseGalleryDetail, parseGalleryPage, parseFavorites, parsePreviewSet,
  buildListUrl, getFixedPreviewThumbUrl, handleThumbUrlResolution, getCategory, parsePageUrl,
  parsePostedMs, dateRangeFromParts,
  EhError, CAT,
} = await import('../public/js/parsers.js');

const read = (name) => fs.readFileSync(path.join(fixtures, name), 'utf8');

test('列表页：分页、结果数与三条画廊', () => {
  const r = parseGalleryList(read('list_home.html'));
  assert.equal(r.pages, 3);
  assert.equal(r.nextPage, 1);
  assert.equal(r.resultCount, '4,321');
  assert.equal(r.galleries.length, 3);

  const [a, b, c] = r.galleries;
  assert.equal(a.gid, 1234567);
  assert.equal(a.token, 'abcdef0123');
  assert.equal(a.title, '[Chinese] [汉化组] 示例标题 1001');
  assert.equal(a.category, CAT.DOUJINSHI);
  assert.equal(a.thumb, 'https://ehgt.org/t/aa/bb/thumb1-1-jpg_250.jpg');
  assert.equal(a.thumbWidth, 172);
  assert.equal(a.thumbHeight, 240);
  assert.equal(a.uploader, 'alice');
  assert.equal(a.pages, 24);
  assert.equal(a.rating, 4.5);
  assert.equal(a.rated, true);
  assert.equal(a.posted, '2019-01-02 03:04');
  assert.equal(a.favSlot, 1);
  assert.deepEqual(a.tags, ['language:chinese', 'female:big breasts']);
  assert.equal(a.lang, 'ZH');

  assert.equal(b.gid, 1002);
  assert.equal(b.thumb, 'https://ehgt.org/t/cc/dd/thumb2-1-png_250.jpg');
  assert.equal(b.pages, 12);
  assert.equal(b.uploader, 'bob');
  assert.equal(b.rating, 3);
  assert.equal(b.category, CAT.UNKNOWN);
  assert.equal(b.lang, 'EN');

  assert.equal(c.gid, 1003);
  assert.equal(c.category, CAT.MANGA);
  assert.equal(c.uploader, 'carol');
  assert.equal(c.thumb, 'https://ehgt.org/t/ee/ff/thumb3-1-jpg_250.jpg');
  assert.equal(c.lang, null);
});

test('列表页：无结果', () => {
  const r = parseGalleryList(read('list_empty.html'));
  assert.equal(r.noHits, true);
  assert.equal(r.pages, 0);
  assert.equal(r.galleries.length, 0);
});

test('详情页：字段、标签组、雪碧图预览与评论', () => {
  const d = parseGalleryDetail(read('detail.html'));
  assert.equal(d.gid, 1234567);
  assert.equal(d.token, 'abcdef0123');
  assert.equal(d.title, 'Test Gallery Title [Chinese]');
  assert.equal(d.titleJpn, 'テストギャラリー');
  assert.equal(d.thumb, 'https://ehgt.org/t/fe/1f/cover-123-350-500-jpg_250.jpg');
  assert.equal(d.category, CAT.MANGA);
  assert.equal(d.uploader, 'alice');
  assert.equal(d.posted, '2020-01-02 03:04 +00:00');
  assert.equal(d.parent, 'https://e-hentai.org/g/1000000/1111111111/');
  assert.equal(d.language, 'Chinese');
  assert.equal(d.size, '12.3 MiB');
  assert.equal(d.pages, 24);
  assert.equal(d.favoriteCount, 12);
  assert.equal(d.rating, 4.5);
  assert.equal(d.ratingCount, 1234);
  assert.equal(d.isFavorited, false);
  assert.equal(d.favoriteName, null);
  assert.equal(d.lang, 'ZH');
  assert.equal(d.previewPages, 2);

  assert.equal(d.tagGroups.length, 3);
  assert.deepEqual(d.tagGroups[0], { ns: 'language', tags: ['chinese', 'english'] });
  assert.deepEqual(d.tagGroups[2], { ns: 'parody', tags: ['original'] });

  assert.equal(d.previews.length, 3);
  assert.equal(d.previews[0].pos, 0);
  assert.equal(d.previews[0].pToken, '0123456789');
  assert.equal(d.previews[0].pageUrl, 'https://e-hentai.org/s/0123456789/1234567-1');
  assert.equal(d.previews[0].imageUrl, 'https://ehgt.org/m/aa/bb/sprite_250.jpg');
  assert.equal(d.previews[0].w, 150);
  assert.equal(d.previews[0].h, 210);
  assert.equal(d.previews[1].pos, 1);
  assert.equal(d.previews[1].pToken, 'abcdef0123');
  assert.equal(d.previews[1].x, 150);
  assert.equal(d.previews[1].y, 0);
  assert.equal(d.previews[2].pos, 2);
  assert.equal(d.previews[2].pToken, '1122334455');
  assert.equal(d.previews[2].pageUrl, 'https://e-hentai.org/s/1122334455/1234567-3');
  assert.equal(d.previews[2].y, 210);

  assert.equal(d.comments.length, 2);
  assert.equal(d.comments[0].user, 'reviewer');
  assert.equal(d.comments[0].content, 'Nice gallery!\nSecond line of the comment.');
  assert.equal(d.comments[0].score, 7);
  assert.equal(d.comments[1].user, 'anonymous');
  assert.equal(d.commentsHasMore, true);
});

test('详情页：错误页抛出带 code 的 EhError', () => {
  assert.throws(() => parseGalleryDetail('<p>This gallery is pining for the fjords.</p>'), (e) => e instanceof EhError && e.code === 'PINED');
  assert.throws(() => parseGalleryDetail('<div class="d">\n<p>Some error</p>'), (e) => e.code === 'EH_ERROR' && e.message === 'Some error');
  assert.throws(() => parseGalleryDetail('<html>nope</html>'), (e) => e.code === 'PARSE_DETAIL');
});

test('预览集单独解析（?p=k 分页）', () => {
  const s = parsePreviewSet(read('detail.html'));
  assert.equal(s.previews.length, 3);
  assert.equal(s.previewPages, 2);
});

test('阅读页解析', () => {
  const p = parseGalleryPage(read('page.html'));
  assert.equal(p.imageUrl, 'https://ehgt.org/fullimg/12/34/5a6b7c8d90e1f2/001.jpg');
  assert.equal(p.showKey, 'a1b2c3d4e5f6');
  assert.equal(p.skipHathKey, 'hathkey123456');
  assert.equal(p.originImageUrl, 'https://e-hentai.org/fullimg/12/34/5a6b7c8d90e1f2/001.jpg');
  assert.throws(() => parseGalleryPage('<html>no image</html>'), (e) => e.code === 'PARSE_PAGE');
});

test('收藏页解析与未登录', () => {
  const f = parseFavorites(read('favorites.html'));
  assert.equal(f.categories.length, 10);
  assert.deepEqual(f.categories[0], { count: 12, name: 'Favorites 0' });
  assert.deepEqual(f.categories[1], { count: 3, name: 'Favorites 1' });
  assert.equal(f.favOrder, 't');
  assert.equal(f.list.galleries.length, 1);
  assert.equal(f.list.galleries[0].gid, 2001);
  assert.equal(f.list.galleries[0].favSlot, 0);

  assert.throws(() => parseFavorites(read('favorites_needlogin.html')), (e) => e instanceof EhError && e.code === 'NEED_LOGIN');
});

test('URL 构造与原 ListUrlBuilder 对齐', () => {
  assert.equal(buildListUrl({ mode: 'home' }), 'https://e-hentai.org/');
  assert.equal(buildListUrl({ mode: 'home', page: 3 }), 'https://e-hentai.org/?page=3');
  assert.equal(buildListUrl({ mode: 'popular', site: 'ex', page: 1 }), 'https://exhentai.org/popular?page=1');
  assert.equal(
    buildListUrl({ mode: 'search', keyword: 'blue archive', page: 2 }),
    'https://e-hentai.org/?f_search=blue%20archive&page=2',
  );
  assert.equal(
    buildListUrl({ mode: 'search', keyword: 'x', categoryMask: CAT.DOUJINSHI | CAT.MANGA }),
    'https://e-hentai.org/?f_cats=1017&f_search=x',
  );
  assert.equal(
    buildListUrl({
      mode: 'search', keyword: 'y', adv: { enabled: true, minRating: 4, pageFrom: 20, pageTo: 100, sdesc: true },
    }),
    'https://e-hentai.org/?f_search=y&advsearch=1&f_sname=on&f_stags=on&f_sdesc=on&f_sr=on&f_srdd=4&f_sp=on&f_spf=20&f_spt=100',
  );
  assert.equal(buildListUrl({ mode: 'favorites', favcat: 0 }), 'https://e-hentai.org/favorites.php?favcat=0');
  assert.equal(
    buildListUrl({ mode: 'favorites', favcat: 2, keyword: 'tag', page: 1 }),
    'https://e-hentai.org/favorites.php?favcat=2&f_search=tag&sn=on&st=on&sf=on&page=1',
  );
  assert.equal(buildListUrl({ mode: 'favorites' }), 'https://e-hentai.org/favorites.php');
});

test('工具函数', () => {
  assert.equal(
    getFixedPreviewThumbUrl('https://exhentai.org/t/fe/1f/fe1fcfa9bf8fba2f03982eda0aa347cc9d6a6372-145921-1050-1492-jpg_250.jpg'),
    'https://ehgt.org/fe/1f/fe1fcfa9bf8fba2f03982eda0aa347cc9d6a6372-145921-1050-1492-jpg_250.jpg',
  );
  assert.equal(handleThumbUrlResolution('https://ehgt.org/a.jpg', 0), 'https://ehgt.org/a.jpg');
  assert.equal(handleThumbUrlResolution('https://ehgt.org/a_250.jpg', 2), 'https://ehgt.org/a_300.jpg');
  assert.equal(getCategory('Artist CG Sets'), CAT.ARTIST_CG);
  assert.equal(getCategory('non-h'), CAT.NON_H);
  assert.deepEqual(parsePageUrl('https://exhentai.org/s/0123456789/1234567-3'), { gid: 1234567, pToken: '0123456789', page: 2 });
});

test('日期筛选：年月日范围与 seek 锚点', () => {
  const y = dateRangeFromParts({ y: '2026', m: '', d: '' });
  assert.equal(y.seek, '2026-01-01');
  assert.equal(y.label, '2026年');
  assert.equal(y.start, new Date(2026, 0, 1).getTime());
  assert.equal(y.end, new Date(2027, 0, 1).getTime());

  const m = dateRangeFromParts({ y: '2026', m: '3', d: '' });
  assert.equal(m.seek, '2026-03-01');
  assert.equal(m.label, '2026年3月');
  assert.equal(m.start, new Date(2026, 2, 1).getTime());
  assert.equal(m.end, new Date(2026, 3, 1).getTime());

  const d = dateRangeFromParts({ y: '2026', m: '3', d: '5' });
  assert.equal(d.seek, '2026-03-05');
  assert.equal(d.label, '2026年3月5日');
  assert.equal(d.end - d.start, 24 * 3600 * 1000);

  assert.equal(dateRangeFromParts({ y: '' }), null);
  assert.equal(dateRangeFromParts({ y: '1999' }), null);
  assert.equal(dateRangeFromParts({ y: '2026', m: '0' }).seek, '2026-01-01'); // 非法月份按整年
  assert.equal(dateRangeFromParts({ y: '2026', m: '12', d: '' }).seek, '2026-12-01');
});

test('日期筛选：posted 文本解析与 seek 请求参数', () => {
  assert.equal(parsePostedMs('2026-12-18 14:25'), new Date(2026, 11, 18, 14, 25).getTime());
  assert.equal(parsePostedMs('2026-12-18'), new Date(2026, 11, 18).getTime());
  assert.ok(Number.isNaN(parsePostedMs('')));
  assert.ok(Number.isNaN(parsePostedMs('abc')));

  assert.equal(buildListUrl({ mode: 'search', site: 'e', page: 0, keyword: '', seek: '2026-01-01' }),
    'https://e-hentai.org/?seek=2026-01-01');
  assert.equal(buildListUrl({ mode: 'search', site: 'e', page: 0, keyword: 'blue archive', seek: '2026-03-05' }),
    'https://e-hentai.org/?f_search=blue%20archive&seek=2026-03-05');
  // 不带 seek 时 URL 保持原样
  assert.equal(buildListUrl({ mode: 'search', site: 'e', page: 0, keyword: 'x' }), 'https://e-hentai.org/?f_search=x');
});
