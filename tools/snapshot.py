"""Render engine frames to PNG with Pillow (for previews / debugging).

usage: python tools/snapshot.py out.png [menu|samurai|knight] [cols rows] [frames] [day]
"""
import sys
import os
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from game.engine import Game          # noqa: E402
from game.text import ATLAS           # noqa: E402

FONT = "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf"


def atlas(cw, ch):
    font = ImageFont.truetype(FONT, int(ch * 0.78))
    tiles = []
    for c in ATLAS:
        im = Image.new("L", (cw, ch), 0)
        d = ImageDraw.Draw(im)
        if c.strip():
            d.text((cw / 2, ch / 2), c, font=font, fill=255, anchor="mm")
        tiles.append(np.asarray(im, np.float32) / 255.0)
    return np.stack(tiles)


def to_image(game, cw=8, ch=14, tiles=None):
    tiles = atlas(cw, ch) if tiles is None else tiles
    fgb, bgb = game.out_fg, game.out_bg
    rows, cols = fgb.shape[:2]
    a = tiles[fgb[..., 3]]                       # rows, cols, ch, cw
    fg = fgb[..., :3].astype(np.float32)[:, :, None, None, :]
    bg = bgb[..., :3].astype(np.float32)[:, :, None, None, :]
    px = bg + (fg - bg) * a[..., None]
    img = px.transpose(0, 2, 1, 3, 4).reshape(rows * ch, cols * cw, 3)
    # glow
    em = (fgb[..., :3].astype(np.float32) * (bgb[..., 3:4] / 255.0))
    glow = Image.fromarray(np.clip(em, 0, 255).astype(np.uint8)).resize((cols * cw, rows * ch), Image.BILINEAR)
    glow = np.asarray(glow.filter(ImageFilter.GaussianBlur(ch * 0.9)), np.float32)
    img = img + glow * 0.9
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


if __name__ == "__main__":
    out = sys.argv[1]
    mode = sys.argv[2] if len(sys.argv) > 2 else "samurai"
    cols = int(sys.argv[3]) if len(sys.argv) > 3 else 200
    rows = int(sys.argv[4]) if len(sys.argv) > 4 else 70
    frames = int(sys.argv[5]) if len(sys.argv) > 5 else 30
    g = Game()
    g.resize(cols, rows)
    if mode != "menu":
        g.choose(0 if mode == "samurai" else 1)
    if len(sys.argv) > 6:
        g.tod = g.tod_target = 1.0
    t0 = time.time()
    for i in range(frames):
        ev = ""
        dx = 1.0 if i < frames - 8 else 0.0
        if i == frames - 4 and mode != "menu":
            ev = "attack"
        g.step(1 / 30, dx, 0.0, 0, ev)
    print("avg frame ms", (time.time() - t0) / frames * 1000)
    t0 = time.time()
    for i in range(10):
        g.render()
    print("render ms", (time.time() - t0) / 10 * 1000)
    to_image(g).save(out)
