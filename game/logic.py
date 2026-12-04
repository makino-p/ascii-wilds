"""Game logic: hero movement, terrain following, collisions, attacks, dash.

Runs inside a Web Worker (Pyodide).  The renderer sends world-space input
each frame and receives a compact state vector plus "cues" for effects.
Chunk generation is sliced into small steps (python generators) so the hero
never freezes while the world streams in.
"""
import math

import numpy as np

from .world3d import World, CHUNK
from .combat import MOVES, BLOCK, TWO_HANDED, STAMINA_MAX, DODGE_COST, KIND_CODE

HEROES = {
    0: {"name": "samurai", "speed": 2.9, "dash": 15.0, "attack": 0.34, "reach": 2.6, "jump": 5.2},
    1: {"name": "knight", "speed": 2.6, "dash": 12.5, "attack": 0.46, "reach": 3.0, "jump": 4.7},
    2: {"name": "ninja", "speed": 3.15, "dash": 17.0, "attack": 0.3, "reach": 2.4, "jump": 5.8},
    3: {"name": "monk", "speed": 2.95, "dash": 15.0, "attack": 0.32, "reach": 2.6, "jump": 5.5},
    4: {"name": "viking", "speed": 2.55, "dash": 12.0, "attack": 0.48, "reach": 3.0, "jump": 4.6},
    5: {"name": "shaman", "speed": 2.8, "dash": 14.0, "attack": 0.38, "reach": 2.8, "jump": 5.0},
    6: {"name": "corsair", "speed": 2.85, "dash": 14.5, "attack": 0.34, "reach": 2.6, "jump": 5.1},
}
SPRINT = 2.0          # Shift: run twice as fast / jump twice as high
# per weapon: attack duration multiplier, reach (m), move speed multiplier
WEAPONS = {
    0: [(1.0, 2.5, 1.0), (1.3, 3.2, 0.95), (1.25, 3.6, 0.95), (0.8, 2.3, 1.05)],   # katana, nodachi, naginata, dual
    1: [(1.0, 2.8, 1.0), (1.2, 2.9, 0.95), (1.45, 2.6, 0.88), (1.3, 3.8, 0.92)],   # sword, axe, hammer, halberd
    2: [(0.9, 2.3, 1.05), (0.75, 2.0, 1.08), (1.15, 3.8, 0.98)],                   # ninjato, tanto, kusarigama
    3: [(1.0, 3.4, 1.02), (0.7, 1.8, 1.08), (1.25, 3.3, 0.95)],                    # bo, fists, ringed staff
    4: [(1.15, 2.7, 0.95), (1.0, 2.8, 0.97), (1.5, 3.4, 0.88)],                    # axe+shield, sword+shield, dane axe
    5: [(1.1, 3.5, 0.98), (0.8, 2.1, 1.05), (0.85, 2.3, 1.03)],                    # spirit staff, bone knife, hatchets
    6: [(0.95, 2.5, 1.02), (1.1, 2.6, 0.98), (0.85, 2.4, 1.04)],                   # sabre, cutlass, two sabres
}
# firearms suited to each hero (last weapon of every list): reach is the stock bash
GUNS = {0: (1.0, 2.2, 0.95), 1: (1.0, 2.4, 0.9), 2: (1.0, 2.0, 1.02), 3: (1.0, 3.4, 0.97),
        4: (1.0, 2.4, 0.92), 5: (1.0, 2.4, 0.97), 6: (1.0, 2.2, 1.0)}
for _h, _g in GUNS.items():
    WEAPONS[_h].append(_g)
# one shared arsenal: any hero may take any weapon. Global index -> (origin hero, index in its list);
# the order (heroes 0..6, each hero's list in order) must match ARSENAL in js/heroes.js
ARSENAL = [(_h, _i) for _h in sorted(MOVES) for _i in range(len(MOVES[_h]))]
HOME = {_h: ARSENAL.index((_h, 0)) for _h in MOVES}


def arsenal_info():
    """JSON for the weapon menu: name, damage, reach, speed and special move of every weapon."""
    import json
    out = []
    for o, i in ARSENAL:
        m = MOVES[o][i]
        lt, sp = m["light"], m["special"]
        ex = lt[5]
        pel = ex.get("pellets", 1)
        out.append({"name": m["name"], "dmg": lt[3] * pel, "heavy": m["heavy"][3], "reach": lt[1],
                    "rate": round(1.0 / (lt[0] * WEAPONS[o][i][0]), 2), "move": WEAPONS[o][i][2],
                    "special": sp[5].get("label", ""), "gun": bool(ex.get("gun")), "two": (o, i) in TWO_HANDED})
    return json.dumps(out, ensure_ascii=False)


