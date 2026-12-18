# -*- coding: utf-8 -*-
"""生成应用图标：深色渐变底 + 青绿圆角方块 + 打开的书本图形。"""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'icons')
os.makedirs(OUT, exist_ok=True)


def lerp(a, b, t):
    return int(round(a + (b - a) * t))


def vgrad(size, top, bottom):
    img = Image.new('RGB', (size, size), top)
    d = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        d.line([(0, y), (size, y)], fill=(lerp(top[0], bottom[0], t), lerp(top[1], bottom[1], t), lerp(top[2], bottom[2], t)))
    return img


def draw_icon(size, scale=1.0, tile_ratio=0.66, radius_ratio=0.17, bg_top=(22, 54, 50), bg_bottom=(10, 14, 19)):
    img = vgrad(size, bg_top, bg_bottom).convert('RGBA')
    layer = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # 青绿圆角方块
    tile = size * tile_ratio * scale
    cx = cy = size / 2
    x0, y0, x1, y1 = cx - tile / 2, cy - tile / 2, cx + tile / 2, cy + tile / 2
    rad = tile * radius_ratio / 0.66 * 0.66
    # 方块渐变
    grad = Image.new('RGBA', (int(tile) + 2, int(tile) + 2), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for y in range(grad.height):
        t = y / max(1, grad.height - 1)
        c = (lerp(94, 46, t), lerp(196, 150, t), lerp(178, 132, t), 255)
        gd.line([(0, y), (grad.width, y)], fill=c)
    mask = Image.new('L', grad.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, grad.width - 1, grad.height - 1], radius=rad, fill=255)
    icon = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    icon.paste(grad, (int(x0), int(y0)), mask)
    # 阴影
    shadow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([x0, y0 + size * 0.018, x1, y1 + size * 0.018], radius=rad, fill=(0, 0, 0, 90))
    img = Image.alpha_composite(img, shadow)
    img = Image.alpha_composite(img, icon)

    d = ImageDraw.Draw(img)
    # 打开的书本（两页）
    book_cy = cy - tile * 0.02
    bw = tile * 0.52
    bh = tile * 0.36
    left = [
        (cx - bw / 2, book_cy - bh / 2 + bh * 0.08),
        (cx - tile * 0.02, book_cy - bh / 2),
        (cx - tile * 0.02, book_cy + bh / 2),
        (cx - bw / 2, book_cy + bh / 2 + bh * 0.10),
    ]
    right = [
        (cx + bw / 2, book_cy - bh / 2 + bh * 0.08),
        (cx + tile * 0.02, book_cy - bh / 2),
        (cx + tile * 0.02, book_cy + bh / 2),
        (cx + bw / 2, book_cy + bh / 2 + bh * 0.10),
    ]
    white = (245, 250, 248, 255)
    soft = (216, 240, 234, 255)
    d.polygon(left, fill=white)
    d.polygon(right, fill=soft)
    # 页内文字线条
    line_col = (46, 120, 110, 170)
    for i in range(3):
        yy = book_cy - bh * 0.22 + i * bh * 0.16
        d.line([(cx - bw * 0.40, yy + 3), (cx - tile * 0.05, yy - 1)], fill=line_col, width=max(2, int(size * 0.008)))
        d.line([(cx + bw * 0.40, yy + 3), (cx + tile * 0.05, yy - 1)], fill=line_col, width=max(2, int(size * 0.008)))
    # 书签丝带
    rx = cx + bw * 0.22
    ry = book_cy - bh / 2 + bh * 0.05
    d.polygon([(rx, ry), (rx + tile * 0.075, ry + tile * 0.012), (rx + tile * 0.075, ry + tile * 0.15),
               (rx + tile * 0.037, ry + tile * 0.115), (rx, ry + tile * 0.15)], fill=(255, 255, 255, 235))
    return img.convert('RGB')


def main():
    base = draw_icon(512, scale=1.0, tile_ratio=0.66)
    base.save(os.path.join(OUT, 'icon-512.png'))
    maskable = draw_icon(512, scale=1.0, tile_ratio=0.56)
    maskable.save(os.path.join(OUT, 'icon-maskable-512.png'))
    base.resize((192, 192), Image.LANCZOS).save(os.path.join(OUT, 'icon-192.png'))
    base.resize((180, 180), Image.LANCZOS).save(os.path.join(OUT, 'icon-180.png'))
    print('icons written to', OUT)


if __name__ == '__main__':
    main()
