"""남겨진 방의 모든 소리를 수식으로 만든다. 외부 음원·AI 음원을 쓰지 않는다.
사용: python3 tools/make_sounds.py  (numpy 필요, 배경음악 압축은 macOS afconvert)"""
import numpy as np, wave, subprocess, os
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'sfx'); SR = 44100
rng = np.random.default_rng(1225)

def band(n, lo, hi, slope=0.0, sr=SR):
    """이음매 없이 반복되는 대역 잡음"""
    f = np.fft.rfftfreq(n, 1 / sr); mag = 1 / (1 + (lo / np.maximum(f, 1)) ** 6) / (1 + (f / hi) ** 6)
    mag *= np.maximum(f, 20) ** -slope; mag[0] = 0
    x = np.fft.irfft(mag * np.exp(2j * np.pi * rng.random(len(f))), n); return x / np.std(x)
def T(n): return np.arange(n) / SR
def ring(n, modes):
    """(주파수, 세기, 감쇠초) 울림의 합"""
    t = T(n); return sum(a * np.sin(2 * np.pi * f * t + rng.random() * 6) * np.exp(-t / d) for f, a, d in modes)
def put(x, y, at, g=1.0, wrap=False):
    i = int(at * SR); idx = i + np.arange(len(y))
    if wrap: np.add.at(x, idx % len(x), y * g)
    else: k = idx < len(x); x[idx[k]] += y[k] * g
def resonate(x, modes):
    n = len(x); f = np.fft.rfftfreq(n, 1 / SR); h = sum(a / (1 + 1j * q * (f / f0 - f0 / np.maximum(f, 1))) for f0, a, q in modes)
    return np.fft.irfft(np.fft.rfft(x) * h, n)
def fade(x, a=.004, b=.03):
    x = x.copy(); i, j = int(a * SR), int(b * SR); x[:i] *= np.linspace(0, 1, i); x[-j:] *= np.linspace(1, 0, j); return x
def save(name, x, rms, loop=False):
    if not loop: x = fade(x)
    x = x / np.sqrt(np.mean(x ** 2)) * rms; p = np.abs(x).max()
    if p > .92: x = np.tanh(x / p * 1.6) / np.tanh(1.6) * .92
    with wave.open(f'{OUT}/{name}.wav', 'wb') as w: w.setparams((1, 2, SR, 0, 'NONE', '')); w.writeframes((x * 32767).astype('<i2').tobytes())
def strokes(n, count, sharp=1.6, floor=.05):
    """문지르는 손의 왕복 세기: 한 바퀴 안에서 정확히 count 번"""
    p = np.arange(n) / n * count; k = p.astype(int); g = (.8 + .2 * rng.random(count + 1))[k]
    return floor + g * np.sin(np.pi * (p % 1)) ** sharp

# ---- 문지르는 반복음
n = int(3.6 * SR); grit = np.abs(band(n, 30, 260)) ** 1.4
save('broom', band(n, 1500, 7500, .5) * strokes(n, 5, 1.8) * (.45 + .55 * grit) + .25 * band(n, 300, 900) * strokes(n, 5, 2.4), .085, True)
n = int(4 * SR); save('rag', band(n, 260, 2200, .8) * strokes(n, 6, 1.2, .08) * (.8 + .2 * np.abs(band(n, 8, 40))), .075, True)
n = int(4.2 * SR); save('duster', band(n, 2200, 8500, .3) * strokes(n, 9, 2.2) * (.5 + .5 * np.abs(band(n, 20, 90))), .05, True)
n = int(2.4 * SR); s = strokes(n, 3, 1.3); ph = np.cumsum(980 + 420 * s + 18 * band(n, 2, 9)) / SR
sq = (np.sin(2 * np.pi * ph) + .45 * np.sin(4 * np.pi * ph) + .2 * np.sin(6 * np.pi * ph)) * np.clip(s - .45, 0, 1) ** 1.5
save('glass_wipe', band(n, 900, 5200, .6) * s * .6 + sq * .5, .055, True)
n = int(3 * SR); save('spray', band(n, 3200, 12000, .1) * (.85 + .15 * np.abs(band(n, 10, 60))), .06, True)
# ---- 가구와 문
def stick_slip(n, rate, modes, noise):
    ph = np.cumsum(rate) / SR; pulse = np.diff(np.floor(ph), prepend=0) * (.5 + rng.random(n)); return resonate(pulse * 30 + noise, modes)
