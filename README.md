# EhViewer Web（PWA）

把 EhViewer（Android 原生，GPLv3）搬到 iOS 的「网页版」方案：**参照 Safari「添加到主屏幕」**，在 iPhone 上得到一个全屏图标 App；不需要 IPA、不需要签名、不需要 Mac。

- **优先级 1（服务器同步信息优先）**：首页最新列表、热门、云端收藏（与账号同步）、最近阅读，全部实时请求 E-Hentai / ExHentai 服务器。
- **优先级 2（站内搜索次之）**：关键词 / 标签搜索、分类多选、高级筛选（最低评分、页数范围等）。
- 阅读器、详情页、标签、雪碧图预览、评论、深浅主题、登录 / Cookie 导入。

> 为什么不是原生 App 或 IPA：这份源码是 11 万行 Java + 1.5 万行 Kotlin 的纯原生 Android 工程，没有跨平台层，做成 IPA 等于从零重写一个 iOS App 且上架无望；PWA + 本机代理可以在 iPhone 上获得接近原生的「主屏幕全屏应用」体验，代码规则直接沿用原工程。

| 首页 | 详情 | 阅读器 | 搜索 | 设置 |
| --- | --- | --- | --- | --- |
| ![](docs/screenshots/home.png) | ![](docs/screenshots/gallery.png) | ![](docs/screenshots/reader.png) | ![](docs/screenshots/search.png) | ![](docs/screenshots/settings.png) |

（截图来自 `npm run mock` 的本地夹具数据。）

---

## 快速开始

环境要求：Node.js ≥ 20（开发时用 22），无需数据库。

```bash
cd ehviewer-web
npm install          # 只有 undici 一个运行时依赖
npm start            # 默认监听 0.0.0.0:8788
```

启动后终端会打印地址：

```
本机:     http://localhost:8788/
局域网:   http://192.168.x.x:8788/     ← iPhone 与电脑同一 Wi-Fi，Safari 打开这个
WebClip:  http://192.168.x.x:8788/webclip.mobileconfig
```

1. 电脑上打开 `http://localhost:8788/` 先确认能刷出「首页」。
2. iPhone Safari 打开局域网地址 → 底部「分享」→「添加到主屏幕」。
3. 进入 App 的「设置」→ 登录 E-Hentai 账号（或手动导入 Cookie），即可看收藏夹；点「里站 exhentai」可切到里站。

### 需要代理才能访问 E-Hentai？（自动识别，不用改代码）

在部分网络环境下 `e-hentai.org` 的 DNS 会被污染、直连必然超时。服务端会按下面顺序自动找上游代理：

1. 环境变量 `EH_PROXY`（最高优先级，手动指定）；
2. Windows 系统代理（注册表 `Internet Settings` 的 `ProxyServer`，且对应本地端口在监听）；
3. 自动探测常见本地代理端口：`7890 / 7897 / 7891 / 7892 / 10809 / 10808 / 10807 / 1080 / 2080 / 8889 / 33210 …`。

**用法**：先开代理软件并连上节点（例如桌面上的「白云机场」/ Clash / v2rayN，确保它是 **HTTP 混合端口** 模式），然后回到网页点「重试」即可 —— 不用重启服务；服务在直连超时后会立刻重新探测一次。启动终端和「设置 → 关于」里会显示当前识别到的代理（`自动识别代理 http://127.0.0.1:7890` 等）。

若代理端口不在常见列表里，或想强制指定，启动前设置环境变量 `EH_PROXY=http://127.0.0.1:你的端口`（cmd 用 `set`，终端会话里 `set` / `export` 均可）。

> 只支持 HTTP/HTTPS 代理（Clash 的 mixed-port、v2rayN 的 http 入站）；纯 SOCKS 端口不支持。
> 被站点防火墙拦（HTTP 403）通常是代理出口 IP 被限：换一个节点再点重试；所有上游错误都会转成中文提示和排查建议显示在页面上。

### 常用环境变量

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` | 监听端口 | `8788` |
| `EH_PROXY` | 访问 E-Hentai 的上游 HTTP 代理（不设则自动识别系统代理/常见端口） | 自动识别 |
| `EH_ACCESS_TOKEN` | 访问口令：设置后所有页面/API 需先以 `/?token=口令` 打开一次（种一年 Cookie）；**云上部署务必设置** | 不启用 |
| `EH_PUBLIC_URL` | 对外基地址，如 `https://eh.example.com`（生成 WebClip 时使用） | 按请求推断 |
| `DATA_DIR` | Cookie 存储目录（`cookies.json`） | `./data` |

