"""Combat tables: every weapon has a light attack (3-hit combo), a heavy attack
and its own special move. Numbers: duration (s), reach (m), arc (deg),
damage, stamina cost, and extras.

Hit windows are a fraction of the move's duration. Damage is decided by the
attacker; blocking / dodging / parrying is decided by the defender.
"""

# move = (dur, reach, arc, dmg, stamina, extra)
#   extra: "lunge" forward speed, "spin" full circle, "multi" repeated hits,
#          "stun" stagger the target, "aoe" ground slam around a point
MOVES = {
    0: [  # samurai
        {"name": "Катана",
         "light": (0.30, 2.5, 120, 10, 10, {}),
         "heavy": (0.55, 2.8, 150, 24, 22, {}),
         "special": (0.46, 2.6, 70, 30, 35, {"lunge": 13.0, "label": "Иай — рывок-разрез"})},
        {"name": "Нодати",
         "light": (0.40, 3.2, 140, 13, 13, {}),
         "heavy": (0.70, 3.4, 170, 30, 26, {}),
         "special": (0.62, 3.3, 360, 26, 38, {"spin": True, "label": "Вихрь — круговой удар"})},
        {"name": "Нагината",
         "light": (0.38, 3.6, 90, 11, 12, {}),
         "heavy": (0.65, 3.8, 140, 26, 24, {}),
         "special": (0.44, 4.7, 30, 30, 32, {"lunge": 6.0, "thrust": True, "label": "Выпад"})},
        {"name": "Два клинка",
         "light": (0.24, 2.3, 110, 7, 8, {}),
         "heavy": (0.48, 2.5, 180, 18, 20, {}),
         "special": (0.80, 2.4, 120, 8, 40, {"multi": 0.15, "label": "Шквал — серия ударов"})},
    ],
    1: [  # knight
        {"name": "Меч",
         "light": (0.36, 2.8, 120, 12, 11, {}),
         "heavy": (0.62, 3.0, 150, 27, 24, {}),
         "special": (0.40, 1.9, 90, 10, 30, {"stun": 1.0, "lunge": 7.0, "label": "Удар щитом — оглушение"})},
        {"name": "Секира",
         "light": (0.44, 2.9, 120, 15, 14, {}),
         "heavy": (0.75, 3.0, 140, 34, 28, {}),
         "special": (0.70, 3.1, 60, 42, 40, {"label": "Раскол — удар сверху"})},
        {"name": "Боевой молот",
         "light": (0.50, 2.6, 110, 16, 15, {}),
         "heavy": (0.85, 2.7, 120, 36, 30, {"aoe": 2.4}),
         "special": (0.90, 3.8, 360, 30, 42, {"aoe": 3.8, "stun": 0.7, "label": "Землетряс — удар о землю"})},
        {"name": "Алебарда",
         "light": (0.45, 3.8, 100, 13, 13, {}),
         "heavy": (0.75, 4.0, 160, 30, 26, {}),
         "special": (0.70, 3.9, 360, 24, 40, {"spin": True, "label": "Жатва — круговой мах"})},
    ],
    2: [  # ninja
        {"name": "Ниндзято",
         "light": (0.26, 2.3, 110, 9, 8, {}),
         "heavy": (0.50, 2.5, 150, 21, 20, {}),
         "special": (0.40, 2.4, 60, 26, 30, {"lunge": 16.0, "label": "Тень — сквозной рывок"})},
        {"name": "Два танто",
         "light": (0.22, 2.0, 100, 6, 7, {}),
         "heavy": (0.44, 2.2, 180, 16, 18, {}),
         "special": (0.75, 2.1, 140, 7, 36, {"multi": 0.12, "label": "Рой — вихрь порезов"})},
        {"name": "Кусаригама",
         "light": (0.36, 3.8, 90, 10, 11, {}),
         "heavy": (0.62, 4.0, 160, 24, 22, {}),
         "special": (0.66, 4.2, 360, 22, 38, {"spin": True, "label": "Цепь — круг серпа"})},
    ],
    3: [  # monk
        {"name": "Шест бо",
         "light": (0.32, 3.4, 110, 9, 9, {}),
         "heavy": (0.58, 3.6, 160, 22, 20, {"stun": 0.4}),
         "special": (0.62, 3.5, 360, 20, 34, {"spin": True, "label": "Колесо — вращение шеста"})},
        {"name": "Кулаки",
         "light": (0.20, 1.8, 80, 6, 6, {}),
         "heavy": (0.42, 2.0, 90, 18, 16, {"stun": 0.5}),
         "special": (0.70, 2.0, 100, 7, 32, {"multi": 0.1, "lunge": 4.0, "label": "Сто ладоней"})},
        {"name": "Посох с кольцами",
         "light": (0.40, 3.3, 110, 11, 12, {}),
         "heavy": (0.70, 3.4, 140, 26, 24, {"aoe": 2.2}),
         "special": (0.85, 3.6, 360, 24, 40, {"aoe": 3.6, "stun": 0.9, "label": "Гонг — волна звона"})},
    ],
    4: [  # viking
        {"name": "Топор и щит",
         "light": (0.40, 2.7, 120, 14, 12, {}),
         "heavy": (0.68, 2.9, 150, 30, 26, {}),
         "special": (0.42, 2.0, 90, 12, 30, {"stun": 1.1, "lunge": 8.0, "label": "Таран щитом"})},
        {"name": "Меч и щит",
         "light": (0.36, 2.8, 120, 12, 11, {}),
         "heavy": (0.62, 3.0, 150, 27, 24, {}),
         "special": (0.66, 3.0, 360, 24, 36, {"spin": True, "label": "Буря — круговой удар"})},
        {"name": "Датская секира",
         "light": (0.50, 3.4, 130, 17, 15, {}),
         "heavy": (0.85, 3.6, 150, 40, 30, {}),
         "special": (0.80, 3.6, 70, 48, 42, {"aoe": 2.6, "label": "Рагнарёк — удар сверху"})},
    ],
    5: [  # shaman
        {"name": "Посох духов",
         "light": (0.38, 3.5, 90, 10, 11, {}),
         "heavy": (0.64, 3.7, 140, 24, 22, {}),
         "special": (0.46, 4.8, 30, 28, 32, {"lunge": 6.0, "thrust": True, "label": "Копьё духа"})},
        {"name": "Костяной нож",
         "light": (0.24, 2.1, 100, 8, 7, {}),
         "heavy": (0.46, 2.3, 150, 19, 18, {}),
         "special": (0.44, 2.3, 60, 28, 30, {"lunge": 14.0, "label": "Прыжок рыси"})},
        {"name": "Два топорика",
         "light": (0.28, 2.3, 120, 8, 9, {}),
         "heavy": (0.52, 2.5, 180, 19, 20, {}),
         "special": (0.80, 2.4, 130, 8, 38, {"multi": 0.14, "label": "Танец бури"})},
    ],
    6: [  # corsair
        {"name": "Сабля",
         "light": (0.28, 2.5, 120, 10, 9, {}),
         "heavy": (0.52, 2.7, 150, 23, 21, {}),
         "special": (0.42, 2.6, 60, 28, 30, {"lunge": 13.0, "label": "Абордаж — рывок"})},
        {"name": "Тесак",
         "light": (0.36, 2.6, 130, 13, 12, {}),
         "heavy": (0.62, 2.8, 160, 27, 24, {}),
         "special": (0.64, 2.9, 360, 24, 36, {"spin": True, "label": "Шторм — круговой мах"})},
        {"name": "Две сабли",
         "light": (0.24, 2.4, 110, 7, 8, {}),
         "heavy": (0.48, 2.6, 180, 18, 20, {}),
         "special": (0.78, 2.5, 120, 8, 38, {"multi": 0.14, "label": "Шквал клинков"})},
    ],
}

# blocking: damage reduction, perfect-parry window (s) – samurai parry better, knight blocks harder
BLOCK = {0: (0.65, 0.28), 1: (0.85, 0.18), 2: (0.55, 0.32), 3: (0.6, 0.3),
         4: (0.85, 0.18), 5: (0.6, 0.26), 6: (0.65, 0.24)}
TWO_HANDED = {(0, 2), (1, 2), (1, 3), (2, 2), (3, 0), (3, 2), (4, 2), (5, 0)}      # (hero, weapon) without a shield / off-hand guard

STAMINA_MAX = 100.0
DODGE_COST = 18.0
KIND_CODE = {"light": 0, "heavy": 1, "special": 2}
