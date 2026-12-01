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
}

# blocking: damage reduction, perfect-parry window (s) – samurai parry better, knight blocks harder
BLOCK = {0: (0.65, 0.28), 1: (0.85, 0.18)}
TWO_HANDED = {(0, 2), (1, 2), (1, 3)}      # (hero, weapon) without a shield / off-hand guard

STAMINA_MAX = 100.0
DODGE_COST = 18.0
KIND_CODE = {"light": 0, "heavy": 1, "special": 2}
