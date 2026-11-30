"""Game logic: hero movement, terrain following, collisions, attacks, dash.

Runs inside a Web Worker (Pyodide).  The renderer sends world-space input
each frame and receives a compact state vector plus "cues" for effects.
Chunk generation is sliced into small steps (python generators) so the hero
never freezes while the world streams in.
"""
import math

import numpy as np

from .world3d import World, CHUNK

HEROES = {
    0: {"name": "samurai", "speed": 2.9, "dash": 15.0, "attack": 0.34, "reach": 2.6, "jump": 5.2},
    1: {"name": "knight", "speed": 2.6, "dash": 12.5, "attack": 0.46, "reach": 3.0, "jump": 4.7},
}
SPRINT = 2.0          # Shift: run twice as fast / jump twice as high
# per weapon: attack duration multiplier, reach (m), move speed multiplier
WEAPONS = {
    0: [(1.0, 2.5, 1.0), (1.3, 3.2, 0.95), (1.25, 3.6, 0.95), (0.8, 2.3, 1.05)],   # katana, nodachi, naginata, dual
    1: [(1.0, 2.8, 1.0), (1.2, 2.9, 0.95), (1.45, 2.6, 0.88), (1.3, 3.8, 0.92)],   # sword, axe, hammer, halberd
}


class Game:
    def __init__(self, seed=1337):
        self.world = World(seed)
        self.colliders = {}
        self.heights = {}
        self.hero = 0
        self.weapon = 0
        self.x, self.z = self._spawn()
        self.y = self.height(self.x, self.z)
        self.vx = self.vz = 0.0
        self.yaw = 0.0
        self.attack_t = -1.0
        self.attack_dir = 1.0
        self.queued = False
        self.dash_t = -1.0
        self.dash_cd = 0.0
        self.dash_dir = (0.0, 1.0)
        self.air = False          # airborne?
        self.vy = 0.0
        self.land_t = 9.0         # time since the last landing (soft landing window)
        self.no_trees = False
        self.tree_cols = {}
        self.walk = 0.0
        self.cues = []
        self.jobs = []          # pending chunk generators
        self.ready = []         # finished chunk payloads

    # ----------------------------------------------------------------- spawn
    def _spawn(self):
        rng = np.random.default_rng(self.world.seed)
        for radius in (150, 400, 1000, 2500):
            x = rng.uniform(-radius, radius, 2500)
            z = rng.uniform(-radius, radius, 2500)
            h, mm, rr = self.world.fields(x, z)
            h2 = self.world.height(x + 12.0, z)
            h3 = self.world.height(x - 6.0, z + 10.0)
            f = self.world.forest(x, z)
            ok = (h > 1.0) & (h < 5.0) & ((h2 < -0.3) | (h3 < -0.3)) & (rr > 2.5) & (f < 0.55)
            if ok.any():
                i = int(np.argmax(ok))
                return float(x[i]), float(z[i])
        return 0.0, 0.0

    # ------------------------------------------------------------- streaming
    def request(self, cx, cz, kind):
        """Queue generation of chunk (cx, cz). kind: 'base' or 'grass'."""
        self.jobs.append(self._job(int(cx), int(cz), str(kind)))

    def _job(self, cx, cz, kind):
        w = self.world
        if kind == "base":
            S = CHUNK
            x0, z0 = cx * S, cz * S
            gx = np.arange(x0 - 1, x0 + S + 2, dtype=np.float64)
            gz = np.arange(z0 - 1, z0 + S + 2, dtype=np.float64)
            PX, PZ = np.meshgrid(gx, gz)
            yield
            c = w.chunk_base(cx, cz, PX, PZ)
            self._register(cx, cz, c)
            yield
            c["leaf_pos"], c["leaf_col"] = w._foliage(c["trees"], cx, cz)
            c["kind"] = "base"
            self.ready.append(c)
        else:
            c = {"kind": "grass", "cx": cx, "cz": cz}
            yield
            g = w.grass_chunk(cx, cz, 40.0, 4)
            try:
                while True:
                    next(g)
                    yield
            except StopIteration as e:
                c["grass_pos"], c["grass_col"] = e.value
            self.ready.append(c)

    def work(self, budget_steps=1):
        """Run a few slices of pending generation jobs."""
        n = 0
        while self.jobs and n < budget_steps:
            try:
                next(self.jobs[0])
            except StopIteration:
                self.jobs.pop(0)
            n += 1
        return len(self.jobs)

    def take_ready(self):
        r = self.ready
        self.ready = []
        return r

    def drop(self, cx, cz):
        self.colliders.pop((int(cx), int(cz)), None)
        self.tree_cols.pop((int(cx), int(cz)), None)
        self.heights.pop((int(cx), int(cz)), None)

    def height(self, x, z):
        """Bilinear terrain height from cached chunk grids (fast path)."""
        cx, cz = int(math.floor(x / CHUNK)), int(math.floor(z / CHUNK))
        H = self.heights.get((cx, cz))
        if H is None:
            return float(self.world.height(x, z))
        u = x - cx * CHUNK
        v = z - cz * CHUNK
        i, j = min(int(u), CHUNK - 1), min(int(v), CHUNK - 1)
        fu, fv = u - i, v - j
        return float(H[j, i] * (1 - fu) * (1 - fv) + H[j, i + 1] * fu * (1 - fv) +
                     H[j + 1, i] * (1 - fu) * fv + H[j + 1, i + 1] * fu * fv)

    def _register(self, cx, cz, c):
        t, r, pr = c["trees"], c["rocks"], c["props"]
        cols = []
        lan = pr[(pr[:, 3] == 0)] if pr.shape[0] else pr
        if lan.shape[0]:
            cols.append(np.stack([lan[:, 0], lan[:, 2], np.full(lan.shape[0], 0.4, np.float32)], 1))
        self.tree_cols[(cx, cz)] = (np.stack([t[:, 0], t[:, 2], np.full(t.shape[0], 0.55, np.float32)], 1)
                                    if t.shape[0] else np.zeros((0, 3), np.float32))
        if r.shape[0]:
            big = r[:, 3] > 0.55
            if big.any():
                rb = r[big]
                cols.append(np.stack([rb[:, 0], rb[:, 2], rb[:, 3] * 0.85], 1))
        self.colliders[(cx, cz)] = np.concatenate(cols) if cols else np.zeros((0, 3), np.float32)
        self.heights[(cx, cz)] = c["height"]

    # ------------------------------------------------------------------ step
    def step(self, dt, mx, mz, events, held=0):
        """held: bit 1 = sprint (Shift)."""
        dt = min(max(float(dt), 0.0), 0.1)
        sprint = bool(int(held) & 1)
        h = HEROES[self.hero]
        for e in str(events).split(","):
            if not e:
                continue
            if e.startswith("hero:"):
                self.hero = int(e[5:]) % 2
                h = HEROES[self.hero]
            elif e.startswith("weapon:"):
                self.weapon = int(e[7:]) % 4
            elif e.startswith("notrees:"):
                self.no_trees = e[8:] == "1"
            elif e == "attack":
                if self.attack_t < 0:
                    self._attack()
                else:
                    self.queued = True
            elif e == "jump" and not self.air and self.land_t > 0.12:
                self.air = True
                # Shift+jump: twice the height (v scales with sqrt of height)
                self.vy = h["jump"] * (math.sqrt(SPRINT) if sprint else 1.0)
                self.cues.append("jump2" if sprint else "jump")
            elif e == "dash" and self.dash_cd <= 0 and self.attack_t < 0:
                self.dash_t = 0.0
                self.dash_cd = 0.6
                m = math.hypot(mx, mz)
                self.dash_dir = (mx / m, mz / m) if m > 0.2 else (math.sin(self.yaw), math.cos(self.yaw))
                self.cues.append("dash")
            elif e.startswith("tp:"):
                a, b = e[3:].split(":")
                self.x, self.z = float(a), float(b)

        m = math.hypot(mx, mz)
        if m > 1.0:
            mx, mz, m = mx / m, mz / m, 1.0
        wdur, wreach, wspeed = WEAPONS[self.hero][self.weapon]
        speed = h["speed"] * wspeed * (SPRINT if sprint else 1.0)
        if self.attack_t >= 0:
            speed *= 0.3
        ground = self.height(self.x, self.z)
        depth = max(0.0, -ground)
        if depth > 0.05 and not self.air:
            speed *= max(0.45, 1.0 - depth * 0.45)
        self.land_t += dt
        if self.land_t < 0.22:                     # soft landing: knees absorb the fall
            speed *= 0.55 + 0.45 * self.land_t / 0.22
        tvx, tvz = mx * speed, mz * speed
        self.dash_cd -= dt
        if self.dash_t >= 0:
            self.dash_t += dt
            if self.dash_t > 0.22:
                self.dash_t = -1.0
            else:
                tvx, tvz = self.dash_dir[0] * h["dash"], self.dash_dir[1] * h["dash"]
        # smooth acceleration (less control in the air)
        rate = 25.0 if self.dash_t >= 0 else (2.5 if self.air else 6.0)
        a = 1.0 - math.exp(-dt * rate)
        self.vx += (tvx - self.vx) * a
        self.vz += (tvz - self.vz) * a
        nx = self.x + self.vx * dt
        nz = self.z + self.vz * dt
        # too steep? (cliffs / mountain walls) – only matters on the ground
        nh = self.height(nx, nz)
        dist = math.hypot(nx - self.x, nz - self.z)
        if dist > 1e-6 and (nh - max(ground, self.y if self.air else ground)) / dist > 1.6:
            nx, nz = self.x, self.z
            self.vx *= 0.2
            self.vz *= 0.2
        nx, nz = self._collide(nx, nz)
        self.x, self.z = nx, nz
        ground = self.height(self.x, self.z)
        floor_y = max(ground, -0.95)
        if self.air:
            # floaty arc: strong lift, gentle hang at the apex, smooth fall
            if self.vy > 1.4:
                g = 12.0
            elif self.vy > -1.6:
                g = 5.5
            else:
                g = 9.5
            self.vy = max(self.vy - g * dt, -9.0)
            self.y += self.vy * dt
            if self.y <= floor_y:
                impact = -self.vy
                self.y = floor_y
                self.vy = 0.0
                self.air = False
                self.land_t = 0.0
                self.cues.append("land:%.1f" % impact)
        else:
            # walking off a ledge -> start falling instead of snapping down
            if self.y - floor_y > 0.6:
                self.air = True
                self.vy = 0.0
            else:
                self.y = floor_y
        sp = math.hypot(self.vx, self.vz)
        if sp > 0.3 and self.attack_t < 0:
            target = math.atan2(self.vx, self.vz)
            d = (target - self.yaw + math.pi) % (2 * math.pi) - math.pi
            self.yaw += d * min(1.0, dt * 8.0)
        if not self.air:
            step_len = 0.95 if sp > h["speed"] * 1.4 else 0.75
            prev = self.walk
            self.walk += dt * sp / step_len
            if sp > 0.8 and ground < -0.05 and int(self.walk * 2) != int(prev * 2):
                self.cues.append("splash")
        # attack timeline
        if self.attack_t >= 0:
            self.attack_t += dt
            if self.attack_t > h["attack"] * wdur + 0.12:
                self.attack_t = -1.0
                if self.queued:
                    self.queued = False
                    self._attack()
        cues = ",".join(self.cues)
        self.cues = []
        return [self.x, self.y, self.z, self.yaw, sp, self.attack_t, self.attack_dir,
                1.0 if self.dash_t >= 0 else 0.0, max(0.0, -ground), float(self.hero),
                self.walk, h["attack"] * wdur, wreach, float(self.weapon),
                self.y - floor_y, 1.0 if self.air else 0.0, self.land_t, 1.0 if sprint else 0.0,
                self.vy, h["speed"]], cues

    def _attack(self):
        self.attack_t = 0.0
        self.attack_dir = -self.attack_dir
        self.cues.append("slash")

    def _collide(self, x, z):
        cx, cz = int(math.floor(x / CHUNK)), int(math.floor(z / CHUNK))
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                c = self.colliders.get((cx + ox, cz + oz))
                t = None if self.no_trees else self.tree_cols.get((cx + ox, cz + oz))
                if t is not None and t.shape[0]:
                    c = t if c is None or c.shape[0] == 0 else np.concatenate([c, t])
                if c is None or c.shape[0] == 0:
                    continue
                dx = x - c[:, 0]
                dz = z - c[:, 1]
                d = np.sqrt(dx * dx + dz * dz)
                rr = c[:, 2] + 0.35
                hit = d < rr
                if hit.any():
                    for i in np.nonzero(hit)[0]:
                        di = max(float(d[i]), 1e-4)
                        push = float(rr[i]) - di
                        x += float(dx[i]) / di * push
                        z += float(dz[i]) / di * push
        return x, z

    def minimap(self, size=120, scale=6.0):
        return self.world.minimap(self.x, self.z, size, scale)
