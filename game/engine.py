"""ASCII WILDS – core game: world streaming, animation, hero, effects, UI.

The engine renders into two RGBA uint8 buffers of shape (rows, cols, 4):
    out_fg = (r, g, b, glyph_code)
    out_bg = (r, g, b, emission)
which the WebGL front-end (or the terminal front-end) turns into pixels.
"""
import math
import random

import numpy as np

from .noise import fbm, smoothstep
from .world import (Terrain, ASP, CHUNK, GRASS, SHORT, WATER, BANK, ROCK, SNOW,
                    CANOPY, STONE, FLOWER, PINE, SOLID, SPEED)
from .sprites import HEROES, bake_hero
from .text import draw_text, draw_box, LOGO

GRASS_G = np.array([ord(c) for c in "\\\\\\||///"], np.int32)
MOON_RAMP = np.array([ord(c) for c in ".:-=+*#%@@"], np.int32)
WATER_SPARK = np.array([ord(c) for c in "o0O.*o"], np.int32)
FIELDS = ("kind", "glyph", "fg", "bg", "emis", "ph", "lean", "r1")
MARGIN = 40


def _ease(p):
    return 1 - (1 - p) ** 3


class Particle:
    __slots__ = ("x", "y", "vx", "vy", "life", "max", "g", "col", "e", "kind", "drag")

    def __init__(self, x, y, vx, vy, life, g, col, e=0.6, kind="p", drag=0.9):
        self.x, self.y, self.vx, self.vy = x, y, vx, vy
        self.life = self.max = life
        self.g, self.col, self.e, self.kind, self.drag = g, col, e, kind, drag