---

## 添加到主屏幕（两种方式）

**方式 A：Safari 手动添加（推荐）**  
Safari 打开 `http://<电脑IP>:8788/` → 分享 →「添加到主屏幕」。`index.html` 已带 `apple-mobile-web-app-capable`、状态栏样式、180px 图标，桌面图标打开即全屏无地址栏。

**方式 B：WebClip 配置描述文件**（对应之前问的「配置描述文件」）  
访问 `http://<电脑IP>:8788/webclip.mobileconfig`，或在电脑上生成文件传到 iPhone：

```bash
npm run webclip                        # 自动取本机局域网 IP，输出 ehviewer-webclip.mobileconfig
node tools/make-webclip.mjs --host 192.168.1.23 --port 8788 --label EhViewer
```

iPhone 点开 `.mobileconfig` →「设置」里安装描述文件 → 桌面出现全屏图标，效果同 Safari 添加。
描述文件只包含一个 `com.apple.webClip.managed` payload（URL + 图标名），**不含也不执行任何代码**。

> 说明：Service Worker 离线壳仅在 HTTPS 或 localhost 生效；局域网 HTTP 下在线可用、图标/全屏正常，但离线打不开。需要离线缓存请部署到 HTTPS 站点。

---

## 登录与 Cookie

- **账号密码登录**（设置 → 服务器与账号）：服务端向 `forums.e-hentai.org` 提交登录表单，收集 `ipb_member_id` / `ipb_pass_hash`，并访问一次 `exhentai.org` 取 `igneous`；凭据只发往 E-Hentai 官方域名，Cookie 落盘在 `data/cookies.json`（请勿提交到仓库，已在 `.gitignore`）。
- **手动导入 Cookie**：浏览器登录后复制 `ipb_member_id=...; ipb_pass_hash=...; igneous=...` 粘贴导入。
- **退出登录**：清空 Cookie 罐。
- 里站（exhentai）必须登录且有里站权限，还需要 `igneous`。

---

## 目录结构

```
ehviewer-web/
├─ server/server.mjs        本机代理 + 静态服务（零框架；页面代理/图床代理/登录/WebClip）
├─ public/                  PWA 前端
│  ├─ index.html            meta（apple-mobile-web-app-*）、外壳
│  ├─ manifest.webmanifest  PWA 清单
│  ├─ sw.js                 Service Worker（静态资源 network-first，/api 不拦截）
│  ├─ css/app.css           深/浅主题、iPhone 安全区适配
│  ├─ icons/                180 / 192 / 512 / maskable-512
│  └─ js/
│     ├─ parsers.js         解析层（从 EhViewer Java 移植，见下表）
│     ├─ api.js             与本机代理通信
│     ├─ gallery-store.js   详情缓存 + pToken 按需拉取（对应 SpiderQueen 流程）
│     ├─ tagdb.js           标签中文翻译 / 中文搜索转换 / 中文联想（懒加载 tagdb.data.js）
│     ├─ tagdb.data.js      内置中文标签库（30,301 条，由 tools/build_tagdb.py 生成）
│     ├─ diag.js            网络请求诊断记录（错误页 / 搜索无结果 / 设置页展示）
│     ├─ feed.js            列表流：分页、骨架屏、无限滚动、快照恢复
│     ├─ render.js          卡片/徽章/状态占位
│     ├─ store.js           设置、阅读进度、最近阅读
│     ├─ util.js / app.js   图标、toast、路由、底部导航
│     └─ views/             list（首页/热门）· search · favorites · gallery · reader · settings
├─ tools/
│  ├─ mock-server.mjs       本地夹具预览（npm run mock，http://127.0.0.1:8899/?no-sw=1）
│  ├─ fixtures/*.html       夹具（列表/详情/阅读页/收藏/空结果）
│  ├─ shots.mjs             Chrome 无头冒烟测试 + 截图
│  ├─ make-webclip.mjs      生成 WebClip 描述文件
│  ├─ build_tagdb.py        把原版 zh-rCN 标签翻译库转换为 public/js/tagdb.data.js
│  └─ make_icons.py         生成应用图标（Pillow）
├─ tests/parsers.test.mjs   解析器单元测试（node --test + jsdom）
├─ tests/tagdb.test.mjs     标签中文查询 / 中文搜索转换单元测试
└─ LICENSE                  GPLv3（与上游一致）
```

