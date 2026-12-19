# -*- coding: utf-8 -*-
"""把 EhViewer 原版的标签翻译库（Mapaler/EhViewer tag-translations-zh-rCN，二进制格式）
转换为前端可直接加载的 `public/js/tagdb.data.js`。

原始文件格式（与原版 EhTagDatabase 一致）：
  - 4 字节大端长度 N + N 字节 UTF-8 文本
  - 每行：`<prefix>:<english>\r<base64(utf8 中文)>`；`n:<namespace>` 为分组名翻译

用法：
  python tools/build_tagdb.py --raw ../work/tagdb/tag-translations-zh-rCN
（不传 --raw 时尝试仓库上级目录的 work/tagdb；生成结果已提交，一般无需重跑）
"""
import argparse
import base64
import json
import os
import sys

NS_BY_PREFIX = {
    'a': 'artist', 'cos': 'cosplayer', 'c': 'character', 'f': 'female',
    'g': 'group', 'l': 'language', 'm': 'male', 'o': 'other', 'p': 'parody',
    'r': 'reclass', 'x': 'mixed',
}
EXPECT_SHA1_HEX = open(os.path.join(os.path.dirname(__file__), '..', '..', 'work', 'tagdb',
                                     'tag-translations-zh-rCN.sha1'), 'rb').read().hex() \
    if os.path.exists(os.path.join(os.path.dirname(__file__), '..', '..', 'work', 'tagdb',
                                   'tag-translations-zh-rCN.sha1')) else ''


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', default=os.path.join(here, '..', '..', 'work', 'tagdb', 'tag-translations-zh-rCN'))
    ap.add_argument('--out', default=os.path.join(here, '..', 'public', 'js', 'tagdb.data.js'))
    args = ap.parse_args()
    raw = open(args.raw, 'rb').read()
    total = int.from_bytes(raw[:4], 'big')
    body = raw[4:4 + total].decode('utf-8')
    groups = {}
    tags = {}
    skipped = 0
    unknown = 0
    for line in body.split('\n'):
        if not line:
            continue
        key, _, zh64 = line.partition('\r')
        try:
            zh = base64.b64decode(zh64).decode('utf-8').strip()
        except Exception:
            continue
        pref, sep, name = key.partition(':')
        if not sep:
            unknown += 1
            continue
        if pref == 'n':
            if zh:
                groups[name] = zh
            continue
        ns = NS_BY_PREFIX.get(pref)
        if not ns:
            unknown += 1
            continue
        name = name.strip()
        if not name or not zh:
            continue
        # 译文与原名相同（含仅大小写不同）时没有展示/搜索价值，跳过以减小体积
        if zh.lower() == name.lower():
            skipped += 1
            continue
        tags.setdefault(ns, {})[name] = zh
    data = {'v': 1, 'g': groups, 't': tags}
    blob = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    if '"__proto__"' in blob:
        print('WARN: found __proto__ key; sanitize needed')
    out = '// 自动生成：EhViewer 标签翻译库 zh-rCN（Mapaler/EhViewer tag-translations），请勿手改\n'
    out += 'export const DB = ' + blob + ';\n'
    out_path = os.path.abspath(args.out)
    with open(out_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(out)
    print('groups:', len(groups), 'tags:', {k: len(v) for k, v in sorted(tags.items())},
          'skipped_same:', skipped, 'unknown:', unknown)
    print('wrote', out_path, len(out.encode('utf-8')), 'bytes')


if __name__ == '__main__':
    sys.exit(main())
