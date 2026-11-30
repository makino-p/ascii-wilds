#!/usr/bin/env python3
"""ASCII Wilds in your terminal (CPython + numpy, 24-bit colour ANSI).

    pip install numpy
    python play_terminal.py

Controls: WASD move, SPACE/J attack, K dash, T day/night, M map, H help,
ESC hero select, Q quit.  Use a terminal with truecolor support and a small
font for the best picture.
"""
import os
import select
import shutil
import sys
import time

import numpy as np

from game.engine import Game
from game.text import ATLAS

KEYMAP = {
    " ": "attack", "j": "attack", "k": "dash", "t": "t", "m": "m", "h": "h",
    "\r": "enter", "\n": "enter", "a": "a", "d": "d",
}
MOVE = {"w": (0, -1), "s": (0, 1), "a": (-1, 0), "d": (1, 0)}
ARROWS = {"A": (0, -1), "B": (0, 1), "D": (-1, 0), "C": (1, 0)}


def frame_to_ansi(game):
    fg = game.out_fg
    bg = game.out_bg
    rows, cols = fg.shape[:2]
    # light glow approximation: add emission to background
    glow = (fg[..., :3].astype(np.uint16) * bg[..., 3:4] // 700).astype(np.uint16)
    b = np.minimum(bg[..., :3].astype(np.uint16) + glow, 255)
    out = ["\x1b[H"]
    for y in range(rows):
        last = None
        line = []
        fr, br, gr = fg[y], b[y], fg[y, :, 3]
        for x in range(cols):
            f = fr[x]
            bb = br[x]
            key = (int(f[0]), int(f[1]), int(f[2]), int(bb[0]), int(bb[1]), int(bb[2]))
            if key != last:
                line.append("\x1b[38;2;%d;%d;%d;48;2;%d;%d;%dm" % key)
                last = key
            line.append(ATLAS[gr[x]])
        out.append("".join(line))
        out.append("\x1b[0m\n" if y < rows - 1 else "\x1b[0m")
    return "".join(out)


def main():
    if os.name == "nt":
        print("Терминальная версия рассчитана на Linux/macOS. Откройте index.html (веб-версию).")
        return
    import termios
    import tty

    fd = sys.stdin.fileno()
    old = termios.tcgetattr(fd)
    game = Game()
    sys.stdout.write("\x1b[?25l\x1b[2J")
    move = {}
    try:
        tty.setcbreak(fd)
        last = time.time()
        while True:
            size = shutil.get_terminal_size((120, 40))
            game.resize(size.columns, size.lines - 1)
            events = []
            while select.select([sys.stdin], [], [], 0)[0]:
                ch = os.read(fd, 1).decode("utf-8", "ignore")
                if ch == "\x1b":
                    if select.select([sys.stdin], [], [], 0.01)[0]:
                        seq = os.read(fd, 2).decode("utf-8", "ignore")
                        if len(seq) == 2 and seq[1] in ARROWS:
                            move[ARROWS[seq[1]]] = time.time()
                            events.append({"D": "left", "C": "right"}.get(seq[1], ""))
                    else:
                        events.append("esc")
                    continue
                c = ch.lower()
                if c == "q":
                    return
                if c in MOVE:
                    move[MOVE[c]] = time.time()
                if c in KEYMAP:
                    events.append(KEYMAP[c])
            now = time.time()
            dx = sum(v[0] for v, t in move.items() if now - t < 0.2)
            dy = sum(v[1] for v, t in move.items() if now - t < 0.2)
            dt = now - last
            last = now
            game.step(dt, dx, dy, 0, ",".join(e for e in events if e))
            sys.stdout.write(frame_to_ansi(game))
            sys.stdout.flush()
            time.sleep(max(0.0, 1 / 30 - (time.time() - now)))
    except KeyboardInterrupt:
        pass
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, old)
        sys.stdout.write("\x1b[0m\x1b[?25h\x1b[2J\x1b[H")


if __name__ == "__main__":
    main()