一条请求的路径：`前端 fetchPage(url)` → `GET /api/proxy?url=...&referer=...` → 服务端带 UA / Cookie / Referer 请求站点 → 返回原始 HTML → 前端 `parsers.js` 解析 → 渲染。图片走 `GET /api/img?url=...&ref=...`（图床需要 Referer 与 Cookie，浏览器 `<img>` 无法自带）。

## 解析规则对照（参考实现 → 本项目的移植）

| EhViewer_CN_SXJ（BiLi_PC_Gamer 分支） | 本项目 `public/js/parsers.js` | 说明 |
| --- | --- | --- |
| `GalleryListParser.parse` | `parseGalleryList` | `.ptt` 页数/下一页、`.searchtext` 结果数、`.itg` 条目、`.glname` 标题、`.gt/.gtl` 标签、`.glthumb/.gl1e/.gl3t` 缩略图、`.glhide` 上传者/页数、`#posted_<gid>` 收藏槽、`.ir` 评分、`You do not have any watched tags`/`No hits found` |
| `GalleryDetailParser.parse` | `parseGalleryDetail` | `var gid/token`、`#gn/#gj/#gdc/#gdn/#gd1/#gdd`、`#rating_label/#rating_count/#gdf`、`#taglist`、`.ptt` 预览组数、雪碧图预览（`title="Page N: W x H (ext)"` + `style` 中 `url()` 与偏移）、`#cdiv .c1` 评论与 `#chd` |
| `GalleryDetailParser.parsePreviewSet` | `parsePreviewSet` | 仅解析预览与组数，读 `?p=k` 分组时用 |
| `GalleryPageParser.parse` | `parseGalleryPage` | `img[src][style]`、`showkey`、`nl('...')`、`fullimg` 原图 |
| `GalleryPageUrlParser` / `GalleryDetailUrlParser` | `parsePageUrl` / `PAGE_HREF_RE`、`galleryDetailUrl` | `/s/<pToken>/<gid>-<n>`、`/g/<gid>/<token>/?p=&hc=` |
| `FavoritesParser.parse` | `parseFavorites` | 未登录文案、`.ido .fp` 10 个分类计数、排序 `select`、画廊列表复用 |
| `EhUtils.kt` | `getCategory`、`handleThumbUrlResolution`、`getFixedPreviewThumbUrl`、语言识别 | 分类位掩码与颜色、缩略图 250/300 改写、ehgt 前缀改写、14 种语言识别 |
| `GalleryInfo.generateSLang` | `detectLanguage` | 标签 `language:*` 优先，其次标题正则 |
| `ListUrlBuilder` / `FavListUrlBuilder` | `buildListUrl` | `f_search`、`f_cats=(~mask)&1023`、`page`、`advsearch/f_sname/f_stags/f_sdesc/f_sr/f_srdd/f_sp/f_spf/f_spt`、收藏 `favcat/f_search/sn/st/sf` |
| `EhEngine.signIn` / `SignInParser` | `server.mjs#handleLogin` | 表单字段 `UserName/PassWord/submit/CookieDate/temporary_https`、`You are now logged in as:` 成功判定 |
| `SpiderQueen` 分页取 pToken | `gallery-store.js#tokenForPage` | 先查详情 `?p=0` 预览，按 `previewPerPage` 推算并增量拉 `?p=k` |
| `EhUrl` / `EhConfig` | `siteHost`、`CAT` | 表站/里站域名、分类常量 `1..1024` |

## 标签中文翻译与中文搜索（v1.0.2）

