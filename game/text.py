"""Glyph table: 256 codes shared by the Python engine and the WebGL font atlas."""

_EXTRA = "·—←→↑↓█░▒▓●○◆♦★☾"
ATLAS = "".join(chr(i) if 32 <= i < 127 else " " for i in range(128))
ATLAS += "".join(chr(0x410 + i) for i in range(64))          # А..я
ATLAS += _EXTRA
ATLAS = ATLAS.ljust(256)

_CODE = {ch: i for i, ch in enumerate(ATLAS) if i >= 32 and ch != " "}
_CODE[" "] = 32
_CODE["Ё"] = _CODE["Е"]
_CODE["ё"] = _CODE["е"]


def code(ch):
    return _CODE.get(ch, 63)


def codes(s):
    return [code(c) for c in s]


def draw_text(glyph, fg, bg, x, y, s, color, bgcolor=None, emis=None, e=0.0):
    rows, cols = glyph.shape
    if y < 0 or y >= rows:
        return
    for i, ch in enumerate(s):
        xx = x + i
        if 0 <= xx < cols:
            glyph[y, xx] = code(ch)
            fg[y, xx] = color
            if bgcolor is not None:
                bg[y, xx] = bgcolor
            if emis is not None:
                emis[y, xx] = e


def draw_box(glyph, fg, bg, x0, y0, w, h, color, fill=(4, 8, 10), style="+-|"):
    rows, cols = glyph.shape
    xa, xb = max(0, x0), min(cols, x0 + w)
    ya, yb = max(0, y0), min(rows, y0 + h)
    if xa >= xb or ya >= yb:
        return
    glyph[ya:yb, xa:xb] = 32
    bg[ya:yb, xa:xb] = fill
    c, hz, vt = style
    for xx in range(xa, xb):
        for yy in (y0, y0 + h - 1):
            if ya <= yy < yb:
                glyph[yy, xx] = ord(hz)
                fg[yy, xx] = color
    for yy in range(ya, yb):
        for xx in (x0, x0 + w - 1):
            if xa <= xx < xb:
                glyph[yy, xx] = ord(vt)
                fg[yy, xx] = color
    for xx, yy in ((x0, y0), (x0 + w - 1, y0), (x0, y0 + h - 1), (x0 + w - 1, y0 + h - 1)):
        if xa <= xx < xb and ya <= yy < yb:
            glyph[yy, xx] = ord(c)
            fg[yy, xx] = color


LOGO = [
    r"    ___   _____ ______________   _       ________    ____  _____",
    r"   /   | / ___// ____/  _/  _/  | |     / /  _/ /   / __ \/ ___/",
    r"  / /| | \__ \/ /    / / / /    | | /| / // // /   / / / /\__ \ ",
    r" / ___ |___/ / /____/ /_/ /     | |/ |/ // // /___/ /_/ /___/ / ",
    r"/_/  |_/____/\____/___/___/     |__/|__/___/_____/_____//____/  ",
]