n = int(3.6 * SR); s = strokes(n, 4, .7, .25)
save('furniture_drag', (stick_slip(n, 26 + 22 * s, [(95, 1, 5), (210, .8, 7), (430, .5, 9), (880, .2, 10)], band(n, 60, 700) * .8)) * s, .11, True)
n = int(1.4 * SR); t = T(n); e = np.clip(t / .12, 0, 1) * np.clip((1.12 - t) / .1, 0, 1)
d = resonate(band(n, 120, 1600, .5), [(180, 1, 4), (390, .7, 5), (760, .4, 6)]) * e * (.7 + .3 * np.sin(2 * np.pi * 17 * t) ** 2); d /= d.std()
put(d, ring(int(.28 * SR), [(120, 1, .05), (265, .8, .04), (540, .4, .025), (1200, .15, .012)]), 1.1, 5); save('door_slide', d, .1)
n = int(3.2 * SR); t = T(n); u = t / t[-1]; r = 34 + 50 * np.sin(np.pi * u) ** 1.5 + 9 * np.sin(2 * np.pi * 1.7 * t)
c = stick_slip(n, r, [(410, 1, 14), (905, .8, 18), (1680, .5, 22), (2550, .25, 24)], band(n, 200, 2500) * .1) * np.sin(np.pi * u) ** .6; save('gate_creak', c, .08)
# ---- 쇠
def click(f, g=1, d=.03):
    m = int(.35 * SR); y = ring(m, [(f, g, d * 1.6), (f * 1.52, .7 * g, d), (f * 2.37, .5 * g, d * .7), (f * 3.61, .25 * g, d * .4)]); y[:200] += band(200, 1000, 9000) * .5 * g; return y
n = int(2.2 * SR); k = np.zeros(n)
for at, f, g in [(.05, 2300, .5), (.13, 2750, .4), (.42, 1500, .6), (.55, 1720, .45), (.66, 1600, .5), (.78, 1850, .4), (1.05, 820, 1.2), (1.1, 1250, .8)]: put(k, click(f, g), at)
put(k, band(int(.5 * SR), 1800, 6500) * np.hanning(int(.5 * SR)) * .06, .45); save('key_turn', k, .06)
n = int(.8 * SR); k = np.zeros(n); put(k, click(1350, .7, .02), .01); put(k, click(760, 1.3, .035), .1); put(k, ring(int(.2 * SR), [(150, 1.2, .04)]), .1); save('lock_click', k, .08)
# ---- 발소리
for i, (a, b) in enumerate([(118, 305), (104, 268)], 1):
    n = int(.3 * SR); y = ring(n, [(a, 1, .045), (b, .55, .03), (b * 2.3, .18, .015)]); y += band(n, 500, 2600, .5) * np.exp(-T(n) / .012) * .16
    if i == 2: put(y, ring(int(.12 * SR), [(610, .12, .02)]), .07)
    save(f'step_wood{i}', y, .1)
    n = int(.36 * SR); t = T(n); y = band(n, 350, 3800, .7) * (np.exp(-t / .05) * np.clip(t / .008, 0, 1) + .5 * np.exp(-((t - .13 - .02 * i) / .035) ** 2)) * (.4 + .6 * np.abs(band(n, 60, 500))); save(f'step_dirt{i}', y + ring(n, [(85, .5, .04)]), .075)
# ---- 물
n = int(2.8 * SR); w = band(n, 500, 3800, .8) * .16
for _ in range(210):
    f, m = rng.uniform(420, 1900), int(rng.uniform(.03, .09) * SR); tt = T(m); put(w, np.sin(2 * np.pi * (f * tt + f * 3.2 * tt ** 2)) * np.exp(-tt / (m / SR / 4)) * np.clip(tt / .002, 0, 1), rng.uniform(0, 2.6), rng.uniform(.15, .7))
e = np.clip(T(n) / .2, 0, 1) * np.clip((2.8 - T(n)) / .7, 0, 1); save('water', w * e, .075)
# ---- 새벽 마당: 바람, 먼 풀벌레
n = int(16 * SR); t = T(n); a = band(n, 70, 420, .8) * (.6 + .4 * np.sin(2 * np.pi * 2 * t / 16) * np.sin(2 * np.pi * 3 * t / 16 + 1)) + band(n, 1200, 4200, 1) * .1
for f, rep, puls, g in [(4150, 1.6, 26, .11), (3620, 2.0, 19, .08), (4870, 3.2, 31, .05)]:
    ph = t % rep; a += g * np.sin(2 * np.pi * f * t) * (np.sin(np.pi * puls * ph) ** 2) * np.clip(np.minimum(ph / .06, (rep * .45 - ph) / .1), 0, 1)
