"""Render the rotating jar, one transparent WebP per video frame.

The front product photo is treated as a surface of revolution seen head-on:
each pixel column x maps to a surface angle theta = asin((x - cx) / r).
Rotating the jar by alpha means sampling the photo at theta + alpha.
  * label rows: the real label for |angle| < 70°, the designed back label
    (build/back_label.png) for the rest of the turn, cross-faded at the seams;
  * glass / shoulder / cap rows: the photo itself, folded with a triangle map
    so the back of the jar is continuous with the front;
  * lighting stays fixed to the camera: the photo's baked shading is divided
    out and a studio shading + specular streaks are applied in screen space;
  * fast spins get motion blur by averaging several angles across the shutter.

Usage: python3 tools/render_jar.py [--only N] [--step K]
"""
import argparse, math, os, sys
import numpy as np
import cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import timeline as TL

SRC = os.path.join(ROOT, "assets/img/jar_front.png")
BACK = os.path.join(ROOT, "build/back_label.png")
OUT = os.path.join(ROOT, "build/jar")

SCALE = 0.6
CROP = (680, 290, 1820, 2285)          # x0, y0, x1, y1 in the 2500px photo
LABEL_Y = (815, 2110)                  # label top/bottom in the 2500px photo
FRONT_MAX = 70.0                       # degrees of real label we trust
BLEND = 7.0                            # half width of the front/back seam fade
BACK_SPAN = (FRONT_MAX - BLEND, 360 - FRONT_MAX + BLEND)   # 63..297 → 234°


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def load():
    im = Image.open(SRC).convert("RGBA").crop(CROP)
    w, h = im.size
    im = im.resize((round(w * SCALE), round(h * SCALE)), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255.0
    return a


def geometry(img):
    h, w = img.shape[:2]
    alpha = img[..., 3]
    cx = np.zeros(h, np.float32)
    r = np.ones(h, np.float32)
    wmax = 0
    rows = []
    for y in range(h):
        xs = np.where(alpha[y] > 0.5)[0]
        if len(xs) == 0:
            rows.append(None)
            continue
        rows.append((xs.min(), xs.max()))
        wmax = max(wmax, xs.max() - xs.min())
    # body rows share one centre/radius to avoid jitter
    body = [y for y, e in enumerate(rows) if e and (e[1] - e[0]) >= wmax - 3]
    bcx = np.mean([(rows[y][0] + rows[y][1]) / 2 for y in body])
    for y, e in enumerate(rows):
        if not e:
            cx[y], r[y] = bcx, 1
            continue
        c = (e[0] + e[1]) / 2
        rr = (e[1] - e[0]) / 2 + 0.5
        cx[y] = bcx if abs(c - bcx) < 2.5 else c
        r[y] = rr
    xs = np.arange(w, dtype=np.float32)[None, :]
    s = np.clip((xs - cx[:, None]) / r[:, None], -1, 1)
    theta = np.degrees(np.arcsin(s))              # surface angle under each pixel
    return cx, r, theta


def shade(theta_deg):
    """Assumed studio shading as a function of surface angle (1 at centre)."""
    c = np.cos(np.radians(np.clip(theta_deg, -89.9, 89.9)))
    return 0.55 + 0.45 * np.power(c, 0.8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", type=int, default=None, help="render one frame index")
    ap.add_argument("--step", type=int, default=1)
    args = ap.parse_args()

    img = load()
    h, w = img.shape[:2]
    cx, r, theta = geometry(img)
    alpha = img[..., 3]
    rgb = img[..., :3]

    ly0 = (LABEL_Y[0] - CROP[1]) * SCALE
    ly1 = (LABEL_Y[1] - CROP[1]) * SCALE
    yy = np.arange(h, dtype=np.float32)[:, None] * np.ones((1, w), np.float32)
    is_label = (yy >= ly0) & (yy < ly1)

    back = Image.open(BACK).convert("RGB")
    span = BACK_SPAN[1] - BACK_SPAN[0]
    bw = round(2 * math.pi * float(r.max()) * span / 360)
    bh = round(ly1 - ly0)
    back = np.asarray(back.resize((bw, bh), Image.LANCZOS)).astype(np.float32) / 255.0
    # the back label is flat artwork; give it a touch of the print's warmth/contrast
    back = np.clip((back - 0.5) * 1.05 + 0.5, 0, 1) * np.array([1.0, 0.97, 0.92], np.float32)

    shade_screen = shade(theta)[..., None]
    # specular streaks fixed to the studio lights (screen space)
    spec = (0.16 * np.exp(-((theta + 47) / 5.5) ** 2) +
            0.07 * np.exp(-((theta - 60) / 4.0) ** 2) +
            0.05 * np.exp(-((theta + 15) / 14) ** 2))[..., None]
    rim = (0.10 * smoothstep(78, 88, np.abs(theta)))[..., None]

    def sample(angle):
        phi = theta + angle
        phi = (phi + 180) % 360 - 180                     # (-180, 180]
        aphi = np.abs(phi)
        # glass/cap rows: triangle fold keeps the back continuous
        k = (2 * FRONT_MAX) / (360 - 2 * FRONT_MAX)
        g_tri = np.where(aphi <= FRONT_MAX, phi,
                         np.sign(phi) * (FRONT_MAX - (aphi - FRONT_MAX) * k))
        g_lab = np.clip(phi, -FRONT_MAX - BLEND, FRONT_MAX + BLEND)
        g = np.where(is_label, g_lab, g_tri)
        mapx = (cx[:, None] + r[:, None] * np.sin(np.radians(g))).astype(np.float32)
        mapy = yy
        front = cv2.remap(rgb, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        # divide out the photo's own shading at the source angle, apply studio shading
        front = front / shade(g)[..., None]
        # back label
        p360 = phi % 360
        u = (p360 - BACK_SPAN[0]) / span * (bw - 1)
        v = (yy - ly0) / (ly1 - ly0) * (bh - 1)
        bk = cv2.remap(back, u.astype(np.float32), v.astype(np.float32), cv2.INTER_LINEAR,
                       borderMode=cv2.BORDER_REPLICATE)
        wb = (smoothstep(FRONT_MAX - BLEND, FRONT_MAX + BLEND, aphi) * is_label)[..., None]
        return front * (1 - wb) + bk * wb

    os.makedirs(OUT, exist_ok=True)
    n = int(round(TL.DURATION * TL.FPS))
    first = int(TL.JAR_VISIBLE_FROM * TL.FPS) - 1
    frames = [args.only] if args.only is not None else range(max(first, 0), n, args.step)
    a_out = (alpha * 255).astype(np.uint8)
    for f in frames:
        t = f / TL.FPS
        a0 = TL.jar_angle(t - 0.25 / TL.FPS)
        a1 = TL.jar_angle(t + 0.25 / TL.FPS)
        ns = int(min(16, max(1, math.ceil(abs(a1 - a0) / 1.2))))
        acc = np.zeros((h, w, 3), np.float32)
        for i in range(ns):
            a = a0 + (a1 - a0) * ((i + 0.5) / ns) if ns > 1 else TL.jar_angle(t)
            acc += sample(a)
        col = acc / ns
        col = col * shade_screen + spec + rim
        col = np.clip(col, 0, 1)
        out = np.dstack([(col * 255).astype(np.uint8), a_out])
        Image.fromarray(out, "RGBA").save(os.path.join(OUT, f"f{f:04d}.webp"), quality=90, method=4)
        if f % 60 == 0:
            print("frame", f, "angle", round(TL.jar_angle(t), 1), "samples", ns, flush=True)
    TL.write_json(os.path.join(ROOT, "build/timeline.json"))
    print("size", w, h)


if __name__ == "__main__":
    main()