class Game:
    def __init__(self, seed=1337):
        self.seed = seed
        self.terrain = Terrain(seed)
        self.chunks = {}
        self.canvas = None
        self.t = 0.0
        self.state = "menu"
        self.choice = 0
        self.hero_key = None
        self.hero = None
        self.tod = 0.0            # 0 = night, 1 = day
        self.tod_target = 0.0
        self.show_map = False
        self.show_help = True
        self.help_timer = 14.0
        self.particles = []
        self.ghosts = []
        self.fireflies = []
        self.cut = {}
        self.attack_t = -1.0
        self.attack_dir = 1
        self.attack_queue = False
        self.dash_t = -1.0
        self.dash_cd = 0.0
        self.facing = 1
        self.moving = False
        self.walk_phase = 0.0
        self.vx = self.vy = 0.0
        self.px, self.py = self._find_spawn()
        self.menu_pan = 0.0
        self.cols = self.rows = 0
        self.touch = False
        self.resize(160, 60)

    # ------------------------------------------------------------------ setup
    def _find_spawn(self):
        """Spawn on grass close to a river near the origin."""
        rng = np.random.default_rng(self.seed)
        best = None
        for radius in (200, 500, 1200, 3000):
            xs = rng.uniform(-radius, radius, 3000)
            ys = rng.uniform(-radius, radius, 3000)
            k = self.terrain.classify(xs, ys * ASP)
            el, _, _ = self.terrain.fields(xs, ys * ASP)
            k[el > 0.5] = ROCK
            k2 = self.terrain.classify(xs + 14, ys * ASP)
            k3 = self.terrain.classify(xs - 14, (ys + 4) * ASP)
            ok = (k == GRASS) & ((k2 == WATER) | (k3 == WATER))
            if ok.any():
                i = int(np.argmax(ok))
                best = (float(xs[i]), float(ys[i]))
                break
        if best is None:
            best = (0.0, 0.0)
        return best

    def resize(self, cols, rows):
        cols, rows = int(max(20, cols)), int(max(12, rows))
        if (cols, rows) == (self.cols, self.rows):
            return
        self.cols, self.rows = cols, rows
        self.out_fg = np.zeros((rows, cols, 4), np.uint8)
        self.out_bg = np.zeros((rows, cols, 4), np.uint8)
        self.canvas = None
        # screen-space helpers
        self.sx = np.arange(cols, dtype=np.float32)[None, :]
        self.sy = np.arange(rows, dtype=np.float32)[:, None]
        # hero light falloff (the hero always sits at the same screen spot)
        hx = cols / 2.0
        hy = rows * 0.56 - 4.0
        dx = (self.sx - hx) / 26.0
        dy = (self.sy - hy) * ASP / 26.0
        self.lmap = np.exp(-(dx * dx + dy * dy)).astype(np.float32)
        self._hud_cache = {}

    def choose(self, idx):
        self.hero_key = ("samurai", "knight")[idx]
        self.hero = HEROES[self.hero_key]
        self.spr = bake_hero(self.hero_key)
        self.state = "play"
        self.help_timer = 14.0
        self.show_help = True

    # --------------------------------------------------------- chunk streaming
    def _get_chunk(self, cx, cy):
        c = self.chunks.get((cx, cy))
        if c is None:
            c = self.terrain.chunk(cx, cy)
            self.chunks[(cx, cy)] = c
            if len(self.chunks) > 160:
                self._evict(cx, cy)
        return c

    def _evict(self, cx, cy):
        far = sorted(self.chunks, key=lambda k: -(abs(k[0] - cx) + abs(k[1] - cy)))
        for k in far[:24]:
            del self.chunks[k]

    def _ensure_canvas(self, camx, camy):
        cv = self.canvas
        if cv is not None:
            if (camx - cv["x0"] >= 4 and camy - cv["y0"] >= 4 and
                    camx + self.cols <= cv["x0"] + cv["w"] - 4 and
                    camy + self.rows <= cv["y0"] + cv["h"] - 4):
                return cv
        cx0 = (camx - MARGIN) // CHUNK
        cy0 = (camy - MARGIN) // CHUNK
        cx1 = (camx + self.cols + MARGIN) // CHUNK + 1
        cy1 = (camy + self.rows + MARGIN) // CHUNK + 1
        nw, nh = (cx1 - cx0) * CHUNK, (cy1 - cy0) * CHUNK
        cv = {"x0": cx0 * CHUNK, "y0": cy0 * CHUNK, "w": nw, "h": nh}
        first = self._get_chunk(cx0, cy0)
        for f in FIELDS:
            a = first[f]
            cv[f] = np.empty((nh, nw) + a.shape[2:], a.dtype)
        for cy in range(cy0, cy1):
            for cx in range(cx0, cx1):
                ch = self._get_chunk(cx, cy)
                oy, ox = (cy - cy0) * CHUNK, (cx - cx0) * CHUNK
                for f in FIELDS:
                    cv[f][oy:oy + CHUNK, ox:ox + CHUNK] = ch[f]
        self.canvas = cv
        return cv

    def _prefetch(self, camx, camy):
        """Generate at most one missing chunk per frame around the view."""
        pad = MARGIN + CHUNK
        cx0 = (camx - pad) // CHUNK
        cy0 = (camy - pad) // CHUNK
        cx1 = (camx + self.cols + pad) // CHUNK
        cy1 = (camy + self.rows + pad) // CHUNK
        mx, my = (cx0 + cx1) / 2, (cy0 + cy1) / 2
        missing = [(cx, cy) for cy in range(cy0, cy1 + 1) for cx in range(cx0, cx1 + 1)
                   if (cx, cy) not in self.chunks]
        if missing:
            missing.sort(key=lambda k: abs(k[0] - mx) + abs(k[1] - my))
            self._get_chunk(*missing[0])

    def kind_at(self, x, y):
        cv = self.canvas
        if cv is None:
            return int(self.terrain.classify(np.array([x]), np.array([y * ASP]))[0])
        ix, iy = int(math.floor(x)) - cv["x0"], int(math.floor(y)) - cv["y0"]
        if 0 <= ix < cv["w"] and 0 <= iy < cv["h"]:
            return int(cv["kind"][iy, ix])
        return int(self.terrain.classify(np.array([x]), np.array([y * ASP]))[0])

    # ------------------------------------------------------------------ input
    def step(self, dt, dx, dy, held, events):
        """Advance one frame. events: comma separated string of key events."""
        dt = min(max(dt, 0.0), 0.1)
        self.t += dt
        evs = [e for e in str(events).split(",") if e]
        if self.state == "menu":
            self._menu_input(evs)
            self.menu_pan += dt
        else:
            self._play_input(dt, dx, dy, int(held), evs)
        self.tod += (self.tod_target - self.tod) * min(1.0, dt * 0.6)
        self._update_particles(dt)
        self.render()

    def _menu_input(self, evs):
        for e in evs:
            if e in ("left", "a"):
                self.choice = 0
            elif e in ("right", "d"):
                self.choice = 1
            elif e in ("enter", "space", "attack"):
                self.choose(self.choice)
                return
            elif e.startswith("click:"):
                x, y = (int(v) for v in e[6:].split(":"))
                idx = 0 if x < self.cols // 2 else 1
                if self.choice == idx or y > 0:
                    self.choose(idx)
                    return

    def _play_input(self, dt, dx, dy, held, evs):
        h = self.hero
        for e in evs:
            if e == "attack":
                if self.attack_t < 0:
                    self._start_attack()
                else:
                    self.attack_queue = True
            elif e == "dash" and self.dash_cd <= 0:
                self.dash_t = 0.0
                self.dash_cd = 0.55
            elif e == "t":
                self.tod_target = 0.0 if self.tod_target > 0.5 else 1.0
            elif e == "m":
                self.show_map = not self.show_map
            elif e == "h":
                self.show_help = not self.show_help
                self.help_timer = 1e9
            elif e == "esc":
                self.state = "menu"
                return
        mag = math.hypot(dx, dy)
        if mag > 1:
            dx, dy = dx / mag, dy / mag
        speed = 15.0 * h["speed"]
        if self.attack_t >= 0:
            speed *= 0.35
        self.dash_cd -= dt
        if self.dash_t >= 0:
            self.dash_t += dt
            if self.dash_t > 0.18:
                self.dash_t = -1.0
            else:
                if mag < 0.1:
                    dx, dy = float(self.facing), 0.0
                speed = 62.0 * h["dash"]
                if random.random() < 0.9:
                    self.ghosts.append([self.px, self.py, self.facing, 0.35])
        k = self.kind_at(self.px, self.py)
        speed *= float(SPEED[k])
        tvx, tvy = dx * speed, dy * speed / ASP
        a = 1.0 - math.exp(-dt * (30.0 if self.dash_t >= 0 else 14.0))
        self.vx += (tvx - self.vx) * a
        self.vy += (tvy - self.vy) * a
        nx, ny = self.px + self.vx * dt, self.py + self.vy * dt
        if not SOLID[self.kind_at(nx, self.py)]:
            self.px = nx
        if not SOLID[self.kind_at(self.px, ny)]:
            self.py = ny
        if abs(dx) > 0.15:
            self.facing = 1 if dx > 0 else -1
        sp = math.hypot(self.vx, self.vy * ASP)
        self.moving = sp > 2.0
        if self.moving:
            self.walk_phase += dt * sp * 0.55
            k = self.kind_at(self.px, self.py)
            if k == WATER and random.random() < dt * 14:
                self._ripple(self.px + random.uniform(-1, 1), self.py)
            elif k in (GRASS, SHORT, FLOWER) and random.random() < dt * 8:
                self.particles.append(Particle(self.px + random.uniform(-2, 2), self.py,
                                               random.uniform(-3, 3), random.uniform(-3, -1),
                                               0.5, ord(random.choice(",'`")), (90, 170, 110), 0.1))
        # attack progression
        if self.attack_t >= 0:
            self.attack_t += dt
            if self.attack_t > h["slash_t"] + 0.08:
                self.attack_t = -1.0
                if self.attack_queue:
                    self.attack_queue = False
                    self._start_attack()
        if self.help_timer < 1e8:
            self.help_timer -= dt
            if self.help_timer < 0:
                self.show_help = False
                self.help_timer = 1e9

    def _start_attack(self):
        self.attack_t = 0.0
        self.attack_dir = -self.attack_dir
        self._slash_hits()

    # ----------------------------------------------------------------- slash
    def _slash_geometry(self):
        r0, r1 = self.hero["slash_r"]
        cx = self.px - self.facing * 1.5
        cy = self.py - 5.0
        if self.attack_dir > 0:
            a0, a1 = -1.45, 1.25
        else:
            a0, a1 = 1.25, -1.45
        return cx, cy, r0, r1, a0, a1

    def _slash_hits(self):
        cx, cy, r0, r1, a0, a1 = self._slash_geometry()
        f = self.facing
        col_s = self.hero["slash"][0]
        for i in range(70):
            a = a0 + (a1 - a0) * (i / 69.0)
            for r in (r0 + 1, (r0 + r1) / 2, r1):
                x = cx + f * math.cos(a) * r
                y = cy + math.sin(a) * r / ASP
                ix, iy = int(x), int(y)
                k = self.kind_at(x, y)
                if k in (GRASS, SHORT, FLOWER):
                    self.cut[(ix, iy)] = self.t
                    if random.random() < 0.25:
                        self.particles.append(Particle(x, y, f * random.uniform(4, 16), random.uniform(-8, 2),
                                                       random.uniform(0.4, 0.9), ord(random.choice("',`/\\|")),
                                                       (100, 190, 120) if k != FLOWER else (220, 90, 80),
                                                       0.2, drag=0.88))
                elif k in (CANOPY, PINE) and random.random() < 0.12:
                    self.particles.append(Particle(x, y, f * random.uniform(2, 9), random.uniform(-2, 4),
                                                   random.uniform(1.0, 2.0), ord(random.choice("*,'")),
                                                   (110, 190, 150), 0.25, kind="leaf", drag=0.95))
                elif (k == STONE and random.random() < 0.3) or (k == ROCK and random.random() < 0.04):
                    for _ in range(3):
                        self.particles.append(Particle(x, y, random.uniform(-14, 14), random.uniform(-10, 4),
                                                       random.uniform(0.2, 0.45), ord(random.choice("*.+")),
                                                       (255, 220, 140), 1.0, drag=0.85))
                elif k == WATER and random.random() < 0.15:
                    self.particles.append(Particle(x, y, f * random.uniform(2, 8), random.uniform(-9, -3),
                                                   random.uniform(0.3, 0.6), ord(random.choice("o.'")),
                                                   (200, 225, 255), 0.7, drag=0.9))
        for _ in range(6):
            a = random.uniform(min(a0, a1), max(a0, a1))
            r = r1 + random.uniform(-0.5, 1)
            x = cx + f * math.cos(a) * r
            y = cy + math.sin(a) * r / ASP
            self.particles.append(Particle(x, y, f * math.cos(a) * 10, math.sin(a) * 4,
                                           random.uniform(0.2, 0.5), ord(random.choice(".*'+")),
                                           col_s, 1.0, drag=0.86))

    def _ripple(self, x, y):
        self.particles.append(Particle(x, y, 0, 0, 0.9, ord("o"), (170, 200, 235), 0.4, kind="ripple"))

    # ------------------------------------------------------------- particles
    def _update_particles(self, dt):
        keep = []
        for p in self.particles:
            p.life -= dt
            if p.life <= 0:
                continue
            p.x += p.vx * dt
            p.y += p.vy * dt
            d = p.drag ** (dt * 60)
            p.vx *= d
            p.vy *= d
            if p.kind == "leaf":
                p.vy += dt * 1.2
                p.vx += math.sin(self.t * 3 + p.max * 9) * dt * 6
            keep.append(p)
        self.particles = keep[-500:]
        g = []
        for gh in self.ghosts:
            gh[3] -= dt
            if gh[3] > 0:
                g.append(gh)
        self.ghosts = g
        # regrow cut grass
        if self.cut and random.random() < 0.05:
            old = [k for k, v in self.cut.items() if self.t - v > 25]
            for k in old:
                del self.cut[k]

    def _fireflies(self, camx, camy, night):
        want = int(46 * night)
        ff = self.fireflies
        cols, rows = self.cols, self.rows
        while len(ff) < want:
            ff.append([camx + random.uniform(0, cols), camy + random.uniform(0, rows),
                       random.uniform(0, 6.28), random.uniform(0.6, 1.4)])
        if len(ff) > want:
            del ff[want:]
        t = self.t
        for f in ff:
            f[0] += math.sin(t * 0.7 * f[3] + f[2] * 3) * 0.08 + math.sin(t * 0.31 + f[2]) * 0.05
            f[1] += math.cos(t * 0.6 * f[3] + f[2] * 2) * 0.04
            if not (camx - 10 < f[0] < camx + cols + 10 and camy - 6 < f[1] < camy + rows + 6):
                f[0] = camx + random.uniform(0, cols)
                f[1] = camy + random.uniform(0, rows)

    # ================================================================= RENDER
    def render(self):
        cols, rows = self.cols, self.rows
        if self.state == "menu":
            ox = math.sin(self.menu_pan * 0.05) * 30.0
            camx = int(self.px - cols / 2 + ox)
            camy = int(self.py - rows * 0.55)
        else:
            camx = int(round(self.px - cols / 2))
            camy = int(round(self.py - rows * 0.56))
        self.camx, self.camy = camx, camy
        cv = self._ensure_canvas(camx, camy)
        self._prefetch(camx, camy)
        vx0, vy0 = camx - cv["x0"], camy - cv["y0"]
        sl = (slice(vy0, vy0 + rows), slice(vx0, vx0 + cols))
        kind = cv["kind"][sl]
        glyph = cv["glyph"][sl].copy()
        fg = cv["fg"][sl].copy()
        bg = cv["bg"][sl].copy()
        emis = cv["emis"][sl].copy()
        ph = cv["ph"][sl]
        lean = cv["lean"][sl]
        r1 = cv["r1"][sl]
        t = self.t
        wx = self.sx + camx
        wy = self.sy + camy
        night = 1.0 - self.tod

        # ---- wind over grass (full-array ops: cheaper than masks in wasm) ----
        gust = np.sin(t * 0.8 + wx * 0.045 - wy * 0.11) * np.sin(t * 0.33 + wy * 0.05 + wx * 0.01)
        gpos = np.maximum(gust, 0.0)
        s1 = np.sin(ph + np.float32(t * 2.1))
        isg = kind == GRASS
        v = lean + s1 * 0.35 + gust * 0.9
        idx = ((v + 1.3) * (len(GRASS_G) / 2.6)).astype(np.int32)
        np.clip(idx, 0, len(GRASS_G) - 1, out=idx)
        glyph = np.where(isg, GRASS_G[idx], glyph)
        if self.state == "play":
            # grass bends away from the hero's feet
            fx, fy = int(round(self.px - camx)), int(round(self.py - camy))
            ya, yb, xa, xb = max(0, fy - 2), min(rows, fy + 3), max(0, fx - 4), min(cols, fx + 5)
            if ya < yb and xa < xb:
                sub = isg[ya:yb, xa:xb]
                side = np.where(np.arange(xa, xb) < fx, ord('\\'), ord('/'))[None, :]
                gsub = glyph[ya:yb, xa:xb]
                gsub[sub] = np.broadcast_to(side, sub.shape)[sub]
        # ---- lighting / sheen multiplier ---------------------------------
        amb = 0.9 + 0.85 * self.tod
        if self.state == "play":
            mul = self.lmap * np.float32(0.55 * night) + np.float32(amb)
        else:
            mul = np.full((rows, cols), amb, np.float32)
        ist = (kind == CANOPY) | (kind == PINE)
        sheen = np.where(isg, 1.0 + 0.45 * gpos, 1.0)
        sheen = np.where(ist, 1.0 + 0.12 * s1 + 0.2 * gpos, sheen)
        mul = mul * sheen
        # ---- water ----------------------------------------------------------
        m = kind == WATER
        if m.any():
            self._water(m, glyph, fg, bg, emis, ph, lean, r1, wx, wy, t, night)
        # ---- cut grass ------------------------------------------------------
        if self.cut:
            for (cx, cy), tc in self.cut.items():
                x, y = cx - camx, cy - camy
                if 0 <= x < cols and 0 <= y < rows and kind[y, x] in (GRASS, SHORT, FLOWER):
                    glyph[y, x] = 46 if (cx + cy) & 1 else 44
                    fg[y, x] *= 0.45
        tint = np.array([0.82, 0.95, 1.12], np.float32) * night + \
            np.array([1.08, 1.04, 0.92], np.float32) * self.tod
        lt = mul[..., None] * tint
        fg *= lt
        bg *= lt
        if self.tod > 0.01:
            bg += fg * (0.10 * self.tod)

        # ---- fireflies ------------------------------------------------------
        self._fireflies(camx, camy, night)
        for f in self.fireflies:
            x, y = int(f[0] - camx), int(f[1] - camy)
            if 0 <= x < cols and 0 <= y < rows:
                b = 0.5 + 0.5 * math.sin(t * 2.5 * f[3] + f[2] * 5)
                if b > 0.3:
                    glyph[y, x] = 42 if b > 0.8 else 46
                    fg[y, x] = (230 * b + 25, 235 * b + 20, 120 * b)
                    emis[y, x] = b

        if self.state == "play":
            self._draw_play(glyph, fg, bg, emis, kind, camx, camy)
        else:
            self._draw_menu(glyph, fg, bg, emis)
        self._pack(glyph, fg, bg, emis)

    # ------------------------------------------------------------------ water
    def _water(self, m, glyph, fg, bg, emis, ph, lean, r1, wx, wy, t, night):
        shape = m.shape
        WX = np.broadcast_to(wx, shape)[m]
        WY = np.broadcast_to(wy, shape)[m]
        r = r1[m]
        depth = lean[m]
        p = ph[m]
        wave = np.sin(WX * 0.33 + WY * 0.55 - t * 1.7 + p * 0.35) + \
            0.6 * np.sin(WX * 0.11 - WY * 0.9 + t * 1.1)
        g = np.full(r.shape, 32, np.int32)
        col = np.empty((r.size, 3), np.float32)
        col[:] = (60, 95, 140)
        e = np.zeros(r.shape, np.float32)
        rip = wave > 1.05
        g[rip] = np.where(r[rip] < 0.5, ord('~'), ord('-'))
        col[rip] *= 0.85
        flow = (r * 7.31 + t * 0.22 + WY * 0.01) % 1.0
        spark = flow > 0.955
        g[spark] = WATER_SPARK[(r[spark] * 97).astype(np.int32) % len(WATER_SPARK)]
        sb = (0.6 + 0.4 * np.sin((flow[spark] - 0.955) / 0.045 * np.pi))[:, None]
        col[spark] = np.array([210, 228, 250], np.float32) * sb
        e[spark] = 0.55
        shore = (depth < 0.12) & (np.sin(t * 2.3 + p * 2.0 + r * 4.0) > 0.4)
        g[shore] = np.where(r[shore] < 0.5, ord('o'), ord('.'))
        col[shore] = (150, 175, 200)
        e[shore] = 0.15
        glyph[m] = g
        fg[m] = col
        emis[m] = e
        # ---- reflection of the moon (or sun) on the water surface ----------
        mb = self._moon_box()
        ya, yb, xa, xb = mb["box"]
        wm = m[ya:yb, xa:xb]
        if not wm.any():
            return
        wob = np.sin(mb["sy"] * 0.9 + t * 2.2) * (0.9 / mb["R"])
        dx = mb["dx"] + wob
        d2 = dx * dx + mb["dy2"]
        disc = wm & (d2 < 1.0)
        halo = wm & (d2 < 2.6) & ~disc
        gs, fs, bs, es = glyph[ya:yb, xa:xb], fg[ya:yb, xa:xb], bg[ya:yb, xa:xb], emis[ya:yb, xa:xb]
        if disc.any():
            if night > 0.5:
                limb = np.sqrt(np.clip(1.0 - d2[disc], 0, 1))
                b = np.clip((0.55 + 0.45 * limb) * mb["tex"][disc], 0.05, 1.0)
                b = b * (0.85 + 0.15 * np.sin(mb["sy"][:, 0][np.nonzero(disc)[0]] * 1.3 + t * 3.0))
                gs[disc] = MOON_RAMP[(b * (len(MOON_RAMP) - 1)).astype(np.int32)]
                fs[disc] = np.array([215, 222, 235], np.float32) * (0.4 + 0.7 * b[:, None])
                bs[disc] = np.array([30, 38, 52], np.float32) * b[:, None]
                es[disc] = 0.35 * b
            else:
                rr = r1[ya:yb, xa:xb][disc]
                gs[disc] = np.where(rr < 0.5, ord('*'), ord('o'))
                fs[disc] = (255, 240, 200)
                bs[disc] = (120, 110, 80)
                es[disc] = 0.9
        if halo.any():
            hb = (1.0 - (d2[halo] - 1.0) / 1.6)[:, None]
            fs[halo] += np.array([60, 70, 90], np.float32) * hb
            bs[halo] += np.array([12, 16, 24], np.float32) * hb

    def _moon_box(self):
        mb = getattr(self, "_mb", None)
        if mb is not None and mb["size"] == (self.cols, self.rows):
            return mb
        cols, rows = self.cols, self.rows
        mx, my = cols * 0.70, rows * 0.30
        R = min(cols, rows * ASP) * 0.15
        hw, hh = R * 1.7, R * 1.7 / ASP
        ya, yb = max(0, int(my - hh)), min(rows, int(my + hh) + 1)
        xa, xb = max(0, int(mx - hw)), min(cols, int(mx + hw) + 1)
        sx = np.arange(xa, xb, dtype=np.float32)[None, :]
        sy = np.arange(ya, yb, dtype=np.float32)[:, None]
        dx = (sx - mx) / R
        dy = (sy - my) * ASP / R
        DX, DY = np.broadcast_arrays(dx, dy)
        maria = smoothstep(0.44, 0.60, fbm(DX * 1.7 + 10.0, DY * 1.7, 777, 3))
        crat = fbm(DX * 6.0 - 3.0, DY * 6.0, 778, 2)
        tex = 1.0 - 0.5 * maria - 0.25 * np.clip((crat - 0.5) * 3.0, 0, 1)
        mb = {"size": (cols, rows), "box": (ya, yb, xa, xb), "R": R, "sy": sy,
              "dx": dx, "dy2": dy * dy, "tex": tex.astype(np.float32)}
        self._mb = mb
        return mb

    # ------------------------------------------------------------------- play
    def _blit(self, spr_arrays, x0, y0, glyph, fg, bg, emis, mul=1.0, only=None, tint=None, alpha=1.0):
        g, f, b, mask = spr_arrays
        h, w = g.shape
        rows, cols = glyph.shape
        xa, ya = max(0, x0), max(0, y0)
        xb, yb = min(cols, x0 + w), min(rows, y0 + h)
        if xa >= xb or ya >= yb:
            return
        sm = mask[ya - y0:yb - y0, xa - x0:xb - x0]
        if only is not None:
            sm = sm & only[ya:yb, xa:xb]
        if not sm.any():
            return
        gs = glyph[ya:yb, xa:xb]
        fs = fg[ya:yb, xa:xb]
        bs = bg[ya:yb, xa:xb]
        es = emis[ya:yb, xa:xb]
        sf = f[ya - y0:yb - y0, xa - x0:xb - x0] * mul
        if tint is not None:
            sf = sf * 0.3 + np.array(tint, np.float32) * 0.7 * mul
        gs[sm] = g[ya - y0:yb - y0, xa - x0:xb - x0][sm]
        if alpha >= 1.0:
            fs[sm] = sf[sm]
            bs[sm] = (b[ya - y0:yb - y0, xa - x0:xb - x0] * mul)[sm]
        else:
            fs[sm] = fs[sm] * (1 - alpha) + sf[sm] * alpha
        es[sm] = np.maximum(es[sm], 0.12 * mul if tint is None else 0.5 * alpha)

    def _current_sprite(self):
        if self.attack_t >= 0:
            return self.spr["attack"]
        if self.moving:
            fr = self.spr["walk"]
            return fr[int(self.walk_phase) % len(fr)]
        return self.spr["idle"]

    def _draw_play(self, glyph, fg, bg, emis, kind, camx, camy):
        cols, rows = self.cols, self.rows
        t = self.t
        spr = self._current_sprite()
        arr = spr.right if self.facing > 0 else spr.left
        fx = int(round(self.px - camx))
        fy = int(round(self.py - camy))
        x0 = fx - spr.w // 2
        y0 = fy - spr.h + 1
        bob = 0
        if not self.moving and self.attack_t < 0:
            bob = 1 if math.sin(t * 2.0) > 0.85 else 0

        # shadow ellipse
        for yy in range(fy - 1, fy + 2):
            for xx in range(fx - 7, fx + 8):
                if 0 <= xx < cols and 0 <= yy < rows:
                    d = ((xx - fx) / 7.5) ** 2 + ((yy - fy) * ASP / 3.0) ** 2
                    if d < 1:
                        fg[yy, xx] *= 0.35 + 0.4 * d
                        bg[yy, xx] *= 0.3 + 0.4 * d
        # reflection on water
        under = kind == WATER
        if under[max(0, min(rows - 1, fy + 1)), max(0, min(cols - 1, fx))]:
            refl = spr.down if self.facing > 0 else spr.down_l
            wob = int(round(math.sin(t * 3.0) * 0.6))
            self._blit(refl, x0 + wob, fy + 1, glyph, fg, bg, emis, mul=0.32, only=under)
        # dash ghosts
        for gx, gy, gf, life in self.ghosts:
            s = self.spr["idle"]
            a = s.right if gf > 0 else s.left
            self._blit(a, int(round(gx - camx)) - s.w // 2, int(round(gy - camy)) - s.h + 1,
                       glyph, fg, bg, emis, mul=life / 0.35, tint=self.hero["trail"], alpha=life / 0.35 * 0.8)
        # hero
        self._blit(arr, x0, y0 - bob, glyph, fg, bg, emis)
        # slash
        if self.attack_t >= 0:
            self._draw_slash(glyph, fg, bg, emis, camx, camy)
        # particles
        for p in self.particles:
            if p.kind == "ripple":
                age = 1 - p.life / p.max
                r = 1.0 + age * 5.0
                n = int(6 + r * 4)
                c = np.array(p.col, np.float32) * (1 - age)
                for i in range(n):
                    a = i / n * 6.283
                    x = int(p.x + math.cos(a) * r - camx)
                    y = int(p.y + math.sin(a) * r / ASP - camy)
                    if 0 <= x < cols and 0 <= y < rows and kind[y, x] == WATER:
                        glyph[y, x] = 111 if age < 0.4 else 46
                        fg[y, x] = c
                        emis[y, x] = 0.2 * (1 - age)
                continue
            x, y = int(p.x - camx), int(p.y - camy)
            if 0 <= x < cols and 0 <= y < rows:
                k = p.life / p.max
                glyph[y, x] = p.g
                fg[y, x] = (p.col[0] * (0.4 + 0.6 * k), p.col[1] * (0.4 + 0.6 * k), p.col[2] * (0.4 + 0.6 * k))
                emis[y, x] = p.e * k
        # falling leaves from canopies in view
        if random.random() < 0.25:
            x, y = random.randrange(cols), random.randrange(rows)
            if kind[y, x] in (CANOPY, PINE):
                self.particles.append(Particle(x + camx, y + camy, random.uniform(-1, 3), random.uniform(0.5, 2),
                                               random.uniform(2, 4), ord(random.choice("*,'.")),
                                               (120, 200, 160) if kind[y, x] == CANOPY else (90, 160, 130),
                                               0.15, kind="leaf", drag=0.99))
        self._hud(glyph, fg, bg, emis)
        if self.show_map:
            self._minimap(glyph, fg, bg, emis)

    def _draw_slash(self, glyph, fg, bg, emis, camx, camy):
        h = self.hero
        T = h["slash_t"]
        p = min(1.0, self.attack_t / T)
        fade = 1.0 if self.attack_t <= T else max(0.0, 1 - (self.attack_t - T) / 0.08)
        cx, cy, r0, r1, a0, a1 = self._slash_geometry()
        head = a0 + (a1 - a0) * _ease(p)
        span = abs(a1 - a0)
        trail = 1.9
        sgn = 1 if a1 > a0 else -1
        edge = np.array(h["slash"][0], np.float32)
        core = np.array(h["slash"][1], np.float32)
        f = self.facing
        cols, rows = self.cols, self.rows
        n = int(span * 40)
        for i in range(n + 1):
            a = a0 + sgn * span * i / n
            behind = (head - a) * sgn
            if behind < 0 or behind > trail:
                continue
            bb = behind / trail
            k = (1 - bb) ** 0.6 * fade
            width = 0.5 + (r1 - r0) * 0.75 * math.sin(math.pi * min(1.0, 0.12 + bb * 0.95)) ** 0.8 * (1 - bb * 0.6)
            rr0 = r1 - width
            tang = a + math.pi / 2
            tx, ty = f * math.cos(tang), math.sin(tang) / ASP
            ang = math.atan2(ty, tx)
            sec = int(round(ang / (math.pi / 4))) % 4
            gch = (45, 92, 124, 47)[sec]       # - \ | /
            rr = r1
            while rr >= rr0 - 0.01:
                x = int(round(cx + f * math.cos(a) * rr - camx))
                y = int(round(cy + math.sin(a) * rr / ASP - camy))
                if 0 <= x < cols and 0 <= y < rows:
                    u = (r1 - rr) / max(0.3, width)          # 0 outer edge .. 1 inner
                    kk = k * (1.0 - 0.75 * u)
                    c = core * (1 - u) + edge * u
                    if kk > emis[y, x]:
                        glyph[y, x] = gch if kk > 0.3 else 46
                        fg[y, x] = c * (0.6 + 0.6 * kk)
                        bg[y, x] = edge * 0.3 * kk
                        emis[y, x] = kk
                rr -= 0.45

    # --------------------------------------------------------------------- UI
    def _hud(self, glyph, fg, bg, emis):
        cols, rows = self.cols, self.rows
        h = self.hero
        tod = "ночь" if self.tod < 0.5 else "день"
        info = f" {h['name']} · {tod} · x {int(self.px)}  y {int(self.py)} "
        draw_text(glyph, fg, bg, 1, 0, info, (210, 220, 230), (6, 10, 12))
        draw_text(glyph, fg, bg, 1 + len(info), 0, " H — помощь ", (120, 140, 150), (6, 10, 12))
        if self.show_help:
            key = ("help", cols, rows, self.touch)
            ov = self._hud_cache.get(key)
            if ov is None:
                lines = [
                    "Левая часть экрана — джойстик",
                    "⚔ — удар мечом   » — рывок",
                    "☾ — день/ночь    M — карта",
                    "≡ — сменить героя  ? — скрыть",
                ] if self.touch else [
                    "WASD / стрелки / джойстик — идти",
                    "ПРОБЕЛ / J / клик — удар мечом",
                    "SHIFT / K — рывок",
                    "T — день / ночь     M — карта",
                    "ESC — сменить героя  H — скрыть",
                ]
                w = max(len(s) for s in lines) + 4
                hh = len(lines) + 2
                og = np.zeros((hh, w), np.int32)
                of = np.zeros((hh, w, 3), np.float32)
                ob = np.zeros((hh, w, 3), np.float32)
                draw_box(og, of, ob, 0, 0, w, hh, (90, 130, 120), (4, 9, 9))
                for i, line in enumerate(lines):
                    draw_text(og, of, ob, 2, 1 + i, line, (190, 210, 205))
                ov = (og, of, ob)
                self._hud_cache[key] = ov
            og, of, ob = ov
            hh, w = og.shape
            x0 = cols - w - 1
            y0 = rows - hh - 1
            if self.touch:
                x0, y0 = (cols - w) // 2, 6
            if x0 >= 0 and y0 > 1:
                glyph[y0:y0 + hh, x0:x0 + w] = og
                fg[y0:y0 + hh, x0:x0 + w] = of
                bg[y0:y0 + hh, x0:x0 + w] = ob

    def _minimap(self, glyph, fg, bg, emis):
        cols, rows = self.cols, self.rows
        w = min(cols - 4, 72)
        hh = min(rows - 4, 30)
        if w < 16 or hh < 8:
            return
        x0 = (cols - w) // 2
        y0 = (rows - hh) // 2
        draw_box(glyph, fg, bg, x0, y0, w, hh, (150, 170, 160), (2, 4, 5))
        draw_text(glyph, fg, bg, x0 + 2, y0, " КАРТА ", (230, 230, 210))
        iw, ih = w - 2, hh - 2
        scale = 14.0
        xs = self.px + (np.arange(iw) - iw / 2) * scale
        ys = (self.py + (np.arange(ih) - ih / 2) * scale / ASP * 1.0) * ASP
        PX, PY = np.meshgrid(xs, ys)
        k = self.terrain.classify(PX, PY)
        fo = self.terrain.forest(PX, PY)
        g = np.full(k.shape, ord('.'), np.int32)
        c = np.zeros(k.shape + (3,), np.float32)
        c[:] = (60, 120, 80)
        trees = (k == GRASS) & (fo > 0.55)
        g[trees] = ord('^')
        c[trees] = (60, 160, 130)
        g[k == WATER] = ord('~')
        c[k == WATER] = (80, 130, 210)
        g[k == BANK] = ord(':')
        c[k == BANK] = (80, 80, 70)
        g[k == ROCK] = ord('A')
        c[k == ROCK] = (140, 140, 150)
        g[k == SNOW] = ord('A')
        c[k == SNOW] = (235, 240, 250)
        glyph[y0 + 1:y0 + 1 + ih, x0 + 1:x0 + 1 + iw] = g
        fg[y0 + 1:y0 + 1 + ih, x0 + 1:x0 + 1 + iw] = c
        mx, my = x0 + 1 + iw // 2, y0 + 1 + ih // 2
        glyph[my, mx] = ord('@')
        fg[my, mx] = (255, 80, 70) if self.hero_key == "samurai" else (255, 210, 90)
        emis[my, mx] = 1.0

    def _draw_menu(self, glyph, fg, bg, emis):
        cols, rows = self.cols, self.rows
        fg *= 0.55
        bg *= 0.55
        emis *= 0.5
        t = self.t
        # logo
        lw = len(LOGO[0])
        lx = (cols - lw) // 2
        ly = max(1, rows // 2 - 16)
        if lw < cols - 2:
            for i, line in enumerate(LOGO):
                for j, ch in enumerate(line):
                    if ch != ' ':
                        x, y = lx + j, ly + i
                        if 0 <= x < cols and 0 <= y < rows:
                            sh = 0.75 + 0.25 * math.sin(t * 2.0 - j * 0.12 + i * 0.4)
                            glyph[y, x] = ord(ch)
                            fg[y, x] = (200 * sh + 40, 235 * sh + 20, 220 * sh + 30)
                            emis[y, x] = 0.35 * sh
            ty = ly + len(LOGO) + 1
        else:
            draw_text(glyph, fg, bg, (cols - 11) // 2, ly, "ASCII WILDS", (220, 240, 230), emis=emis, e=0.6)
            ty = ly + 2
        sub = "открытый мир из символов"
        draw_text(glyph, fg, bg, (cols - len(sub)) // 2, ty, sub, (150, 180, 170))
        sub2 = "выбери героя"
        draw_text(glyph, fg, bg, (cols - len(sub2)) // 2, ty + 2, sub2, (230, 230, 200))
        # cards
        cw = min(34, (cols - 6) // 2)
        chh = 21
        cy0 = ty + 4
        keys = ("samurai", "knight")
        if not hasattr(self, "_menu_spr"):
            self._menu_spr = {k: bake_hero(k) for k in keys}
        for i, k in enumerate(keys):
            cx0 = cols // 2 - cw - 1 if i == 0 else cols // 2 + 1
            sel = i == self.choice
            pulse = 0.75 + 0.25 * math.sin(t * 4)
            hc = HEROES[k]
            frame_col = np.array(hc["slash"][0], np.float32) * (pulse if sel else 0.4)
            draw_box(glyph, fg, bg, cx0, cy0, cw, chh, tuple(frame_col), (3, 6, 7) if not sel else (8, 10, 12))
            if sel:
                for xx in range(cx0, cx0 + cw):
                    for yy in (cy0, cy0 + chh - 1):
                        if 0 <= xx < cols and 0 <= yy < rows:
                            emis[yy, xx] = 0.6 * pulse
            spr = self._menu_spr[k]
            s = spr["walk"][int(t * 5) % 4] if sel else spr["idle"]
            self._blit(s.right, cx0 + (cw - s.w) // 2, cy0 + 2, glyph, fg, bg, emis, mul=1.0 if sel else 0.55)
            name = ("> " + hc["name"] + " <") if sel else hc["name"]
            draw_text(glyph, fg, bg, cx0 + (cw - len(name)) // 2, cy0 + 15, name,
                      (255, 255, 255) if sel else (140, 140, 150), emis=emis, e=0.5 if sel else 0)
            for j, line in enumerate(hc["desc"]):
                draw_text(glyph, fg, bg, cx0 + (cw - len(line)) // 2, cy0 + 16 + j, line[:cw - 2],
                          (180, 190, 195) if sel else (100, 105, 110))
        hint = "← → выбор   ENTER / ПРОБЕЛ / касание — начать"
        draw_text(glyph, fg, bg, (cols - len(hint)) // 2, min(rows - 2, cy0 + chh + 1), hint, (160, 170, 170))

    # ------------------------------------------------------------------- pack
    def _pack(self, glyph, fg, bg, emis):
        np.clip(fg, 0, 255, out=fg)
        np.clip(bg, 0, 255, out=bg)
        self.out_fg[..., :3] = fg
        self.out_fg[..., 3] = glyph
        self.out_bg[..., :3] = bg
        self.out_bg[..., 3] = np.clip(emis * 255, 0, 255)

    def menu_hit(self, x, y):
        return 0 if x < self.cols // 2 else 1
