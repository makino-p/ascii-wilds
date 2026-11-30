"""Procedural open world: terrain, rivers, lakes, mountains, forests, rocks.

The world is an infinite grid of character cells.  A cell is ASP times taller
than it is wide, so every noise lookup works in "isotropic" coordinates
(px = x, py = y * ASP) to keep circles round on screen.
"""
import numpy as np
from .noise import fbm, hash2, smoothstep, vnoise

ASP = 1.75          # cell height / cell width
CHUNK = 48          # chunk size in cells

# cell kinds
GRASS, SHORT, WATER, BANK, ROCK, SNOW, CANOPY, TRUNK, STONE, FLOWER, PINE, SAND = range(12)
SOLID = np.zeros(16, dtype=bool)
SOLID[[TRUNK, STONE]] = True
SPEED = np.ones(16, dtype=np.float32)
SPEED[WATER] = 0.5
SPEED[ROCK] = 0.8
SPEED[SNOW] = 0.7
SPEED[BANK] = 0.9


def _ords(s):
    return np.array([ord(c) for c in s], dtype=np.int32)


ROCK_RAMP = _ords(" .:-=+*#%@")
STONE_RAMP = _ords(".:;=+*#%@@")
SNOW_RAMP = _ords(" .:-=+*#")
RADIAL = _ords("|/-\\|/-\\")       # line glyph by direction (8 sectors)
SHORT_G = _ords(",.'`\";,'")
BANK_G = _ords(" .  ,  :  '.  ")
FLOWER_G = _ords("*o*.*+")