| 功能 | 说明 |
| --- | --- |
| 详情页标签 | 显示为 `英文 (中文)`，如 `big breasts (巨乳)`、`chinese (汉语)`、`glasses (眼镜)`；分组标题显示中文（语言 / 女性 / 原作…，title 为英文命名空间）。**点标签搜索只用英文 `female:"big breasts$"`，括号内的中文不参与搜索、不进请求 URL** |
| 标签语法（v1.0.3） | 多词标签查询文本统一成 `命名空间:"标签$"`（`$` 在引号内末尾，E-Hentai 精确标签结束符）；手写 `female:"big breasts"` 回车会自动补 `$` 并提示。注意：`?f_search=` 带引号标签部分场景仍会 No hits（见下条） |
| 单标签路由（v1.0.4 / v1.0.5 修复） | **恰好一个标签的搜索改走站点标签页路由**：完全照原版 `ListUrlBuilder.MODE_TAG` 用 Java `URLEncoder` 编码整段 `ns:tag` —— **冒号必须编码成 `%3A`、空格为 `+`**，即 `https://e-hentai.org/tag/female%3Alolicon`、`https://e-hentai.org/tag/female%3Aoppai+loli`（第 2 页起追加 `/<pageIndex>`）。v1.0.4 曾按页面 href 原样拼成 `/tag/female:lolicon`（未编码冒号），真机返回的是 200 / 约 5.4KB 的「Front Page」空结果页——站点不识别这种未编码冒号路径。`parseSingleTag()` 识别：`female:"oppai loli$"` → `female%3Aoppai+loli`；`language:chinese` → `language%3Achinese`。多标签（`language:chinese female:"big breasts$"`）、排除项（`-yaoi`）、普通关键词仍走 `f_search` |
| 搜索框中文 | 输入中文立即出现候选（`巨乳` → `female:"big breasts$"`，下拉显示不带 `$` 的友好形式），点选后替换为英文并直接搜索；不点候选直接回车也会自动把中文标签词转换为英文查询（`中文 巨乳` → `language:chinese female:"big breasts$"`） |
| 转换提示 | 搜索栏下方显示「中文已转换：巨乳 → female:"big breasts"」；未识别的中文单独提示并保留原文（e站只索引英文标签） |
| 常见别名 | `中文/汉语/国语/简中/繁中 → language:chinese`、`日文/日语`、`英文/英语`、`韩文/韩语`、`无码/无修 → other:uncensored`、`黑丝/白丝/丝袜 → female:stockings`、`女同 → female:yuri`、`NTR → female:netorare` 等（见 `public/js/tagdb.js` 的 `ALIASES`） |
| 多义词选取 | 同一中文对应多个英文标签时按 语言 > 女性 > 男性 > 其他 > 混合 > 重分类 > 原作 > 角色 > 画师 > 团队 > Coser 取第一个（如 `巨乳 → female:"big breasts"`、`全彩 → other:"full color"`）；联想下拉会列出所有匹配的词条 |

> 排查记录：用户多次反馈“部分标签明明有作品却 0 结果”。① v1.0.3 先按原版 `wrapTagKeyword` 给多词标签补了 `$`；② 真机复测 `巨乳萝莉 → female:"oppai loli$"` 仍是 HTTP 200 / 5417 B 的空结果页；③ v1.0.4 改走 `/tag/female:oppai+loli`（照着页面 href 原样写），真机仍是 200 / 5417 B 的「Front Page」标题页；④ 回头逐行读原版 `ListUrlBuilder.build()` 的 `MODE_TAG` 分支才发现关键：原版是 `host + "tag/" + URLEncoder.encode("ns:tag")`，**冒号被编码成了 `%3A`**（页面上 Chrome 显示的 href 是解码后的友好形式）。v1.0.5 改为整段 `ns:tag` 走与 Java `URLEncoder` 一致的编码（`:` → `%3A`、空格 → `+`、`! ' ( ) ~` 也编码），与原版 URL 逐字节一致。

### 中文近似匹配与「英文 (中文)」候选（v1.0.8）

- **同义/异体/简繁折叠**：`姊→姐` 等折叠表 + 别名表（`姊妹/姊姊/姐姐/妹妹 → female:sister`、`汉化 → language:chinese`），`+巨乳 +姊妹` → `female:"big breasts$" female:sister`。
- **词库没有的写法按最接近的标签近似替换**：对未识别的连续中文（≥2 字）按折叠后的字形重合度打分（阈值 ≥0.5，重合越多/越短越优先），自动换成最接近的标签并标注「近似匹配：`觸手 ≈ 触手 → female:tentacles`」；`-觸手` 同样保留负号。完全不沾边的词（如 `龘靐齉`）仍保留原文并提示未识别。
- **输入时下拉候选**：改用「英文 (中文)」展示（如 `sister (姊妹)`、`big breasts (巨乳)`、`breast expansion (乳房膨胀)`），同一英文查询/同一英文+中文跨命名空间重复项已去重；支持中文（精确 > 折叠同义 > 前缀 > 包含 > 近似）与英文单词（`breast` → `breast feeding (哺乳)`、`big breasts (巨乳)`…）；`+姐`、`-巨` 带符号输入时仍能出候选，点选后保留 `-` 排除前缀。

### 发布日期筛选（年月日，v1.0.9）

搜索栏下方新增独立一行「发布日期」筛选：**年 / 月 / 日** 三个下拉（月、日可留空）：

| 选择 | 含义 | 请求 |
| --- | --- | --- |
| 2026 年（月、日留空） | 筛选 **2026 年全年**发布的作品 | `?seek=2026-01-01` + 客户端按 `posted` 过滤 `[2026-01-01, 2027-01-01)` |
| 2026 年 3 月（日留空） | 2026 年 3 月整月 | `?seek=2026-03-01` + 过滤 `[2026-03-01, 2026-04-01)` |
| 2026 年 3 月 5 日 | 当天 | `?seek=2026-03-05` + 过滤当天 |
| 点「清除」 | 取消日期筛选 | 恢复普通搜索 |

