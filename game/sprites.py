"""Hand-made ASCII sprites for the two heroes.

Every frame is a pair of equal-sized string lists: the characters and a colour
key per character.  A space in the colour layer means "transparent".
All frames face RIGHT; the engine mirrors them for the left direction.
"""
import numpy as np

PALETTE = {
    'W': (240, 244, 252), 'w': (188, 194, 208), 'g': (128, 134, 150),
    'd': (78, 80, 96), 'k': (34, 34, 44), 'r': (210, 46, 52),
    'R': (128, 26, 34), 'h': (206, 176, 118), 'H': (146, 114, 72),
    's': (226, 186, 156), 'y': (238, 196, 86), 'Y': (170, 128, 40),
    'b': (122, 82, 52), 'c': (160, 205, 245), 'C': (80, 120, 170),
    'p': (150, 60, 170), 'n': (40, 48, 70),
}

MIRROR = str.maketrans("/\\()<>[]{}", "\\/)(><][}{")
VFLIP = str.maketrans("/\\_^v'.,`", "\\/-v^.'`,")


def _frame(chars, cols):
    w = max(len(r) for r in chars + cols)
    chars = [r.ljust(w) for r in chars]
    cols = [r.ljust(w) for r in cols]
    assert len(chars) == len(cols)
    return chars, cols


# ---------------------------------------------------------------- SAMURAI
_SAM_TOP = [
    "        _..._         ",
    "    _.-'#####'-._     ",
    "  <=====##=#=====>    ",
    "       \\(=_=)/        ",
    "      _/|8##8|\\_      ",
    "     /##|#[]#|##\\     ",
    "     |%#|8##8|#%|=-   ",
]
_SAM_TOP_C = [
    "        HhhhH         ",
    "    HHhhhhhhhhhHH     ",
    "  HHhhhhhhhhhhhhhH    ",
    "       ksswssk        ",
    "      wwgRrrRgww      ",
    "     wwwgrwwrgwww     ",
    "     wRwgRrrRgwRwbb   ",
]
_SAM_LEGS = [
    [   # idle
        "     (s)|8##8|(s)     ",
        "       /#####\\        ",
        "      /##/ \\##\\       ",
        "     /_#/   \\#_\\      ",
        "     `''     ''`      ",
    ],
    [   # walk A
        "     (s)|8##8|(s)     ",
        "       /#####\\        ",
        "      /##/ |#|        ",
        "    _/#_/  |#_\\       ",
        "    `''    `''        ",
    ],
    [   # walk B
        "     (s)|8##8|(s)     ",
        "       /#####\\        ",
        "       |#| \\##\\       ",
        "       |_#\\  \\_#\\_    ",
        "        ''`    ''`    ",
    ],
]
_SAM_LEGS_C = [
    "     wsw gwwg wsw     ",
    "       ddddddd        ",
    "      ddddddddddd     ",
    "     dddddddddddd     ",
    "     kkkkkkkkkkkk     ",
]
_SAM_ATTACK = [
    "        _..._         ",
    "    _.-'#####'-._     ",
    "  <=====##=#=====>    ",
    "       \\(=_=)/        ",
    "      _/|8##8|\\_____  ",
    "     /##|#[]#|##(s)=WW",
    "     |%#|8##8|#%|     ",
    "     (s)|8##8|        ",
    "       /#####\\        ",
    "      /##/  \\##\\      ",
    "    _/#_/    \\#_\\_    ",
    "    `''       ''`     ",
]
_SAM_ATTACK_C = [
    "        HhhhH         ",
    "    HHhhhhhhhhhHH     ",
    "  HHhhhhhhhhhhhhhH    ",
    "       ksswssk        ",
    "      wwgRrrRgwwwwww  ",
    "     wwwgrwwrgwwwswbcc",
    "     wRwgRrrRgwRw     ",
    "     wsw gwwg         ",
    "       ddddddd        ",
    "      dddddddddddd    ",
    "    dddddddddddddddd  ",
    "    kkkkkkkkkkkkkkk   ",
]

