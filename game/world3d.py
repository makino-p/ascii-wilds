"""Procedural 3D open world (pure numpy).

Coordinates are metres: x/z on the ground, y up.  Water level is y = 0.
The world is streamed in square chunks of CHUNK metres.  For every chunk this
module produces everything the renderer needs as flat numpy buffers:

  * terrain height grid + per-vertex colours
  * grass and flower strokes (line segments, very dense)
  * tree foliage strokes (radial "needle" lines like the reference look)
  * tree trunks and rocks (instance lists for the mesh renderer)
"""
import math

import numpy as np

from .noise import fbm, vnoise, hash2, smoothstep

CHUNK = 32
GRID = CHUNK + 1
MOON = np.array([-0.45, 0.80, -0.40])
MOON = MOON / np.linalg.norm(MOON)
SHADOW_DIR = np.array([-MOON[0], -MOON[2]]) / math.hypot(MOON[0], MOON[2])   # on ground


class World:
    def __init__(self, seed=1337):
        self.seed = int(seed)

    # ---------------------------------------------------------------- fields
    def fields(self, x, z):
        s = self.seed
        x = np.asarray(x, np.float64)
        z = np.asarray(z, np.float64)
        cont = fbm(x / 430.0, z / 430.0, s, 4)
        mm = smoothstep(0.50, 0.68, fbm(x / 330.0 + 31.7, z / 330.0 - 12.1, s + 1, 3))
        rid = 1.0 - np.abs(2.0 * fbm(x / 115.0, z / 115.0, s + 2, 5) - 1.0)
        # small-scale crags only where the mountain mask is on, so meadows stay smooth
        crag = 1.0 - np.abs(2.0 * fbm(x / 16.0, z / 16.0, s + 11, 3) - 1.0)
        h = 2.6 + (cont - 0.5) * 20.0 + mm * (5.0 + 52.0 * rid * rid + 5.5 * crag * crag * smoothstep(0.2, 0.6, mm)) \
            + (fbm(x / 24.0, z / 24.0, s + 9, 3) - 0.5) * 2.4
        # meandering rivers carved into the land
        wx = x + 130.0 * (fbm(x / 210.0, z / 210.0, s + 3, 2) - 0.5)
        wz = z + 130.0 * (fbm(x / 210.0 + 50.0, z / 210.0, s + 4, 2) - 0.5)
        rv = np.abs(fbm(wx / 720.0, wz / 720.0, s + 5, 3) - 0.5)
        w = 0.0105 * (1.0 - mm) * (0.65 + 0.7 * vnoise(x / 160.0, z / 160.0, s + 6))
        rr = rv / (w + 1e-6)
        carve = smoothstep(0.45, 1.75, rr)
        h = h * carve + (-1.5 + 0.5 * rr) * (1.0 - carve)
        return h, mm, rr

    def _rs(self, cx, cz, salt):
        return ((self.seed * 73856093) ^ (cx * 19349663) ^ (cz * 83492791) ^ (salt * 2654435761)) & 0xFFFFFFFF

    def height(self, x, z):
        return self.fields(x, z)[0]

    def forest(self, x, z):
        return fbm(np.asarray(x) / 120.0 + 9.0, np.asarray(z) / 120.0 - 3.0, self.seed + 8, 3)

    def meadow(self, x, z):
        return fbm(np.asarray(x) / 45.0, np.asarray(z) / 45.0, self.seed + 10, 3)

    # ----------------------------------------------------------------- chunk
    def _grid(self, cx, cz, PX=None, PZ=None):
        S = CHUNK
        x0, z0 = cx * S, cz * S
        if PX is None:
            gx = np.arange(x0 - 1, x0 + S + 2, dtype=np.float64)
            gz = np.arange(z0 - 1, z0 + S + 2, dtype=np.float64)
            PX, PZ = np.meshgrid(gx, gz)
        Hp, MMp, RRp = self.fields(PX, PZ)
        H = Hp[1:-1, 1:-1]
        dhx = (Hp[1:-1, 2:] - Hp[1:-1, :-2]) * 0.5
        dhz = (Hp[2:, 1:-1] - Hp[:-2, 1:-1]) * 0.5
        slope = np.sqrt(dhx * dhx + dhz * dhz)
        X = PX[1:-1, 1:-1]
        Z = PZ[1:-1, 1:-1]
        return x0, z0, H, slope, X, Z, self.forest(X, Z), self.meadow(X, Z)

    def chunk_base(self, cx, cz, PX=None, PZ=None):
        x0, z0, H, slope, X, Z, forest, meadow = self._grid(cx, cz, PX, PZ)
        r = hash2(X.astype(np.int64), Z.astype(np.int64), self.seed + 40)

        # ---------------- terrain colours ---------------------------------
        col = np.zeros(H.shape + (3,), np.float32)
        col[:] = np.array([0.055, 0.10, 0.08])
        moss = smoothstep(0.45, 0.7, meadow)[..., None]
        col = col * (1 - moss) + np.array([0.07, 0.14, 0.06], np.float32) * moss
        soil = smoothstep(0.6, 0.75, fbm(X / 14.0, Z / 14.0, self.seed + 41, 2))[..., None]
        col = col * (1 - soil * 0.6) + np.array([0.09, 0.07, 0.05], np.float32) * soil * 0.6
        col *= (0.75 + 0.5 * r)[..., None]
        forest_floor = smoothstep(0.5, 0.65, forest)[..., None]
        col = col * (1 - 0.35 * forest_floor)
        mud = (H < 0.7)[..., None]
        col = np.where(mud, np.array([0.07, 0.06, 0.05], np.float32) * (0.7 + 0.6 * r[..., None]), col)
        sand = ((H > -0.2) & (H < 0.55) & (meadow < 0.45))[..., None]
        col = np.where(sand, np.array([0.30, 0.27, 0.20], np.float32) * (0.7 + 0.5 * r[..., None]), col)
        under = (H < -0.25)[..., None]
        col = np.where(under, np.array([0.03, 0.04, 0.05], np.float32), col)
        rockness = np.clip(smoothstep(0.55, 0.95, slope) + smoothstep(13.0, 17.0, H), 0, 1)[..., None]
        # rock strata: bands of slate, warm sandstone and blue-grey that follow height
        warp = fbm(X / 45.0, Z / 45.0, self.seed + 42, 3)
        band = np.sin(H * 0.5 + warp * 7.0 + np.sin(X * 0.11) * 0.6)
        slate = np.array([0.28, 0.30, 0.36], np.float32)
        sandst = np.array([0.44, 0.37, 0.30], np.float32)
        bluegr = np.array([0.38, 0.42, 0.50], np.float32)
        kb = ((band + 1) * 0.5)[..., None]
        # soft blends between layers instead of hard stripes
        rockc = slate * (1 - smoothstep(0.2, 0.5, kb)) + bluegr * (smoothstep(0.2, 0.5, kb) - smoothstep(0.55, 0.85, kb)) \
            + sandst * smoothstep(0.55, 0.85, kb)
        rockc = rockc.astype(np.float32)
        rockc = rockc * (0.65 + 0.55 * r[..., None])
        col = col * (1 - rockness) + rockc * rockness
        snow = smoothstep(26.0, 33.0, H + r * 3.0)[..., None] * (1 - smoothstep(0.75, 1.3, slope))[..., None]
        snow = np.maximum(snow, smoothstep(20.0, 26.0, H)[..., None] * (1 - smoothstep(0.25, 0.45, slope))[..., None] * 0.7)
        col = col * (1 - snow) + np.array([0.85, 0.88, 0.95], np.float32) * snow
        return {
            "cx": cx, "cz": cz, "x0": x0, "z0": z0,
            "height": H.astype(np.float32),
            "color": col.astype(np.float32),
            "trees": (trees := self._trees(x0, z0)),
            "branches": self._skeletons(trees)[0],
            "rocks": self._rocks(x0, z0),
            "props": self._props(x0, z0),
        }

    def grass_chunk(self, cx, cz, density=40.0, parts=1):
        """Generator: yields between strips, returns (pos, col) via StopIteration value."""
        x0, z0, H, slope, X, Z, forest, meadow = self._grid(cx, cz)
        trees = self._trees(x0, z0)
        P, C = [], []
        for k in range(parts):
            yield
            p, c = self._grass(cx, cz, H, slope, meadow, forest, trees, density / parts, k, parts)
            P.append(p)
            C.append(c)
        return self._pack_grass(x0, z0, np.concatenate(P), np.concatenate(C))

    @staticmethod
    def _pack_grass(x0, z0, pos, col):
        """Bucket blades into the four 16 m quadrants of the chunk (finer frustum
        culling) and quantise positions to int16 relative to the chunk (half the
        memory and bandwidth of float32). Blade order inside a quadrant stays
        shuffled, so a draw-range prefix is still an even thinning (LOD)."""
        S = CHUNK
        m = pos.shape[0] // 2
        base = pos[0::2]
        q = (base[:, 0] >= x0 + S / 2).astype(np.int8) + 2 * (base[:, 2] >= z0 + S / 2).astype(np.int8)
        order = np.argsort(q, kind="stable")
        pos = pos.reshape(m, 2, 3)[order].reshape(-1, 3)
        col = col.reshape(m, 2, 4)[order].reshape(-1, 4)
        counts = np.bincount(q, minlength=4) * 2
        ymin, ymax = float(pos[:, 1].min()) if m else 0.0, float(pos[:, 1].max()) if m else 1.0
        c = np.array([x0 + S / 2, (ymin + ymax) / 2, z0 + S / 2])
        h = np.array([S / 2 + 2.0, max((ymax - ymin) / 2 + 0.05, 0.5), S / 2 + 2.0])
        qpos = np.clip(np.round((pos - c) / h * 32767.0), -32767, 32767).astype(np.int16)
        meta = np.array([c[0], c[1], c[2], h[0], h[1], h[2], *counts], np.float32)
        return qpos, col, meta

    def chunk(self, cx, cz, grass_density=40.0):
        c = self.chunk_base(cx, cz)
        c["leaf_pos"], c["leaf_col"] = self._foliage(c["trees"], cx, cz, c["props"])
        g = self.grass_chunk(cx, cz, grass_density)
        try:
            while True:
                next(g)
        except StopIteration as e:
            c["grass_pos"], c["grass_col"], c["grass_meta"] = e.value
        return c

    # ----------------------------------------------------------------- trees
    def _lattice(self, x0, z0, G, salt):
        i0 = int(math.floor(x0 / G))
        j0 = int(math.floor(z0 / G))
        n = int(math.ceil(CHUNK / G)) + 1
        I, J = np.meshgrid(np.arange(i0, i0 + n), np.arange(j0, j0 + n))
        s = self.seed + salt
        cx = (I + 0.1 + 0.8 * hash2(I, J, s)) * G
        cz = (J + 0.1 + 0.8 * hash2(I, J, s + 1)) * G
        inside = (cx >= x0) & (cx < x0 + CHUNK) & (cz >= z0) & (cz < z0 + CHUNK)
        return (cx[inside].astype(np.float64), cz[inside].astype(np.float64),
                hash2(I, J, s + 2)[inside], hash2(I, J, s + 3)[inside], hash2(I, J, s + 4)[inside])

    def _trees(self, x0, z0):
        cx, cz, hp, hs, hv = self._lattice(x0, z0, 6.5, 60)
        if cx.size == 0:
            return np.zeros((0, 7), np.float32)
        f = self.forest(cx, cz)
        h, mm, rr = self.fields(cx, cz)
        hx = self.height(cx + 1.0, cz)
        hz = self.height(cx, cz + 1.0)
        slope = np.hypot(hx - h, hz - h)
        prob = smoothstep(0.46, 0.62, f) * 0.85 + 0.025
        ok = (hp < prob) & (h > 0.9) & (h < 15.0) & (slope < 0.55) & (rr > 1.9)
        if not ok.any():
            return np.zeros((0, 7), np.float32)
        cx, cz, h, hs, hv = cx[ok], cz[ok], h[ok], hs[ok], hv[ok]
        pine = ((hv < 0.4) & (h < 9.0)).astype(np.float32)          # 1 = sakura
        autumn = (fbm(cx / 160.0 - 20.0, cz / 160.0 + 7.0, self.seed + 21, 2) > 0.56) & (pine < 0.5)
        pine = np.where(autumn, 2.0, pine).astype(np.float32)
        height = np.where(pine == 1.0, 2.6 + 1.6 * hs, 3.2 + 2.6 * hs)      # low, bonsai-like trees
        rot = hv * 6.283
        # x, y, z, height, type(0 broad / 1 pine), rot, seed
        return np.stack([cx, h - 0.15, cz, height, pine, rot, hs * 1000.0], 1).astype(np.float32)

    def _rocks(self, x0, z0):
        cx, cz, hp, hs, hv = self._lattice(x0, z0, 4.0, 70)
        if cx.size == 0:
            return np.zeros((0, 7), np.float32)
        h, mm, rr = self.fields(cx, cz)
        river = (rr < 2.2) | (h < 0.6)
        prob = np.where(river, 0.22, 0.025) + mm * 0.06
        ok = hp < prob
        if not ok.any():
            return np.zeros((0, 7), np.float32)
        cx, cz, h, hs, hv = cx[ok], cz[ok], h[ok], hs[ok], hv[ok]
        scale = 0.35 + 1.3 * hs * hs + np.where(river[ok], 0.25, 0.0)
        variant = np.floor(hv * 4.0)
        # x, y, z, scale, rotY, variant, seed
        return np.stack([cx, h - scale * 0.25, cz, scale, hv * 6.283, variant, hs * 1000.0], 1).astype(np.float32)

    # ----------------------------------------------------------------- props
    def _props(self, x0, z0):
        """Stone lanterns (0), fallen logs (1), glowing mushroom clusters (2), bushes (3), crystals (4)."""
        out = []
        for G, salt, kind in ((21.0, 80, 0), (12.0, 81, 1), (6.0, 82, 2), (4.5, 83, 3), (17.0, 84, 4)):
            cx, cz, hp, hs, hv = self._lattice(x0, z0, G, salt)
            if cx.size == 0:
                continue
            h, mm, rr = self.fields(cx, cz)
            f = self.forest(cx, cz)
            dry = (h > 0.8) & (h < 12.0) & (rr > 2.0)
            if kind == 0:
                ok = dry & (hp < np.where(rr < 4.0, 0.55, 0.12))
            elif kind == 1:
                ok = dry & (f > 0.5) & (hp < 0.35)
            elif kind == 2:
                ok = dry & (f > 0.52) & (hp < 0.45)
            elif kind == 4:                 # glowing crystals that feed the companion caster
                ok = (h > 0.5) & (h < 20.0) & (rr > 1.6) & (hp < 0.5)
            else:
                ok = dry & (hp < 0.10 + 0.5 * smoothstep(0.42, 0.56, f) * (1 - smoothstep(0.6, 0.7, f)))
            if ok.any():
                n = int(ok.sum())
                out.append(np.stack([cx[ok], h[ok], cz[ok], np.full(n, kind), hv[ok] * 6.283, hs[ok]], 1))
        if not out:
            return np.zeros((0, 6), np.float32)
        return np.concatenate(out).astype(np.float32)

    def _bushes(self, props, rng):
        P0, P1, C = [], [], []
        for p in props:
            if p[3] != 3:
                continue
            x, y, z, sd = float(p[0]), float(p[1]), float(p[2]), float(p[5])
            n = 160
            R = 0.45 + 0.5 * sd
            d = rng.normal(size=(n, 3))
            d[:, 1] = np.abs(d[:, 1])
            d /= np.linalg.norm(d, axis=1, keepdims=True)
            st = np.array([x, y + 0.05, z]) + d * R * 0.35
            en = np.array([x, y + 0.05, z]) + d * R * (0.8 + 0.4 * rng.random(n))[:, None] * np.array([1.0, 1.1, 1.0])
            li = 0.4 + 0.6 * np.clip(d @ MOON, 0, 1)
            cc = np.array([0.18, 0.5, 0.3])[None, :] * li[:, None]
            berries = rng.random(n) < (0.12 if sd > 0.5 else 0.0)
            cc[berries] = np.array([1.0, 0.2, 0.3])
            P0.append(st); P1.append(en)
            C.append(np.concatenate([cc, np.full((n, 1), 0.35)], 1))
        return P0, P1, C

    # --------------------------------------------------------------- foliage
    # ------------------------------------------------------------- skeletons
    def _skeleton(self, x, y, z, H, kind, seed):
        """One unique tree: S-curved leaning trunk, root flare, horizontal
        bonsai branches with sub-branches. Returns (segments, pads)."""
        rng = np.random.default_rng((int(seed * 7919) + int(x * 13) * 31 + int(z * 7) * 1013 + self.seed) & 0xFFFFFFFF)
        segs, pads = [], []
        r = H * (0.075 if kind == 1 else 0.06)
        base = np.array([x, y, z])
        # root flare
        for k in range(4):
            a = k * 1.5708 + rng.uniform(-0.4, 0.4)
            e = base + np.array([np.cos(a) * r * 3.2, -0.06, np.sin(a) * r * 3.2])
            segs.append((base + np.array([0, r * 1.5, 0]), e, r * 0.75, r * 0.15))
        # trunk: curve that leans and twists like an S
        lean_a = rng.uniform(0, 6.283)
        lean = np.array([np.cos(lean_a), 0, np.sin(lean_a)])
        side = np.array([-lean[2], 0, lean[0]])
        n = 6
        L = H * 0.6 / n
        d = np.array([0, 1.0, 0]) + lean * rng.uniform(0.2, 0.75)
        d /= np.linalg.norm(d)
        phase = rng.uniform(0, 6.283)
        swing = rng.uniform(0.35, 0.8)
        p = base.copy()
        pts, rads = [p], [r]
        for i in range(n):
            d = d + side * np.sin(i * 1.1 + phase) * swing * 0.5 + lean * np.cos(i * 0.9 + phase) * 0.18 \
                + rng.normal(size=3) * 0.08
            d[1] = max(d[1], 0.45)
            d /= np.linalg.norm(d)
            q = p + d * L
            r1 = r * (1.0 - 0.5 * (i + 1) / n)
            segs.append((p, q, r, r1))
            p, r = q, r1
            pts.append(p); rads.append(r)
        pads.append((p + np.array([0, H * 0.04, 0]), H * rng.uniform(0.2, 0.26)))
        # branches: mostly horizontal, drooping then lifting at the tips
        nb = int(rng.integers(3, 6))
        az0 = rng.uniform(0, 6.283)
        for b in range(nb):
            i = int(rng.integers(2, n + 1))
            q, rr = pts[i], rads[i] * 0.6
            az = az0 + b * 6.283 / nb + rng.uniform(-0.5, 0.5)
            el = rng.uniform(-0.15, 0.4)
            bd = np.array([np.cos(az) * np.cos(el), np.sin(el), np.sin(az) * np.cos(el)])
            bl = H * rng.uniform(0.3, 0.55)
            m = 3
            for j in range(m):
                bd = bd + rng.normal(size=3) * 0.3 + np.array([0, -0.12 if j < m - 1 else 0.3, 0])
                bd /= np.linalg.norm(bd)
                q2 = q + bd * bl / m
                r2 = max(rr * (1.0 - 0.3 * (j + 1)), H * 0.006)
                segs.append((q, q2, rr, r2))
                if j == 1 and rng.random() < 0.75:      # side twig with its own blossom pad
                    sa = az + rng.choice([-1, 1]) * rng.uniform(0.6, 1.1)
                    sd = np.array([np.cos(sa), rng.uniform(0.0, 0.35), np.sin(sa)])
                    sd /= np.linalg.norm(sd)
                    st = q2 + sd * bl * 0.35
                    segs.append((q2, st, r2 * 0.7, r2 * 0.35))
                    pads.append((st, H * rng.uniform(0.11, 0.16)))
                q, rr = q2, r2
            pads.append((q, H * rng.uniform(0.15, 0.22)))
        return segs, pads

    def _skeletons(self, trees):
        """Branch segments for all trees of a chunk: (n, 11) x0 y0 z0 x1 y1 z1 r0 r1 r g b."""
        rows, allpads = [], []
        bark = {0: (0.42, 0.33, 0.27), 1: (0.36, 0.24, 0.27), 2: (0.38, 0.29, 0.24)}
        for t in trees:
            x, y, z, H, kind, rot, sd = (float(v) for v in t)
            segs, pads = self._skeleton(x, y, z, H, int(kind), sd)
            c = bark.get(int(kind), bark[0])
            for (a, b, r0, r1) in segs:
                rows.append([a[0], a[1], a[2], b[0], b[1], b[2], r0, r1, c[0], c[1], c[2]])
            allpads.append(pads)
        arr = np.array(rows, np.float32) if rows else np.zeros((0, 11), np.float32)
        return arr, allpads

    # --------------------------------------------------------------- foliage
    def _foliage(self, trees, cx, cz, props=None):
        """Foliage strokes clustered in flat 'pads' at the branch tips (+ bushes)."""
        rng = np.random.default_rng(self._rs(cx, cz, 1))
        P0, P1, C = [], [], []
        if props is not None and props.shape[0]:
            P0, P1, C = self._bushes(props, rng)
        if trees.shape[0]:
            _, allpads = self._skeletons(trees)
        else:
            allpads = []
        sak = np.array([[1.0, 0.70, 0.82], [0.98, 0.52, 0.72], [1.0, 0.86, 0.93], [1.0, 0.96, 0.98], [0.92, 0.42, 0.62]])
        aut = np.array([[0.95, 0.25, 0.18], [1.0, 0.5, 0.15], [0.95, 0.75, 0.25], [0.75, 0.15, 0.2]])
        for t, pads in zip(trees, allpads):
            x, y, z, H, kind, rot, sd = (float(v) for v in t)
            kind = int(kind)
            for (pc, pr) in pads:
                m = int(70 + pr * 90)
                d = rng.normal(size=(m, 3))
                d /= np.linalg.norm(d, axis=1, keepdims=True)
                # flat cloud: wide, shallow, slightly domed (bonsai foliage pad)
                st = pc + np.array([0, pr * 0.15, 0]) + d * pr * np.sqrt(rng.random(m))[:, None] * np.array([1.35, 0.5, 1.35])
                sv = rng.normal(size=(m, 3)) + np.array([0, 0.3, 0])
                sv /= np.linalg.norm(sv, axis=1, keepdims=True)
                ln = (0.09 + 0.12 * rng.random(m)) if kind == 1 else (0.16 + 0.22 * rng.random(m))
                en = st + sv * ln[:, None]
                li = np.clip(0.45 + 0.55 * np.clip(d @ MOON, 0, 1) + 0.25 * d[:, 1], 0.25, 1.25)
                if kind == 1:
                    cc = sak[rng.integers(0, len(sak), m)]
                elif kind == 2:
                    cc = aut[rng.integers(0, len(aut), m)]
                else:
                    k = rng.random(m)[:, None]
                    cc = np.array([0.22, 0.66, 0.48]) * (1 - k) + np.array([0.45, 0.82, 0.38]) * k
                    glow = rng.random(m) < 0.06
                    cc[glow] = np.array([0.75, 0.95, 0.85])
                cc = cc * li[:, None]
                P0.append(st); P1.append(en)
                C.append(np.concatenate([np.clip(cc, 0, 1), np.full((m, 1), 0.5)], 1))
            if kind == 1:                       # fallen petals around the trunk
                m = 120
                pa = rng.random(m) * 6.283
                pr2 = H * 0.7 * np.sqrt(rng.random(m))
                st = np.stack([x + np.cos(pa) * pr2, np.full(m, y + 0.17), z + np.sin(pa) * pr2], 1)
                en = st + np.stack([rng.normal(size=m) * 0.07, np.full(m, 0.02), rng.normal(size=m) * 0.07], 1)
                P0.append(st); P1.append(en)
                C.append(np.concatenate([sak[rng.integers(0, 4, m)] * 0.8, np.zeros((m, 1))], 1))
        if not P0:
            return np.zeros((0, 3), np.float32), np.zeros((0, 4), np.uint8)
        P0 = np.concatenate(P0)
        P1 = np.concatenate(P1)
        C = np.concatenate(C)
        pos = np.empty((P0.shape[0] * 2, 3), np.float32)
        pos[0::2] = P0
        pos[1::2] = P1
        col = np.empty((P0.shape[0] * 2, 4), np.float32)
        col[0::2] = C
        col[0::2, :3] *= 0.75
        col[1::2] = C
        return pos, (np.clip(col, 0, 1) * 255).astype(np.uint8)

    # ----------------------------------------------------------------- grass
    def _grass(self, cx, cz, H, slope, MEAD, FOR, trees, density, part=0, parts=1):
        S = CHUNK
        x0, z0 = cx * S, cz * S
        rng = np.random.default_rng(self._rs(cx, cz, 2 + part * 7))
        n = int(S * S * density)
        u = rng.random(n) * S
        v = (part + rng.random(n)) * (S / parts)
        i = np.minimum(u.astype(np.int32), S - 1)
        j = np.minimum(v.astype(np.int32), S - 1)
        fu = u - i
        fv = v - j
        w00 = (1 - fu) * (1 - fv)
        w10 = fu * (1 - fv)
        w01 = (1 - fu) * fv
        w11 = fu * fv

        def bil(A):
            return A[j, i] * w00 + A[j, i + 1] * w10 + A[j + 1, i] * w01 + A[j + 1, i + 1] * w11
        h = bil(H)
        sl = slope[j, i]
        x = x0 + u
        z = z0 + v
        meadow = bil(MEAD)
        forest = bil(FOR)
        keep_p = (0.45 + 0.75 * meadow) * (1.0 - 0.45 * smoothstep(0.5, 0.65, forest))
        ok = (h > 0.35) & (h < 14.0) & (sl < 0.75) & (rng.random(n) < keep_p)
        x, z, h, meadow = x[ok], z[ok], h[ok], meadow[ok]
        m = x.size
        r = rng.random(m)
        bh = (0.22 + 0.5 * rng.random(m) ** 1.5) * (0.6 + 0.7 * meadow)
        bh *= smoothstep(0.35, 0.9, h) * 0.7 + 0.3          # shorter near water edges
        th = rng.random(m) * 6.283
        tilt = 0.10 + 0.45 * rng.random(m)
        tip = np.stack([x + np.cos(th) * tilt * bh, h + bh, z + np.sin(th) * tilt * bh], 1)
        base = np.stack([x, h - 0.02, z], 1)
        c1 = np.array([0.03, 0.40, 0.26])      # deep emerald
        c2 = np.array([0.30, 0.92, 0.42])      # vivid spring green
        c3 = np.array([0.82, 0.74, 0.24])      # golden dry grass
        c4 = np.array([0.08, 0.66, 0.74])      # cyan-teal
        k = np.clip(meadow * 1.4 - 0.2 + (r - 0.5) * 0.6, 0, 1)[:, None]
        cc = c1 * (1 - k) + c2 * k
        hue = fbm(x / 30.0, z / 30.0, self.seed + 30, 2)[:, None]
        cc = cc * (1 - smoothstep(0.55, 0.7, hue)) + c4 * smoothstep(0.55, 0.7, hue)
        dry = (rng.random(m) < 0.07 + 0.2 * smoothstep(0.6, 0.75, 1 - meadow))[:, None]
        cc = np.where(dry, c3, cc)
        cc *= (0.35 + 0.95 * rng.random(m) ** 0.8)[:, None]      # wider light/dark range = more contrast
        bright = rng.random(m) < 0.04                 # a few moonlit blades catch the light
        cc[bright] = cc[bright] * 1.6 + 0.12
        # fake tree shadows on the grass
        if trees.shape[0]:
            sh = np.ones(m)
            for t in trees:
                tx, tz, TH = float(t[0]), float(t[2]), float(t[3])
                R = TH * 0.33
                ox = tx + SHADOW_DIR[0] * TH * 0.45
                oz = tz + SHADOW_DIR[1] * TH * 0.45
                d2 = ((x - ox) ** 2 + (z - oz) ** 2) / (R * R)
                sh = np.minimum(sh, np.clip(0.35 + 0.65 * d2, 0.35, 1.0))
            cc *= sh[:, None]
        # flowers
        fl = rng.random(m) < 0.012 * (0.4 + meadow)
        if fl.any():
            pal = np.array([[0.95, 0.30, 0.25], [1.0, 0.85, 0.30], [0.95, 0.95, 1.0], [0.75, 0.45, 1.0], [1.0, 0.55, 0.2]])
            cc[fl] = pal[rng.integers(0, len(pal), fl.sum())]
            tip[fl, 1] = h[fl] + 0.18
            tip[fl, 0] = x[fl]
            tip[fl, 2] = z[fl]
        # scree / rock hatching on steep or high ground: short strokes running downhill
        ns = int(S * S * density * 0.35)
        us = rng.random(ns) * S
        vs = (part + rng.random(ns)) * (S / parts)
        i3 = np.minimum(us.astype(np.int32), S - 1)
        j3 = np.minimum(vs.astype(np.int32), S - 1)
        gx = H[j3, i3 + 1] - H[j3, i3]
        gz = H[j3 + 1, i3] - H[j3, i3]
        gm = np.hypot(gx, gz)
        hs3 = H[j3, i3] + (H[j3, i3 + 1] - H[j3, i3]) * (us - i3)
        rocky = ((gm > 0.6) | (hs3 > 14.0)) & (hs3 > 1.0) & (rng.random(ns) < 0.55)
        if rocky.any():
            sx, sz, sy = x0 + us[rocky], z0 + vs[rocky], hs3[rocky] + 0.03
            ux, uz = -gx[rocky] / (gm[rocky] + 1e-4), -gz[rocky] / (gm[rocky] + 1e-4)
            L = 0.3 + 0.6 * rng.random(sx.size)
            ex, ez = sx + ux * L, sz + uz * L
            ey = sy - gm[rocky] * L + 0.03
            scree_start = base.shape[0]
            sb = np.stack([sx, sy, sz], 1)
            se = np.stack([ex, ey, ez], 1)
            snowy = sy > 24.0
            scol = np.where(snowy[:, None], np.array([0.85, 0.9, 1.0]), np.array([0.55, 0.52, 0.5])) * (0.4 + 0.7 * rng.random(sx.size))[:, None]
            base = np.concatenate([base, sb])
            tip = np.concatenate([tip, se])
            cc = np.concatenate([cc, scol])
            fl = np.concatenate([fl, np.zeros(sx.size, bool)])
            m = base.shape[0]
            scree_n = sx.size
        else:
            scree_n = 0
            scree_start = 0
        # reeds / cattails along the water's edge
        u2 = rng.random(int(S * S * density * 0.12)) * S
        v2 = (part + rng.random(u2.size)) * (S / parts)
        i2 = np.minimum(u2.astype(np.int32), S - 1)
        j2 = np.minimum(v2.astype(np.int32), S - 1)
        h2 = H[j2, i2] * (1 - (u2 - i2)) + H[j2, i2 + 1] * (u2 - i2)
        rd = (h2 > -0.45) & (h2 < 0.45)
        rx, rz, rh = x0 + u2[rd], z0 + v2[rd], h2[rd]
        nr = rx.size
        if nr:
            L = 0.8 + 0.9 * rng.random(nr)
            th2 = rng.random(nr) * 6.283
            lean = 0.08 + 0.12 * rng.random(nr)
            rb = np.stack([rx, rh, rz], 1)
            rt = np.stack([rx + np.cos(th2) * lean * L, rh + L, rz + np.sin(th2) * lean * L], 1)
            rc = np.array([0.38, 0.55, 0.3]) * (0.6 + 0.5 * rng.random(nr))[:, None]
            head = rng.random(nr) < 0.35            # brown cattail heads
            hb = rb[head] + (rt[head] - rb[head]) * 0.78
            base = np.concatenate([base, rb, hb])
            tip = np.concatenate([tip, rt, rt[head]])
            cc = np.concatenate([cc, rc, np.tile(np.array([[0.45, 0.28, 0.15]]), (int(head.sum()), 1))])
            fl = np.concatenate([fl, np.zeros(nr + int(head.sum()), bool)])
            m = base.shape[0]
        pos = np.empty((m * 2, 3), np.float32)
        pos[0::2] = base
        pos[1::2] = tip
        col = np.empty((m * 2, 4), np.float32)
        col[0::2, :3] = cc * 0.22
        col[0::2, 3] = 0.0
        col[1::2, :3] = cc
        col[1::2, 3] = 1.0
        col[1::2][fl, 3] = 0.6
        if scree_n:                      # scree does not move in the wind
            col[1::2][scree_start:scree_start + scree_n, 3] = 0.0
        # shuffle blades so a draw-range subset (quality setting) stays uniform
        order = rng.permutation(m)
        pos = pos.reshape(m, 2, 3)[order].reshape(-1, 3)
        col = col.reshape(m, 2, 4)[order].reshape(-1, 4)
        return pos, (np.clip(col, 0, 1) * 255).astype(np.uint8)

    # ---------------------------------------------------------------- minimap
    def minimap(self, px, pz, size=120, scale=6.0):
        o = (np.arange(size) - size / 2) * scale
        X, Z = np.meshgrid(px + o, pz + o)
        h, mm, rr = self.fields(X, Z)
        f = self.forest(X, Z)
        img = np.zeros((size, size, 3), np.float32)
        img[:] = (0.12, 0.30, 0.20)
        img[f > 0.55] = (0.06, 0.20, 0.16)
        img[h > 13] = (0.40, 0.40, 0.44)
        img[h > 28] = (0.90, 0.92, 0.96)
        img[(h > -0.2) & (h < 0.5)] = (0.20, 0.18, 0.14)
        img[h < -0.2] = (0.10, 0.22, 0.45)
        shade = np.clip(1.0 + (np.roll(h, 1, 1) - h) * 0.08, 0.6, 1.4)[..., None]
        img *= shade
        return (np.clip(img, 0, 1) * 255).astype(np.uint8)