实现说明：
- **E-Hentai 没有真正的发表日期筛选参数**（官方只有 `seek=YYYY-MM-DD/YYYY-MM/YYYY` 用来把列表“定位”到某个日期开始）。所以采用「`seek` 定位起始日期 + 客户端按每个画廊的 `posted` 日期过滤」：`dateRangeFromParts()` 把年月日换算成 `[start, end)` 与 `seek`，`parsePostedMs()` 解析列表里的 `2026-12-18 14:25`；结果里 `posted` 缺失的条目保留。
- 翻页到 `posted` 早于范围起点时自动停止（不会无限翻旧页）；若定位不到目标日期（太久远）最多连续探查 `DATE_PAGE_BUDGET = 8` 页，空结果会说明“已连续探查最近 N 页仍未到达该日期，可换更近的年份/月份或加关键词”，并提供多标签时的「去掉某标签重搜」。
- 日期筛选激活时：状态条显示 `日期：2026年`（此时隐藏站点返回的不准确总数）；单标签搜索不再走 `/tag/` 路由，改为 `f_search + seek` 组合；月/日下拉联动（未选年时禁用月、未选月时禁用日；闰年 2 月 29 天）；点详情页标签跳搜索会清空日期筛选。
- 输入框、`+包含/-排除`、中文近似匹配等原有行为不变。

### 搜索语法：`+包含` / `-排除`（v1.0.6）

搜索框现在按「空格分隔的 token」解析，支持 E-Hentai 的包含/排除语义，可直接与中文标签转换混用（双引号内的空格不切分）：

| 输入 | 自动转换后的查询 | 实际请求 |
| --- | --- | --- |
| `+巨乳 +中文` | `female:"big breasts$" language:chinese` | `?f_search=female:"big breasts$" language:chinese`（多标签 AND） |
| `+巨乳 -中文` | `female:"big breasts$" -language:chinese` | `?f_search=female:"big breasts$" -language:chinese`（包含 + 排除） |
| `+中文` | `language:chinese` | 单标签 → `/tag/language%3Achinese` |
| `+巨乳` | `female:"big breasts$"` | 单标签 → `/tag/female%3Abig+breasts` |
| `-yaoi` | `-yaoi`（原样） | `?f_search=-yaoi` |
| `+female:"big breasts" -yaoi` | `female:"big breasts$" -yaoi` | 自动补 `$`；排除项紧贴负号 |
| `-女同` | `-female:yuri` | 中文别名同样支持排除 |
| `巨乳 -中文` | `female:"big breasts$" -language:chinese` | 不加 `+` 的词默认就是包含 |

**可叠加标签数量没有上限（v1.0.7）**：空格/`+` 连接的标签都按 E-Hentai 的 AND 语义发送（`f_search=female:"small breasts$" female:incest language:chinese`），站内搜索本身不限制标签个数，标签越多命中越少。若结果为 0，不是被截断，而是没有作品同时满足全部条件——v1.0.7 的空结果页会列出每个已选条件，提供「去掉「贫乳」/去掉「乱伦」…」按钮一键放宽重搜，并在提示里说明 AND 语义。

规则：`+` 表示包含（输出时去掉加号，E-Hentai 包含项无需加号）；`-` 表示排除（输出 `-标签`，负号紧贴标签不能有空格）；英文多词标签手写时仍需引号（`female:"big breasts"` 会自动补 `$`）；未识别中文原样保留并在提示里说明。只有「恰好一个包含标签」时才走 `/tag/` 路由，带 `-` 或多标签都走 `f_search`。

**数据来源**：原版 EhViewer 使用的 `tag-translations-zh-rCN`（Mapaler/EhViewer `tag-translations` 分支，原版 `EhTagDatabase` 同款数据源，共 35,587 条）；剔除译文与原名相同的 5,274 条后内置 **30,301 条**（female 589 / male 551 / language 87 / other 59 / mixed 22 / reclass 10 / parody 2,194 / character 5,416 / artist 11,820 / group 9,479 / cosplayer 74）。由 `python tools/build_tagdb.py --raw <原始文件>` 生成 `public/js/tagdb.data.js`（约 930 KB，**懒加载**：只在打开搜索页或详情页时加载；加载失败自动退化为纯英文，不影响使用）。

