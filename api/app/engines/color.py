"""Pure-Python color conversion (hex -> CIELAB) and CIEDE2000 distance."""

from __future__ import annotations

import math


def hex_to_rgb(hex_color: str) -> tuple[float, float, float]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_lab(hex_color: str) -> tuple[float, float, float]:
    r, g, b = (_srgb_to_linear(x) for x in hex_to_rgb(hex_color))
    # sRGB D65
    x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047
    y = (r * 0.2126729 + g * 0.7151522 + b * 0.0721750) / 1.00000
    z = (r * 0.0193339 + g * 0.1191920 + b * 0.9503041) / 1.08883

    def f(t: float) -> float:
        return t ** (1.0 / 3.0) if t > 0.008856 else (7.787 * t + 16.0 / 116.0)

    fx, fy, fz = f(x), f(y), f(z)
    l_val = 116.0 * fy - 16.0
    a_val = 500.0 * (fx - fy)
    b_val = 200.0 * (fy - fz)
    return (l_val, a_val, b_val)


def delta_e_2000(hex1: str, hex2: str) -> float:
    """Compute CIEDE2000 color difference between two hex colors."""
    l1, a1, b1 = hex_to_lab(hex1)
    l2, a2, b2 = hex_to_lab(hex2)

    c1 = math.hypot(a1, b1)
    c2 = math.hypot(a2, b2)
    c_bar = 0.5 * (c1 + c2)
    c_bar7 = c_bar**7
    g = 0.5 * (1.0 - math.sqrt(c_bar7 / (c_bar7 + 25.0**7)))

    a1p = (1.0 + g) * a1
    a2p = (1.0 + g) * a2
    c1p = math.hypot(a1p, b1)
    c2p = math.hypot(a2p, b2)

    def _hp(b_val: float, ap_val: float) -> float:
        if ap_val == 0.0 and b_val == 0.0:
            return 0.0
        angle = math.degrees(math.atan2(b_val, ap_val))
        return angle if angle >= 0.0 else angle + 360.0

    h1p = _hp(b1, a1p)
    h2p = _hp(b2, a2p)

    d_lp = l2 - l1
    d_cp = c2p - c1p

    if c1p * c2p == 0.0:
        d_hp = 0.0
    else:
        diff = h2p - h1p
        if abs(diff) <= 180.0:
            d_hp = diff
        elif diff > 180.0:
            d_hp = diff - 360.0
        else:
            d_hp = diff + 360.0

    d_big_hp = 2.0 * math.sqrt(c1p * c2p) * math.sin(math.radians(d_hp / 2.0))

    l_barp = 0.5 * (l1 + l2)
    c_barp = 0.5 * (c1p + c2p)

    if c1p * c2p == 0.0:
        h_barp = h1p + h2p
    elif abs(h1p - h2p) <= 180.0:
        h_barp = 0.5 * (h1p + h2p)
    elif (h1p + h2p) < 360.0:
        h_barp = 0.5 * (h1p + h2p + 360.0)
    else:
        h_barp = 0.5 * (h1p + h2p - 360.0)

    t = (
        1.0
        - 0.17 * math.cos(math.radians(h_barp - 30.0))
        + 0.24 * math.cos(math.radians(2.0 * h_barp))
        + 0.32 * math.cos(math.radians(3.0 * h_barp + 6.0))
        - 0.20 * math.cos(math.radians(4.0 * h_barp - 63.0))
    )

    d_theta = 30.0 * math.exp(-(((h_barp - 275.0) / 25.0) ** 2))
    c_barp7 = c_barp**7
    r_c = 2.0 * math.sqrt(c_barp7 / (c_barp7 + 25.0**7))

    l_term = (l_barp - 50.0) ** 2
    s_l = 1.0 + (0.015 * l_term) / math.sqrt(20.0 + l_term)
    s_c = 1.0 + 0.045 * c_barp
    s_h = 1.0 + 0.015 * c_barp * t
    r_t = -math.sin(math.radians(2.0 * d_theta)) * r_c

    return math.sqrt(
        (d_lp / s_l) ** 2
        + (d_cp / s_c) ** 2
        + (d_big_hp / s_h) ** 2
        + r_t * (d_cp / s_c) * (d_big_hp / s_h)
    )


def color_closeness(hex1: str, hex2: str, max_delta_e: float = 45.0) -> float:
    """Map CIEDE2000 distance to [0, 1] similarity."""
    de = delta_e_2000(hex1, hex2)
    return max(0.0, min(1.0, 1.0 - (de / max_delta_e)))


def is_neutral(hex_color: str) -> bool:
    _, a_val, b_val = hex_to_lab(hex_color)
    chroma = math.hypot(a_val, b_val)
    return chroma < 14.0


def hue_angle_deg(hex_color: str) -> float:
    _, a_val, b_val = hex_to_lab(hex_color)
    angle = math.degrees(math.atan2(b_val, a_val))
    return angle if angle >= 0.0 else angle + 360.0


def palette_harmony_score(hex_colors: list[str]) -> tuple[float, str]:
    """Score color harmony (0..100) and return the rule that fired."""
    if len(hex_colors) <= 1:
        return 92.0, "single_piece_or_monochrome"

    non_neutrals = [h for h in hex_colors if not is_neutral(h)]
    if not non_neutrals:
        return 94.0, "all_neutral_palette"
    if len(non_neutrals) == 1:
        return 92.0, "neutral_anchor_with_single_accent"

    hues = [hue_angle_deg(h) for h in non_neutrals]
    max_hue_diff = 0.0
    for i in range(len(hues)):
        for j in range(i + 1, len(hues)):
            diff = abs(hues[i] - hues[j])
            diff = min(diff, 360.0 - diff)
            max_hue_diff = max(max_hue_diff, diff)

    if max_hue_diff <= 25.0:
        return 90.0, "monochromatic_tonal_harmony"
    if max_hue_diff <= 60.0:
        return 84.0, "analogous_harmony"
    if 145.0 <= max_hue_diff <= 180.0:
        return 86.0, "complementary_contrast"
    if len(non_neutrals) >= 3:
        return 62.0, "too_many_competing_hues"
    return 72.0, "moderate_contrast"