class Game:
    def __init__(self, seed=1337):
        self.world = World(seed)
        self.colliders = {}
        self.heights = {}
        self.hero = 0
        self.weapon = 0
        self.ice = False
        self.aiming = False
        self.aim_yaw = 0.0
        self.aim_pitch = 0.0
        self.x, self.z = self._spawn()
        self.y = self.height(self.x, self.z)
        self.vx = self.vz = 0.0
        self.yaw = 0.0
        self.attack_dir = 1.0
        self.queued = False
        self.dash_dir = (0.0, 1.0)
        self.air = False          # airborne?
        self.vy = 0.0
        self.land_t = 9.0         # time since the last landing (soft landing window)
        self.wings = 0            # winged lights collected in the story: glide + flaps in the air
        self.flaps = 0            # flaps left until the next landing
        self.gliding = False
        self.no_trees = False
        # dragon: wanders high in the sky; 'X' makes it hunt the hero
        self.rng = np.random.default_rng((self.world.seed + 99) & 0xFFFFFFFF)
        self.dragon = {"p": np.array([self.x + 30.0, self.y + 16.0, self.z - 25.0]), "v": np.array([10.0, 0.0, 0.0]),
                       "mode": 0, "target": None, "fire": 2.5, "orbit": 0.0, "t": 0.0, "parried": 0}
        self.balls = []           # light orbs: dict(id, p, v, life)
        self.ball_id = 0
        self.hp = 100.0
        self.hurt_t = 9.0
        self.down_t = -1.0
        self.tree_cols = {}
        # combat
        self.act = None           # current move: dict(kind, t, dur, move, hit, combo)
        self.combo = 0
        self.last_light_end = -9.0
        self.time = 0.0
        self.stamina = STAMINA_MAX
        self.stam_idle = 0.0
        self.blocking = False
        self.block_t = 0.0
        self.dodge_t = -1.0
        self.dodge_dir = (0.0, 1.0)
        self.stun_t = 0.0
        self.others = []          # [(id, x, y, z)] other players (collision + hits)
        # the player's campfire (placed where they enter) + crystals that feed it
        self.energy = 100.0
        self.fire = None          # (x, y, z)
        self.sitting = False
        self.crystals = {}        # (cx, cz) -> [(cid, x, y, z)]
        self.taken = {}           # cid -> time taken (respawns after 90 s)
        self.walk = 0.0
        self.cues = []
        self.jobs = []          # pending chunk generators
        self.ready = []         # finished chunk payloads

    # ----------------------------------------------------------------- spawn
    def _spawn(self):
        rng = np.random.default_rng(self.world.seed & 0xFFFFFFFF)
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
            c["leaf_pos"], c["leaf_col"] = w._foliage(c["trees"], cx, cz, c["props"])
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
                c["grass_pos"], c["grass_col"], c["grass_meta"] = e.value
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
        self.crystals.pop((int(cx), int(cz)), None)
        self.tree_cols.pop((int(cx), int(cz)), None)
        self.heights.pop((int(cx), int(cz)), None)

    def height(self, x, z):
        """Walkable height: in winter lakes and rivers freeze, so water counts as ground at 0."""
        h = self._height(x, z)
        return 0.0 if self.ice and h < 0.0 else h

    def _height(self, x, z):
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
        cr = pr[(pr[:, 3] == 4)] if pr.shape[0] else pr
        self.crystals[(cx, cz)] = [("%d_%d_%d" % (cx, cz, i), float(q[0]), float(q[1]), float(q[2])) for i, q in enumerate(cr)]

    # ------------------------------------------------------------------ step
    def step(self, dt, mx, mz, events, held=0, others=None):
        """held: bit 1 = sprint (Shift), bit 2 = block.  others: flat [id, x, y, z, ...]."""
        dt = min(max(float(dt), 0.0), 0.1)
        self.time += dt
        sprint = bool(int(held) & 1)
        want_block = bool(int(held) & 2)
        jump_held = bool(int(held) & 4)
        self.aiming = bool(int(held) & 8) and self._moves()["light"][5].get("gun", False)
        if others is not None:
            try:
                o = list(others)
                lst = [(int(o[i]), float(o[i + 1]), float(o[i + 2]), float(o[i + 3])) for i in range(0, len(o) - 3, 4)]
                self.others = [t for t in lst if all(math.isfinite(v) for v in t[1:])]
            except Exception:
                self.others = []
        h = HEROES[self.hero]
        for e in str(events).split(","):
            if not e:
                continue
            if 'nan' in e.lower() or 'undefined' in e:
                continue          # a malformed network event must never break the game
            try:
                if e.startswith("hero:"):
                    self.hero = int(e[5:]) % len(HEROES)
                    h = HEROES[self.hero]
                    self.weapon %= len(ARSENAL)
                elif e.startswith("weapon:"):
                    self.weapon = int(e[7:]) % len(ARSENAL)
                elif e.startswith("face:"):
                    a_, p_ = e[5:].split(":")
                    self.aim_yaw, self.aim_pitch = float(a_), max(-1.2, min(1.2, float(p_)))
                elif e.startswith("ice:"):
                    self.ice = e[4:] == "1"
                elif e.startswith("notrees:"):
                    self.no_trees = e[8:] == "1"
                elif e == "dragon":
                    self.dragon["mode"] = 1 - self.dragon["mode"]
                    self.dragon["parried"] = 0
                    self.dragon["fire"] = 2.0
                    self.cues.append("roar")
                elif e.split(":")[0] in ("attack", "light", "heavy", "special"):
                    parts = e.split(":")
                    kind = "light" if parts[0] == "attack" else parts[0]
                    aim = float(parts[1]) if len(parts) > 1 and parts[1] else None
                    if len(parts) > 2 and parts[2]:
                        self.aim_pitch = max(-1.2, min(1.2, float(parts[2])))
                    if self.act is None:
                        self._start_move(kind, aim)
                    elif kind == "light":
                        self.queued = aim if aim is not None else True
                elif e.startswith("dmg:"):
                    self._take_hit(e[4:].split(":"))
                elif e == "stagger":
                    self._stagger(0.8)
                elif e == "sit":
                    if self.sitting:
                        self.sitting = False
                        self.cues.append("stand")
                    elif not self.air and self.act is None and self.dodge_t < 0 and self.down_t < 0:
                        self.sitting = True
                        self.vx = self.vz = 0.0
                        self.cues.append("sit")
                elif e == "placefire" or e.startswith("placefire:"):
                    # light the campfire a couple of metres in front of the hero
                    fx = self.x + math.sin(self.yaw) * 2.2
                    fz = self.z + math.cos(self.yaw) * 2.2
                    self.fire = (fx, self.height(fx, fz), fz)
                elif e.startswith("wings:"):
                    self.wings = max(0, int(e[6:]))
                    self.flaps = min(self.wings, 4)
                elif e == "jump" and self.air and self.flaps > 0 and self.down_t < 0:
                    # a flap of the cape in the air (one per winged light, refilled on landing)
                    self.flaps -= 1
                    self.vy = max(self.vy, 0.0) + 4.2
                    self.cues.append("flap")
                elif e.startswith("taken:"):
                    self.taken[e[6:]] = self.time
                elif e == "jump" and not self.air and self.land_t > 0.12 and not self.sitting:
                    self.air = True
                    # Shift+jump: twice the height (v scales with sqrt of height)
                    self.vy = h["jump"] * (math.sqrt(SPRINT) if sprint else 1.0)
                    self.cues.append("jump2" if sprint else "jump")
                elif e in ("dash", "dodge") and self.dodge_t < 0 and self.act is None and self.stun_t <= 0 \
                        and self.down_t < 0 and self.stamina >= DODGE_COST:
                    # dodge roll: short burst with invulnerability frames
                    self.dodge_t = 0.0
                    self._spend(DODGE_COST)
                    m = math.hypot(mx, mz)
                    self.dodge_dir = (mx / m, mz / m) if m > 0.2 else (-math.sin(self.yaw), -math.cos(self.yaw))
                    self.cues.append("dash")
                elif e.startswith("tp:"):
                    a, b = e[3:].split(":")
                    self.x, self.z = float(a), float(b)
            except Exception as ex:   # skip the bad event, keep playing
                self.cues.append("badevent")
                print("bad event", e, ex)

        if self.down_t >= 0:
            mx = mz = 0.0
        if self.sitting:
            # any movement, attack, block or jump gets you back on your feet
            if math.hypot(mx, mz) > 0.25 or self.act is not None or want_block or self.air:
                self.sitting = False
                self.cues.append("stand")
            else:
                mx = mz = 0.0
        m = math.hypot(mx, mz)
        if m > 1.0:
            mx, mz, m = mx / m, mz / m, 1.0
        wdur, wreach, wspeed = WEAPONS[ARSENAL[self.weapon][0]][ARSENAL[self.weapon][1]]
        speed = h["speed"] * wspeed * (SPRINT if sprint and not self.blocking else 1.0)
        if self.gliding:
            speed *= 1.5            # soaring with the cape open
        if self.act is not None:
            speed *= 0.3 if not self.act["move"][5].get("gun") else 0.6
        if self.aiming:
            speed = min(speed, h["speed"] * 0.6)      # careful steps while aiming
        # block: hold to guard, drains stamina, slows you down
        can_block = want_block and self.act is None and self.dodge_t < 0 and self.stun_t <= 0 and self.down_t < 0 \
            and not self.air and self.stamina > 1.0
        if can_block:
            if not self.blocking:
                self.block_t = 0.0
                self.cues.append("guard")
            self.blocking = True
            self.block_t += dt
            self._spend(6.0 * dt)
            speed *= 0.4
        else:
            self.blocking = False
        if self.stun_t > 0:
            self.stun_t -= dt
            speed *= 0.15
        ground = self.height(self.x, self.z)
        depth = max(0.0, -ground)
        if depth > 0.05 and not self.air:
            speed *= max(0.45, 1.0 - depth * 0.45)
        self.land_t += dt
        if self.land_t < 0.22:                     # soft landing: knees absorb the fall
            speed *= 0.55 + 0.45 * self.land_t / 0.22
        tvx, tvz = mx * speed, mz * speed
        if self.dodge_t >= 0:
            self.dodge_t += dt
            if self.dodge_t > 0.45:
                self.dodge_t = -1.0
            else:
                k = 1.0 - self.dodge_t / 0.45
                tvx, tvz = self.dodge_dir[0] * (4.0 + 7.0 * k), self.dodge_dir[1] * (4.0 + 7.0 * k)
        lunge = self._lunge()
        if lunge:
            tvx, tvz = math.sin(self.yaw) * lunge, math.cos(self.yaw) * lunge
        # smooth acceleration (less control in the air)
        rate = 25.0 if (self.dodge_t >= 0 or lunge) else (2.5 if self.air else 6.0)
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
            # glide: holding jump while falling opens the cape (needs winged light)
            self.gliding = self.wings > 0 and jump_held and self.vy < 0 and self.down_t < 0
            if self.gliding:
                g = 2.0
                self.vy = max(self.vy - g * dt, -max(0.7, 2.4 - 0.2 * self.wings))
                if self.vy < -3.0:
                    self.vy += 12.0 * dt          # catch the fall smoothly
            else:
                self.vy = max(self.vy - g * dt, -9.0)
            self.y += self.vy * dt
            if self.y <= floor_y:
                impact = -self.vy
                self.y = floor_y
                self.vy = 0.0
                self.air = False
                self.gliding = False
                self.flaps = min(self.wings, 4)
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
        if self.aiming and self.down_t < 0:
            d = (self.aim_yaw - self.yaw + math.pi) % (2 * math.pi) - math.pi
            self.yaw += d * min(1.0, dt * 20.0)
        elif sp > 0.3 and self.act is None and not self.blocking:
            target = math.atan2(self.vx, self.vz)
            d = (target - self.yaw + math.pi) % (2 * math.pi) - math.pi
            self.yaw += d * min(1.0, dt * 8.0)
        if not self.air:
            step_len = 0.95 if sp > h["speed"] * 1.4 else 0.75
            prev = self.walk
            self.walk += dt * sp / step_len
            if sp > 0.8 and ground < -0.05 and int(self.walk * 2) != int(prev * 2):
                self.cues.append("splash")
        self._update_move(dt)
        self._update_resources(dt)
        adur = self.act["dur"] if self.act else 0.4
        reach_now = self.act["move"][1] if self.act else wreach
        self._update_dragon(dt, reach_now, adur)
        cues = ",".join(self.cues)
        self.cues = []
        d = self.dragon
        balls = []
        for b in self.balls:
            balls += [b["id"], float(b["p"][0]), float(b["p"][1]), float(b["p"][2])]
        a = self.act
        return [self.x, self.y, self.z, self.yaw, sp, a["t"] if a else -1.0, self.attack_dir,
                1.0 if self.dodge_t >= 0 else 0.0, max(0.0, -ground), float(self.hero),
                self.walk, a["dur"] if a else 0.4, a["move"][1] if a else wreach, float(self.weapon),
                self.y - floor_y, 1.0 if self.air else 0.0, self.land_t, 1.0 if sprint else 0.0,
                self.vy, h["speed"],
                float(d["p"][0]), float(d["p"][1]), float(d["p"][2]), float(d["v"][0]), float(d["v"][1]), float(d["v"][2]),
                float(d["mode"]), self.hp, self.hurt_t, 1.0 if self.down_t >= 0 else 0.0, float(d["parried"]),
                self.stamina, 1.0 if self.blocking else 0.0, self.dodge_t, float(KIND_CODE[a["kind"]]) if a else -1.0,
                float(a["combo"]) if a else 0.0, self.energy, 1.0 if self.stun_t > 0 else 0.0,
                1.0 if self.sitting else 0.0,
                self.fire[0] if self.fire else 0.0, self.fire[1] if self.fire else -999.0, self.fire[2] if self.fire else 0.0,
                1.0 if self.gliding else 0.0, float(self.flaps), 1.0 if self.aiming else 0.0], cues, balls

    # ---------------------------------------------------------------- dragon
    def _update_dragon(self, dt, reach, adur):
        d = self.dragon
        d["t"] += dt
        hc = np.array([self.x, self.y + 1.0, self.z])
        if d["mode"] == 0:
            # lazy random flight far above the land
            if d["target"] is None or np.linalg.norm(d["target"] - d["p"]) < 20 or d["t"] > 14:
                a = self.rng.uniform(0, 6.283)
                r = self.rng.uniform(20, 70)
                tx, tz = self.x + np.cos(a) * r, self.z + np.sin(a) * r
                ty = max(self.y + self.rng.uniform(10, 22), max(self.height(tx, tz), 0.0) + 12.0)
                d["target"] = np.array([tx, ty, tz])
                d["t"] = 0.0
            want = d["target"] - d["p"]
            want = want / (np.linalg.norm(want) + 1e-6) * 15.0
            want[1] += math.sin(d["t"] * 0.8) * 3.0
            k = min(1.0, dt * 0.7)
        else:
            # hunt: circle low over the hero and breathe light orbs
            d["orbit"] += dt * 0.5
            tgt = hc + np.array([math.cos(d["orbit"]) * 12.0, 6.0 + math.sin(d["orbit"] * 1.7) * 1.5, math.sin(d["orbit"]) * 12.0])
            want = (tgt - d["p"]) * 1.4
            sp = np.linalg.norm(want)
            if sp > 22.0:
                want *= 22.0 / sp
            k = min(1.0, dt * 1.6)
            d["fire"] -= dt
            dist = np.linalg.norm(hc - d["p"])
            if d["fire"] <= 0 and dist < 35 and self.down_t < 0:
                self._breathe(hc)
                d["fire"] = self.rng.uniform(1.8, 3.0)
        # terrain avoidance: look ahead along the flight and climb over hills before reaching them
        clear = 4.5 if d["mode"] == 1 else 9.0
        ahead = d["p"] + d["v"] * 1.2
        g_here = max(self.height(float(d["p"][0]), float(d["p"][2])), 0.0)
        g_ahead = max(self.height(float(ahead[0]), float(ahead[2])), 0.0)
        need = max(g_here, g_ahead) + clear - float(d["p"][1])
        if need > 0:
            want[1] = max(want[1], need * 3.0)
        d["v"] = d["v"] + (want - d["v"]) * k
        d["p"] = d["p"] + d["v"] * dt
        # hard floor: the head never goes below the ground (+ body radius)
        floor = g_here + 2.2
        if d["p"][1] < floor:
            d["p"][1] = floor
            if d["v"][1] < 0:
                d["v"][1] = 0.0
        # orbs
        keep = []
        hero_v = np.array([self.vx, 0.0, self.vz])
        fwd = np.array([math.sin(self.yaw), 0.0, math.cos(self.yaw)])
        striking = self.attack_t >= 0.04 and self.attack_t <= adur * 0.85
        for b in self.balls:
            b["life"] -= dt
            b["p"] = b["p"] + b["v"] * dt
            g = self.height(float(b["p"][0]), float(b["p"][2]))
            to = b["p"] - hc
            dist = float(np.linalg.norm(to))
            if striking and dist < reach + 0.7:
                flat = to.copy(); flat[1] = 0.0
                fl = float(np.linalg.norm(flat))
                if fl < 0.4 or float(flat @ fwd) / fl > -0.1:
                    self.cues.append("parry:%.2f:%.2f:%.2f" % tuple(b["p"]))
                    d["parried"] += 1
                    if d["mode"] == 1 and d["parried"] >= 10:
                        # beaten back: the dragon gives up and returns to the sky
                        d["mode"] = 0
                        d["target"] = None
                        self.cues.append("retreat")
                    continue
            if dist < 0.9 and self.down_t < 0:
                self.hp -= 20.0
                self.hurt_t = 0.0
                self.vx += float(b["v"][0]) * 0.45
                self.vz += float(b["v"][2]) * 0.45
                self.cues.append("hurt:%.2f:%.2f:%.2f" % tuple(b["p"]))
                if self.hp <= 0:
                    self.hp = 0.0
                    self.down_t = 0.0
                    self.cues.append("down")
                continue
            if b["p"][1] < max(g, 0.0) + 0.15 or b["life"] <= 0:
                self.cues.append("boom:%.2f:%.2f:%.2f" % tuple(b["p"]))
                continue
            keep.append(b)
        self.balls = keep
        del hero_v
        # wounds heal slowly; after being knocked down the hero gets back up
        self.hurt_t += dt
        if self.down_t >= 0:
            self.down_t += dt
            if self.down_t > 3.0:
                self.down_t = -1.0
                self.hp = 100.0
                d["mode"] = 0
                self.cues.append("revive")
        elif self.hurt_t > 4.0 and self.hp < 100 and self.energy > 0:
            # only while the campfire burns; faster by the fire or sitting down
            boost = (2.5 if self.near_fire() else 1.0) * (1.5 if self.sitting else 1.0)
            self.hp = min(100.0, self.hp + 4.0 * boost * dt)

    def _breathe(self, hc):
        d = self.dragon
        head = d["p"] + d["v"] / (np.linalg.norm(d["v"]) + 1e-6) * 1.8
        # aim where the hero will be (simple lead)
        speed = 11.0
        lead = hc + np.array([self.vx, 0.0, self.vz]) * (np.linalg.norm(hc - head) / speed) * 0.7
        v = lead - head
        v = v / (np.linalg.norm(v) + 1e-6) * speed
        self.ball_id += 1
        self.balls.append({"id": self.ball_id, "p": head, "v": v, "life": 6.0})
        self.cues.append("fire:%.2f:%.2f:%.2f" % tuple(head))

    # ---------------------------------------------------------------- combat
    @property
    def attack_t(self):
        return self.act["t"] if self.act else -1.0

    def _spend(self, amount):
        self.stamina = max(0.0, self.stamina - amount)
        self.stam_idle = 0.0

    def _moves(self):
        o, i = ARSENAL[self.weapon % len(ARSENAL)]
        return MOVES[o][i]

    def _start_move(self, kind, aim=None):
        if self.down_t >= 0 or self.stun_t > 0 or self.dodge_t >= 0:
            return
        tab = self._moves()
        dur, reach, arc, dmg, cost, extra = tab[kind]
        if self.stamina < cost * 0.5:
            self.cues.append("tired")
            return
        combo = 0
        if kind == "light" and self.time - self.last_light_end < 0.45 and not extra.get("gun"):
            combo = (self.combo + 1) % 3
        self.combo = combo if kind == "light" else 0
        if combo == 2:                         # third hit of the chain is a finisher
            dur, dmg = dur * 1.2, dmg * 1.6
        self._spend(cost)
        if aim is not None:
            self.yaw = aim
        self.blocking = False
        self.attack_dir = -self.attack_dir
        self.act = {"kind": kind, "t": 0.0, "dur": dur, "move": (dur, reach, arc, dmg, cost, extra),
                    "hit": set(), "rehit": 0.0, "combo": combo, "slam": False, "shots": 0}
        self.cues.append("%s:%d:%d" % (kind, combo, 1 if extra.get("spin") else 0))

    def _lunge(self):
        a = self.act
        if a is None:
            return 0.0
        lunge = a["move"][5].get("lunge", 0.0)
        return lunge if lunge and a["t"] < a["dur"] * 0.5 else 0.0

    def _update_move(self, dt):
        a = self.act
        if a is None:
            if self.queued and self.stun_t <= 0:
                aim = None if self.queued is True else self.queued
                self.queued = False
                self._start_move("light", aim)
            return
        a["t"] += dt
        dur, reach, arc, dmg, cost, extra = a["move"]
        f = a["t"] / dur
        if extra.get("gun"):
            n = 2 if extra.get("volley") else 1
            if a["shots"] < n and f >= (0.08 if a["shots"] == 0 else 0.45):
                a["shots"] += 1
                self._fire(reach, arc, dmg, extra, a["kind"])
            if a["t"] >= dur:
                self.act = None
            return
        lo, hi = (0.15, 0.9) if (extra.get("spin") or extra.get("multi")) else (0.35, 0.72)
        if extra.get("multi"):
            a["rehit"] += dt
            if a["rehit"] >= extra["multi"]:
                a["rehit"] = 0.0
                a["hit"] = set()
        if extra.get("aoe") and not a["slam"] and f >= 0.6:
            a["slam"] = True
            cx = self.x + math.sin(self.yaw) * 1.4
            cz = self.z + math.cos(self.yaw) * 1.4
            self.cues.append("slam:%.2f:%.2f" % (cx, cz))
            for (oid, ox, oy, oz) in self.others:
                d = math.hypot(ox - cx, oz - cz)
                if d < extra["aoe"] and oid not in a["hit"]:
                    a["hit"].add(oid)
                    self._hit(oid, ox, oz, dmg * (1.0 - 0.4 * d / extra["aoe"]), extra.get("stun", 0.0), a["kind"])
        elif lo <= f <= hi and not extra.get("aoe"):
            fx, fz = math.sin(self.yaw), math.cos(self.yaw)
            for (oid, ox, oy, oz) in self.others:
                if oid in a["hit"] or abs(oy - self.y) > 2.2:
                    continue
                dx, dz = ox - self.x, oz - self.z
                d = math.hypot(dx, dz)
                if d > reach + 0.45 or d < 1e-3:
                    continue
                if arc < 360 and (dx * fx + dz * fz) / d < math.cos(math.radians(arc / 2)):
                    continue
                a["hit"].add(oid)
                self._hit(oid, ox, oz, dmg, extra.get("stun", 0.0), a["kind"])
        if a["t"] >= dur + 0.12:
            if a["kind"] == "light":
                self.last_light_end = self.time
            self.act = None

    def _fire(self, rng, spread, dmg, extra, kind):
        """Hitscan shot from the muzzle along the aim: players, dragon orbs, terrain."""
        cy, sy = math.cos(self.aim_pitch), math.sin(self.aim_pitch)
        dx, dy, dz = math.sin(self.yaw) * cy, sy, math.cos(self.yaw) * cy
        ox, oy, oz = self.x + dx * 0.7, self.y + 1.4 + dy * 0.7, self.z + dz * 0.7
        # the ground stops the shot
        end = rng
        t = 1.0
        while t < rng:
            px, py, pz = ox + dx * t, oy + dy * t, oz + dz * t
            if py < max(self.height(px, pz), -0.9):
                end = t
                break
            t += 0.75
        tol = math.tan(math.radians(spread * 0.5))
        pellets = extra.get("pellets", 0)
        hits = []
        for (oid, px, py, pz) in self.others:
            vx, vy, vz = px - ox, py + 1.0 - oy, pz - oz
            tt = vx * dx + vy * dy + vz * dz
            if tt <= 0 or tt > end + 0.5:
                continue
            lat = math.sqrt(max(0.0, vx * vx + vy * vy + vz * vz - tt * tt))
            if lat < 0.55 + tt * tol:
                hits.append((tt, oid, px, pz, lat))
        hits.sort()
        if not pellets and not extra.get("pierce") and hits:
            hits = hits[:1]
            end = hits[0][0]
        stun = extra.get("stun", 0.0)
        for (tt, oid, px, pz, lat) in hits:
            k = 1.0 - 0.5 * tt / rng
            if pellets:
                # more of the shot lands the closer to the centre of the cone
                k *= max(1.0, pellets * (1.0 - lat / (0.55 + tt * tol + 1e-6)))
            self._hit(oid, px, pz, dmg * k, stun, kind)
        # light orbs of the dragon can be shot down
        keep = []
        for b in self.balls:
            vx, vy, vz = float(b["p"][0]) - ox, float(b["p"][1]) - oy, float(b["p"][2]) - oz
            tt = vx * dx + vy * dy + vz * dz
            lat = math.sqrt(max(0.0, vx * vx + vy * vy + vz * vz - tt * tt))
            if 0 < tt < end + 0.5 and lat < 0.8 + tt * tol:
                self._orb_parried(b)
            else:
                keep.append(b)
        self.balls = keep
        ex, ey, ez = ox + dx * end, oy + dy * end, oz + dz * end
        self.cues.append("shot:%.2f:%.2f:%.2f:%.2f:%.2f:%.2f:%d" % (ox, oy, oz, ex, ey, ez, extra.get("fx", 0)))
        if extra.get("aoe"):
            self.cues.append("slam:%.2f:%.2f" % (ex, ez))
            for (oid, px, py, pz) in self.others:
                d = math.hypot(px - ex, pz - ez)
                if d < extra["aoe"] and abs(py - ey) < 3.0:
                    self._hit(oid, px, pz, dmg * 0.7 * (1.0 - 0.5 * d / extra["aoe"]), stun, kind)

    def _orb_parried(self, b):
        d = self.dragon
        self.cues.append("parry:%.2f:%.2f:%.2f" % tuple(b["p"]))
        d["parried"] += 1
        if d["mode"] == 1 and d["parried"] >= 10:
            d["mode"] = 0
            d["target"] = None
            self.cues.append("retreat")

    def _hit(self, oid, ox, oz, dmg, stun, kind):
        d = math.hypot(ox - self.x, oz - self.z) or 1.0
        self.cues.append("hit:%d:%.1f:%.2f:%.2f:%.2f:%s:%.2f:%.2f" % (
            oid, dmg, (ox - self.x) / d, (oz - self.z) / d, stun, kind, self.x, self.z))

    def _stagger(self, t):
        self.act = None
        self.queued = False
        self.blocking = False
        self.stun_t = max(self.stun_t, t)
        self.cues.append("stunned")

    def _take_hit(self, parts):
        """Another player's blow reached us: dodge / block / perfect parry / damage."""
        try:
            dmg, kx, kz, stun, attacker, ax, az = float(parts[0]), float(parts[1]), float(parts[2]), \
                float(parts[3]), parts[4], float(parts[5]), float(parts[6])
        except (IndexError, ValueError):
            return
        if self.down_t >= 0:
            return
        if 0.05 <= self.dodge_t <= 0.4:
            self.cues.append("evade:" + attacker)
            return
        if self.blocking:
            tx, tz = ax - self.x, az - self.z
            tl = math.hypot(tx, tz) or 1.0
            facing = (tx * math.sin(self.yaw) + tz * math.cos(self.yaw)) / tl
            if facing > 0.25:
                red, window = BLOCK[self.hero]
                if ARSENAL[self.weapon] in TWO_HANDED:
                    red = min(red, 0.7)
                if self.block_t <= window:
                    self.cues.append("perfect:" + attacker)
                    return
                self._spend(dmg * 0.6)
                dmg *= (1.0 - red)
                self.vx += kx * 2.0
                self.vz += kz * 2.0
                if self.stamina <= 0:
                    self._stagger(0.6)          # guard broken
                    self.cues.append("guardbreak")
                self.cues.append("blocked:" + attacker)
                if dmg < 0.5:
                    return
                self.hp -= dmg
                self.hurt_t = 0.0
                self._check_down(attacker)
                return
        self.hp -= dmg
        self.hurt_t = 0.0
        self.vx += kx * 5.0
        self.vz += kz * 5.0
        self.act = None
        if stun > 0:
            self._stagger(stun)
        self.cues.append("hurtp:%.0f:%s" % (dmg, attacker))
        self._check_down(attacker)

    def _check_down(self, attacker):
        if self.hp <= 0 and self.down_t < 0:
            self.hp = 0.0
            self.down_t = 0.0
            self.act = None
            self.cues.append("down")
            self.cues.append("killedby:" + attacker)

    def near_fire(self):
        return self.fire is not None and self.energy > 0 and math.hypot(self.x - self.fire[0], self.z - self.fire[2]) < 6.0

    def _update_resources(self, dt):
        # stamina regenerates after a short pause; slower without the caster
        self.stam_idle += dt
        if self.stam_idle > 0.6 and not self.blocking:
            rate = (28.0 if self.energy > 0 else 14.0) * (1.5 if self.near_fire() or self.sitting else 1.0)
            self.stamina = min(STAMINA_MAX, self.stamina + rate * dt)
        # the companion caster slowly fades; crystals keep it alive
        before = self.energy
        self.energy = max(0.0, self.energy - 0.5 * dt)
        if before > 0 and self.energy <= 0:
            self.cues.append("firedied")
        # crystals: walk over one to pick it up
        cx, cz = int(math.floor(self.x / CHUNK)), int(math.floor(self.z / CHUNK))
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                for (cid, x, y, z) in self.crystals.get((cx + ox, cz + oz), ()):
                    t = self.taken.get(cid)
                    if t is not None and self.time - t < 90.0:
                        continue
                    if abs(x - self.x) < 1.3 and abs(z - self.z) < 1.3 and abs(y + 0.6 - self.y) < 2.5:
                        self.taken[cid] = self.time
                        revived = self.energy <= 0
                        self.energy = min(100.0, self.energy + 35.0)
                        self.cues.append("crystal:%s:%d" % (cid, 1 if revived else 0))

    def _collide(self, x, z):
        # other players are solid too
        for (_, ox, oy, oz) in self.others:
            if abs(oy - self.y) > 1.6:
                continue
            dx, dz = x - ox, z - oz
            d = math.hypot(dx, dz)
            if d < 0.85:
                if d < 1e-4:
                    dx, dz, d = 1.0, 0.0, 1.0
                x += dx / d * (0.85 - d)
                z += dz / d * (0.85 - d)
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