> 说明：中文搜索是「中文标签 → 英文 `命名空间:标签`」的转换（e-hentai 只索引英文标签），不是把中文当关键词发给站点；不在翻译库里的中文词会提示“未识别”。

## 与原版 EhViewer 的差异（当前版本刻意不做的部分）

- 不做：下载管理与离线库、归档（zip/7z）下载、种子、收藏夹增删改、评论发表/评分/投票、排行榜与订阅、MPV 多页查看器、Wi-Fi 局域网传图、H@H 直连与 `skipHathKey` 重取、标签翻译库、本地 SQLite 书库、APK 自更新。
- 阅读进度 / 最近阅读 / 搜索历史 / 设置在浏览器 `localStorage`；Cookie 在服务端 `data/cookies.json`。
- 站内搜索与详情依赖站点当前 HTML 结构：规则与原工程一致但更宽松，若站点大改版可能需要更新 `parsers.js`（有夹具测试兜底）。
- 收藏夹需登录；里站需登录 + igneous。
- 抓取的是网页 HTML，受站点配额/防火墙影响；机房 IP 可能被拦，建议家用宽带 + 自己的代理。

## 测试与开发

```bash
npm test                 # 解析器单元测试（9 项，jsdom 跑夹具）
npm run mock             # 夹具预览：http://127.0.0.1:8899/?no-sw=1（不访问真实站点）
node tools/shots.mjs     # 需本机 Chrome；走完 首页→详情→预览翻组→阅读器顶/翻页→搜索→收藏→设置→浅色 并截图到 shots/
```

`tools/shots.mjs` 的覆盖点：列表自动续页、雪碧图预览与 `?p=1` 翻组、阅读器第 6 页触发按需取 pToken、继续阅读进度、评论加载完整、搜索、收藏分类、登录门槛（未登录）、深浅主题；同时收集 `console.error` 与 `pageerror`，当前为 0。

**真实站点验证**（本机代理可用时，通过 Chrome 无头走 `http://127.0.0.1:8788`，0 报错）：

| 场景 | 结果 |
| --- | --- |
| 首页（现行为表格列表布局） | 25 条/页，`共 1,776,149 条`；滚动到底按 `?next=4414418` 游标自动续页到 50 条 |
| 热门 `/popular` | 74 条正常渲染 |
| 详情（47P 画廊） | 元信息/标签正确；预览 `20 条/组 × 3 组`，翻到第 2 组显示第 21 页起 |
| 阅读器 | 第 1、2 页正常；从深链直接打开第 45 页（触发 `?p=2` 分组按需取 pToken）成功加载真实原图 |
| 搜索 `blue archive` | 25 条真实结果，信息条 `搜索：blue archive · 已加载 25 项` |
| 收藏（未登录） | 显示登录门槛与「去设置里登录」 |
| 设置 → 关于 | `本机代理：自动识别代理 http://127.0.0.1:7890` |

真实站点与历史风格的主要差异（已适配）：列表为 `<table class="itg">` 行结构、标题里嵌 `.gt` 标签、分页用 `.searchnav #dnext`（`?next=` 游标）而非 `.ptt`；列表评分 `.ir` 用 `background-position` 内联样式；`language:japanese` 等标签；详情预览瓦片是 `hath.network` 雪碧图（`title="Page N: 0001.jpg"` + `style` 偏移）。

`npm run mock` 支持：首页分页、热门、搜索（含 `zzzz` 触发空结果）、收藏（未登录/已登录）、详情 `?p=1`/`hc=1`、任意 `/s/` 页与占位图（SVG 生成的书页 / 雪碧图）。

## 远程随时用流量访问（不依赖电脑）

本机版依赖「电脑开机 + 同一 Wi-Fi」。要脱离电脑、在流量下随时打开同一个 App，需要把服务端放到一台**常开且能访问 E-Hentai 的云主机**上。项目已带好云部署文件：

| 文件 | 作用 |
| --- | --- |
| `Dockerfile` | Node 22-alpine 运行时镜像，只装 undici；`/data` 卷持久化 Cookie；带健康检查 |
| `docker-compose.yml` | `app` + `caddy` 两个容器；只有 Caddy 暴露 80/443，自动申请 HTTPS 证书并反代到内网 8788 |
| `Caddyfile` | Caddy 配置：`{$DOMAIN}` → `app:8788`，自动 HTTP→HTTPS |
| `.env.example` | `DOMAIN` / `EH_ACCESS_TOKEN` / `EH_PUBLIC_URL` / `EH_PROXY` / `TZ` |
| `tools/make-webclip.mjs` | 支持 `--url https://域名 --token 口令` 生成云端 WebClip |