save('ambience', a, .03, True)

# ---- 배경음악 '빈집의 새벽': 뜯는 줄 소리 + 낮은 지속음, 5음계, 100초 반복
BEAT = 60 / 57.6; bars = 24; n = int(round(bars * 4 * BEAT * SR)); dry = np.zeros(n); pad = np.zeros(n)
def hz(m): return 440 * 2 ** ((m - 69) / 12)
def pluck(m, dur=3.6, bright=.5, bend=0):
    f = hz(m); k = int(dur * SR); t = T(k); y = np.zeros(k); vib = bend * .012 * np.sin(2 * np.pi * 5 * t) * np.clip((t - .25) / .4, 0, 1); ph = 2 * np.pi * np.cumsum(f * (1 + vib)) / SR
    for h in range(1, 13):
        if f * h > 9000: break
        amp = np.sin(np.pi * h * .13) / h ** (1.35 - .5 * bright); y += amp * np.sin(h * ph * np.sqrt(1 + 1.2e-4 * h * h)) * np.exp(-t * (.75 + .42 * h) * (f / 220) ** .45)
    y[:900] += band(900, 700, 5000) * np.linspace(1, 0, 900) ** 2 * .035; y *= np.clip(t / .003, 0, 1); y[-3000:] *= np.linspace(1, 0, 3000); return y
A = [(0, 62), (1.5, 64), (2, 67), (3, 69)], [(0, 71), (1.5, 69), (2, 67)], [(0, 64), (1, 67), (2, 69), (3.5, 67)], [(0, 64), (2, 62)]
B = [(0, 74), (1, 71), (2, 69), (3, 71)], [(0, 69), (1.5, 67), (2, 64)], [(0, 67), (1, 69), (1.5, 71), (2.5, 74)], [(0, 71), (2, 69)]
C = [(0, 76), (1.5, 74), (2, 71)], [(0, 69), (1, 71), (2, 67)], [(0, 64), (1, 62), (2, 64), (3, 67)], [(0, 62)]
bass = [43, 40, 45, 38, 43, 48, 45, 38]
for sec, phrase in enumerate([A, B, A, C, B, C]):
    for b, notes in enumerate(phrase):
        t0 = (sec * 4 + b) * 4 * BEAT; root = bass[(sec % 2) * 4 + b]
        put(dry, pluck(root + 12, 4.4, .1), t0 % (n / SR), .5, True)
        for j, iv in enumerate([7, 12, 16 if root in (43, 48) else 12]): put(dry, pluck(root + 12 + iv if iv != 16 else root + 12 + 16, 3, .15), t0 + (1 + j) * BEAT + .012 * rng.random(), .13, True)
        for bt, m in notes: put(dry, pluck(m, 4, .45 + .3 * rng.random(), 1 if rng.random() < .45 else 0), t0 + bt * BEAT + .02 * rng.random(), .55 + .15 * rng.random(), True)
        k = int(6 * BEAT * SR); tt = T(k); env = np.sin(np.pi * np.arange(k) / k) ** 1.3
        for m, g in [(root + 12, 1), (root + 19, .55), (root + 24, .4)]:
            for det in (-.12, .11): put(pad, g * env * (np.sin(2 * np.pi * hz(m + det) * tt) + .25 * np.sin(4 * np.pi * hz(m + det) * tt)), t0 - BEAT, .05, True)
def reverb(x, seed):
    m = int(2.8 * SR); q = np.random.default_rng(seed); ir = np.zeros(n); ir[:m] = q.standard_normal(m) * np.exp(-T(m) / .62) * np.clip(T(m) / .02, 0, 1)
    f = np.fft.rfftfreq(n, 1 / SR); H = np.fft.rfft(ir) / (1 + (f / 3200) ** 2) / (1 + (140 / np.maximum(f, 1)) ** 2); y = np.fft.irfft(np.fft.rfft(x) * H, n); return y / y.std()
mix = dry + pad; L, Rr = (mix + reverb(mix, s) * dry.std() * .55 for s in (1, 2)); st = np.stack([L, Rr], 1); st = np.tanh(st / np.abs(st).max() * 1.25) * .8
tmp = f'{OUT}/_bgm.wav'
with wave.open(tmp, 'wb') as w: w.setparams((2, 2, SR, 0, 'NONE', '')); w.writeframes((st * 32767).astype('<i2').tobytes())
subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '128000', tmp, f'{OUT}/bgm.m4a'], check=True); os.remove(tmp)
print('ok', n / SR, 's bgm rms', np.sqrt((st ** 2).mean()))
