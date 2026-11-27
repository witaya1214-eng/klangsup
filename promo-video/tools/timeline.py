"""Shared timeline: scene times and the jar's rotation angle over time.

Scene times are also written to build/timeline.json for the HTML compositor.
"""
import json, math, os

FPS = 30
DURATION = 37.0
SCENES = {
    "hook":        [0.0, 3.6],
    "reveal":      [3.6, 8.4],
    "benefits":    [8.4, 19.4],
    "ingredients": [19.4, 25.4],
    "promo":       [25.4, 31.4],
    "cta":         [31.4, 37.0],
}
JAR_VISIBLE_FROM = 3.6


def _ease_out_quart(x): return 1 - (1 - x) ** 4
def _ease_in_out_sine(x): return -(math.cos(math.pi * x) - 1) / 2
def _ease_in_out_cubic(x): return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def _seg(t, t0, t1, a0, a1, ease):
    x = min(max((t - t0) / (t1 - t0), 0), 1)
    return a0 + (a1 - a0) * ease(x)


def _sway(t, t0, amp, period):
    # starts at 0 with a soft ramp so it joins the previous spin smoothly
    ramp = min(max((t - t0) / 0.8, 0), 1)
    return amp * ramp * math.sin(2 * math.pi * (t - t0) / period)


def jar_angle(t):
    """Rotation in degrees (0 = label facing camera, positive = turns right-to-left)."""
    if t < 3.6:
        return -900.0
    if t < 5.0:
        return _seg(t, 3.6, 5.0, -900, 0, _ease_out_quart)
    if t < 9.4:
        return _sway(t, 5.0, 14, 4.4)
    if t < 16.6:
        return _seg(t, 9.4, 16.6, 0, 360, _ease_in_out_sine)
    if t < 19.4:
        return 360 + _sway(t, 16.6, 12, 4.0)
    if t < 25.4:
        return 360 + _sway(t, 19.4, 26, 6.0)
    if t < 26.6:
        return _seg(t, 25.4, 26.6, 360, 1080, _ease_in_out_cubic)
    return 1080 + _sway(t, 26.6, 10, 5.0)


def write_json(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump({"fps": FPS, "duration": DURATION, "scenes": SCENES,
                   "jarVisibleFrom": JAR_VISIBLE_FROM}, f, indent=1)


if __name__ == "__main__":
    write_json(os.path.join(os.path.dirname(__file__), "..", "build", "timeline.json"))
