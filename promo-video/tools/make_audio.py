"""Synthesize an original music bed + sound effects synced to the timeline.

Everything is generated here (no samples, no licensed music), so the track is
free to use. Output: build/audio.wav (44.1 kHz stereo).
"""
import os, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import timeline as TL

SR = 44100
N = int(TL.DURATION * SR)
rng = np.random.default_rng(7)
L = np.zeros(N); R = np.zeros(N)


def add(sig, t0, gain=1.0, pan=0.0):
    i = int(t0 * SR)
    if i >= N: return
    sig = sig[: N - i]
    l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
    L[i:i + len(sig)] += sig * gain * l * 1.414
    R[i:i + len(sig)] += sig * gain * r * 1.414


def env(n, a=0.005, d=0.3, shape=4.0):
    t = np.arange(n) / SR
    e = np.minimum(t / a, 1.0) * np.exp(-shape * np.maximum(t - a, 0) / d)
    return e


def midi(m): return 440.0 * 2 ** ((m - 69) / 12)


def tone(freq, dur, kind="saw", detune=0.0):
    t = np.arange(int(dur * SR)) / SR
    out = 0
    for dt in ([0] if detune == 0 else [-detune, 0, detune]):
        ph = 2 * np.pi * freq * (1 + dt) * t
        if kind == "sine": s = np.sin(ph)
        elif kind == "tri": s = 2 / np.pi * np.arcsin(np.sin(ph))
        else:  # band-limited-ish saw via a few harmonics
            s = sum(np.sin(ph * k) / k for k in range(1, 9))
        out = out + s
    return out / (1 if detune == 0 else 3)


def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)):          # fine for short buffers
        acc = (1 - a) * x[i] + a * acc; y[i] = acc
    return y


def lp_fast(x, cutoff):
    # one-pole low-pass via scipy if available
    try:
        from scipy.signal import lfilter
        a = np.exp(-2 * np.pi * cutoff / SR)
        return lfilter([1 - a], [1, -a], x)
    except ImportError:
        return lowpass(x, cutoff)


def hp_fast(x, cutoff):
    return x - lp_fast(x, cutoff)


# ---------------- instruments ----------------
def kick():
    n = int(0.45 * SR); t = np.arange(n) / SR
    f = 48 + 110 * np.exp(-t * 28)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7)
    s += 0.25 * rng.standard_normal(n) * np.exp(-t * 180)
    return s * 0.9


def clap():
    n = int(0.3 * SR); t = np.arange(n) / SR
    nz = hp_fast(rng.standard_normal(n), 900)
    e = np.exp(-t * 22) + 0.6 * np.exp(-np.maximum(t - 0.012, 0) * 30) * (t > 0.012)
    return nz * e * 0.35


def hat(open_=False):
    n = int((0.25 if open_ else 0.06) * SR); t = np.arange(n) / SR
    nz = hp_fast(rng.standard_normal(n), 7000)
    return nz * np.exp(-t * (12 if open_ else 70)) * 0.22


def pad(notes, dur):
    s = sum(tone(midi(m), dur, "saw", 0.004) for m in notes) / len(notes)
    s = lp_fast(s, 1400)
    n = len(s); a = int(0.4 * SR); r = int(0.6 * SR)
    e = np.ones(n); e[:a] = np.linspace(0, 1, a); e[-r:] = np.linspace(1, 0, r)
    return s * e * 0.22


def pluck(m, dur=0.5):
    s = tone(midi(m), dur, "tri") + 0.3 * tone(midi(m + 12), dur, "sine")
    return s * env(len(s), 0.002, 0.18, 3.0) * 0.22


def bass(m, dur):
    s = tone(midi(m), dur, "sine") + 0.25 * tone(midi(m), dur, "tri")
    n = len(s); e = np.minimum(np.arange(n) / (0.01 * SR), 1) * np.minimum((n - np.arange(n)) / (0.05 * SR), 1)
    return s * e * 0.38


def whoosh(dur=0.7, up=True):
    n = int(dur * SR); t = np.arange(n) / SR
    nz = rng.standard_normal(n)
    # sweeping band: crossfade between low-passed and high-passed noise
    lo, hi = lp_fast(nz, 600), hp_fast(nz, 3000)
    x = t / dur if up else 1 - t / dur
    s = lo * (1 - x) + hi * x
    e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2
    return s * e * 0.45


def riser(dur):
    n = int(dur * SR); t = np.arange(n) / SR
    nz = hp_fast(rng.standard_normal(n), 1500)
    f = 200 + 1400 * (t / dur) ** 2
    s = 0.5 * nz * (t / dur) ** 2 + 0.25 * np.sin(2 * np.pi * np.cumsum(f) / SR) * (t / dur)
    return s * 0.6


def impact():
    n = int(1.6 * SR); t = np.arange(n) / SR
    boom = np.sin(2 * np.pi * np.cumsum(40 + 60 * np.exp(-t * 10)) / SR) * np.exp(-t * 2.5)
    crash = hp_fast(rng.standard_normal(n), 4000) * np.exp(-t * 3.5) * 0.35
    return (boom * 0.9 + crash)