# ---------------------------------------------------------------- KNIGHT
_KN_TOP = [
    "         ,/\\,         ",
    "        /####\\    |   ",
    "       |#[==]#|   |   ",
    "       |#====#|   |   ",
    "     __/|####|\\__ |   ",
    "  .-./##|#++#|##\\-+-  ",
    "  |OO|##|####|##|(w)  ",
]
_KN_TOP_C = [
    "         rRRr         ",
    "        wwwwww    c   ",
    "       wWwkkwWw   c   ",
    "       wwwwwwww   c   ",
    "     gwwwwwwwwwwg c   ",
    "  CCCgwwwyyyywwgyyy   ",
    "  CyyCwwwwwwwwwwwsw   ",
]
_KN_LEGS = [
    [
        "  |Oy|##|####|##|  |  ",
        "  '..'  /####\\        ",
        "       /##/\\##\\       ",
        "      |##|  |##|      ",
        "      [__]  [__]      ",
    ],
    [
        "  |Oy|##|####|##|  |  ",
        "  '..'  /####\\        ",
        "       /##/ |##|      ",
        "     _/##/  |##|      ",
        "     [__]   [__]      ",
    ],
    [
        "  |Oy|##|####|##|  |  ",
        "  '..'  /####\\        ",
        "       |##| \\##\\      ",
        "       |##|  \\##\\_    ",
        "       [__]   [__]    ",
    ],
]
_KN_LEGS_C = [
    "  CyyCwwwwwwwwwwwk c  ",
    "  CCCC  gwwwwg        ",
    "       gwwwgwwwg      ",
    "      gwwwg gwwwg     ",
    "      ddddd ddddd     ",
]
_KN_ATTACK = [
    "         ,/\\,         ",
    "        /####\\        ",
    "       |#[==]#|       ",
    "       |#====#|       ",
    "     __/|####|\\___    ",
    "  .-./##|#++#|##(w)+==",
    "  |OO|##|####|##|     ",
    "  |Oy|##|####|##|     ",
    "  '..'  /####\\        ",
    "       /##/  \\##\\     ",
    "     _/##/    \\##\\_   ",
    "     [__]     [__]    ",
]
_KN_ATTACK_C = [
    "         rRRr         ",
    "        wwwwww        ",
    "       wWwkkwWw       ",
    "       wwwwwwww       ",
    "     gwwwwwwwwwwww    ",
    "  CCCgwwwyyyywwgswyccc",
    "  CyyCwwwwwwwwwww     ",
    "  CyyCwwwwwwwwwww     ",
    "  CCCC  gwwwwg        ",
    "       gwwwgggwwwg    ",
    "     gwwwwg    gwwwg  ",
    "     ddddd     ddddd  ",
]


def _hero(top, top_c, legs, legs_c, atk, atk_c):
    frames = {}
    frames['idle'] = _frame(top + legs[0], top_c + legs_c)
    frames['walk'] = [_frame(top + legs[i], top_c + legs_c) for i in (1, 0, 2, 0)]
    frames['attack'] = _frame(atk, atk_c)
    return frames


HEROES = {
    'samurai': {
        'name': 'САМУРАЙ',
        'desc': ['Путь клинка и тишины.', 'Быстрые удары катаной,', 'длинный рывок.'],
        'frames': _hero(_SAM_TOP, _SAM_TOP_C, _SAM_LEGS, _SAM_LEGS_C, _SAM_ATTACK, _SAM_ATTACK_C),
        'slash': ((255, 70, 60), (255, 236, 230)),
        'speed': 1.12, 'dash': 1.25, 'slash_r': (7.0, 11.5), 'slash_t': 0.22,
        'trail': (230, 60, 70),
    },
    'knight': {
        'name': 'РЫЦАРЬ',
        'desc': ['Сталь, щит и честь.', 'Тяжёлый широкий удар', 'мечом, крепкая броня.'],
        'frames': _hero(_KN_TOP, _KN_TOP_C, _KN_LEGS, _KN_LEGS_C, _KN_ATTACK, _KN_ATTACK_C),
        'slash': ((255, 190, 60), (255, 250, 220)),
        'speed': 0.95, 'dash': 1.0, 'slash_r': (7.5, 13.0), 'slash_t': 0.30,
        'trail': (120, 180, 255),
    },
}


class Sprite:
    """Pre-baked numpy arrays of a frame (both facings)."""

    def __init__(self, chars, cols):
        self.h = len(chars)
        self.w = len(chars[0])
        self.right = self._bake(chars, cols)
        self.left = self._bake([r[::-1].translate(MIRROR) for r in chars], [r[::-1] for r in cols])
        self.down = self._bake([r.translate(VFLIP) for r in chars[::-1]], cols[::-1])
        self.down_l = self._bake([r[::-1].translate(MIRROR).translate(VFLIP) for r in chars[::-1]],
                                 [r[::-1] for r in cols[::-1]])

    def _bake(self, chars, cols):
        h, w = len(chars), len(chars[0])
        glyph = np.zeros((h, w), np.int32)
        fg = np.zeros((h, w, 3), np.float32)
        mask = np.zeros((h, w), bool)
        for y in range(h):
            for x in range(w):
                k = cols[y][x]
                if k == ' ':
                    continue
                mask[y, x] = True
                glyph[y, x] = ord(chars[y][x])
                fg[y, x] = PALETTE[k]
        # moonlight: lighter on top, rim light on left silhouette edge
        shade = 1.15 - 0.35 * (np.arange(h)[:, None] / max(1, h - 1))
        fg *= shade[..., None]
        rim = mask & ~np.roll(mask, 1, axis=1)
        rim[:, 0] = mask[:, 0]
        fg[rim] = np.minimum(fg[rim] * 1.3 + 20, 255)
        bg = fg * 0.16
        return glyph, fg, bg, mask


def bake_hero(key):
    fr = HEROES[key]['frames']
    return {
        'idle': Sprite(*fr['idle']),
        'walk': [Sprite(*f) for f in fr['walk']],
        'attack': Sprite(*fr['attack']),
    }
