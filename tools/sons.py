#!/usr/bin/env python3
"""Cria os sons ambientes de assets/sons do zero, só com contas (sem gravações).

    python3 tools/sons.py            # todos
    python3 tools/sons.py chuva mar  # só estes

Precisa de numpy e do ffmpeg. Cada som é periódico: os filtros e ecos dão a volta
no fim, então ele repete sem emenda. O arquivo leva meio segundo a mais de cada
lado (SOBRA), porque o MP3 estraga as pontas; o app repete só o miolo
(ver src/audio/ambience.ts, que usa os mesmos PERIODO e SOBRA).
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

SR = 44100
PERIODO = 40
SOBRA = 0.5
N = SR * PERIODO
F = np.fft.rfftfreq(N, 1 / SR)
OUT = Path(__file__).resolve().parent.parent / 'assets' / 'sons'
LOUDNESS = -23.0  # LUFS, igual para todos
rng = np.random.default_rng(0)


# ---- peças

def norm(x):
    return x / (np.sqrt(np.mean(x ** 2)) + 1e-12)


def noise(shape):
    """Ruído com o espectro dado (periódico)."""
    spec = shape(np.maximum(F, 1.0)) * np.exp(2j * np.pi * rng.random(len(F)))
    spec[0] = 0
    return norm(np.fft.irfft(spec, N))


def band(lo, hi, slope=0.0, order=2):
    """Passa-faixa suave; slope em potência da frequência (-1 = mais grave)."""
    return lambda f: (f / 1000) ** slope / np.sqrt((1 + (lo / f) ** (2 * order)) * (1 + (f / hi) ** (2 * order)))


def filt(x, shape):
    return np.fft.irfft(np.fft.rfft(x) * shape(np.maximum(F, 1.0)), N)


def slow(rate, lo=0.0, hi=1.0):
    """Curva lenta e periódica entre lo e hi, com variações de até `rate` Hz."""
    x = noise(lambda f: np.where(f <= max(rate, 2 / PERIODO), 1.0, 0.0))
    x = np.clip(0.5 + x / 4, 0, 1)
    return lo + (hi - lo) * x


def stereo(make, width=0.6):
    """Dois canais parecidos, mas não iguais."""
    m, a, b = make(), make(), make()
    k = np.sqrt(1 - width ** 2)
    return np.stack([k * m + width * a, k * m + width * b])


def put(buf, grain, t, gain=1.0, pan=0.0):
    """Soma um som curto no instante t, dando a volta no fim."""
    i = (int(t * SR) + np.arange(len(grain))) % N
    buf[0][i] += grain * gain * np.sqrt((1 - pan) / 2)
    buf[1][i] += grain * gain * np.sqrt((1 + pan) / 2)


def tail(seconds, lo=150, hi=4000):
    """Eco: ruído que morre, um por canal."""
    n = int(min(seconds * 2.2, PERIODO * 0.9) * SR)
    env = np.exp(-6.9 * np.arange(n) / (seconds * SR))
    out = np.zeros((2, N))
    for c in range(2):
        out[c, :n] = rng.standard_normal(n) * env
        out[c] = filt(out[c], band(lo, hi, -0.4))
        out[c] /= np.sqrt(np.sum(out[c] ** 2))
    return out


def reverb(x, seconds, wet, lo=150, hi=4000):
    ir = tail(seconds, lo, hi)
    w = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(ir), N)
    return x * (1 - wet) + w * wet


def drops(per_second, freqs, decay, spread=1.0):
    """Muitos pingos curtos de uma vez: impulsos ao acaso passados por alguns timbres."""
    out = np.zeros((2, N))
    for f in freqs:
        n = int(decay * 8 * SR)
        t = np.arange(n) / SR
        ir = np.zeros(N)
        ir[:n] = np.sin(2 * np.pi * f * t) * np.exp(-t / decay)
        spec = np.fft.rfft(ir)
        for c in range(2):
            hits = np.zeros(N)
            k = rng.poisson(per_second * PERIODO / len(freqs))
            np.add.at(hits, rng.integers(0, N, k), rng.lognormal(0, spread, k) * rng.choice([-1, 1], k))
            out[c] += np.fft.irfft(np.fft.rfft(hits) * spec, N)
    return norm(out)


def fade(n, a, b):
    """Envelope com ataque a e soltura b, em segundos."""
    e = np.ones(n)
    i, j = max(1, int(a * SR)), max(1, int(b * SR))
    e[:i] *= np.sin(np.linspace(0, np.pi / 2, i)) ** 2
    e[-j:] *= np.cos(np.linspace(0, np.pi / 2, j)) ** 2
    return e


def tone(freq, amp):
    return np.sin(2 * np.pi * np.cumsum(freq) / SR) * amp


# ---- sons

def rain(strength=0.5):
    hiss = stereo(lambda: noise(band(700, 9000, -0.35)), 0.8)
    body = stereo(lambda: noise(band(150, 900, -0.5)), 0.7)
    near = drops(90 + 160 * strength, [1700, 2300, 3100, 4200, 5600], 0.0022, 1.1)
    far = drops(900, [2600, 3900, 5200, 6900], 0.0012, 0.8)
    return hiss * slow(0.25, 0.75, 1.05) + body * (0.25 + 0.5 * strength) + far * 0.5 + near * 0.5


def chuva():
    return rain(0.3)


def tempestade():
    x = rain(1.0) * 0.8 + wind() * 0.55
    boom = np.zeros((2, N))
    for t, g, pan in ((4.0, 1.0, -0.4), (19.0, 0.55, 0.5), (30.5, 0.8, 0.1)):
        n = int(7 * SR)
        s = np.arange(n) / SR
        roll = noise(band(28, 130, -0.8))[:n]
        crack = noise(band(120, 1400, -0.9))[:n]
        bumps = np.interp(s, np.linspace(0, 7, 24), np.r_[0.2, 1.0, rng.uniform(0.35, 1.0, 22)])
        env = np.minimum(1, s / 0.12) * np.exp(-s / 2.0) * bumps * fade(n, 0.01, 2)
        put(boom, roll * env * 3.4 + crack * env * np.exp(-s / 0.5) * 1.4, t, g, pan)
    return x + reverb(boom, 3.5, 0.45, 40, 1200) * 0.8


def wind():
    base = stereo(lambda: noise(band(60, 420, -0.6)), 0.6) * slow(0.15, 0.35, 1.1)
    out = base
    for f, g in ((330, 0.7), (520, 0.55), (760, 0.4), (1150, 0.22)):
        q = lambda x, f=f: 1 / (1 + ((x - f) / (f * 0.09)) ** 2)
        out = out + stereo(lambda: noise(q), 0.5) * slow(0.22, 0, 1) ** 2 * g * 2
    air = stereo(lambda: noise(band(1500, 5000, -0.6)), 0.9) * slow(0.2, 0.02, 0.22)
    return out + air


def vento():
    return wind()


def bird(kind):
    """Um canto: várias sílabas de assobio."""
    parts = []
    if kind == 0:  # trinado
        f0 = rng.uniform(3600, 4800)
        for _ in range(rng.integers(6, 12)):
            n = int(0.055 * SR)
            parts += [tone(np.linspace(f0 * 1.12, f0 * 0.88, n), fade(n, 0.008, 0.03)), np.zeros(int(0.03 * SR))]
    elif kind == 1:  # duas notas
        f0 = rng.uniform(2500, 3400)
        for k in (1.0, 0.8):
            n = int(0.24 * SR)
            wob = 1 + 0.008 * np.sin(2 * np.pi * 28 * np.arange(n) / SR)
            parts += [tone(f0 * k * wob, fade(n, 0.04, 0.12)), np.zeros(int(0.07 * SR))]
    else:  # frase solta
        f = rng.uniform(2800, 4200)
        for _ in range(rng.integers(4, 8)):
            n = int(rng.uniform(0.06, 0.17) * SR)
            g = f * rng.uniform(0.75, 1.3)
            curve = np.linspace(f, g, n) + 220 * np.sin(np.linspace(0, np.pi * rng.uniform(1, 3), n))
            parts += [tone(curve, fade(n, 0.015, 0.04)), np.zeros(int(rng.uniform(0.03, 0.12) * SR))]
            f = float(np.clip(g, 2300, 5200))
    return np.concatenate(parts)


def floresta():
    leaves = stereo(lambda: noise(band(500, 5500, -0.7)), 0.85) * slow(0.18, 0.3, 1.0)
    low = stereo(lambda: noise(band(80, 350, -0.6)), 0.6) * slow(0.12, 0.3, 0.8)
    birds = np.zeros((2, N))
    singers = [(rng.integers(0, 3), rng.uniform(-0.9, 0.9), rng.uniform(0.25, 1.0)) for _ in range(7)]
    t = 0.8
    while t < PERIODO - 0.5:
        kind, pan, near = singers[rng.integers(len(singers))]
        put(birds, bird(kind), t, near, pan)
        t += rng.exponential(1.1) + 0.35
    return leaves * 0.42 + low * 0.2 + reverb(birds, 1.6, 0.45, 800, 7000) * 2.4


def noite():
    x = stereo(lambda: noise(band(110, 600, -0.4)), 0.7) * slow(0.12, 0.08, 0.22)
    x = x + stereo(lambda: noise(band(2500, 7000, -0.3)), 0.9) * 0.03
    t = np.arange(N) / SR
    for _ in range(7):  # grilos: rajadas de três pulsos
        f, pan, near = rng.uniform(3900, 5000), rng.uniform(-1, 1), rng.uniform(0.12, 0.6)
        n_chirps = rng.integers(44, 84)  # inteiro no período, para repetir sem emenda
        phase = (t * n_chirps / PERIODO + rng.random()) % 1 * (PERIODO / n_chirps)
        pulses = np.where(phase < 0.13, np.sin(np.pi * np.minimum(phase, 0.129) / 0.043) ** 2, 0)
        f = round(f * PERIODO) / PERIODO
        c = np.sin(2 * np.pi * f * t) * pulses * slow(0.08, 0.35, 1.0) * near
        x[0] += c * np.sqrt((1 - pan) / 2)
        x[1] += c * np.sqrt((1 + pan) / 2)
    owl = np.zeros((2, N))
    for at, pan, g in ((9.0, 0.6, 1.0), (27.5, -0.5, 0.7)):
        for dt, d, k in ((0, 0.22, 1.0), (0.42, 0.16, 1.03), (0.72, 0.75, 1.0)):
            n = int(d * SR)
            fr = 370 * k * (1 + 0.05 * np.sin(np.linspace(0, np.pi, n)))
            put(owl, tone(fr, fade(n, 0.05, d * 0.5)) + 0.12 * tone(fr * 2, fade(n, 0.05, d * 0.5)), at + dt, g * 0.55, pan)
    return x + reverb(owl, 2.2, 0.6, 150, 3000) * 0.8


def bubbles(per_second, lo, hi):
    out = np.zeros((2, N))
    for _ in range(rng.poisson(per_second * PERIODO)):
        f = np.exp(rng.uniform(np.log(lo), np.log(hi)))
        d = 9 / f + 0.012
        n = int(d * 5 * SR)
        s = np.arange(n) / SR
        g = tone(f * (1 + 0.35 * s / (d * 5)), np.exp(-s / d) * np.minimum(1, s / 0.002))
        put(out, g, rng.uniform(0, PERIODO), rng.lognormal(-0.5, 0.7), rng.uniform(-0.9, 0.9))
    return norm(out)


def rio():
    flow = stereo(lambda: noise(band(250, 2600, -0.6)), 0.75) * slow(0.5, 0.75, 1.05)
    low = stereo(lambda: noise(band(70, 260, -0.4)), 0.5)
    spray = stereo(lambda: noise(band(2500, 8000, -0.5)), 0.9) * slow(0.8, 0.1, 0.3)
    return flow * 0.8 + low * 0.3 + spray + bubbles(75, 380, 1900) * 0.85


def mar():
    out = stereo(lambda: noise(band(70, 260, -0.4)), 0.6) * slow(0.15, 0.15, 0.35)
    t = np.arange(N) / SR
    for at in (0.0, 8.6, 16.0, 25.1, 32.3):
        size, pan = rng.uniform(0.75, 1.1), rng.uniform(-0.4, 0.4)
        s = (t - at) % PERIODO
        rise = np.where(s < 3.2, (s / 3.2) ** 2.2, np.exp(-np.maximum(0, s - 3.2) / 1.5))
        foam = np.where(s < 3.0, 0, (1 - np.exp(-np.maximum(0, s - 3.0) / 0.35)) * np.exp(-np.maximum(0, s - 3.0) / 2.6))
        side = np.array([[np.sqrt((1 - pan) / 2)], [np.sqrt((1 + pan) / 2)]]) * 1.4
        out = out + side * size * (stereo(lambda: noise(band(160, 1100, -0.4)), 0.7) * rise * 1.1
                                   + stereo(lambda: noise(band(900, 7000, -0.5)), 0.9) * foam * 1.1)
    return out + stereo(lambda: noise(band(800, 5000, -0.6)), 0.9) * 0.1


def drip():
    n = int(0.16 * SR)
    s = np.arange(n) / SR
    f = np.exp(rng.uniform(np.log(750), np.log(2300)))
    return tone(f * (1 + 0.5 * np.minimum(1, s / 0.05)), np.exp(-s / 0.028) * np.minimum(1, s / 0.001))


def caverna():
    air = stereo(lambda: noise(band(45, 170, -0.7)), 0.5) * slow(0.1, 0.45, 1.0)
    moan = stereo(lambda: noise(lambda f: 1 / (1 + ((f - 210) / 14) ** 2)), 0.6) * slow(0.1, 0, 1) ** 2
    hush = stereo(lambda: noise(band(300, 1500, -0.9)), 0.9) * slow(0.1, 0.05, 0.16)
    water = np.zeros((2, N))
    spots = [(rng.uniform(-0.9, 0.9), rng.uniform(0.3, 1.0)) for _ in range(6)]
    t = 0.6
    while t < PERIODO:
        pan, near = spots[rng.integers(len(spots))]
        put(water, drip(), t, near, pan)
        if rng.random() < 0.3:
            put(water, drip(), t + rng.uniform(0.12, 0.3), near * 0.5, pan)
        t += rng.exponential(1.0) + 0.3
    return air * 0.32 + moan * 0.28 + hush + reverb(water, 3.8, 0.62, 250, 5000) * 4.5


def fire(crackle=1.0):
    glow = stereo(lambda: noise(band(45, 260, -0.6)), 0.5) * slow(2.5, 0.45, 1.05)
    hiss = stereo(lambda: noise(band(1800, 7500, -0.5)), 0.85) * slow(1.5, 0.05, 0.2)
    snaps = np.zeros((2, N))
    busy = slow(0.4, 0.05, 1.0)
    for _ in range(int(26 * PERIODO)):
        t = rng.uniform(0, PERIODO)
        if rng.random() > busy[int(t * SR) % N]:
            continue
        d = rng.uniform(0.0008, 0.006)
        n = int(d * 9 * SR)
        s = np.arange(n) / SR
        f = rng.uniform(900, 5200)
        g = (rng.standard_normal(n) * 0.6 + np.sin(2 * np.pi * f * s)) * np.exp(-s / d)
        put(snaps, g, t, rng.lognormal(-1.1, 0.95), rng.uniform(-0.6, 0.6))
    return glow * 0.4 + hiss * 1.3 + reverb(snaps, 0.35, 0.2, 300, 6000) * 2.6 * crackle


def fogueira():
    return fire()


VOWELS = np.array([  # primeiras três ressonâncias da boca, em Hz
    [730, 1150, 2500], [530, 1800, 2500], [300, 2250, 3000], [570, 850, 2450], [320, 800, 2300], [600, 1500, 2450],
])


def voice(pitch):
    """Fala sem palavras: sílabas com vogais ao acaso, em frases com pausas."""
    sr = SR // 2
    n = sr * PERIODO
    times, amps, forms, pitches = [0.0], [0.0], [VOWELS[0]], [pitch]
    t = rng.uniform(0, 3)
    while t < PERIODO - 3.5:
        syl = rng.integers(5, 17)
        lift = rng.uniform(0.92, 1.2)
        for k in range(syl):
            d = rng.uniform(0.11, 0.25)
            v = VOWELS[rng.integers(len(VOWELS))] * rng.uniform(0.95, 1.08)
            p = pitch * lift * (1.12 - 0.26 * k / syl) * rng.uniform(0.94, 1.07)
            a = rng.uniform(0.5, 1.0)
            for dt, g in ((0, 0.08), (d * 0.3, a), (d * 0.7, a * 0.8), (d * 0.97, 0.08)):
                times.append(t + dt); amps.append(g); forms.append(v); pitches.append(p)
            t += d
        times.append(t + 0.05); amps.append(0); forms.append(forms[-1]); pitches.append(pitches[-1])
        t += rng.exponential(1.3) + 0.4
        times.append(t - 0.02); amps.append(0); forms.append(forms[-1]); pitches.append(pitches[-1])
    times.append(PERIODO); amps.append(0); forms.append(forms[-1]); pitches.append(pitches[-1])
    s = np.arange(n) / sr
    times, forms = np.array(times), np.array(forms)
    amp = np.interp(s, times, amps)
    f0 = np.interp(s, times, pitches) * (1 + 0.012 * np.sin(2 * np.pi * 5.1 * s))
    fm = [np.interp(s, times, forms[:, k]) for k in range(3)]
    phase = 2 * np.pi * np.cumsum(f0) / sr
    out = np.zeros(n)
    for h in range(1, int(3200 / pitch)):
        f = f0 * h
        g = sum(w / (1 + ((f - fk) / bw) ** 2) for fk, w, bw in zip(fm, (1, 0.5, 0.22), (70, 100, 150)))
        out += np.sin(h * phase) * (g + 0.02) / h ** 0.6
    out *= amp
    return norm(np.interp(np.arange(N) / SR, s, out))


def clink():
    n = int(0.5 * SR)
    s = np.arange(n) / SR
    f = rng.uniform(1900, 3100)
    return sum(np.sin(2 * np.pi * f * k * s) * np.exp(-s / d) * g
               for k, d, g in ((1, 0.09, 1), (2.32, 0.05, 0.6), (3.87, 0.03, 0.4))) * np.minimum(1, s / 0.0008)


def thud():
    n = int(0.2 * SR)
    s = np.arange(n) / SR
    return (np.sin(2 * np.pi * rng.uniform(120, 210) * s) + rng.standard_normal(n) * 0.25 * np.exp(-s / 0.006)) * np.exp(-s / 0.03)


def taverna():
    talk = np.zeros((2, N))
    for i in range(22):
        pan, near = rng.uniform(-0.95, 0.95), rng.uniform(0.35, 1.0)
        v = voice(rng.uniform(95, 150) if i % 5 < 3 else rng.uniform(170, 235)) * near
        v = np.roll(v, rng.integers(0, N))
        talk += np.stack([v * np.sqrt((1 - pan) / 2), v * np.sqrt((1 + pan) / 2)])
    talk = np.stack([filt(c, band(200, 3800, 0.35)) for c in talk])
    talk = norm(reverb(talk, 0.9, 0.62, 200, 5000))
    table = np.zeros((2, N))
    for _ in range(17):
        put(table, clink(), rng.uniform(0, PERIODO), rng.uniform(0.1, 0.42), rng.uniform(-0.8, 0.8))
    for _ in range(24):
        put(table, thud(), rng.uniform(0, PERIODO), rng.uniform(0.3, 1.1), rng.uniform(-0.8, 0.8))
    room = stereo(lambda: noise(band(90, 500, -0.6)), 0.6)
    return talk + reverb(table, 0.8, 0.5, 200, 6000) * 1.3 + room * 0.16 + fire(0.6) * 0.22


SONS = [chuva, tempestade, vento, floresta, noite, rio, mar, caverna, fogueira, taverna]


# ---- saída

def loudness(path):
    log = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128', '-f', 'null', '-'],
                         capture_output=True, text=True, check=True).stderr
    return float(log.rsplit('I:', 1)[1].split('LUFS')[0])


def write_wav(path, x):
    pcm = (np.clip(x, -1, 1).T * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', path], input=pcm, check=True)


def save(name, x):
    OUT.mkdir(parents=True, exist_ok=True)
    x = np.stack([filt(c, lambda f: 1 / np.sqrt(1 + (60 / f) ** 4)) for c in x])
    x = x / np.abs(x).max() * 0.8
    pad = int(SOBRA * SR)
    x = np.concatenate([x[:, -pad:], x, x[:, :pad]], axis=1)
    wav = str(OUT / f'{name}.tmp.wav')
    try:
        write_wav(wav, x)
        x = x * 10 ** ((LOUDNESS - loudness(wav)) / 20)
        # Joelho suave só nos picos (estalos, trovão), para não cortar.
        a = np.abs(x)
        x = np.where(a > 0.6, np.sign(x) * (0.6 + 0.28 * np.tanh((a - 0.6) / 0.28)), x)
        write_wav(wav, x)
        mp3 = OUT / f'{name}.mp3'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '96k', str(mp3)], check=True)
        print(f'{name}: {loudness(str(mp3)):.1f} LUFS, pico {np.abs(x).max():.2f}, {mp3.stat().st_size // 1024} KB', flush=True)
    finally:
        Path(wav).unlink(missing_ok=True)


if __name__ == '__main__':
    pick = sys.argv[1:]
    for i, make in enumerate(SONS):
        if pick and make.__name__ not in pick:
            continue
        rng = np.random.default_rng(100 + i)
        save(make.__name__, make())