def shimmer():
    s = 0
    for k, m in enumerate([86, 90, 93, 98, 102]):
        d = 1.4
        x = tone(midi(m), d, "sine") * env(int(d * SR), 0.003 + k * 0.03, 0.9, 3)
        s = s + np.pad(x, (int(k * 0.035 * SR), 0))[: int(d * SR)]
    return s * 0.12


def pop(m=84):
    d = 0.25; n = int(d * SR); t = np.arange(n) / SR
    f = midi(m) * (1 + 0.6 * np.exp(-t * 40))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 18)
    return s * 0.35


def ding():
    d = 1.6; n = int(d * SR)
    s = sum(tone(midi(m), d, "sine") * w for m, w in [(88, 1), (95, .5), (100, .3)])
    return s * env(n, 0.002, 0.8, 3.5) * 0.35


def tick():
    n = int(0.05 * SR); t = np.arange(n) / SR
    return hp_fast(rng.standard_normal(n), 3000) * np.exp(-t * 90) * 0.3


# ---------------- music ----------------
BPM = 100.0
BEAT = 60 / BPM
BAR = 4 * BEAT
# D major: D – A – Bm – G
CHORDS = [(62, 66, 69, 74), (61, 64, 69, 73), (62, 66, 71, 74), (62, 67, 71, 74)]
ROOTS = [38, 33, 35, 31]
ARP = [[74, 78, 81, 78], [73, 76, 81, 76], [74, 78, 83, 78], [74, 79, 83, 79]]

# intro (hook): dark drone + pulse + riser into the reveal
drone = lp_fast(tone(midi(38), 3.8, "saw", 0.003), 300) * 0.25
drone *= np.minimum(np.arange(len(drone)) / (0.5 * SR), 1)
add(drone, 0.0)
for k in range(6):
    add(tick(), 0.3 + k * BEAT, 0.8)
add(pop(60), 0.25, 0.8)        # ปวดเข่า?
add(whoosh(0.45), 0.85, 0.6, -0.5)
add(whoosh(0.45), 1.55, 0.6, 0.5)
add(riser(1.1), 2.5, 0.9)
add(impact(), 3.6, 1.0)
add(shimmer(), 3.6, 1.0)
add(whoosh(1.3, up=False), 3.6, 0.7)   # spin-in

# groove from the reveal to the end
start = 3.6
end = TL.DURATION - 1.2
bar_i = 0
t = start
while t < end:
    c = bar_i % 4
    dur = min(BAR, end - t)
    add(pad(CHORDS[c], dur + 0.4), t, 1.0)
    full = t >= 5.0              # drums enter after the reveal settles
    for b in range(4):
        tb = t + b * BEAT
        if tb >= end: break
        add(bass(ROOTS[c] + (12 if b == 3 else 0), BEAT * 0.9), tb, 1.0)
        if full:
            add(kick(), tb, 0.9)
            if b in (1, 3): add(clap(), tb, 0.8)
            add(hat(), tb + BEAT / 2, 0.7, 0.3)
            add(hat(), tb + BEAT * 0.75, 0.35, -0.3)
        for s in range(4):
            add(pluck(ARP[c][s]), tb + s * BEAT / 4, 0.8 if full else 0.5, -0.35 + 0.7 * (s % 2))
            add(pluck(ARP[c][s]), tb + s * BEAT / 4 + BEAT * 0.75, 0.22, 0.6)   # echo
    t += BAR; bar_i += 1

# outro: final chord ringing out
add(pad((62, 66, 69, 74, 78), 2.2), end, 1.2)
add(bass(38, 1.6), end, 1.0)
add(shimmer(), end, 0.9)

# ---------------- sound effects synced to graphics ----------------
sc = TL.SCENES
for k in ("benefits", "ingredients", "promo", "cta"):
    add(whoosh(0.7), sc[k][0] - 0.35, 0.75, 0.0)
for i in range(6):                                 # benefit icons pop
    add(pop(79 + i * 2), 9.0 + i * 1.25 + 0.05, 0.9, -0.5 if i % 2 == 0 else 0.5)
for i in range(5):                                 # ingredient cards slide in
    add(whoosh(0.35), 20.35 + i * 0.45, 0.35, 0.6)
    add(tick(), 20.6 + i * 0.45, 0.6)
add(pop(72), 23.25, 0.7)                           # 0% badge
add(whoosh(1.1, up=True), 25.4, 0.7)               # jar spin
add(impact(), 26.92, 0.75)                         # price slam
add(ding(), 26.95, 1.0)
add(kick(), 27.4, 0.9); add(pop(67), 27.42, 0.7)   # stamp
add(whoosh(0.5), 28.05, 0.5)                       # bottom bar
add(pop(76), 31.65, 0.8)                           # สั่งซื้อเลย!
add(ding(), 32.65, 0.6)
add(pop(81), 33.05, 0.7)

# ---------------- master ----------------
mix = np.stack([L, R], 1)
fade = int(0.8 * SR)
mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
mix = np.tanh(mix * 1.2) / np.tanh(1.2)          # gentle saturation / limiting
mix /= np.max(np.abs(mix)) + 1e-9
mix *= 0.89
out = os.path.join(HERE, "..", "build", "audio.wav")
with wave.open(out, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes())
print("wrote", out)
