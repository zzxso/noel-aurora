"""Compose the four tree-style concept renders into a labelled selection board."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "screenshots" / "tree-styles"
FONTS = Path(r"C:\Windows\Fonts")


def font(name: str, size: int):
    return ImageFont.truetype(str(FONTS / name), size)


OUT_W = 2000
MARGIN = 60
GAP = 40
TILE_W = 920
TILE_H = 575
CARD_H = 682

cn_title = font("msyhbd.ttc", 43)
cn_sub = font("msyh.ttc", 21)
cn_name = font("msyhbd.ttc", 32)
en_name = font("georgiai.ttf", 30)
cn_desc = font("msyh.ttc", 19)
cn_tag = font("msyh.ttc", 17)
cn_kicker = font("msyhbd.ttc", 16)
en_kicker = font("georgia.ttf", 15)
cn_footer = font("msyh.ttc", 21)
en_footer = font("georgia.ttf", 15)
badge_font = font("georgiai.ttf", 35)

CARDS = [
    {
        "letter": "A",
        "file": "A-crystal-aurora.png",
        "name": "冰晶琉璃",
        "en": "CRYSTAL AURORA",
        "desc": "切面玻璃松枝 · 冰蓝 → 雪紫渐变 · 悬垂水晶露珠与细碎霜光",
        "tags": "清冷  ·  高级  ·  雕塑感",
        "glow": (130, 220, 255),
    },
    {
        "letter": "B",
        "file": "B-liquid-gold.png",
        "name": "鎏金丝瀑",
        "en": "LIQUID GOLD",
        "desc": "数百根流金丝线从树冠倾泻 · 缎带层弧 · 暖金珠链与微粉珍珠",
        "tags": "奢华  ·  温暖  ·  丝滑",
        "glow": (255, 205, 130),
    },
    {
        "letter": "C",
        "file": "C-aurora-plumes.png",
        "name": "极光羽衣",
        "en": "AURORA PLUMES",
        "desc": "孔雀羽般逐层展开 · 翡翠青 → 极光紫 → 玫瑰粉 · 羽尖星露",
        "tags": "梦幻  ·  灵动  ·  色彩丰富",
        "glow": (135, 235, 215),
    },
    {
        "letter": "D",
        "file": "D-celestial-lattice.png",
        "name": "星轨钻石",
        "en": "CELESTIAL LATTICE",
        "desc": "星座节点构成切面树 · 阶梯钻石轮廓 · 行星光点与三重原子星环",
        "tags": "极简  ·  未来  ·  几何",
        "glow": (170, 170, 255),
    },
]

HEADER = 194
FOOTER = 110
ROWS = 2
H = HEADER + ROWS * CARD_H + FOOTER - 10


def rounded_mask(size, radius):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return m


board = Image.new("RGB", (OUT_W, H), (4, 7, 15))
draw = ImageDraw.Draw(board)

# quiet deep-space backdrop for the board itself
for y in range(H):
    t = y / max(1, H - 1)
    r = int(4 + 4 * (1 - abs(t - 0.35) * 2))
    g = int(7 + 7 * (1 - abs(t - 0.35) * 2))
    b = int(15 + 13 * (1 - abs(t - 0.35) * 2))
    draw.line((0, y, OUT_W, y), fill=(max(3, r), max(5, g), max(9, b)))

# subtle warm/cool glows
glow = Image.new("RGB", (OUT_W, H), (0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse((OUT_W // 2 - 600, -360, OUT_W // 2 + 600, 320), fill=(38, 27, 24))
gd.ellipse((-420, H - 540, 560, H + 240), fill=(11, 19, 34))
gd.ellipse((OUT_W - 580, H - 470, OUT_W + 380, H + 260), fill=(13, 16, 37))
glow = glow.filter(ImageFilter.GaussianBlur(130))
board = Image.blend(board, Image.composite(glow, board, Image.new("L", (OUT_W, H), 255)), 0.27)
draw = ImageDraw.Draw(board)

# tiny stars in the margins
import random

rng = random.Random(20261221)
for _ in range(150):
    x = rng.randrange(20, OUT_W - 20)
    y = rng.randrange(12, H - 12)
    a = rng.randint(24, 82)
    rr = rng.choice([0, 0, 0, 1])
    draw.ellipse((x - rr, y - rr, x + rr, y + rr), fill=(a + 70, a + 78, a + 86))

# header
draw.text((MARGIN, 42), "STARRY RIVER  ·  TREE STUDY 01", font=en_kicker, fill=(201, 170, 118))
draw.text((MARGIN, 66), "星河篇 · 圣诞树造型提案", font=cn_kicker, fill=(156, 142, 122))
draw.text((MARGIN, 94), "四款星河圣诞树，你想把哪一棵留在星河里？", font=cn_title, fill=(246, 231, 202))
draw.text((MARGIN, 153), "同一片星夜、同一组底部金蓝星池与树顶星环，只比较树体本身的造型与光感。", font=cn_sub, fill=(156, 164, 180))
draw.line((MARGIN, 183, OUT_W - MARGIN, 183), fill=(75, 65, 48), width=1)
draw.line((MARGIN, 183, MARGIN + 110, 183), fill=(230, 194, 131), width=2)

# cards
for index, card in enumerate(CARDS):
    col = index % 2
    row = index // 2
    x = MARGIN + col * (TILE_W + GAP)
    y = HEADER + row * CARD_H

    art = Image.open(SRC / card["file"]).convert("RGB").resize((TILE_W, TILE_H), Image.Resampling.LANCZOS)
    mask = rounded_mask((TILE_W, TILE_H), 18)
    # soft colored halo under the tile
    halo = Image.new("RGBA", (OUT_W, H), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    c = card["glow"]
    hd.rounded_rectangle((x - 7, y - 7, x + TILE_W + 7, y + TILE_H + 7), radius=24, fill=(*c, 56))
    halo = halo.filter(ImageFilter.GaussianBlur(22))
    board = Image.alpha_composite(board.convert("RGBA"), halo).convert("RGB")
    draw = ImageDraw.Draw(board)
    board.paste(art, (x, y), mask)
    # fine gold border
    draw.rounded_rectangle((x, y, x + TILE_W - 1, y + TILE_H - 1), radius=18, outline=(172, 147, 105), width=1)
    draw.rounded_rectangle((x + 1, y + 1, x + TILE_W - 2, y + TILE_H - 2), radius=17, outline=(26, 33, 48), width=1)

    # glass letter badge
    bx, by, br = x + 37, y + 36, 25
    draw.ellipse((bx - br, by - br, bx + br, by + br), fill=(5, 8, 16), outline=(213, 177, 118), width=1)
    bb = draw.textbbox((0, 0), card["letter"], font=badge_font)
    draw.text((bx - (bb[2] + bb[0]) / 2, by - (bb[3] + bb[1]) / 2 - 1), card["letter"], font=badge_font, fill=(250, 222, 173))
    # small right-top tag
    tag = f"0{index + 1} / 04"
    tb = draw.textbbox((0, 0), tag, font=en_kicker)
    draw.rounded_rectangle((x + TILE_W - 98, y + 22, x + TILE_W - 22, y + 50), radius=14, fill=(4, 8, 16), outline=(75, 85, 102), width=1)
    draw.text((x + TILE_W - 60 - (tb[2] - tb[0]) / 2, y + 30), tag, font=en_kicker, fill=(184, 184, 188))

    ly = y + TILE_H + 17
    draw.text((x + 3, ly), card["name"], font=cn_name, fill=(245, 230, 202))
    nb = draw.textbbox((0, 0), card["name"], font=cn_name)
    draw.text((x + 18 + nb[2], ly + 3), card["en"], font=en_name, fill=(186, 155, 108))
    tag_w = draw.textbbox((0, 0), card["tags"], font=cn_tag)
    draw.text((x + TILE_W - 4 - tag_w[2], ly + 8), card["tags"], font=cn_tag, fill=(144, 151, 166))
    draw.text((x + 4, ly + 47), card["desc"], font=cn_desc, fill=(170, 177, 190))

# footer
fy = H - FOOTER + 8
draw.line((MARGIN, fy - 16, OUT_W - MARGIN, fy - 16), fill=(55, 51, 47), width=1)
draw.text((MARGIN, fy + 8), "选定后告诉我 A / B / C / D；也可以混搭，例如「A 的冰晶切面 + B 的鎏金配色」。", font=cn_footer, fill=(221, 204, 172))
ft = "NOËL · STARRY RIVER   /   CONCEPT BOARD"
fb = draw.textbbox((0, 0), ft, font=en_footer)
draw.text((OUT_W - MARGIN - fb[2], fy + 15), ft, font=en_footer, fill=(122, 119, 119))

out = SRC / "tree-options-sheet.jpg"
board.save(out, quality=93, subsampling=0)
print("wrote", out, board.size)
