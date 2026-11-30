"""Vectorised value-noise helpers (pure numpy, works in CPython and Pyodide)."""
import numpy as np

_M32 = 0xFFFFFFFF


def hash2(ix, iy, seed):
    """Deterministic hash of integer lattice coords -> float32 in [0, 1)."""
    h = (np.asarray(ix, dtype=np.int64) * 0x27D4EB2D) ^ \
        (np.asarray(iy, dtype=np.int64) * 0x165667B1) ^ (int(seed) * 0x3C6EF372)
    h &= _M32
    h = ((h ^ (h >> 15)) * 0x2C1B3C6D) & _M32
    h = ((h ^ (h >> 12)) * 0x297A2D39) & _M32
    h ^= h >> 15
    return (h & 0xFFFFFF).astype(np.float32) * np.float32(1.0 / 16777216.0)


def vnoise(x, y, seed):
    if np.size(x) == 0:
        return np.zeros(np.shape(x), np.float32)
    xi = np.floor(x)
    yi = np.floor(y)
    xf = (x - xi).astype(np.float32)
    yf = (y - yi).astype(np.float32)
    xi = xi.astype(np.int64)
    yi = yi.astype(np.int64)
    u = xf * xf * (3.0 - 2.0 * xf)
    v = yf * yf * (3.0 - 2.0 * yf)
    n = xi.size
    x0, x1 = int(xi.min()), int(xi.max())
    y0, y1 = int(yi.min()), int(yi.max())
    W = x1 - x0 + 2
    H = y1 - y0 + 2
    if W * H <= max(64, n * 2):
        # coherent region: hash the small lattice once, then gather corners
        LX, LY = np.meshgrid(np.arange(x0, x0 + W), np.arange(y0, y0 + H))
        T = hash2(LX, LY, seed).ravel()
        idx = (yi - y0) * W + (xi - x0)
        a = T[idx]
        b = T[idx + 1]
        c = T[idx + W]
        d = T[idx + W + 1]
    else:
        a = hash2(xi, yi, seed)
        b = hash2(xi + 1, yi, seed)
        c = hash2(xi, yi + 1, seed)
        d = hash2(xi + 1, yi + 1, seed)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * (u * v)


def fbm(x, y, seed, octaves=4, lac=2.03, gain=0.5):
    total = 0.0
    amp = 1.0
    norm = 0.0
    for o in range(octaves):
        total = total + vnoise(x, y, seed + o * 101) * amp
        norm += amp
        amp *= gain
        x = x * lac + 17.31
        y = y * lac - 9.77
    return total / norm


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)