class Terrain:
    def __init__(self, seed=1337):
        self.seed = seed

    # ------------------------------------------------------------------ fields
    def fields(self, px, py):
        """Large-scale fields at isotropic coords. Returns (elev, water, moist)."""
        s = self.seed
        cont = fbm(px / 520.0, py / 520.0, s, 4)
        mmask = smoothstep(0.50, 0.66, fbm(px / 360.0 + 31.7, py / 360.0 - 12.1, s + 1, 3))
        rid = 1.0 - np.abs(2.0 * fbm(px / 85.0, py / 85.0, s + 2, 5) - 1.0)
        elev = 0.42 + (cont - 0.5) * 1.1 + mmask * (0.04 + 0.62 * rid * rid)

        # meandering rivers = iso-lines of a warped noise field
        wx = px + 110.0 * (fbm(px / 180.0, py / 180.0, s + 3, 2) - 0.5)
        wy = py + 110.0 * (fbm(px / 180.0 + 50.0, py / 180.0, s + 4, 2) - 0.5)
        rv = np.abs(fbm(wx / 650.0, wy / 650.0, s + 5, 3) - 0.5)
        width = 0.0125 * (1.0 - smoothstep(0.50, 0.66, elev))
        width = width * (0.75 + 0.5 * vnoise(px / 140.0, py / 140.0, s + 6))
        river = (width - rv) / 0.0125           # >0 means water
        lake = (0.205 - elev) * 9.0
        water = np.maximum(river, lake)
        moist = fbm(px / 150.0 - 40.0, py / 150.0 + 70.0, s + 7, 3)
        return elev, water, moist

    def forest(self, px, py):
        return fbm(px / 130.0 + 9.0, py / 130.0 - 3.0, self.seed + 8, 3)

    # ---------------------------------------------------------- point queries
    def classify(self, px, py):
        elev, water, _ = self.fields(np.atleast_1d(px).astype(np.float64),
                                     np.atleast_1d(py).astype(np.float64))
        k = np.full(elev.shape, GRASS, dtype=np.uint8)
        k[elev > 0.66] = ROCK
        k[elev > 0.88] = SNOW
        k[water > -0.45] = BANK
        k[water > 0] = WATER
        return k

    # ------------------------------------------------------------------ chunks
    def chunk(self, cx, cy):
        """Generate static render data for one chunk."""
        C = CHUNK
        s = self.seed
        x0, y0 = cx * C, cy * C
        # padded grid for gradients
        gx = np.arange(x0 - 1, x0 + C + 1, dtype=np.float64)
        gy = np.arange(y0 - 1, y0 + C + 1, dtype=np.float64)
        PX, PY = np.meshgrid(gx, gy * ASP)
        elevp, waterp, moistp = self.fields(PX, PY)
        elev = elevp[1:-1, 1:-1]
        water = waterp[1:-1, 1:-1]
        moist = moistp[1:-1, 1:-1]
        # surface normal (moon light from top-left)
        dex = (elevp[1:-1, 2:] - elevp[1:-1, :-2]) * 0.5
        dey = (elevp[2:, 1:-1] - elevp[:-2, 1:-1]) * 0.5 / ASP
        slope = (-dex * 0.8 - dey * 1.0) * 95.0
        relief = np.clip(0.78 + slope, 0.25, 1.6).astype(np.float32)

        IX, IY = np.meshgrid(np.arange(x0, x0 + C), np.arange(y0, y0 + C))
        px = IX.astype(np.float64)
        py = IY.astype(np.float64) * ASP
        r1 = hash2(IX, IY, s + 50)
        r2 = hash2(IX, IY, s + 51)

        kind = np.full((C, C), GRASS, dtype=np.uint8)
        glyph = np.full((C, C), 32, dtype=np.int32)
        fg = np.zeros((C, C, 3), dtype=np.float32)
        bg = np.zeros((C, C, 3), dtype=np.float32)
        emis = np.zeros((C, C), dtype=np.float32)
        ph = (px * 0.13 + py * 0.09 + r1 * 1.3).astype(np.float32)   # wind phase
        lean = ((r2 - 0.5) * 1.4).astype(np.float32)

        # ---------------- grass -------------------------------------------
        meadow = fbm(px / 60.0, py / 60.0, s + 9, 3)
        hue = np.clip(meadow * 1.6 - 0.3, 0, 1)[..., None]
        dark_g = np.array([34, 118, 84], np.float32)
        lite_g = np.array([104, 200, 128], np.float32)
        dry_g = np.array([120, 140, 80], np.float32)
        base = dark_g + (lite_g - dark_g) * hue
        dry = smoothstep(0.55, 0.75, 1.0 - moist)[..., None]
        base = base + (dry_g - base) * dry * 0.6
        base = base * (0.55 + 0.75 * r2[..., None])
        fg[:] = base * relief[..., None]
        bgc = np.array([6, 16, 13], np.float32)
        bg[:] = bgc * (0.6 + 0.6 * relief[..., None])
        short = r1 < 0.30
        kind[short] = SHORT
        glyph[short] = SHORT_G[(r2[short] * len(SHORT_G)).astype(int) % len(SHORT_G)]
        fg[short] *= 0.6
        flw = (r1 > 0.994) | ((r1 > 0.975) & (meadow > 0.62))
        kind[flw] = FLOWER
        fcol = np.array([[210, 60, 55], [235, 200, 70], [225, 225, 235], [170, 110, 220], [240, 130, 60]], np.float32)
        fi = (r2[flw] * len(fcol)).astype(int) % len(fcol)
        fg[flw] = fcol[fi] * 0.85
        glyph[flw] = FLOWER_G[fi]
        emis[flw] = 0.25

        # ---------------- mountains ---------------------------------------
        rock = elev > 0.66
        snow = elev > 0.88 + (r1 - 0.5) * 0.03
        lum = np.clip(relief * (0.55 + 0.35 * r2) * smoothstep(0.62, 0.78, elev + 0.04), 0, 1.3)
        kind[rock] = ROCK
        # hachure strokes follow the contour lines of the terrain
        gmag = np.sqrt(dex * dex + dey * dey) * 200.0
        cang = np.arctan2(dey, dex) + np.pi / 2.0          # contour direction
        sec = ((cang / (np.pi / 4.0)) + 8.5).astype(int) % 4
        contour = _ords("-\\|/")[sec]
        steep = gmag > 0.55
        ri = np.clip((lum * 0.75 * (len(ROCK_RAMP) - 1)).astype(int), 0, len(ROCK_RAMP) - 1)
        rg = np.where(steep & (r1 > 0.25), contour, ROCK_RAMP[ri])
        band = ((elev * 55.0) % 1.0) < 0.12
        rg = np.where(band & (r2 > 0.3), ord('_'), rg)
        glyph[rock] = rg[rock]
        rc = np.array([132, 128, 140], np.float32)
        lit = np.clip(relief, 0.2, 1.6)
        fg[rock] = rc * (0.25 + 0.75 * lit[rock][:, None]) * (0.8 + 0.4 * r2[rock][:, None])
        bg[rock] = np.array([14, 13, 20], np.float32) * (0.3 + lit[rock][:, None])
        fg[rock & band] *= 1.25
        # grassy-rock transition
        trans = (elev > 0.60) & ~rock & (r1 < smoothstep(0.60, 0.66, elev))
        kind[trans] = ROCK
        glyph[trans] = _ords(".:;")[(r2[trans] * 3).astype(int) % 3]
        fg[trans] = rc * 0.5 * relief[trans][:, None]
        kind[snow] = SNOW
        si = np.clip((relief[snow] * 0.6 * (len(SNOW_RAMP) - 1)).astype(int), 0, len(SNOW_RAMP) - 1)
        glyph[snow] = SNOW_RAMP[si]
        fg[snow] = np.array([215, 225, 245], np.float32) * np.clip(relief[snow], 0.4, 1.2)[:, None]
        bg[snow] = np.array([55, 62, 80], np.float32) * np.clip(relief[snow], 0.3, 1.3)[:, None]

        # ---------------- water / banks -----------------------------------
        bank = (water > -0.45) & (elev < 0.66)
        kind[bank] = BANK
        glyph[bank] = BANK_G[(r1[bank] * len(BANK_G)).astype(int) % len(BANK_G)]
        fg[bank] = np.array([46, 52, 44], np.float32) * (0.6 + 0.6 * r2[bank][:, None])
        bg[bank] = np.array([3, 5, 6], np.float32)
        sand = bank & (moist < 0.42) & (water > -0.25)
        kind[sand] = SAND
        glyph[sand] = _ords(".,:'` ")[(r2[sand] * 6).astype(int) % 6]
        fg[sand] = np.array([120, 112, 88], np.float32) * (0.5 + 0.5 * r1[sand][:, None])
        bg[sand] = np.array([22, 20, 16], np.float32)
        wat = water > 0
        kind[wat] = WATER
        depth = np.clip(water / 0.9, 0, 1)
        glyph[wat] = 32
        fg[wat] = np.array([70, 110, 150], np.float32)
        bg[wat] = (np.array([10, 20, 34], np.float32) * (1 - depth[wat][:, None] * 0.6))
        ph[wat] = (px[wat] * 0.21 - py[wat] * 0.05 + r1[wat] * 6.283).astype(np.float32)
        lean[wat] = depth[wat]          # store depth for animation

        # ---------------- trees -------------------------------------------
        self._trees(x0, y0, C, IX, IY, px, py, kind, glyph, fg, bg, emis, ph, r1, elev, water)
        # ---------------- boulders ----------------------------------------
        self._stones(x0, y0, C, px, py, kind, glyph, fg, bg, emis, r1, water)

        return {
            "kind": kind, "glyph": glyph, "fg": fg, "bg": bg, "emis": emis,
            "ph": ph, "lean": lean, "r1": r1,
        }

    # ------------------------------------------------------------- lattices
    def _lattice(self, px, py, G, salt):
        """Feature lattice covering the chunk (+1 border). Returns ids & arrays."""
        tx0 = int(np.floor(px.min() / G)) - 1
        ty0 = int(np.floor(py.min() / G)) - 1
        tx1 = int(np.floor(px.max() / G)) + 2
        ty1 = int(np.floor(py.max() / G)) + 2
        TX, TY = np.meshgrid(np.arange(tx0, tx1), np.arange(ty0, ty1))
        s = self.seed + salt
        L = {
            "hx": hash2(TX, TY, s), "hy": hash2(TX, TY, s + 1),
            "hp": hash2(TX, TY, s + 2), "hs": hash2(TX, TY, s + 3),
        }
        L["cx"] = (TX + 0.15 + 0.7 * L["hx"]) * G
        L["cy"] = (TY + 0.15 + 0.7 * L["hy"]) * G
        return tx0, ty0, L

    # ---------------------------------------------------------------- trees
    def _trees(self, x0, y0, C, IX, IY, px, py, kind, glyph, fg, bg, emis, ph, r1, elev, water):
        G = 11.0
        tx0, ty0, L = self._lattice(px, py, G, 60)
        fden = self.forest(L["cx"], L["cy"])
        el, wa, _ = self.fields(L["cx"], L["cy"])
        prob = smoothstep(0.47, 0.62, fden) * 0.92 + 0.035
        L["ok"] = (L["hp"] < prob) & (wa < -0.55) & (el < 0.70)
        L["pine"] = (el > 0.52) | (L["hs"] < 0.35)
        L["R"] = 3.2 + 3.0 * L["hs"]
        gxi = np.floor(px / G).astype(np.int64) - tx0
        gyi = np.floor(py / G).astype(np.int64) - ty0
        shadow = np.ones(px.shape, np.float32)
        for oy in (-1, 0, 1):
            for ox in (-1, 0, 1):
                iy = gyi + oy
                ix = gxi + ox
                pres = L["ok"][iy, ix]
                if not pres.any():
                    continue
                cx = L["cx"][iy, ix]
                cy = L["cy"][iy, ix]
                hs = L["hs"][iy, ix]
                pine = pres & L["pine"][iy, ix]
                R = L["R"][iy, ix]
                dx = px - cx
                dy = py - cy
                # shadow (cast toward bottom-right)
                sdx = dx - R * 0.55
                sdy = (dy - R * 0.45) * 1.3
                sh = pres & (sdx * sdx + sdy * sdy < (R * 1.05) ** 2)
                shadow[sh] = 0.42
                # trunk
                trunk = pres & (np.abs(dx) < 0.75) & (dy > 0) & (dy < R * 0.55 + 3.2)
                kind[trunk] = TRUNK
                glyph[trunk] = np.where(r1[trunk] < 0.5, ord('|'), ord('l'))
                fg[trunk] = np.array([120, 84, 58], np.float32) * (0.7 + 0.5 * r1[trunk][:, None])
                bg[trunk] = np.array([20, 12, 8], np.float32)
                d = np.sqrt(dx * dx + dy * dy)
                # ---- deciduous canopy: radial strokes
                dec = pres & ~pine
                edge = R * (0.82 + 0.28 * r1)
                can = dec & (d < edge) & (dy < R * 0.55)
                if can.any():
                    ang = np.arctan2(dy[can], dx[can])
                    sec = ((ang / (np.pi / 4.0)) + 8.5).astype(int) % 8
                    g = RADIAL[sec]
                    rr = r1[can]
                    g = np.where(rr < 0.18, ord('*'), g)
                    g = np.where((rr > 0.18) & (rr < 0.26), ord(','), g)
                    nd = d[can] / R[can]
                    lit = np.clip(0.75 + (-dx[can] * 0.6 - dy[can] * 0.8) / R[can] * 0.55
                                  + (1.0 - nd) * 0.25, 0.25, 1.4)
                    kind[can] = CANOPY
                    glyph[can] = g
                    tint = np.where(hs[can] > 0.7, 1.0, 0.0)[:, None]
                    c1 = np.array([70, 170, 150], np.float32)
                    c2 = np.array([110, 175, 110], np.float32)
                    col = c1 + (c2 - c1) * tint
                    fg[can] = col * lit[:, None]
                    bg[can] = np.array([6, 22, 20], np.float32) * lit[:, None]
                    ph[can] = (cx[can] * 0.37 + cy[can] * 0.21).astype(np.float32)
                # ---- pine: stacked triangles
                top = cy - R * 1.35
                hgt = R * 1.9
                fy = (py - top) / hgt                   # 0 top .. 1 bottom
                tier = (fy * 3.0) % 1.0
                halfw = R * (0.25 + 0.75 * fy) * (0.55 + 0.45 * tier)
                pin = pine & (fy >= 0) & (fy <= 1) & (np.abs(dx) < halfw + 0.3)
                if pin.any():
                    sdxp = dx[pin]
                    g = np.where(sdxp < -0.6, ord('/'), np.where(sdxp > 0.6, ord('\\'), ord('^')))
                    g = np.where(r1[pin] < 0.2, ord('A'), g)
                    g = np.where((tier[pin] > 0.85), ord('_'), g)
                    lit = np.clip(0.7 + (-sdxp / R[pin]) * 0.45 + (1 - fy[pin]) * 0.3, 0.3, 1.35)
                    kind[pin] = PINE
                    glyph[pin] = g
                    fg[pin] = np.array([60, 140, 120], np.float32) * lit[:, None]
                    bg[pin] = np.array([4, 18, 16], np.float32) * lit[:, None]
                    ph[pin] = (cx[pin] * 0.37 + cy[pin] * 0.21).astype(np.float32)
        ground = (kind != CANOPY) & (kind != PINE)
        fg[ground] *= shadow[ground][:, None]
        bg[ground] *= shadow[ground][:, None]

    # --------------------------------------------------------------- stones
    def _stones(self, x0, y0, C, px, py, kind, glyph, fg, bg, emis, r1, water):
        G = 9.0
        tx0, ty0, L = self._lattice(px, py, G, 70)
        _, wa, _ = self.fields(L["cx"], L["cy"])
        near = wa > -0.9
        L["ok"] = L["hp"] < np.where(near, 0.10, 0.012)
        L["R"] = 1.2 + 1.6 * L["hs"]
        gxi = np.floor(px / G).astype(np.int64) - tx0
        gyi = np.floor(py / G).astype(np.int64) - ty0
        for oy in (-1, 0, 1):
            for ox in (-1, 0, 1):
                iy = gyi + oy
                ix = gxi + ox
                p2 = L["ok"][iy, ix]
                if not p2.any():
                    continue
                R = L["R"][iy, ix]
                dx = px - L["cx"][iy, ix]
                dy = py - L["cy"][iy, ix]
                # faceted look: blend of L2 and L1 distance
                d = np.sqrt(dx * dx + dy * dy) * 0.7 + (np.abs(dx) + np.abs(dy)) * 0.3
                m = p2 & (d < R)
                if not m.any():
                    continue
                facet = np.floor((np.arctan2(dy[m], dx[m]) + np.pi) / (np.pi / 3.0))
                lit = np.clip(0.55 + (-dx[m] * 0.7 - dy[m] * 0.9) / R[m] * 0.45
                              + (facet % 2) * 0.12, 0.15, 1.2)
                idx = np.clip((lit * (len(STONE_RAMP) - 1)).astype(int), 0, len(STONE_RAMP) - 1)
                kind[m] = STONE
                glyph[m] = STONE_RAMP[idx]
                inwater = water[m] > 0
                col = np.where(inwater[:, None], np.array([175, 190, 210], np.float32),
                               np.array([150, 150, 158], np.float32))
                fg[m] = col * lit[:, None]
                bg[m] = col * 0.12 * lit[:, None]
