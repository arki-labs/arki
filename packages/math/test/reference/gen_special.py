#!/usr/bin/env python3
"""Reference values for @arki/math/special (Bessel functions of integer order).

Writes fixtures/special.json. Every value is computed by mpmath at 40
significant digits at the exact double input, then rounded once to the nearest
double. Each point is [n, x, value, scale]: `scale` is the modulus
M_n(x) = sqrt(J_n(x)^2 + Y_n(x)^2) for J and Y (their natural size; a zero of
J or Y has no relative accuracy to keep) and |value| for I and K. Values
outside the normal double range are skipped.
"""

import json
import random
import sys
from pathlib import Path

import mpmath as mp

SEED = 20261204
rng = random.Random(SEED)
mp.mp.dps = 40
MIN_VALUE = 1e-300
ORDERS = [0, 1, 2, 3, 4, 6, 9, 13, 20, 35, 60, 99, 150, 400, 1000]
FIXED_X = [1e-300, 1e-20, 1e-5, 0.1, 0.5, 1, 1.5, 1.9, 2, 2.0001, 2.5, 3, 5, 7.3, 10, 15, 19.9, 24.9, 25, 25.1, 30, 50, 100, 1000, 1e5, 1e8]

cases = [(n, x) for n in (0, 1, 2, 3, 5, 10, 20, 50, 100, 300) for x in FIXED_X]
for _ in range(600):
    n = rng.choice(ORDERS)
    x = rng.choice([rng.uniform(0, 3), rng.uniform(2, 30), rng.uniform(20, 200), n * rng.uniform(0.5, 1.5) + 1e-3, 10 ** rng.uniform(-3, 4)])
    cases.append((n, x))
# Negative orders and arguments, through the reflection rules.
cases += [(-n, x) for n in (1, 2, 7) for x in (0.7, 3.3, 40.0)]
signed = [(n, -x) for n in (0, 1, 2, 7) for x in (0.7, 3.3, 40.0)]


def modulus(n, x):
    return mp.sqrt(mp.besselj(n, x) ** 2 + mp.bessely(n, x) ** 2)


entries = []
for name, fn, extra in (('besselJ', mp.besselj, signed), ('besselY', mp.bessely, []), ('besselI', mp.besseli, signed), ('besselK', mp.besselk, [])):
    points = []
    for n, x in cases + extra:
        if name == 'besselI' and abs(x) > 750:
            continue
        try:
            value = fn(n, mp.mpf(x), zeroprec=2000, infprec=2000)
        except ValueError:
            continue
        v = float(value)
        if v != 0 and not (MIN_VALUE <= abs(v) <= 1e300):
            continue
        scale = float(modulus(n, abs(x))) if name in ('besselJ', 'besselY') else abs(v)
        if not scale < float('inf'):
            scale = abs(v)
        points.append([n, x, v, scale])
    entries.append({'name': name, 'points': points})

out = Path(__file__).parent / 'fixtures' / 'special.json'
payload = {'generator': 'test/reference/gen_special.py', 'reference': f'mpmath {mp.__version__} at 40 digits', 'entries': entries}
out.write_text(json.dumps(payload, separators=(',', ':')) + '\n')
print(f'{sum(len(e["points"]) for e in entries)} points -> {out} ({out.stat().st_size} bytes)', file=sys.stderr)