### 方案 A：VPS + Docker Compose（推荐，稳定可长期用）

1. 租一台 VPS：1 核 1G 足够；地区选**香港 / 新加坡 / 日本 / 美西**（大陆机房同样访问不了 E-Hentai）。系统 Ubuntu 22.04/24.04，安全组只放行 80、443（**不要**放行 8788）。
2. 安装 Docker：`curl -fsSL https://get.docker.com | sh`
3. 把整个 `ehviewer-web` 目录传上去（scp 或打 zip），配置环境变量：

   ```bash
   cd ehviewer-web
   cp .env.example .env
   # 编辑 .env：
   #   DOMAIN=你的域名（A 记录指向 VPS 公网 IP；没域名可写 <VPS公网IP>.nip.io）
   #   EH_ACCESS_TOKEN=$(openssl rand -hex 16) 的结果（务必改掉默认值）
   #   EH_PUBLIC_URL=https://你的域名
   docker compose up -d --build
   ```
4. 首次启动 Caddy 会自动申请 Let's Encrypt 证书（约 30 秒）。成功后 iPhone 用**流量或任意 Wi-Fi** 的 Safari 打开：
   `https://你的域名/?token=你的口令` → 自动种一年 Cookie 并跳转到 `https://你的域名/` → 分享 →「添加到主屏幕」。以后从主屏图标直接打开，不再需要 token。
5. 登录：App 内「设置 → 服务器与账号」登录一次即可；Cookie 存在容器卷 `./data/cookies.json`，重启/升级容器不丢。升级：`docker compose up -d --build`。
6. WebClip：设置页的「下载 WebClip 描述文件」会使用 `EH_PUBLIC_URL` + 口令生成 HTTPS 链接；也可在电脑上运行 `node tools/make-webclip.mjs --url https://你的域名 --token 口令`。
7. 访问口令校验逻辑：URL 带 `?token=` 的页面请求 → `Set-Cookie: ehwt=…; HttpOnly; Max-Age=1年` 后 302 去掉 token；之后页面/API 都凭 Cookie（API 也接受 `?token=`）。未带口令访问首页返回 401 提示页，`/api/*` 返回 401 JSON。

**云端常见问题**
- 首页报「连接 … 超时 / HTTP 403」：VPS 出口 IP 被站点限制或不稳。换机房/换 IP，或在 `.env` 配 `EH_PROXY=http://user:pass@host:port` 后 `docker compose up -d` 走上游代理。
- 想换口令：改 `.env` 的 `EH_ACCESS_TOKEN` 后 `docker compose up -d`；旧设备会变 401，用新 token 再打开一次即可。
- 升级后页面没变化：强刷，或杀掉主屏 App 重新打开（Service Worker 在线为 network-first，一般刷新即最新）。

### 方案 B：Docker PaaS（不想碰 Linux）

Zeabur / Railway / Render / Fly.io / Koyeb 等选择「Dockerfile」部署本目录：

- 环境变量：`EH_ACCESS_TOKEN`（必填）、`EH_PUBLIC_URL`（平台分配的 `https://…` 域名）、按需 `EH_PROXY`；`PORT` 用平台注入的值（服务端已读取环境变量）。
- 持久卷挂载到 `/data`（保存 `cookies.json`），否则每次重新部署需重新登录。
- 平台自带 HTTPS 域名，手机直接打开 `https://平台域名/?token=口令` → 添加到主屏幕。
- 注意：免费档可能休眠/限流；共享出口 IP 同样可能被站点 403，可换区域或加 `EH_PROXY`。

### 方案 C：不要服务器——C1 混合壳 iOS App（IPA）

不依赖电脑、不依赖云主机，直接用手机自身网络（系统 VPN / 代理）；也无需 Run 一个 Node 服务。做法是「Swift 原生壳 + 内嵌网页版 + App 内原生网络层」：**前端 `public/` 一字节不改直接打进 App**，`server/server.mjs` 的能力用 Swift 重写。

**工程结构（已写入仓库）**

| 路径 | 说明 |
| --- | --- |
| `ios/project.yml` | XcodeGen 工程定义：iOS 15.0+、仅 iPhone、Bundle ID `com.ehviewer.web`、产品名 `EhViewer`、无签名（`CODE_SIGNING_ALLOWED=NO`） |
| `ios/Sources/EhApp.swift` | SwiftUI 入口 + `WKWebView` 承载（深色、全屏、安全区由系统处理） |
| `ios/Sources/WebEngine.swift` | 核心：① `WKURLSchemeHandler` 拦截 `ehapp://local/*`：托管内嵌 `public/` 静态资源、`/api/img` 走 `URLSession` 补 Referer/UA 拉图；② 注入脚本把 `localStorage` 换成原生 `UserDefaults` 垫片、把 `fetch('/api/*')` 桥接到原生；③ Swift 实现 `/api/proxy`、`/api/login`（含 3xx 手动跟随、收集 Cookie、取 `igneous`）、`/api/logout`、`/api/cookies`、`/api/status`，请求头与 Node 版一致（桌面 UA，保证站点返回解析器对齐的 HTML）；④ 外链交 Safari 打开 |
| `ios/Resources/Info.plist`、`Assets.xcassets` | 显示名 EhViewer、竖屏、1024 图标（由 `make_icons.py` 生成） |
| `.github/workflows/ios.yml` | 云端 macOS 编译：XcodeGen → `xcodebuild` 未签名构建 → 打包 `EhViewer-unsigned.ipa` 并上传 Artifact |

**为什么能不用服务器**：`/api/*` 的 fetch 与图片、页面都被 App 内 Swift 直接处理（`URLSession` + 共享 `HTTPCookieStorage`），不存在浏览器 CORS/防盗链问题；Cookie 持久在 App 沙盒（`HTTPCookieStorage`），设置/进度在 `UserDefaults`（由垫片接管 localStorage）。前端通过 `window.__EH_NATIVE__` 自动隐藏「添加到主屏幕/WebClip」卡片，Service Worker 不注册（资源已在本地）。

**已通过真实 CI 构建（2026-12-19）**：仓库 <https://github.com/xiaoyue-QwQ/ehviewer-web>（公开），工作流 `Build iOS Unsigned IPA` 在 `macos-latest` 上一次编译成功（`BUILD SUCCEEDED`），产物 `EhViewer-unsigned.ipa`（约 184 KB，arm64、未签名、Bundle ID `com.ehviewer.web`、最低 iOS 15.0，内嵌 27 个前端文件与 AppIcon）。Release 附件可直接下载：<https://github.com/xiaoyue-QwQ/ehviewer-web/releases>（每次构建 tag 为 `ci-<run_id>`，含 `EhViewer-unsigned.ipa`、`build.log`、`gen.log`）。

> 首次遇到的真实编译错误：`URLSessionConfiguration.httpShouldHandleCookies` 不存在（只保留 `httpShouldSetCookies`），已修复。功能层运行时行为尚未在真机验证。

**出包流程（GitHub Actions → 易签）**

1. 把 `ehviewer-web` 目录推到 GitHub 仓库（公开仓库的 macOS Actions 免费；私有仓库每月 2000 分钟免费额度也够）。
2. 仓库页 → **Actions** → 选 `Build iOS Unsigned IPA` → **Run workflow**（push `ios/` 或 `public/` 也会自动触发）。
3. 等约 5–10 分钟（首次需 `brew install xcodegen`）；成功后在该次运行页面底部 **Artifacts** 下载 `EhViewer-unsigned-ipa`（即 `EhViewer-unsigned.ipa`，**未签名**）。失败时下载 `ios-build-log` 把最后几十行报错发我即可迭代。
4. 把 `.ipa` 传到手机 / 电脑，用 **易签** 导入签名并安装（易签使用你自己的证书/Apple ID；免费账号 7 天有效，重签不丢 App 内登录与设置）。
5. 打开 App → 「设置」登录 E-Hentai 账号；手机上开着可访问 E-Hentai 的 VPN/代理即可正常使用（App 走系统网络）。

> 说明：本机是 Windows 无 Xcode，以上 Swift 代码与工作流尚未经过首次编译；首次跑 Actions 如有个别编译错误，按日志改即可（预计 1–2 轮内收敛）。完整 C2 纯 Swift 重写仍可后续按需推进。

> 安全提醒：`EH_ACCESS_TOKEN` 是唯一门槛，请用长随机串；本机模式不要把 8788 直接映射到公网；VPS 上只用 Compose 暴露 80/443。

## 许可与声明

- 本项目以 **GPL-3.0** 发布（见 `LICENSE`），解析规则与流程参考自 `Ehviewer_CN_SXJ` 的 `BiLi_PC_Gamer` 分支（GPLv3）。
- 仅供个人学习与技术交流；请遵守你所在地区的法律法规以及目标站点的服务条款，不要用于商业分发或滥用。
- 这是第三方客户端，与 E-Hentai / ExHentai 官方无关。
